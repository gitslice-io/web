import { describe, expect, it } from "vitest";

import { buildHtmlCsp, withSecurityHeaders } from "./securityHeaders";

// "clerk.gitslice.io$" encoded as a Clerk publishable key.
const PROD_CLERK_KEY = `pk_live_${btoa("clerk.gitslice.io$")}`;

function directiveTokens(csp: string, directive: string): string[] {
  const part = csp
    .split(";")
    .map((entry) => entry.trim())
    .find((entry) => entry.startsWith(`${directive} `));
  if (!part) {
    return [];
  }
  return part.slice(directive.length + 1).trim().split(/\s+/);
}

describe("withSecurityHeaders", () => {
  it("applies tightened CSP without bare https: wildcards in script-src or form-action", () => {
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

    const scriptSrc = directiveTokens(csp, "script-src");
    const formAction = directiveTokens(csp, "form-action");
    expect(scriptSrc).toContain("'self'");
    expect(scriptSrc).toContain("'wasm-unsafe-eval'");
    expect(scriptSrc).not.toContain("https:");
    expect(scriptSrc).not.toContain("http:");
    expect(formAction).toContain("'self'");
    expect(formAction).not.toContain("https:");
    expect(formAction).not.toContain("http:");
  });

  it("allowlists concrete Clerk, Turnstile, and API origins without bare scheme wildcards", () => {
    const csp = buildHtmlCsp("https://gitslice.io/login", {
      authProvider: "clerk",
      clerkPublishableKey: PROD_CLERK_KEY,
      apiBaseUrl: "https://api.gitslice.io",
      posthogKey: "phc_test_key",
      posthogHost: "https://gitslice.io/ingest"
    });

    const scriptSrc = directiveTokens(csp, "script-src");
    const formAction = directiveTokens(csp, "form-action");

    expect(scriptSrc).toEqual([
      "'self'",
      "'unsafe-inline'",
      "'wasm-unsafe-eval'",
      "https://clerk.gitslice.io",
      "https://challenges.cloudflare.com",
      "https://static.cloudflareinsights.com/beacon.min.js/"
    ]);
    expect(formAction).toEqual([
      "'self'",
      "https://api.gitslice.io",
      "https://clerk.gitslice.io"
    ]);
    expect(scriptSrc).not.toContain("https:");
    expect(formAction).not.toContain("https:");
  });

  it.each(["https://gitslice.corp", "http://gitslice.io", "https://preview.gitslice.io"])(
    "keeps the production analytics exception off %s",
    (origin) => {
      const csp = buildHtmlCsp(origin, { authProvider: "clerk", clerkPublishableKey: PROD_CLERK_KEY });
      expect(csp).not.toContain("cloudflareinsights.com");
    }
  );

  it("allowlists concrete PostHog script origins only when PostHog is not same-origin proxied", () => {
    const directCsp = buildHtmlCsp("https://gitslice.io/", {
      authProvider: "oidc",
      apiBaseUrl: "https://api.gitslice.io",
      posthogKey: "phc_test_key",
      posthogHost: "https://us.i.posthog.com"
    });
    const scriptSrc = directiveTokens(directCsp, "script-src");
    expect(scriptSrc).toEqual([
      "'self'",
      "'unsafe-inline'",
      "'wasm-unsafe-eval'",
      "https://us.i.posthog.com",
      "https://us-assets.i.posthog.com"
    ]);

    const oidcNoAnalytics = buildHtmlCsp("https://gitslice.corp/login", {
      authProvider: "oidc",
      clerkPublishableKey: PROD_CLERK_KEY,
      apiBaseUrl: "https://gitslice.corp",
      posthogKey: ""
    });
    expect(directiveTokens(oidcNoAnalytics, "script-src")).toEqual([
      "'self'",
      "'unsafe-inline'",
      "'wasm-unsafe-eval'"
    ]);
    expect(directiveTokens(oidcNoAnalytics, "form-action")).toEqual(["'self'"]);
  });

  it("permits http/ws connect and explicit HTTP API form-action on self-hosted HTTP origins without bare scheme wildcards", () => {
    const csp = buildHtmlCsp("http://gitslice.local:8080/slices/acme/app", {
      authProvider: "oidc",
      apiBaseUrl: "http://api.gitslice.local:8081",
      posthogKey: ""
    });
    expect(csp).toContain("connect-src 'self' https: http: wss: ws:");
    expect(csp).toContain("frame-ancestors 'none'");

    const scriptSrc = directiveTokens(csp, "script-src");
    const formAction = directiveTokens(csp, "form-action");
    expect(scriptSrc).not.toContain("https:");
    expect(scriptSrc).not.toContain("http:");
    expect(formAction).toEqual(["'self'", "http://api.gitslice.local:8081"]);
    expect(formAction).not.toContain("https:");
    expect(formAction).not.toContain("http:");

    // Never downgrade HTTPS pages with an HTTP API origin or bogus Clerk key.
    const httpsCsp = buildHtmlCsp("https://gitslice.io/", {
      authProvider: "clerk",
      clerkPublishableKey: "pk_test_replace_me",
      apiBaseUrl: "http://insecure.example.com",
      posthogKey: ""
    });
    expect(directiveTokens(httpsCsp, "form-action")).toEqual(["'self'"]);
    expect(directiveTokens(httpsCsp, "script-src")).toEqual([
      "'self'",
      "'unsafe-inline'",
      "'wasm-unsafe-eval'"
    ]);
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
