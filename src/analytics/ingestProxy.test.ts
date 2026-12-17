import { afterEach, describe, expect, it, vi } from "vitest";

import { handleIngestProxy } from "./ingestProxy";

function mockFetch() {
  const fetchMock = vi
    .fn<typeof fetch>()
    .mockResolvedValue(new Response("ok", { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("handleIngestProxy", () => {
  it("ignores non-ingest paths", async () => {
    const fetchMock = mockFetch();
    const result = await handleIngestProxy(
      new Request("https://gitslice.io/slices/acme/app"),
    );
    expect(result).toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("proxies events to the ingestion host and strips the prefix + cookies", async () => {
    const fetchMock = mockFetch();
    const response = await handleIngestProxy(
      new Request("https://gitslice.io/ingest/i/v0/e/?ip=1", {
        method: "POST",
        headers: { cookie: "__session=secret", "content-type": "text/plain" },
        body: "batch",
      }),
    );

    expect(response?.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const proxied = fetchMock.mock.calls[0][0] as Request;
    expect(proxied.url).toBe("https://us.i.posthog.com/i/v0/e/?ip=1");
    expect(proxied.method).toBe("POST");
    expect(proxied.headers.get("cookie")).toBeNull();
  });

  it("proxies static assets to the assets host and caches them", async () => {
    const fetchMock = mockFetch();
    const response = await handleIngestProxy(
      new Request("https://gitslice.io/ingest/static/array.js"),
    );

    const proxied = fetchMock.mock.calls[0][0] as Request;
    expect(proxied.url).toBe("https://us-assets.i.posthog.com/static/array.js");
    expect(response?.headers.get("Cache-Control")).toBe(
      "public, max-age=86400",
    );
    expect(response?.headers.get("X-Content-Type-Options")).toBe("nosniff");
  });

  it("never forwards Authorization or custom auth headers and strips upstream Set-Cookie", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response("ok", {
        status: 200,
        headers: { "Set-Cookie": "ph_evil=1; Path=/" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const response = await handleIngestProxy(
      new Request("https://gitslice.io/ingest/e/", {
        method: "POST",
        headers: {
          authorization: "Bearer gsk_secret_token",
          "proxy-authorization": "Basic abc",
          "x-gitslice-agent-auth": "1",
          cookie: "__session=secret",
          "content-type": "application/json",
        },
        body: "{}",
      }),
    );

    const proxied = fetchMock.mock.calls[0][0] as Request;
    expect(proxied.headers.get("authorization")).toBeNull();
    expect(proxied.headers.get("proxy-authorization")).toBeNull();
    expect(proxied.headers.get("x-gitslice-agent-auth")).toBeNull();
    expect(proxied.headers.get("cookie")).toBeNull();
    expect(proxied.headers.get("content-type")).toBe("application/json");
    expect(response?.headers.get("set-cookie")).toBeNull();
    expect(response?.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("rejects traversal and encoded separator segments without calling upstream", async () => {
    const fetchMock = mockFetch();
    for (const badPath of [
      "/ingest/static/%2e%2e%2fdecide",
      "/ingest/static/..%2fdecide",
      "/ingest/static/%252e%252e/decide",
      "/ingest/%252e%252e/admin",
      "/ingest/static/foo%5cbar.js",
      "/ingest/static/foo%00bar.js",
    ]) {
      const response = await handleIngestProxy(
        new Request(`https://gitslice.io${badPath}`),
      );
      expect(response?.status).toBe(400);
      expect(response?.headers.get("Cache-Control")).toBe("no-store");
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not force public caching on static error responses", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response("not found", { status: 404 }));
    vi.stubGlobal("fetch", fetchMock);

    const response = await handleIngestProxy(
      new Request("https://gitslice.io/ingest/static/missing.js"),
    );

    expect(response?.status).toBe(404);
    expect(response?.headers.get("Cache-Control")).toBeNull();
  });
});
