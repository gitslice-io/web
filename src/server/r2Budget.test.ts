import { afterEach, describe, expect, it, vi } from "vitest";

const { mockAppFetch } = vi.hoisted(() => ({
  mockAppFetch: vi.fn(async (request: Request) => {
    const { pathname } = new URL(request.url);
    return new Response(`<!doctype html><html><body>ssr:${pathname}</body></html>`, {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" }
    });
  })
}));

vi.mock("@tanstack/react-start/server-entry", () => ({
  default: { fetch: mockAppFetch },
  createServerEntry: <T,>(entry: T) => entry
}));

import serverEntry from "../server";
import { PAGE_CACHE_BUILD_HEADER, PAGE_CACHE_HEADER } from "./pageCache";
import type { ReleaseBucket, ReleaseObject } from "./releases";

interface StoredCacheEntry {
  body: ArrayBuffer;
  status: number;
  statusText: string;
  headers: [string, string][];
}

interface RejectedCacheOp {
  op: "match" | "put";
  method: string;
  url: string;
  reason: string;
}

// Simulates Cloudflare Workers' caches.default with zone-origin enforcement:
// keys on *.internal or any origin outside the Worker's zone are rejected,
// and non-GET puts are rejected just like the Workers Cache API.
function createZoneEnforcingCache(allowedOrigin = "https://gitslice.io") {
  const entries = new Map<string, StoredCacheEntry>();
  const matchedKeys: string[] = [];
  const putKeys: string[] = [];
  const rejectedKeys: RejectedCacheOp[] = [];

  function parseKey(op: "match" | "put", key: RequestInfo | URL): { cacheKey: string } {
    const rawUrl = typeof key === "string" ? key : key instanceof URL ? key.toString() : key.url;
    const method = typeof key === "string" || key instanceof URL ? "GET" : key.method.toUpperCase();
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      rejectedKeys.push({ op, method, url: rawUrl, reason: "invalid-url" });
      throw new TypeError(`Invalid cache key URL: ${rawUrl}`);
    }
    if (parsed.hostname.endsWith(".internal") || parsed.origin !== allowedOrigin) {
      rejectedKeys.push({ op, method, url: parsed.toString(), reason: "non-origin-or-internal-key" });
      throw new TypeError(`Cache key ${parsed.toString()} is outside zone ${allowedOrigin}`);
    }
    if (op === "put" && method !== "GET") {
      rejectedKeys.push({ op, method, url: parsed.toString(), reason: "non-get-put" });
      throw new TypeError(`Cannot cache response to non-GET request: ${method} ${parsed.toString()}`);
    }
    return { cacheKey: `${method} ${parsed.toString()}` };
  }

  const store = {
    async match(key: RequestInfo | URL): Promise<Response | undefined> {
      const { cacheKey } = parseKey("match", key);
      matchedKeys.push(cacheKey);
      const entry = entries.get(cacheKey);
      if (!entry) {
        return undefined;
      }
      return new Response(entry.body.byteLength > 0 ? entry.body.slice(0) : null, {
        status: entry.status,
        statusText: entry.statusText,
        headers: entry.headers
      });
    },
    async put(key: RequestInfo | URL, response: Response): Promise<void> {
      const { cacheKey } = parseKey("put", key);
      const cacheControl = (response.headers.get("cache-control") ?? "").toLowerCase();
      if (cacheControl.includes("no-store") || (cacheControl.includes("private") && !cacheControl.includes("s-maxage"))) {
        rejectedKeys.push({ op: "put", method: "GET", url: cacheKey, reason: "uncacheable-cache-control" });
        return;
      }
      putKeys.push(cacheKey);
      entries.set(cacheKey, {
        body: await response.arrayBuffer(),
        status: response.status,
        statusText: response.statusText,
        headers: [...response.headers.entries()]
      });
    }
  };

  return { store, entries, matchedKeys, putKeys, rejectedKeys };
}

interface CountingR2Bucket extends ReleaseBucket {
  head(key: string): Promise<{ key: string; size: number } | null>;
  gets: string[];
  heads: string[];
  getsFor(key: string): number;
  headsFor(key: string): number;
  totalReads(): number;
}

function createCountingR2Bucket(objects: Record<string, string>): CountingR2Bucket {
  const gets: string[] = [];
  const heads: string[] = [];

  return {
    gets,
    heads,
    getsFor(key: string) {
      return gets.filter((k) => k === key).length;
    },
    headsFor(key: string) {
      return heads.filter((k) => k === key).length;
    },
    totalReads() {
      return gets.length + heads.length;
    },
    async get(key: string): Promise<ReleaseObject | null> {
      gets.push(key);
      if (!(key in objects)) {
        return null;
      }
      const data = objects[key];
      return {
        body: new Response(data).body,
        size: new TextEncoder().encode(data).length,
        text: async () => data
      };
    },
    async head(key: string): Promise<{ key: string; size: number } | null> {
      heads.push(key);
      if (!(key in objects)) {
        return null;
      }
      return {
        key,
        size: new TextEncoder().encode(objects[key]).length
      };
    }
  };
}

interface WorkerRequest extends Request {
  waitUntil?: (work: Promise<unknown>) => void;
}

function createWorkerHarness(options: {
  r2Objects?: Record<string, string>;
  fetchHandler?: typeof fetch;
}) {
  const cache = createZoneEnforcingCache("https://gitslice.io");
  const r2 = createCountingR2Bucket(options.r2Objects ?? {});
  const background: Promise<unknown>[] = [];
  const originFetches: Array<{ method: string; url: string }> = [];

  vi.stubEnv("INTERNAL_API_BASE_URL", "https://api.gitslice.io");
  (globalThis as { __env__?: { RELEASES?: CountingR2Bucket } }).__env__ = { RELEASES: r2 };
  (globalThis as { caches?: { default?: typeof cache.store } }).caches = { default: cache.store };

  const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    originFetches.push({ method, url });
    if (options.fetchHandler) {
      return options.fetchHandler(input, init);
    }
    return new Response("unexpected origin fetch", { status: 500 });
  });

  async function dispatch(
    path: string,
    init?: { method?: string; headers?: Record<string, string> }
  ): Promise<Response> {
    const request: WorkerRequest = new Request(`https://gitslice.io${path}`, {
      method: init?.method ?? "GET",
      headers: init?.headers
    });
    request.waitUntil = (work: Promise<unknown>) => {
      background.push(work);
    };
    const response = await serverEntry.fetch(request);
    await Promise.all(background.splice(0));
    return response;
  }

  return { cache, r2, originFetches, fetchSpy, dispatch };
}

const NATIVE_V050_RELEASE = {
  id: "rel_v050",
  tagName: "v0.5.0",
  commitId: "sha256:0123456789abcdef",
  title: "gs v0.5.0",
  body: "Native release v0.5.0\n\n- cli: edge-cached release delivery",
  draft: false,
  prerelease: false,
  publishedAt: "2026-12-20T00:00:00Z",
  assets: [
    {
      name: "gs-linux-amd64",
      sizeBytes: "19",
      sha256: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      downloadUrl: "/v1/releases/rel_v050/assets/gs-linux-amd64"
    },
    {
      name: "checksums.txt",
      sizeBytes: "82",
      sha256: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      downloadUrl: "/v1/releases/rel_v050/assets/checksums.txt"
    }
  ]
};

const NATIVE_V050_BINARY = "native-v0.5.0-bytes";

const R2_RELEASE_OBJECTS: Record<string, string> = {
  "releases/latest.json": '{"tag":"v0.4.2"}',
  // Mirror v0.5.0 in R2 as a trap: healthy native ReleaseService must serve v0.5.0 without reading R2.
  "releases/v0.5.0/checksums.txt":
    "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa  gs-linux-amd64\n",
  "releases/v0.5.0/gs-linux-amd64": "r2-trap-v0.5.0-bytes",
  // Historical releases served via R2 fallback when not present in native ReleaseService.
  "releases/v0.4.2/checksums.txt":
    "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc  gs-linux-amd64\n",
  "releases/v0.4.2/notes.json": JSON.stringify({
    date: "2026-12-01",
    commit: "fedcba987654",
    summary: "Historical R2 release",
    items: ["legacy artifact"]
  }),
  "releases/v0.4.2/gs-linux-amd64": "historical-v0.4.2-bytes",
  "releases/v0.4.1/checksums.txt":
    "dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd  gs-linux-amd64\n",
  "releases/v0.4.1/gs-linux-amd64": "historical-v0.4.1-bytes"
};

function createHealthyReleaseServiceFetch(): typeof fetch {
  return async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url === "https://api.gitslice.io/gitslice.core.v1.ReleaseService/ListReleases") {
      return new Response(JSON.stringify({ releases: [NATIVE_V050_RELEASE] }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }
    if (url === "https://api.gitslice.io/gitslice.core.v1.ReleaseService/GetRelease") {
      const body = JSON.parse(String(init?.body ?? "{}")) as { tagName?: string };
      if (body.tagName === "v0.5.0") {
        return new Response(JSON.stringify(NATIVE_V050_RELEASE), {
          status: 200,
          headers: { "Content-Type": "application/json" }
        });
      }
      return new Response(JSON.stringify({ code: "not_found", message: "release not found" }), {
        status: 404,
        headers: { "Content-Type": "application/json" }
      });
    }
    if (url === "https://api.gitslice.io/v1/releases/rel_v050/assets/gs-linux-amd64") {
      return new Response(init?.method === "HEAD" ? null : NATIVE_V050_BINARY, {
        status: 200,
        headers: {
          "Content-Length": String(NATIVE_V050_BINARY.length),
          ETag: '"etag-v050"',
          "X-Checksum-SHA256": NATIVE_V050_RELEASE.assets[0].sha256
        }
      });
    }
    return new Response("not found", { status: 404 });
  };
}

describe("Web Worker R2 & SSR read-budget E2E", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    mockAppFetch.mockClear();
    delete (globalThis as { __env__?: unknown }).__env__;
    delete (globalThis as { caches?: unknown }).caches;
  });

  it("enforces zone origin in caches.default mock by rejecting .internal and cross-zone keys", async () => {
    const cache = createZoneEnforcingCache("https://gitslice.io");
    await expect(cache.store.match("https://page-cache.internal/")).rejects.toThrow(/outside zone/i);
    await expect(
      cache.store.put(
        new Request("https://releases.internal/releases/latest"),
        new Response("ok", { headers: { "Cache-Control": "public, max-age=120" } })
      )
    ).rejects.toThrow(/outside zone/i);
    await expect(cache.store.match("https://other.example/releases/latest")).rejects.toThrow(/outside zone/i);
    await expect(
      cache.store.put(
        new Request("https://gitslice.io/releases/latest", { method: "HEAD" }),
        new Response(null, { status: 302, headers: { "Cache-Control": "public, max-age=120" } })
      )
    ).rejects.toThrow(/non-GET/i);
    expect(cache.rejectedKeys).toHaveLength(4);
    expect(cache.entries.size).toBe(0);
  });

  describe("Sequence A: Releases R2 read budget", () => {
    it("uses 0 releases/latest.json reads, <= 2 R2 reads for immutable tag/download, and 0 R2 reads for crawlers when native ReleaseService is healthy", async () => {
      const worker = createWorkerHarness({
        r2Objects: R2_RELEASE_OBJECTS,
        fetchHandler: createHealthyReleaseServiceFetch()
      });

      const methodMix = ["GET", "HEAD", "GET", "HEAD", "GET", "GET", "HEAD", "GET", "HEAD", "GET"] as const;

      // 1. 10 requests each to /releases, /releases/latest, /releases/badge.json (mixing GET & HEAD).
      for (const basePath of ["/releases", "/releases/latest"]) {
        for (let i = 0; i < methodMix.length; i += 1) {
          const query = i % 3 === 1 ? `?utm_source=seq_${i}` : "";
          const res = await worker.dispatch(`${basePath}${query}`, { method: methodMix[i] });
          expect(res.status).toBe(302);
          expect(res.headers.get("Location")).toBe("/releases/tag/v0.5.0");
        }
      }

      for (let i = 0; i < methodMix.length; i += 1) {
        const res = await worker.dispatch("/releases/badge.json", { method: methodMix[i] });
        expect(res.status).toBe(200);
        if (methodMix[i] === "HEAD") {
          expect(await res.text()).toBe("");
        } else {
          expect(await res.json()).toMatchObject({ label: "release", message: "v0.5.0" });
        }
      }

      // 2. 10 requests each to /releases/tag/v0.5.0 and /releases/download/v0.5.0/gs-linux-amd64 (mixing GET & HEAD).
      for (let i = 0; i < methodMix.length; i += 1) {
        const res = await worker.dispatch("/releases/tag/v0.5.0", { method: methodMix[i] });
        expect(res.status).toBe(200);
        const body = await res.text();
        if (methodMix[i] === "HEAD") {
          expect(body).toBe("");
        } else {
          expect(body).toContain("gs v0.5.0");
          expect(body).toContain("gs-linux-amd64");
        }
      }

      for (let i = 0; i < methodMix.length; i += 1) {
        const res = await worker.dispatch("/releases/download/v0.5.0/gs-linux-amd64", {
          method: methodMix[i],
          headers: { "user-agent": "Go-http-client/2.0" }
        });
        expect(res.status).toBe(200);
        const body = await res.text();
        if (methodMix[i] === "HEAD") {
          expect(body).toBe("");
        } else {
          expect(body).toBe(NATIVE_V050_BINARY);
        }
      }

      // Assert zero R2 latest.json reads and immutable tag/download R2 reads within budget (<= 2; 0 when native serves v0.5.0).
      expect(worker.r2.getsFor("releases/latest.json")).toBe(0);
      expect(worker.r2.headsFor("releases/latest.json")).toBe(0);
      expect(worker.r2.totalReads()).toBeLessThanOrEqual(2);
      expect(worker.r2.gets).toEqual([]);
      expect(worker.r2.heads).toEqual([]);

      // Assert origin ReleaseService calls only happened once per cold route fill (0 on all 45 warm hits).
      const listCalls = worker.originFetches.filter((f) => f.url.endsWith("/ListReleases"));
      const getCalls = worker.originFetches.filter((f) => f.url.endsWith("/GetRelease"));
      const assetCalls = worker.originFetches.filter((f) => f.url.includes("/v1/releases/rel_v050/assets/"));
      expect(listCalls).toHaveLength(3); // /releases, /releases/latest, /releases/badge.json
      expect(getCalls).toHaveLength(2); // /releases/tag/v0.5.0, /releases/download/v0.5.0/gs-linux-amd64
      expect(assetCalls).toHaveLength(1); // cold fill for /releases/download/v0.5.0/gs-linux-amd64

      // 3. Crawler hits (Googlebot/2.1, GPTBot) on uncached historical /releases/tag/* & /releases/download/*/* -> 0 R2 reads & 0 origin fetches.
      const originCountBeforeCrawlers = worker.originFetches.length;
      const crawlerRequests: Array<{ path: string; method: string; ua: string }> = [
        { path: "/releases/tag/v0.4.2", method: "GET", ua: "Googlebot/2.1" },
        { path: "/releases/tag/v0.4.2", method: "HEAD", ua: "Googlebot/2.1" },
        { path: "/releases/tag/v0.4.1", method: "GET", ua: "GPTBot" },
        { path: "/releases/tag/v0.4.1", method: "HEAD", ua: "GPTBot/1.0" },
        { path: "/releases/download/v0.4.2/gs-linux-amd64", method: "GET", ua: "Googlebot/2.1" },
        { path: "/releases/download/v0.4.2/gs-linux-amd64", method: "HEAD", ua: "GPTBot" },
        { path: "/releases/download/v0.4.1/gs-linux-amd64", method: "GET", ua: "GPTBot/1.0" },
        { path: "/releases/download/v0.4.1/gs-linux-amd64", method: "HEAD", ua: "Googlebot/2.1" }
      ];
      for (const req of crawlerRequests) {
        const res = await worker.dispatch(req.path, {
          method: req.method,
          headers: { "user-agent": req.ua }
        });
        expect(res.status, `${req.ua} ${req.method} ${req.path}`).toBe(403);
      }

      expect(worker.r2.totalReads()).toBe(0);
      expect(worker.originFetches.length).toBe(originCountBeforeCrawlers);
      expect(worker.cache.rejectedKeys).toEqual([]);
      expect(mockAppFetch).not.toHaveBeenCalled();
    });

    it("caches historical R2-backed immutable tag & download responses after a single cold fill with 0 R2 reads on warm hits", async () => {
      const worker = createWorkerHarness({
        r2Objects: R2_RELEASE_OBJECTS,
        fetchHandler: createHealthyReleaseServiceFetch()
      });

      const methodMix = ["GET", "HEAD", "GET", "HEAD", "GET", "GET", "HEAD", "GET", "HEAD", "GET"] as const;

      // 10 repeated requests to historical R2-only download /releases/download/v0.4.2/gs-linux-amd64.
      for (let i = 0; i < methodMix.length; i += 1) {
        const res = await worker.dispatch("/releases/download/v0.4.2/gs-linux-amd64", {
          method: methodMix[i],
          headers: { "user-agent": "Go-http-client/2.0" }
        });
        expect(res.status).toBe(200);
        const body = await res.text();
        expect(body).toBe(methodMix[i] === "HEAD" ? "" : "historical-v0.4.2-bytes");
      }
      const readsAfterDownloadColdAndWarm = worker.r2.totalReads();
      expect(readsAfterDownloadColdAndWarm).toBe(1);
      expect(worker.r2.gets).toEqual(["releases/v0.4.2/gs-linux-amd64"]);

      // 10 repeated requests to historical R2-only tag page /releases/tag/v0.4.2.
      for (let i = 0; i < methodMix.length; i += 1) {
        const res = await worker.dispatch("/releases/tag/v0.4.2", { method: methodMix[i] });
        expect(res.status).toBe(200);
        const body = await res.text();
        if (methodMix[i] === "HEAD") {
          expect(body).toBe("");
        } else {
          expect(body).toContain("gs v0.4.2");
          expect(body).toContain("Historical R2 release");
        }
      }
      const tagReads = worker.r2.totalReads() - readsAfterDownloadColdAndWarm;
      // Tag page cold fill reads checksums.txt + notes.json once; all 9 warm GET/HEAD hits do 0 R2 reads.
      expect(tagReads).toBeLessThanOrEqual(2);
      expect(worker.r2.gets.slice(1)).toEqual([
        "releases/v0.4.2/checksums.txt",
        "releases/v0.4.2/notes.json"
      ]);
      expect(worker.r2.heads).toEqual([]);
      expect(worker.r2.getsFor("releases/latest.json")).toBe(0);

      // Origin GetRelease was attempted once per cold route fill, never on the 18 warm hits.
      const getCalls = worker.originFetches.filter((f) => f.url.endsWith("/GetRelease"));
      expect(getCalls).toHaveLength(2);
      expect(worker.cache.rejectedKeys).toEqual([]);
      expect(mockAppFetch).not.toHaveBeenCalled();
    });
  });

  describe("Sequence B: Web SSR CPU budget", () => {
    it("invokes SSR at most once per path across 10 mixed GET, HEAD, and Accept: */* requests to / and /blogs", async () => {
      const rendersByPath = new Map<string, number>();
      mockAppFetch.mockImplementation(async (request: Request) => {
        const { pathname } = new URL(request.url);
        rendersByPath.set(pathname, (rendersByPath.get(pathname) ?? 0) + 1);
        return new Response(`<!doctype html><html><body>ssr:${pathname}</body></html>`, {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" }
        });
      });

      const worker = createWorkerHarness({ r2Objects: R2_RELEASE_OBJECTS });

      // 10 public requests to "/" (cold GET followed by mixed GET/HEAD/Accept:*/*/tracking params).
      const rootSequence: Array<{ path: string; method: string; headers: Record<string, string> }> = [
        { path: "/", method: "GET", headers: { accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8" } },
        { path: "/", method: "HEAD", headers: { accept: "text/html" } },
        { path: "/", method: "GET", headers: { accept: "*/*", "user-agent": "curl/8.7.1" } },
        { path: "/", method: "HEAD", headers: { accept: "*/*", "user-agent": "UptimeMonitor/1.0" } },
        { path: "/", method: "GET", headers: {} },
        { path: "/?utm_source=hn&fbclid=123", method: "GET", headers: { accept: "text/html" } },
        { path: "/?ref=monitor", method: "HEAD", headers: { accept: "*/*" } },
        { path: "/", method: "GET", headers: { accept: "text/*" } },
        { path: "/", method: "GET", headers: { accept: "text/html", cookie: "gitslice_welcome=1; __client_uat=0" } },
        { path: "/", method: "HEAD", headers: { accept: "*/*", "user-agent": "curl/8.7.1" } }
      ];

      for (let i = 0; i < rootSequence.length; i += 1) {
        const req = rootSequence[i];
        const res = await worker.dispatch(req.path, { method: req.method, headers: req.headers });
        expect(res.status).toBe(200);
        expect(res.headers.get(PAGE_CACHE_HEADER)).toBe(i === 0 ? "miss" : "hit");
        const body = await res.text();
        expect(body).toBe(req.method === "HEAD" ? "" : "<!doctype html><html><body>ssr:/</body></html>");
      }

      // 10 public requests to "/blogs" (cold HEAD with Accept:*/* first to verify HEAD cold-fill normalization).
      const blogsSequence: Array<{ path: string; method: string; headers: Record<string, string> }> = [
        { path: "/blogs", method: "HEAD", headers: { accept: "*/*", "user-agent": "curl/8.7.1" } },
        { path: "/blogs", method: "GET", headers: { accept: "text/html,application/xhtml+xml" } },
        { path: "/blogs", method: "GET", headers: { accept: "*/*", "user-agent": "curl/8.7.1" } },
        { path: "/blogs", method: "HEAD", headers: { accept: "text/html" } },
        { path: "/blogs/", method: "GET", headers: { accept: "text/html" } },
        { path: "/blogs?utm_campaign=launch", method: "GET", headers: { accept: "*/*" } },
        { path: "/blogs", method: "HEAD", headers: { accept: "*/*", "user-agent": "UptimeMonitor/1.0" } },
        { path: "/blogs", method: "GET", headers: {} },
        { path: "/blogs", method: "GET", headers: { accept: "text/html", cookie: "gitslice_welcome=1" } },
        { path: "/blogs", method: "HEAD", headers: { accept: "text/*" } }
      ];

      for (let i = 0; i < blogsSequence.length; i += 1) {
        const req = blogsSequence[i];
        const res = await worker.dispatch(req.path, { method: req.method, headers: req.headers });
        expect(res.status).toBe(200);
        expect(res.headers.get(PAGE_CACHE_HEADER)).toBe(i === 0 ? "miss" : "hit");
        const body = await res.text();
        expect(body).toBe(req.method === "HEAD" ? "" : "<!doctype html><html><body>ssr:/blogs</body></html>");
      }

      // Assert SSR handler was invoked at most once per path (0 duplicate renders on HEAD and Accept:*/* warm hits).
      expect(rendersByPath.get("/")).toBe(1);
      expect(rendersByPath.get("/blogs")).toBe(1);
      expect(mockAppFetch).toHaveBeenCalledTimes(2);
      // Every SSR render must have been normalized to GET (even when /blogs was cold-filled by HEAD).
      expect(mockAppFetch.mock.calls.every(([req]) => req.method === "GET")).toBe(true);

      // Zero zone-key rejections, zero R2 reads, zero stray origin fetches.
      expect(worker.cache.rejectedKeys).toEqual([]);
      expect(worker.cache.putKeys.every((k) => k.startsWith("GET https://gitslice.io/__page-cache/"))).toBe(true);
      expect(worker.r2.totalReads()).toBe(0);
      expect(worker.originFetches).toEqual([]);
    });

    it("namespaces caches.default by CF_VERSION_METADATA.id on url.origin so new deploys never reuse old HTML", async () => {
      let activeAsset = "/assets/index-deploy1.js";
      mockAppFetch.mockImplementation(async (request: Request) => {
        const { pathname } = new URL(request.url);
        return new Response(
          `<!doctype html><html><head><script src="${activeAsset}"></script></head><body>ssr:${pathname}</body></html>`,
          { status: 200, headers: { "content-type": "text/html; charset=utf-8" } }
        );
      });

      const worker = createWorkerHarness({ r2Objects: R2_RELEASE_OBJECTS });
      const env = (globalThis as { __env__?: { RELEASES?: CountingR2Bucket; CF_VERSION_METADATA?: { id: string } } })
        .__env__!;

      env.CF_VERSION_METADATA = { id: "ver-deploy-1" };
      const first = await worker.dispatch("/", { headers: { accept: "text/html" } });
      expect(first.headers.get(PAGE_CACHE_HEADER)).toBe("miss");
      expect(first.headers.get(PAGE_CACHE_BUILD_HEADER)).toBe("ver-deploy-1");
      expect(await first.text()).toContain("/assets/index-deploy1.js");

      const firstWarm = await worker.dispatch("/", { headers: { accept: "text/html" } });
      expect(firstWarm.headers.get(PAGE_CACHE_HEADER)).toBe("hit");
      expect(firstWarm.headers.get(PAGE_CACHE_BUILD_HEADER)).toBe("ver-deploy-1");

      // New deploy activates a fresh Worker Version ID with new asset hash on the same warm edge cache.
      activeAsset = "/assets/index-deploy2.js";
      env.CF_VERSION_METADATA = { id: "ver-deploy-2" };
      const second = await worker.dispatch("/", { headers: { accept: "text/html" } });
      expect(second.headers.get(PAGE_CACHE_HEADER)).toBe("miss");
      expect(second.headers.get(PAGE_CACHE_BUILD_HEADER)).toBe("ver-deploy-2");
      expect(await second.text()).toContain("/assets/index-deploy2.js");

      expect(worker.cache.rejectedKeys).toEqual([]);
      expect(worker.cache.putKeys).toEqual([
        "GET https://gitslice.io/__page-cache/ver-deploy-1/banner-none/",
        "GET https://gitslice.io/__page-cache/ver-deploy-2/banner-none/"
      ]);
    });
  });
});
