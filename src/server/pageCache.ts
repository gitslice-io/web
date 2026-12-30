import { hasSessionCookie } from "../lib/sessionCookie";
import { isStaticPublicPath } from "../lib/staticPaths";
import { visitorBannerHiddenOn, visitorBannerWanted } from "../lib/visitorBanner";
import { isDeepBrowseUrl } from "./requestGuard";

// An edge cache for anonymous HTML responses across static pages (landing,
// docs, blog, pricing, security, legal) and public API-backed pages (slices,
// reader, changesets, accounts, issues, releases, changelog, status, search).
//
// - Only a request that cannot be signed in is served from it or stored: no
//   session cookie, no Authorization header. Signed-in people always get a
//   fresh render.
// - Dynamic pages stay fresh for PAGE_FRESH_MS and serve stale-while-revalidate
//   up to PAGE_STALE_MS. Static pages are build-immutable (keyed by __BUILD_ID__)
//   so they use longer fresh/stale windows.
// - Arbitrary tracking query parameters (utm_*, fbclid, etc.) are excluded from
//   the cache key via per-route allowlists so marketing links hit the cache.
// - The visitor banner cookie only splits the key on routes that actually show
//   VisitorBanner.
// - Nothing runs on a timer: a copy is only refreshed by a request for it.

export const PAGE_FRESH_MS = 5 * 60_000;
export const PAGE_STALE_MS = 15 * 60_000;
export const STATIC_PAGE_FRESH_MS = 15 * 60_000;
export const STATIC_PAGE_STALE_MS = 60 * 60_000;

const STORED_AT_HEADER = "x-gitslice-page-stored-at";
// Shown on the response: "hit", "stale" (served, being refreshed) or "miss".
export const PAGE_CACHE_HEADER = "x-gitslice-page-cache";
// Build/version namespace baked into the cache key so deploys never serve stale HTML.
export const PAGE_CACHE_BUILD_HEADER = "x-gitslice-page-cache-build";

function normalizeBuildId(buildId: string): string {
  const trimmed = buildId.trim();
  return trimmed || "dev";
}

const DYNAMIC_CACHEABLE_PATH =
  /^\/(?:slices\/[^/]+\/[^/]+(?:\/(?:issues(?:\/[^/]+)?|releases))?|read\/[^/]+\/[^/]+(?:\/.*)?|cs\/[^/]+|changesets|accounts\/[^/]+|changelog|status|search)\/?$/;

const SLICE_DETAIL_PATH = /^\/slices\/[^/]+\/[^/]+\/?$/;
const SLICE_ISSUES_PATH = /^\/slices\/[^/]+\/[^/]+\/issues\/?$/;
const SLICE_RELEASES_PATH = /^\/slices\/[^/]+\/[^/]+\/releases\/?$/;
const READ_PATH = /^\/read\/[^/]+\/[^/]+(?:\/.*)?$/;
const CHANGESET_PATH = /^\/cs\/[^/]+\/?$/;
const CHANGESETS_PATH = /^\/changesets\/?$/;
const ACCOUNT_PATH = /^\/accounts\/[^/]+\/?$/;
const SEARCH_PATH = /^\/search\/?$/;

const ALLOWED_PARAMS_SLICE_DETAIL = new Set([
  "path",
  "history",
  "tags",
  "policy",
  "triggers",
  "blame",
  "blameAt",
  "at"
]);
const ALLOWED_PARAMS_SLICE_ISSUES = new Set(["status", "label", "q"]);
const ALLOWED_PARAMS_SLICE_RELEASES = new Set(["view"]);
const ALLOWED_PARAMS_READ = new Set(["at"]);
const ALLOWED_PARAMS_CHANGESET = new Set(["from", "to", "file", "view", "side", "diff", "conversation"]);
const ALLOWED_PARAMS_CHANGESETS = new Set(["slice", "status", "q", "triage"]);
const ALLOWED_PARAMS_ACCOUNT = new Set(["tab"]);
const ALLOWED_PARAMS_SEARCH = new Set(["q", "scope", "account", "slice", "path", "ext", "mode", "page"]);

function isStaticCacheablePath(pathname: string): boolean {
  return isStaticPublicPath(pathname);
}

function isCacheablePath(pathname: string): boolean {
  return isStaticCacheablePath(pathname) || DYNAMIC_CACHEABLE_PATH.test(pathname);
}

function allowedQueryParamsForPath(pathname: string): Set<string> | null {
  if (SLICE_DETAIL_PATH.test(pathname)) return ALLOWED_PARAMS_SLICE_DETAIL;
  if (SLICE_ISSUES_PATH.test(pathname)) return ALLOWED_PARAMS_SLICE_ISSUES;
  if (SLICE_RELEASES_PATH.test(pathname)) return ALLOWED_PARAMS_SLICE_RELEASES;
  if (READ_PATH.test(pathname)) return ALLOWED_PARAMS_READ;
  if (CHANGESET_PATH.test(pathname)) return ALLOWED_PARAMS_CHANGESET;
  if (CHANGESETS_PATH.test(pathname)) return ALLOWED_PARAMS_CHANGESETS;
  if (ACCOUNT_PATH.test(pathname)) return ALLOWED_PARAMS_ACCOUNT;
  if (SEARCH_PATH.test(pathname)) return ALLOWED_PARAMS_SEARCH;
  return null;
}

function routeShowsVisitorBanner(pathname: string): boolean {
  if (pathname === "/" || READ_PATH.test(pathname)) {
    return false;
  }
  return !visitorBannerHiddenOn(pathname);
}

function ttlForPath(pathname: string): { freshMs: number; staleMs: number } {
  if (isStaticCacheablePath(pathname)) {
    return { freshMs: STATIC_PAGE_FRESH_MS, staleMs: STATIC_PAGE_STALE_MS };
  }
  return { freshMs: PAGE_FRESH_MS, staleMs: PAGE_STALE_MS };
}

function acceptsHtml(acceptHeader: string | null): boolean {
  if (!acceptHeader || !acceptHeader.trim()) {
    return true;
  }
  let hasHtml = false;
  let htmlRejected = false;
  let hasWildcard = false;
  let hasSpecificNonHtml = false;
  for (const rawPart of acceptHeader.split(",")) {
    const [rawType, ...params] = rawPart.split(";");
    const mediaType = rawType.trim().toLowerCase();
    if (!mediaType) {
      continue;
    }
    let q = 1;
    for (const param of params) {
      const match = /^\s*q\s*=\s*([0-9.]+)\s*$/i.exec(param);
      if (match) {
        const parsed = Number(match[1]);
        if (!Number.isNaN(parsed)) {
          q = parsed;
        }
      }
    }
    if (mediaType === "text/html") {
      if (q > 0) {
        hasHtml = true;
      } else {
        htmlRejected = true;
      }
    } else if (mediaType === "*/*" || mediaType === "text/*") {
      if (q > 0) {
        hasWildcard = true;
      }
    } else if (q > 0) {
      hasSpecificNonHtml = true;
    }
  }
  if (hasHtml) {
    return true;
  }
  if (htmlRejected) {
    return false;
  }
  return hasWildcard && !hasSpecificNonHtml;
}

// pageCacheKey is the cache key for a request that may be served from the
// page cache, or undefined for one that must be rendered for itself.
export function pageCacheKey(request: Request, buildId: string): string | undefined {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return undefined;
  }
  const url = new URL(request.url);
  if (!isCacheablePath(url.pathname)) {
    return undefined;
  }
  if (!acceptsHtml(request.headers.get("accept"))) {
    return undefined;
  }
  if (request.headers.has("authorization")) {
    return undefined;
  }
  const cookies = request.headers.get("cookie") ?? "";
  if (hasSessionCookie(cookies)) {
    return undefined;
  }
  const allParams = [...url.searchParams.entries()];
  // Clerk's own parameters (a handshake, a development session) are for this
  // browser alone.
  if (allParams.some(([name]) => name.startsWith("__clerk"))) {
    return undefined;
  }
  const allowed = allowedQueryParamsForPath(url.pathname);
  const params = allowed
    ? allParams.filter(([name]) => allowed.has(name))
    : [];
  params.sort(([a, av], [b, bv]) => (a === b ? av.localeCompare(bv) : a.localeCompare(b)));
  const search = new URLSearchParams(params).toString();
  const normalizedPath = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, "") : "/";
  const banner = routeShowsVisitorBanner(normalizedPath)
    ? visitorBannerWanted(cookies)
      ? "1"
      : "0"
    : "none";
  const safeBuildId = normalizeBuildId(buildId);
  return `${url.origin}/__page-cache/${encodeURIComponent(safeBuildId)}/banner-${banner}${normalizedPath}${search ? `?${search}` : ""}`;
}

// storablePage says whether a rendered response may be kept: a complete HTML
// page that sets no cookie.
export function storablePage(response: Response): boolean {
  return (
    response.status === 200 &&
    (response.headers.get("content-type") ?? "").includes("text/html") &&
    !response.headers.has("set-cookie")
  );
}

// The part of the Workers Cache API this uses.
export interface PageCacheStore {
  match(key: string): Promise<Response | undefined>;
  put(key: string, response: Response): Promise<void>;
}

export interface PageCacheOptions {
  buildId: string;
  cache: PageCacheStore | undefined;
  now?: () => number;
  render: (request: Request) => Promise<Response>;
  // Runs work after the response has been sent. Without it a stored copy is
  // only used while fresh, since nothing could refresh it.
  waitUntil?: (work: Promise<unknown>) => void;
}

function asGetRequest(request: Request): Request {
  if (request.method === "GET") {
    return request;
  }
  return new Request(request.url, {
    method: "GET",
    headers: request.headers
  });
}

function withCacheState(
  response: Response,
  state: string,
  buildId: string,
  noindex: boolean,
  isHead: boolean
): Response {
  const headers = new Headers(response.headers);
  headers.delete(STORED_AT_HEADER);
  headers.set(PAGE_CACHE_HEADER, state);
  headers.set(PAGE_CACHE_BUILD_HEADER, normalizeBuildId(buildId));
  if (noindex) {
    headers.set("x-robots-tag", "noindex, nofollow");
  }
  // The copy is the Worker's; the browser asks again each time.
  headers.set("cache-control", "private, no-cache");
  if (isHead) {
    void response.body?.cancel?.().catch(() => undefined);
    return new Response(null, { headers, status: response.status, statusText: response.statusText });
  }
  return new Response(response.body, { headers, status: response.status, statusText: response.statusText });
}

async function renderAndStore(
  request: Request,
  key: string,
  staleMs: number,
  options: PageCacheOptions & { cache: PageCacheStore },
  awaitStore = false
) {
  const response = await options.render(asGetRequest(request));
  if (!storablePage(response)) {
    return response;
  }
  const now = (options.now ?? Date.now)();
  const headers = new Headers(response.headers);
  headers.set(STORED_AT_HEADER, String(now));
  headers.set("cache-control", `public, s-maxage=${Math.ceil(staleMs / 1000)}`);
  const body = await response.arrayBuffer();
  const store = options.cache
    .put(key, new Response(body, { headers, status: 200 }))
    .catch(() => undefined);
  if (options.waitUntil && !awaitStore) {
    options.waitUntil(store);
  } else {
    await store;
  }
  return new Response(body, { headers: response.headers, status: 200, statusText: response.statusText });
}

// servePage answers a request from the page cache where it may, and renders
// it otherwise. Any failure of the cache itself falls back to rendering.
export async function servePage(request: Request, options: PageCacheOptions): Promise<Response> {
  const key = options.cache ? pageCacheKey(request, options.buildId) : undefined;
  const cache = options.cache;
  if (!key || !cache) {
    return options.render(request);
  }
  const isHead = request.method === "HEAD";
  const withCache = { ...options, cache };
  let stored: Response | undefined;
  try {
    stored = await cache.match(key);
  } catch {
    return options.render(request);
  }
  const url = new URL(request.url);
  const { freshMs, staleMs } = ttlForPath(url.pathname);
  const noindex = isDeepBrowseUrl(url);
  if (stored) {
    const age = (options.now ?? Date.now)() - Number(stored.headers.get(STORED_AT_HEADER) ?? 0);
    if (age >= 0 && age < freshMs) {
      return withCacheState(stored, "hit", options.buildId, noindex, isHead);
    }
    if (age >= 0 && age < staleMs && options.waitUntil) {
      options.waitUntil(renderAndStore(request, key, staleMs, withCache, true).catch(() => undefined));
      return withCacheState(stored, "stale", options.buildId, noindex, isHead);
    }
  }
  return withCacheState(
    await renderAndStore(request, key, staleMs, withCache),
    "miss",
    options.buildId,
    noindex,
    isHead
  );
}
