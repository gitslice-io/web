import { afterEach, describe, expect, it, vi } from "vitest";

import { socialImageResponse } from "./socialImage";

function memoryCache() {
  const store = new Map<string, Response>();
  return {
    store,
    match: vi.fn(async (request: Request) => store.get(request.url)?.clone()),
    put: vi.fn(async (request: Request, response: Response) => {
      store.set(request.url, response);
    })
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("socialImageResponse", () => {
  it("leaves other paths to the app", async () => {
    expect(await socialImageResponse(new Request("https://gitslice.io/slices/a/b"), "https://api.gitslice.io")).toBeNull();
  });

  it("proxies a card from the API once, then serves it from the edge cache", async () => {
    const fetchMock = vi.fn(
      async () => new Response("png-bytes", { headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=86400" } })
    );
    vi.stubGlobal("fetch", fetchMock);
    const cache = memoryCache();
    const url = "https://gitslice.io/og/slices/sunny/neo.png?v=abc";

    const first = await socialImageResponse(new Request(url), "https://api.gitslice.io/", cache);
    expect(await first?.text()).toBe("png-bytes");
    expect(first?.headers.get("Content-Type")).toBe("image/png");
    expect(fetchMock).toHaveBeenCalledWith("https://api.gitslice.io/og/slices/sunny/neo.png?v=abc", { redirect: "follow" });

    const second = await socialImageResponse(new Request(url), "https://api.gitslice.io", cache);
    expect(await second?.text()).toBe("png-bytes");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const head = await socialImageResponse(new Request(url, { method: "HEAD" }), "https://api.gitslice.io", cache);
    expect(head?.status).toBe(200);
    expect(await head?.text()).toBe("");
  });

  it("proxies account pictures the same way", async () => {
    const fetchMock = vi.fn(async () => new Response("avatar-png", { headers: { "Content-Type": "image/png" } }));
    vi.stubGlobal("fetch", fetchMock);
    const cache = memoryCache();
    const url = "https://gitslice.io/avatars/sunny.png?v=none";

    expect(await (await socialImageResponse(new Request(url), "https://api.gitslice.io", cache))?.text()).toBe("avatar-png");
    expect(fetchMock).toHaveBeenCalledWith("https://api.gitslice.io/avatars/sunny.png?v=none", { redirect: "follow" });
    await socialImageResponse(new Request(url), "https://api.gitslice.io", cache);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("proxies public repository images, caches them at the edge, and ignores query strings", async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response("<svg/>", {
          headers: {
            "Content-Type": "image/svg+xml",
            "Cache-Control": "public, max-age=86400, immutable",
            "Content-Security-Policy": "default-src 'none'; sandbox"
          }
        })
    );
    vi.stubGlobal("fetch", fetchMock);
    const cache = memoryCache();
    const base = "https://gitslice.io/repo-images/gitslice/gitslice/sha256:abc/gitslice/hero.svg";

    const first = await socialImageResponse(new Request(`${base}?ignored=1`), "https://api.gitslice.io", cache);
    expect(await first?.text()).toBe("<svg/>");
    expect(first?.headers.get("Content-Type")).toBe("image/svg+xml");
    expect(first?.headers.get("Content-Security-Policy")).toBe("default-src 'none'; sandbox");
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.gitslice.io/repo-images/gitslice/gitslice/sha256:abc/gitslice/hero.svg",
      { redirect: "follow" }
    );

    const second = await socialImageResponse(new Request(`${base}?other=2`), "https://api.gitslice.io", cache);
    expect(await second?.text()).toBe("<svg/>");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not cache a failure, and refuses other methods", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("not found", { status: 404 })));
    const cache = memoryCache();
    const missing = await socialImageResponse(new Request("https://gitslice.io/og/nope"), "https://api.gitslice.io", cache);
    expect(missing?.status).toBe(404);
    expect(cache.put).not.toHaveBeenCalled();

    const post = await socialImageResponse(
      new Request("https://gitslice.io/og/default.png", { method: "POST" }),
      "https://api.gitslice.io",
      cache
    );
    expect(post?.status).toBe(405);
  });

  it("rejects percent-encoded path traversal segments before fetching upstream", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const cache = memoryCache();

    for (const url of [
      "https://gitslice.io/og/a%2f..%2f..%2fmetrics",
      "https://gitslice.io/avatars/x%2F..%2F..%2Freadyz",
      "https://gitslice.io/repo-images/gitslice/gitslice/a%2f..%2f..%2f..%2f..%2fhealthz",
      "https://gitslice.io/og/a%2fb",
      "https://gitslice.io/og/a%5cb"
    ]) {
      const res = await socialImageResponse(new Request(url), "https://api.gitslice.io", cache);
      expect(res?.status, url).toBe(400);
      expect(res?.headers.get("Cache-Control")).toBe("no-store");
    }
    expect(fetchMock).not.toHaveBeenCalled();
    expect(cache.put).not.toHaveBeenCalled();
  });
});
