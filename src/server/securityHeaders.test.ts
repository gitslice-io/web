import { describe, expect, it } from "vitest";

import { buildHtmlCsp, withSecurityHeaders } from "./securityHeaders";

describe("withSecurityHeaders", () => {
  it("applies CSP and defensive headers to HTTPS HTML responses", () => {
    const req = new Request("https://gitslice.io/slices/acme/app");
    const res = withSecurityHeaders(
      req,
      new Response("<!doctype html><html></html>", {
        status: 200,
        headers: { "Content-Type": "text/html; charset=utf-8" }
      })
    );

    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    expect(res.headers.get("X-Frame-Options")).toBe("DENY");
    expect(res.headers.get("Permissions-Policy")).toBe("camera=(), microphone=(), geolocation=()");
    const csp = res.headers.get("Content-Security-Policy") ?? "";
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).not.toContain(" http:");
  });

  it("permits http/ws connect and script sources on self-hosted HTTP origins", () => {
    const csp = buildHtmlCsp("http://gitslice.local:8080/slices/acme/app");
    expect(csp).toContain("connect-src 'self' https: http: wss: ws:");
    expect(csp).toContain("form-action 'self' https: http:");
    expect(csp).toContain("frame-ancestors 'none'");
  });

  it("applies nosniff and referrer policy to non-HTML responses without adding HTML-only CSP", () => {
    const req = new Request("https://gitslice.io/api/status");
    const res = withSecurityHeaders(
      req,
      new Response('{"overall":"operational"}', {
        status: 200,
        headers: { "Content-Type": "application/json; charset=utf-8" }
      })
    );

    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    expect(res.headers.get("Content-Security-Policy")).toBeNull();
    expect(res.headers.get("X-Frame-Options")).toBeNull();
  });

  it("preserves stricter existing CSP and framing headers without overwriting them", () => {
    const req = new Request("https://gitslice.io/repo-images/acme/app/logo.svg");
    const res = withSecurityHeaders(
      req,
      new Response("<svg></svg>", {
        status: 200,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Content-Security-Policy": "default-src 'none'; sandbox",
          "X-Frame-Options": "SAMEORIGIN"
        }
      })
    );

    expect(res.headers.get("Content-Security-Policy")).toBe("default-src 'none'; sandbox");
    expect(res.headers.get("X-Frame-Options")).toBe("SAMEORIGIN");
  });
});
