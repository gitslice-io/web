import { afterEach, describe, expect, it, vi } from "vitest";

const { mockAppFetch } = vi.hoisted(() => ({
  mockAppFetch: vi.fn(async () => new Response("<html>ssr</html>", { headers: { "content-type": "text/html" } }))
}));

vi.mock("@tanstack/react-start/server-entry", () => ({
  default: { fetch: mockAppFetch },
  createServerEntry: <T,>(entry: T) => entry
}));

import serverEntry, { BUILD_HEADER, resolveBuildId } from "./server";
import { gitProxyTarget } from "./server/gitProxy";

describe("gitProxyTarget", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("maps git smart-HTTP requests to the API origin", () => {
    vi.stubEnv("VITE_API_BASE_URL", "https://api.gitslice.io/");
    const request = new Request(
      "https://gitslice.io/git/slices/home.git/info/refs?service=git-upload-pack"
    );

    expect(gitProxyTarget(request)).toBe(
      "https://api.gitslice.io/git/slices/home.git/info/refs?service=git-upload-pack"
    );
  });

  it("does not proxy non-git paths", () => {
    vi.stubEnv("VITE_API_BASE_URL", "https://api.gitslice.io");

    expect(
      gitProxyTarget(new Request("https://gitslice.io/slices/home"))
    ).toBeNull();
  });

  it("does not proxy when the API base URL is empty", () => {
    vi.stubEnv("VITE_API_BASE_URL", "");

    expect(
      gitProxyTarget(new Request("https://gitslice.io/git/slices/home.git"))
    ).toBeNull();
  });
});

describe("server fetch dispatch ordering", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    mockAppFetch.mockClear();
    delete (globalThis as { __env__?: unknown }).__env__;
  });

  it("short-circuits web crawlers before R2 release reads and sliceGoImport RPCs, while keeping /releases and /releases/latest indexable", async () => {
    vi.stubEnv("INTERNAL_API_BASE_URL", "https://api.gitslice.io");
    const r2Gets: string[] = [];
    (globalThis as { __env__?: unknown }).__env__ = {
      RELEASES: {
        get: async (key: string) => {
          r2Gets.push(key);
          if (key === "releases/latest.json") {
            return { body: new Response('{"tag":"v0.4.2"}').body, size: 16, text: async () => '{"tag":"v0.4.2"}' };
          }
          if (key === "releases/v0.4.2/gs_linux_amd64.tar.gz") {
            return { body: new Response("bin").body, size: 3, text: async () => "bin" };
          }
          return null;
        }
      }
    };
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ releases: [] }), { status: 200, headers: { "Content-Type": "application/json" } })
    );

    // 1. Web crawler on historical release tag & asset -> 403 before R2 or ReleaseService fetch.
    const blockedTag = await serverEntry.fetch(
      new Request("https://gitslice.io/releases/tag/v0.4.2", { headers: { "user-agent": "Googlebot/2.1" } })
    );
    expect(blockedTag.status).toBe(403);
    const blockedAsset = await serverEntry.fetch(
      new Request("https://gitslice.io/releases/download/v0.4.2/gs_linux_amd64.tar.gz", {
        headers: { "user-agent": "GPTBot/1.0" }
      })
    );
    expect(blockedAsset.status).toBe(403);

    // 2. Web crawler on deep slice path with ?go-get=1 -> 403 before sliceGoImportResponse RPC.
    const blockedGoGet = await serverEntry.fetch(
      new Request("https://gitslice.io/slices/sandbox/linux/drivers/gpu?go-get=1", {
        headers: { "user-agent": "Googlebot/2.1" }
      })
    );
    expect(blockedGoGet.status).toBe(403);
    expect(r2Gets).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();

    // 3. Web crawler on /releases and /releases/latest stays indexable (reaches releaseResponse).
    const latestRes = await serverEntry.fetch(
      new Request("https://gitslice.io/releases/latest", { headers: { "user-agent": "Googlebot/2.1" } })
    );
    expect(latestRes.status).toBe(302);
    expect(latestRes.headers.get("Location")).toBe("/releases/tag/v0.4.2");

    // 4. Go-http-client (gs upgrade) can still download release assets and resolve go-get vanity imports.
    const cliDownload = await serverEntry.fetch(
      new Request("https://gitslice.io/releases/download/v0.4.2/gs_linux_amd64.tar.gz", {
        headers: { "user-agent": "Go-http-client/2.0" }
      })
    );
    expect(cliDownload.status).toBe(200);
    expect(await cliDownload.text()).toBe("bin");

    const goImport = await serverEntry.fetch(
      new Request("https://gitslice.io/gitslice/core?go-get=1", {
        headers: { "user-agent": "Go-http-client/2.0" }
      })
    );
    expect(goImport.status).toBe(200);
    expect(await goImport.text()).toContain("go-import");
    expect(mockAppFetch).not.toHaveBeenCalled();
  });

  it("prefers CF_VERSION_METADATA.id for build ID, falls back to baked build ID then dev, and exposes it on /healthz", async () => {
    expect(resolveBuildId({ CF_VERSION_METADATA: { id: "ver-uuid-123" } }, "baked-abc")).toBe("ver-uuid-123");
    expect(resolveBuildId({ CF_VERSION_METADATA: { id: "  " } }, "baked-abc")).toBe("baked-abc");
    expect(resolveBuildId(undefined, "baked-abc")).toBe("baked-abc");
    expect(resolveBuildId(undefined, undefined)).toBe("dev");

    (globalThis as { __env__?: unknown }).__env__ = {
      CF_VERSION_METADATA: { id: "cf-ver-42" }
    };
    const res = await serverEntry.fetch(new Request("https://gitslice.io/healthz"));
    expect(res.status).toBe(200);
    expect(res.headers.get(BUILD_HEADER)).toBe("cf-ver-42");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });
});
