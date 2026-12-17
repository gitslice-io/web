import { afterEach, describe, expect, it, vi } from "vitest";

import { handleOidcProxyRequest } from "./oidcProxy";

describe("handleOidcProxyRequest", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("ignores non-OIDC paths", async () => {
    const res = await handleOidcProxyRequest(
      new Request("https://gitslice.corp/slices"),
      "http://gitslice-server:8080"
    );
    expect(res).toBeNull();
  });

  it("proxies /auth/oidc/* to internal backend with forwarded headers and preserves Set-Cookie", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(null, {
        status: 302,
        headers: {
          Location: "https://idp.corp/authorize?state=1",
          "Set-Cookie": "gs_oidc_state=abc; Path=/; HttpOnly; SameSite=Lax"
        }
      })
    );

    const res = await handleOidcProxyRequest(
      new Request("https://gitslice.corp/auth/oidc/login?return_to=%2Fslices", {
        headers: { cookie: "other=1" }
      }),
      "http://gitslice-server:8080/"
    );

    expect(res).not.toBeNull();
    expect(res!.status).toBe(302);
    expect(res!.headers.get("location")).toBe("https://idp.corp/authorize?state=1");
    expect(res!.headers.get("set-cookie")).toContain("gs_oidc_state=abc");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [target, init] = fetchSpy.mock.calls[0];
    expect(target).toBe("http://gitslice-server:8080/auth/oidc/login?return_to=%2Fslices");
    const forwarded = init?.headers as Headers;
    expect(forwarded.get("x-forwarded-host")).toBe("gitslice.corp");
    expect(forwarded.get("x-forwarded-proto")).toBe("https");
    expect(forwarded.get("cookie")).toBe("other=1");
  });

  it("ignores client-supplied X-Forwarded-Host and X-Forwarded-Proto headers", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(null, { status: 302 })
    );

    await handleOidcProxyRequest(
      new Request("https://gitslice.corp/auth/oidc/login", {
        headers: {
          "x-forwarded-host": "evil.example",
          "x-forwarded-proto": "http"
        }
      }),
      "http://gitslice-server:8080"
    );

    const [, init] = fetchSpy.mock.calls[0];
    const forwarded = init?.headers as Headers;
    expect(forwarded.get("x-forwarded-host")).toBe("gitslice.corp");
    expect(forwarded.get("x-forwarded-proto")).toBe("https");
  });

  it("rejects percent-encoded path traversal segments without proxying upstream", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    for (const url of [
      "https://gitslice.corp/auth/oidc/login%2f..%2f..%2f..%2fmetrics",
      "https://gitslice.corp/auth/oidc/x%2F..%2F..%2F..%2Fgitslice.core.v1.AuthService%2FGetAuthStatus",
      "https://gitslice.corp/auth/oidc/login%5c..%5cmetrics"
    ]) {
      const res = await handleOidcProxyRequest(new Request(url), "http://gitslice-server:8080");
      expect(res?.status, url).toBe(400);
      expect(res?.headers.get("cache-control")).toBe("no-store");
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
