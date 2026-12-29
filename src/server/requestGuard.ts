import { hasSessionCookie } from "../lib/sessionCookie";

// Reject requests whose URL pathname contains malformed percent-encoding
// (e.g. `/%`, `/a/%d`) before TanStack Router / SSR calls decodeURI or
// decodeURIComponent and throws an unhandled URIError (HTTP 5xx / stream reset).
export function malformedUriResponse(request: Request): Response | null {
  let pathname: string;
  try {
    pathname = new URL(request.url).pathname;
  } catch {
    return badRequestResponse(request.method);
  }
  try {
    decodeURI(pathname);
    for (const segment of pathname.split("/")) {
      decodeURIComponent(segment);
    }
  } catch {
    return badRequestResponse(request.method);
  }
  return null;
}

// hasPathTraversalSegment reports whether any slash-delimited pathname segment
// decodes to a dot-segment (`.` / `..`) or contains a slash, backslash, or NUL
// byte (e.g. `/%2e%2e/`, `/%2f`, `/%5c`). Reverse proxies that forward raw
// `url.pathname` under a prefix must reject such paths so upstream servers or
// normalizing proxies cannot resolve them outside the intended prefix.
export function hasPathTraversalSegment(pathname: string): boolean {
  for (const rawSegment of pathname.split("/")) {
    let decoded: string;
    try {
      decoded = decodeURIComponent(rawSegment);
    } catch {
      return true;
    }
    if (
      decoded === "." ||
      decoded === ".." ||
      decoded.includes("/") ||
      decoded.includes("\\") ||
      decoded.includes("\0")
    ) {
      return true;
    }
  }
  return false;
}

const SLICE_ROOT_RE = /^\/slices\/[^/]+\/[^/]+\/?$/;
const SLICE_SUBPATH_RE = /^\/slices\/[^/]+\/[^/]+\/.+/;
const SLICE_RELEASES_RE = /^\/slices\/[^/]+\/[^/]+\/releases(?:\/.*)?$/;
const DEEP_PATH_RE = /^\/(?:read\/[^/]+\/[^/]+(?:\/.*)?|cs\/[^/]+|changesets(?:\/.*)?)\/?$/;
const HISTORICAL_RELEASE_PATH_RE = /^\/releases\/(?:tag\/[^/]+|download\/[^/]+\/[^/]+)\/?$/;

// Link-preview unfurlers that need OpenGraph metadata when humans share links
// in chat or social apps. Never block these.
const LINK_PREVIEW_UA_RE =
  /slackbot|twitterbot|discordbot|facebookexternalhit|facebot|linkedinbot|whatsapp|telegrambot|skypeuripreview|pinterest|embedly|quora link preview|outbrain|vkshare|w3c_validator|bluesky|mastodon/i;

// Bulk search, SEO, AI, and headless web crawlers that otherwise trigger
// thousands of origin RPCs and R2 reads per hour when walking public source
// trees or historical release tags/archives.
const WEB_CRAWLER_UA_RE =
  /bot\b|crawler|spider|scrapy|bytespider|gptbot|chatgpt-user|oai-searchbot|claudebot|anthropic-ai|ccbot|amazonbot|petalbot|ahrefsbot|semrushbot|mj12bot|dotbot|blexbot|dataforseobot|barkrowler|yandex|baidu|sogou|applebot|bingbot|googlebot|duckduckbot|meta-externalagent|perplexitybot|headlesschrome/i;

// Programmatic HTTP clients blocked from deep source-tree crawling, but kept
// allowed on /releases/tag/* and /releases/download/* so CLI upgraders
// (Go-http-client) and CI scripts can download pinned release artifacts.
const SCRIPT_CLIENT_UA_RE = /python-requests|httpx|aiohttp|go-http-client/i;

// isDeepBrowseUrl reports whether url targets a deep source-file, commit,
// changeset, reader, or historical release tag/asset route that is disallowed
// for bulk crawling (while keeping root slice landing pages, /releases,
// /releases/latest, and /slices/<acct>/<slice>/releases indexable).
export function isDeepBrowseUrl(url: URL): boolean {
  const { pathname, searchParams } = url;
  if (DEEP_PATH_RE.test(pathname) || HISTORICAL_RELEASE_PATH_RE.test(pathname)) {
    return true;
  }
  if (SLICE_RELEASES_RE.test(pathname)) {
    return false;
  }
  if (SLICE_SUBPATH_RE.test(pathname)) {
    return true;
  }
  if (
    SLICE_ROOT_RE.test(pathname) &&
    (searchParams.has("path") || searchParams.has("at") || searchParams.has("tab"))
  ) {
    return true;
  }
  return false;
}

export function isWebCrawlerUserAgent(userAgent: string): boolean {
  if (!userAgent || LINK_PREVIEW_UA_RE.test(userAgent)) {
    return false;
  }
  return WEB_CRAWLER_UA_RE.test(userAgent);
}

export function isBulkCrawlerUserAgent(userAgent: string): boolean {
  if (!userAgent || LINK_PREVIEW_UA_RE.test(userAgent)) {
    return false;
  }
  return WEB_CRAWLER_UA_RE.test(userAgent) || SCRIPT_CLIENT_UA_RE.test(userAgent);
}

// Short-circuit bulk crawlers hitting deep source-tree, changeset, or
// historical release URLs before ReleaseService/R2/origin RPCs or TanStack SSR
// run. Human browsers, signed-in sessions, social link-preview unfurlers,
// programmatic release downloaders, and indexable root slice / doc / blog /
// latest release pages are never blocked.
export function crawlerDeepBrowseResponse(request: Request): Response | null {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return null;
  }
  if (request.headers.has("authorization")) {
    return null;
  }
  const cookies = request.headers.get("cookie") ?? "";
  if (hasSessionCookie(cookies)) {
    return null;
  }
  const userAgent = request.headers.get("user-agent") ?? "";
  if (!isBulkCrawlerUserAgent(userAgent)) {
    return null;
  }
  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    return null;
  }
  if (HISTORICAL_RELEASE_PATH_RE.test(url.pathname)) {
    if (!isWebCrawlerUserAgent(userAgent)) {
      return null;
    }
  } else if (!isDeepBrowseUrl(url)) {
    return null;
  }
  return new Response(request.method === "HEAD" ? null : "Disallowed by robots.txt\n", {
    status: 403,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=86400",
      "Vary": "User-Agent",
      "X-Robots-Tag": "noindex, nofollow"
    }
  });
}

function badRequestResponse(method: string): Response {
  return new Response(method === "HEAD" ? null : "Bad Request\n", {
    status: 400,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex"
    }
  });
}
