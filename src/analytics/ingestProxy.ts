// First-party reverse proxy for PostHog ingestion.
//
// The web app points posthog-js at `<origin>/ingest` (VITE_POSTHOG_HOST) so that
// analytics requests are same-origin and survive tracker/ad blockers. This
// module forwards those `/ingest/*` requests to PostHog's ingestion and asset
// hosts. It runs in the Cloudflare Worker request path (see `src/server.ts`)
// ahead of the TanStack Start handler.
//
// Contract mirrors PostHog's documented reverse-proxy behaviour:
//   /ingest/static/*  -> <assets host>/static/*   (the posthog-js bundle, etc.)
//   /ingest/*         -> <ingestion host>/*        (events, /decide, /flags, …)
//
// Region defaults to US. For an EU project, override the two hosts below via
// build-time env (VITE_POSTHOG_UPSTREAM_HOST / VITE_POSTHOG_UPSTREAM_ASSETS_HOST),
// e.g. "eu.i.posthog.com" / "eu-assets.i.posthog.com".

const INGEST_PREFIX = "/ingest";

// Allowlist of request headers safe to forward to third-party PostHog hosts.
// Credentials (cookie, authorization, proxy-authorization, x-gitslice-*) are
// never forwarded.
const ALLOWED_REQUEST_HEADERS = [
  "accept",
  "accept-encoding",
  "accept-language",
  "content-encoding",
  "content-type",
  "if-modified-since",
  "if-none-match",
  "origin",
  "referer",
  "user-agent",
] as const;

const env = import.meta.env as Record<string, string | undefined>;

const UPSTREAM_HOST = env.VITE_POSTHOG_UPSTREAM_HOST || "us.i.posthog.com";
const UPSTREAM_ASSETS_HOST =
  env.VITE_POSTHOG_UPSTREAM_ASSETS_HOST || "us-assets.i.posthog.com";

function hasUnsafeProxyPath(pathname: string): boolean {
  if (/[\x00-\x1f\x7f\\]/.test(pathname)) {
    return true;
  }
  for (const segment of pathname.split("/")) {
    let current = segment;
    for (let pass = 0; pass < 2; pass += 1) {
      let decoded: string;
      try {
        decoded = decodeURIComponent(current);
      } catch {
        return true;
      }
      if (
        decoded === "." ||
        decoded === ".." ||
        decoded.includes("/") ||
        decoded.includes("\\") ||
        /[\x00-\x1f\x7f]/.test(decoded)
      ) {
        return true;
      }
      if (decoded === current) {
        break;
      }
      current = decoded;
    }
  }
  return false;
}

/**
 * Handle a `/ingest/*` request by proxying it to PostHog. Returns a `Response`
 * when the request targets the ingest prefix, or `undefined` to let the caller
 * fall through to the normal app handler.
 */
export async function handleIngestProxy(
  request: Request,
): Promise<Response | undefined> {
  const url = new URL(request.url);

  if (
    url.pathname !== INGEST_PREFIX &&
    !url.pathname.startsWith(`${INGEST_PREFIX}/`)
  ) {
    return undefined;
  }

  // Strip the `/ingest` prefix; everything after it is the real PostHog path.
  const upstreamPath = url.pathname.slice(INGEST_PREFIX.length) || "/";
  if (hasUnsafeProxyPath(upstreamPath)) {
    return new Response("Bad Request\n", {
      status: 400,
      headers: {
        "Cache-Control": "no-store",
        "Content-Type": "text/plain; charset=utf-8",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  const isStatic = upstreamPath.startsWith("/static/");
  const upstreamHost = isStatic ? UPSTREAM_ASSETS_HOST : UPSTREAM_HOST;
  const targetUrl = `https://${upstreamHost}${upstreamPath}${url.search}`;

  // Rebuild the request against the target URL explicitly with an allowlist of
  // safe headers so first-party credentials (cookies, Authorization, API keys)
  // are never leaked to PostHog.
  const headers = new Headers();
  for (const name of ALLOWED_REQUEST_HEADERS) {
    const value = request.headers.get(name);
    if (value !== null) {
      headers.set(name, value);
    }
  }

  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  const proxyRequest = new Request(targetUrl, {
    method: request.method,
    headers,
    body: hasBody ? request.body : undefined,
    redirect: "manual",
    // Streaming an uploaded body requires the half-duplex opt-in.
    ...(hasBody ? { duplex: "half" } : {}),
  } as RequestInit);

  const upstreamResponse = await fetch(proxyRequest);

  // Never allow third-party responses to set cookies on the first-party origin,
  // and always enforce nosniff / referrer-policy headers.
  const responseHeaders = new Headers(upstreamResponse.headers);
  responseHeaders.delete("set-cookie");
  responseHeaders.set("X-Content-Type-Options", "nosniff");
  if (!responseHeaders.has("Referrer-Policy")) {
    responseHeaders.set("Referrer-Policy", "strict-origin-when-cross-origin");
  }

  // Cache successful static GET/HEAD assets (the posthog-js bundle is
  // content-hashed) without caching upstream errors or non-static responses.
  if (
    isStatic &&
    upstreamResponse.ok &&
    (request.method === "GET" || request.method === "HEAD")
  ) {
    responseHeaders.set("Cache-Control", "public, max-age=86400");
  }

  return new Response(upstreamResponse.body, {
    status: upstreamResponse.status,
    statusText: upstreamResponse.statusText,
    headers: responseHeaders,
  });
}
