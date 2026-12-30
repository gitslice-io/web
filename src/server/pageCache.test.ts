import { describe, expect, it, vi } from "vitest";

import {
  PAGE_CACHE_BUILD_HEADER,
  PAGE_CACHE_HEADER,
  PAGE_FRESH_MS,
  PAGE_STALE_MS,
  pageCacheKey,
  servePage,
  storablePage,
  type PageCacheStore
} from "./pageCache";

const html = { accept: "text/html,application/xhtml+xml" };

function get(path: string, headers: Record<string, string> = html, method = "GET") {
  return new Request(`https://gitslice.io${path}`, { headers, method });
}

describe("pageCacheKey", () => {
  it("covers anonymous static and public pages, and excludes private/auth/asset routes", () => {
    for (const path of [
      "/",
      "/doc",
      "/doc/concepts",
      "/blogs",
      "/blogs/disjoint-slices",
      "/pricing",
      "/security",
      "/changelog",
      "/about",
      "/privacy",
      "/terms",
      "/status",
      "/search",
      "/slices/a/b",
      "/slices/a/b?path=%2Fx",
      "/slices/a/b/issues",
      "/slices/a/b/issues/42",
      "/slices/a/b/releases",
      "/read/a/b",
      "/read/a/b/docs/PRIVACY.md",
      "/cs/1234",
      "/changesets?slice=a:b",
      "/accounts/a"
    ]) {
      expect(pageCacheKey(get(path), "b1"), path).toBeDefined();
    }
    for (const path of ["/login", "/signup", "/cli-login", "/slices/new", "/slices/a/b/settings", "/accounts/a/secrets", "/git/a/b.git", "/assets/x.js"]) {
      expect(pageCacheKey(get(path), "b1"), path).toBeUndefined();
    }
  });

  it("never covers a request that may be signed in", () => {
    expect(pageCacheKey(get("/slices/a/b", { ...html, cookie: "__session=abc" }), "b1")).toBeUndefined();
    expect(pageCacheKey(get("/slices/a/b", { ...html, cookie: "__client_uat=1790000000" }), "b1")).toBeUndefined();
    expect(pageCacheKey(get("/slices/a/b", { ...html, authorization: "Bearer x" }), "b1")).toBeUndefined();
    expect(pageCacheKey(get("/", { ...html, cookie: "__session=abc" }), "b1")).toBeUndefined();
  });

  it("covers HEAD and wildcard/missing Accept headers while excluding explicit non-HTML and Clerk addresses", () => {
    const base = pageCacheKey(get("/slices/a/b"), "b1");
    expect(pageCacheKey(get("/slices/a/b", html, "HEAD"), "b1")).toBe(base);
    expect(pageCacheKey(get("/slices/a/b", { accept: "*/*" }), "b1")).toBe(base);
    expect(pageCacheKey(get("/slices/a/b", { accept: "*/*" }, "HEAD"), "b1")).toBe(base);
    expect(pageCacheKey(get("/slices/a/b", {}), "b1")).toBe(base);
    expect(pageCacheKey(get("/slices/a/b", { accept: "text/*" }), "b1")).toBe(base);

    expect(pageCacheKey(get("/slices/a/b", html, "POST"), "b1")).toBeUndefined();
    expect(pageCacheKey(get("/slices/a/b", { accept: "application/json" }), "b1")).toBeUndefined();
    expect(pageCacheKey(get("/slices/a/b", { accept: "text/plain" }), "b1")).toBeUndefined();
    expect(pageCacheKey(get("/slices/a/b", { accept: "application/grpc" }), "b1")).toBeUndefined();
    expect(pageCacheKey(get("/slices/a/b", { accept: "application/json, text/plain, */*" }), "b1")).toBeUndefined();
    expect(pageCacheKey(get("/slices/a/b", { accept: "text/html;q=0, */*" }), "b1")).toBeUndefined();
    expect(pageCacheKey(get("/slices/a/b?__clerk_handshake=x"), "b1")).toBeUndefined();
  });

  it("differs by build, allowlisted query params, and visitor banner where shown; strips tracking params", () => {
    const base = pageCacheKey(get("/slices/a/b?path=%2Fx&at=abc"), "b1");
    expect(pageCacheKey(get("/slices/a/b?at=abc&path=%2Fx"), "b1")).toBe(base);
    expect(pageCacheKey(get("/slices/a/b?path=%2Fx&at=abc&utm_source=hn&fbclid=123"), "b1")).toBe(base);
    expect(pageCacheKey(get("/slices/a/b?path=%2Fx&at=abc"), "b2")).not.toBe(base);
    expect(pageCacheKey(get("/slices/a/b?path=%2Fy&at=abc"), "b1")).not.toBe(base);
    expect(pageCacheKey(get("/slices/a/b?path=%2Fx&at=abc", { ...html, cookie: "gitslice_welcome=1" }), "b1")).not.toBe(base);
    // A signed-out browser's own cookies do not split the cache.
    expect(pageCacheKey(get("/slices/a/b?path=%2Fx&at=abc", { ...html, cookie: "__client_uat=0; ph_x=1" }), "b1")).toBe(base);
    // Routes without VisitorBanner share one key regardless of welcome cookie.
    expect(pageCacheKey(get("/", { ...html, cookie: "gitslice_welcome=1" }), "b1")).toBe(
      pageCacheKey(get("/?utm_campaign=launch"), "b1")
    );
    expect(pageCacheKey(get("/doc/concepts", { ...html, cookie: "gitslice_welcome=1" }), "b1")).toBe(
      pageCacheKey(get("/doc/concepts?ref=twitter"), "b1")
    );
    expect(pageCacheKey(get("/read/a/b", { ...html, cookie: "gitslice_welcome=1" }), "b1")).toBe(
      pageCacheKey(get("/read/a/b"), "b1")
    );
    // Keys must stay strictly on the request's zone origin (never *.internal).
    const parsed = new URL(base!);
    expect(parsed.origin).toBe("https://gitslice.io");
    expect(parsed.hostname.endsWith(".internal")).toBe(false);
    expect(parsed.pathname).toMatch(/^\/__page-cache\/b1\//);
  });
});

describe("storablePage", () => {
  it("keeps only a complete HTML page that sets no cookie", () => {
    const page = (status: number, headers: Record<string, string>) => new Response("x", { headers, status });
    expect(storablePage(page(200, { "content-type": "text/html; charset=utf-8" }))).toBe(true);
    expect(storablePage(page(404, { "content-type": "text/html" }))).toBe(false);
    expect(storablePage(page(200, { "content-type": "application/json" }))).toBe(false);
    expect(storablePage(page(200, { "content-type": "text/html", "set-cookie": "a=b" }))).toBe(false);
  });
});

function memoryCache() {
  const entries = new Map<string, { body: string; headers: [string, string][] }>();
  const cache: PageCacheStore = {
    async match(key) {
      const entry = entries.get(key);
      return entry ? new Response(entry.body, { headers: entry.headers }) : undefined;
    },
    async put(key, response) {
      entries.set(key, { body: await response.text(), headers: [...response.headers.entries()] });
    }
  };
  return { cache, entries };
}

function setup() {
  const { cache, entries } = memoryCache();
  let clock = 1_000_000;
  let renders = 0;
  const background: Promise<unknown>[] = [];
  const options = {
    buildId: "b1",
    cache,
    now: () => clock,
    render: vi.fn(async (_request: Request) => {
      renders += 1;
      return new Response(`render ${renders}`, { headers: { "content-type": "text/html" } });
    }),
    waitUntil: (work: Promise<unknown>) => {
      background.push(work);
    }
  };
  return {
    advance: (ms: number) => {
      clock += ms;
    },
    entries,
    options,
    settle: () => Promise.all(background.splice(0)),
    async serve(request = get("/slices/a/b")) {
      const response = await servePage(request, options);
      return { body: await response.text(), response, state: response.headers.get(PAGE_CACHE_HEADER) };
    }
  };
}

describe("servePage", () => {
  it("renders once, then serves the copy while it is fresh", async () => {
    const t = setup();
    expect(await t.serve()).toMatchObject({ body: "render 1", state: "miss" });
    await t.settle();
    t.advance(PAGE_FRESH_MS - 1);
    const second = await t.serve();
    expect(second).toMatchObject({ body: "render 1", state: "hit" });
    expect(second.response.headers.get("cache-control")).toBe("private, no-cache");
    expect(second.response.headers.get("x-gitslice-page-stored-at")).toBeNull();
    expect(t.options.render).toHaveBeenCalledTimes(1);
  });

  it("serves a stale copy at once and replaces it in the background", async () => {
    const t = setup();
    await t.serve();
    await t.settle();
    t.advance(PAGE_FRESH_MS + 1);
    expect(await t.serve()).toMatchObject({ body: "render 1", state: "stale" });
    await t.settle();
    expect(await t.serve()).toMatchObject({ body: "render 2", state: "hit" });
  });

  it("renders again once the copy is too old to show", async () => {
    const t = setup();
    await t.serve();
    await t.settle();
    t.advance(PAGE_STALE_MS + 1);
    expect(await t.serve()).toMatchObject({ body: "render 2", state: "miss" });
  });

  it("renders for itself any request that may be signed in, and stores nothing", async () => {
    const t = setup();
    await t.serve();
    await t.settle();
    const signedIn = await t.serve(get("/slices/a/b", { ...html, cookie: "__session=abc" }));
    expect(signedIn).toMatchObject({ body: "render 2", state: null });
    expect(t.entries.size).toBe(1);
  });

  it("does not keep a page that is not a plain 200, or that sets a cookie", async () => {
    const t = setup();
    t.options.render.mockImplementation(async () => new Response("gone", { headers: { "content-type": "text/html" }, status: 404 }));
    expect((await t.serve()).response.status).toBe(404);
    t.options.render.mockImplementation(
      async () => new Response("x", { headers: { "content-type": "text/html", "set-cookie": "a=b" } })
    );
    await t.serve();
    await t.settle();
    expect(t.entries.size).toBe(0);
  });

  it("falls back to rendering when the cache fails or is missing", async () => {
    const t = setup();
    t.options.cache.match = async () => {
      throw new Error("cache down");
    };
    expect(await t.serve()).toMatchObject({ body: "render 1", state: null });
    const response = await servePage(get("/slices/a/b"), { ...t.options, cache: undefined });
    expect(await response.text()).toBe("render 2");
  });

  it("uses a 5-minute dynamic fresh window", () => {
    expect(PAGE_FRESH_MS).toBe(5 * 60_000);
  });

  it("normalizes HEAD requests to the GET cache entry on hit, miss, and stale", async () => {
    const t = setup();
    // Cold HEAD renders via GET, stores full HTML, and returns empty body to HEAD caller.
    const coldHead = await t.serve(get("/slices/a/b", { accept: "*/*" }, "HEAD"));
    await t.settle();
    expect(coldHead).toMatchObject({ body: "", state: "miss" });
    expect(coldHead.response.status).toBe(200);
    expect(coldHead.response.headers.get("content-type")).toBe("text/html");
    expect(t.options.render).toHaveBeenCalledTimes(1);
    expect(t.options.render.mock.calls[0]?.[0].method).toBe("GET");

    // Subsequent GET and HEAD both hit the warm cache with zero extra renders.
    expect(await t.serve(get("/slices/a/b", { accept: "*/*" }))).toMatchObject({ body: "render 1", state: "hit" });
    expect(await t.serve(get("/slices/a/b", {}, "HEAD"))).toMatchObject({ body: "", state: "hit" });
    expect(t.options.render).toHaveBeenCalledTimes(1);

    // Stale HEAD returns empty body immediately and triggers background GET revalidation.
    t.advance(PAGE_FRESH_MS + 1);
    expect(await t.serve(get("/slices/a/b", { accept: "*/*" }, "HEAD"))).toMatchObject({ body: "", state: "stale" });
    await t.settle();
    expect(t.options.render).toHaveBeenCalledTimes(2);
    expect(t.options.render.mock.calls[1]?.[0].method).toBe("GET");
    expect(await t.serve(get("/slices/a/b"))).toMatchObject({ body: "render 2", state: "hit" });
  });

  it("without a way to work in the background, uses a copy only while fresh", async () => {
    const t = setup();
    const options = { ...t.options, waitUntil: undefined };
    await servePage(get("/slices/a/b"), options);
    t.advance(PAGE_FRESH_MS + 1);
    const response = await servePage(get("/slices/a/b"), options);
    expect(response.headers.get(PAGE_CACHE_HEADER)).toBe("miss");
  });

  it("isolates cached HTML across different build IDs so deploys never serve stale asset hashes", async () => {
    const { cache, entries } = memoryCache();
    const background: Promise<unknown>[] = [];
    const waitUntil = (work: Promise<unknown>) => {
      background.push(work);
    };
    const settle = () => Promise.all(background.splice(0));
    const renderV1 = vi.fn(
      async () =>
        new Response('<html><script src="/assets/index-oldhash.js"></script></html>', {
          headers: { "content-type": "text/html; charset=utf-8" }
        })
    );
    const renderV2 = vi.fn(
      async () =>
        new Response('<html><script src="/assets/index-newhash.js"></script></html>', {
          headers: { "content-type": "text/html; charset=utf-8" }
        })
    );

    // Deploy 1 warms the cache and hits on repeat requests with identical buildId.
    const v1Miss = await servePage(get("/"), { buildId: "build-v1", cache, now: () => 1_000, render: renderV1, waitUntil });
    await settle();
    expect(v1Miss.headers.get(PAGE_CACHE_HEADER)).toBe("miss");
    expect(v1Miss.headers.get(PAGE_CACHE_BUILD_HEADER)).toBe("build-v1");
    expect(await v1Miss.text()).toContain("/assets/index-oldhash.js");

    const v1Hit = await servePage(get("/"), { buildId: "build-v1", cache, now: () => 2_000, render: renderV1, waitUntil });
    expect(v1Hit.headers.get(PAGE_CACHE_HEADER)).toBe("hit");
    expect(v1Hit.headers.get(PAGE_CACHE_BUILD_HEADER)).toBe("build-v1");
    expect(await v1Hit.text()).toContain("/assets/index-oldhash.js");
    expect(renderV1).toHaveBeenCalledTimes(1);

    // Deploy 2 shares the same warm caches.default store but uses a new buildId -> must miss and render new assets.
    const v2Miss = await servePage(get("/"), { buildId: "build-v2", cache, now: () => 3_000, render: renderV2, waitUntil });
    await settle();
    expect(v2Miss.headers.get(PAGE_CACHE_HEADER)).toBe("miss");
    expect(v2Miss.headers.get(PAGE_CACHE_BUILD_HEADER)).toBe("build-v2");
    expect(await v2Miss.text()).toContain("/assets/index-newhash.js");
    expect(renderV2).toHaveBeenCalledTimes(1);

    // Subsequent deploy 2 requests hit deploy 2's cached entry without re-rendering.
    const v2Hit = await servePage(get("/"), { buildId: "build-v2", cache, now: () => 4_000, render: renderV2, waitUntil });
    expect(v2Hit.headers.get(PAGE_CACHE_HEADER)).toBe("hit");
    expect(v2Hit.headers.get(PAGE_CACHE_BUILD_HEADER)).toBe("build-v2");
    expect(await v2Hit.text()).toContain("/assets/index-newhash.js");
    expect(renderV2).toHaveBeenCalledTimes(1);

    // Both entries live under https://gitslice.io/__page-cache/<buildId>/...
    expect([...entries.keys()].sort()).toEqual([
      "https://gitslice.io/__page-cache/build-v1/banner-none/",
      "https://gitslice.io/__page-cache/build-v2/banner-none/"
    ]);
  });
});
