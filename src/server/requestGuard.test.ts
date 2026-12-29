import { describe, expect, it } from "vitest";

import {
  crawlerDeepBrowseResponse,
  hasPathTraversalSegment,
  isBulkCrawlerUserAgent,
  isDeepBrowseUrl,
  malformedUriResponse
} from "./requestGuard";
import { gitProxyTarget } from "./gitProxy";

describe("malformedUriResponse", () => {
  it("rejects bare and truncated percent-encoding with 400 noindex", async () => {
    for (const url of [
      "https://gitslice.io/%",
      "https://gitslice.io/a/%d",
      "https://gitslice.io/slices/gitslice/%E0%A4%A"
    ]) {
      const res = malformedUriResponse(new Request(url));
      expect(res?.status).toBe(400);
      expect(res?.headers.get("X-Robots-Tag")).toBe("noindex");
      expect(await res?.text()).toBe("Bad Request\n");
    }
  });

  it("returns empty body for HEAD on malformed URIs", async () => {
    const res = malformedUriResponse(new Request("https://gitslice.io/%", { method: "HEAD" }));
    expect(res?.status).toBe(400);
    expect(await res?.text()).toBe("");
  });

  it("allows valid URLs including properly percent-encoded segments", () => {
    for (const url of [
      "https://gitslice.io/",
      "https://gitslice.io/blogs/ast-merge-for-coding-agents",
      "https://gitslice.io/slices/gitslice/gitslice?path=/gitslice/src/README.md",
      "https://gitslice.io/slices/acme/my%20slice",
      "https://gitslice.io/slices/acme/a%2Fb"
    ]) {
      expect(malformedUriResponse(new Request(url))).toBeNull();
    }
  });
});

describe("crawlerDeepBrowseResponse", () => {
  it("identifies deep browse URLs while keeping slice roots and releases indexable", () => {
    for (const url of [
      "https://gitslice.io/slices/sandbox/linux?path=/sandbox/linux/mm/page_alloc.c",
      "https://gitslice.io/slices/gitslice/gitslice?at=sha256:abc",
      "https://gitslice.io/slices/gitslice/gitslice?tab=history",
      "https://gitslice.io/slices/sandbox/linux/drivers/gpu",
      "https://gitslice.io/read/gitslice/gitslice/README.md",
      "https://gitslice.io/cs/d039322784",
      "https://gitslice.io/changesets",
      "https://gitslice.io/releases/tag/v0.4.2",
      "https://gitslice.io/releases/download/v0.4.2/gs_linux_amd64.tar.gz"
    ]) {
      expect(isDeepBrowseUrl(new URL(url)), url).toBe(true);
    }
    for (const url of [
      "https://gitslice.io/",
      "https://gitslice.io/doc/concepts",
      "https://gitslice.io/blogs/warm-build-cache-slices",
      "https://gitslice.io/slices/gitslice/gitslice",
      "https://gitslice.io/slices/gitslice/cli/releases",
      "https://gitslice.io/slices/gitslice/cli/releases/v0.4.57",
      "https://gitslice.io/releases",
      "https://gitslice.io/releases/",
      "https://gitslice.io/releases/latest",
      "https://gitslice.io/releases/badge.json",
      "https://gitslice.io/releases/latest/download/install.sh"
    ]) {
      expect(isDeepBrowseUrl(new URL(url)), url).toBe(false);
    }
  });

  it("blocks bulk crawlers on deep source paths with cached 403 noindex", () => {
    for (const ua of [
      "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Applebot/0.1",
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.0)",
      "ClaudeBot/1.0",
      "Bytespider",
      "Amazonbot/0.1",
      "python-requests/2.32.0"
    ]) {
      expect(isBulkCrawlerUserAgent(ua), ua).toBe(true);
      const res = crawlerDeepBrowseResponse(
        new Request("https://gitslice.io/slices/sandbox/linux?path=/sandbox/linux/README", {
          headers: { "user-agent": ua }
        })
      );
      expect(res?.status, ua).toBe(403);
      expect(res?.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
      expect(res?.headers.get("Cache-Control")).toContain("max-age=86400");
    }
  });

  it("allows crawlers on root slice pages, docs, blogs, and latest releases", () => {
    for (const url of [
      "https://gitslice.io/slices/gitslice/gitslice",
      "https://gitslice.io/slices/gitslice/cli/releases",
      "https://gitslice.io/releases",
      "https://gitslice.io/releases/latest",
      "https://gitslice.io/releases/badge.json",
      "https://gitslice.io/doc",
      "https://gitslice.io/blogs"
    ]) {
      expect(
        crawlerDeepBrowseResponse(
          new Request(url, { headers: { "user-agent": "Googlebot/2.1" } })
        ),
        url
      ).toBeNull();
    }
  });

  it("blocks web crawlers on historical release tags and downloads while allowing CLI/script clients", () => {
    for (const url of [
      "https://gitslice.io/releases/tag/v0.4.2",
      "https://gitslice.io/releases/download/v0.4.2/gs_linux_amd64.tar.gz"
    ]) {
      for (const botUa of ["Googlebot/2.1", "GPTBot/1.0", "ClaudeBot/1.0", "Bytespider", "AhrefsBot/7.0"]) {
        const res = crawlerDeepBrowseResponse(new Request(url, { headers: { "user-agent": botUa } }));
        expect(res?.status, `${botUa} ${url}`).toBe(403);
      }
      for (const clientUa of ["Go-http-client/2.0", "python-requests/2.32.0", "curl/8.7.1", "Slackbot-LinkExpanding 1.0"]) {
        expect(
          crawlerDeepBrowseResponse(new Request(url, { headers: { "user-agent": clientUa } })),
          `${clientUa} ${url}`
        ).toBeNull();
      }
    }
  });

  it("never blocks human browsers, link-preview unfurlers, or signed-in sessions", () => {
    const deepUrl = "https://gitslice.io/slices/gitslice/gitslice?path=/gitslice/src/README.md";
    for (const ua of [
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/158.0.0.0 Safari/537.36",
      "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
      "Twitterbot/1.0",
      "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)",
      "facebookexternalhit/1.1"
    ]) {
      expect(crawlerDeepBrowseResponse(new Request(deepUrl, { headers: { "user-agent": ua } })), ua).toBeNull();
    }
    expect(
      crawlerDeepBrowseResponse(
        new Request(deepUrl, { headers: { "user-agent": "python-requests/2.32.0", cookie: "__session=abc" } })
      )
    ).toBeNull();
    expect(
      crawlerDeepBrowseResponse(
        new Request(deepUrl, { headers: { "user-agent": "python-requests/2.32.0", authorization: "Bearer tok" } })
      )
    ).toBeNull();
  });
});

describe("hasPathTraversalSegment and gitProxyTarget", () => {
  it("flags encoded dot segments, slashes, backslashes, and NUL bytes", () => {
    for (const pathname of [
      "/og/%2e%2e/metrics",
      "/og/%2E/x",
      "/git/%2e%2e/auth/oidc/session",
      "/auth/oidc/login%2f..%2fmetrics",
      "/og/foo%5cbar",
      "/og/foo%00bar",
      "/og/%ZZ"
    ]) {
      expect(hasPathTraversalSegment(pathname), pathname).toBe(true);
    }
    for (const pathname of [
      "/og/slices/sunny/neo.png",
      "/repo-images/gitslice/gitslice/sha256:abc/foo..bar.png",
      "/git/gitslice/gitslice.git/info/refs",
      "/auth/oidc/callback"
    ]) {
      expect(hasPathTraversalSegment(pathname), pathname).toBe(false);
    }
  });

  it("refuses to proxy /git/* URLs with percent-encoded traversal segments", () => {
    const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
    const prev = proc?.env?.INTERNAL_API_BASE_URL;
    if (proc?.env) {
      proc.env.INTERNAL_API_BASE_URL = "http://gitslice-server:8080";
    }
    try {
      expect(
        gitProxyTarget(new Request("https://gitslice.io/git/gitslice/gitslice.git/info/refs?service=git-upload-pack"))
      ).toBe("http://gitslice-server:8080/git/gitslice/gitslice.git/info/refs?service=git-upload-pack");
      expect(gitProxyTarget(new Request("https://gitslice.io/git/%2e%2e/metrics"))).toBeNull();
      expect(gitProxyTarget(new Request("https://gitslice.io/git/a%2fb"))).toBeNull();
    } finally {
      if (proc?.env) {
        if (prev === undefined) {
          delete proc.env.INTERNAL_API_BASE_URL;
        } else {
          proc.env.INTERNAL_API_BASE_URL = prev;
        }
      }
    }
  });
});
