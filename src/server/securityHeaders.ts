// Defensive HTTP security headers applied by the web SSR worker to
// first-party HTML and non-proxy responses without weakening stricter
// upstream headers (such as sandboxed CSP on /repo-images/).

import { clerkJSScriptUrl } from "@clerk/shared/loadClerkJsScript";
import { getPublicRuntimeConfig, type WebAuthProvider } from "../lib/runtimeConfig";

const BASE_PERMISSIONS_POLICY = "camera=(), microphone=(), geolocation=()";
const CLOUDFLARE_TURNSTILE_ORIGIN = "https://challenges.cloudflare.com";
const DEFAULT_POSTHOG_ASSETS_HOST = "us-assets.i.posthog.com";

export interface HtmlCspOptions {
  authProvider?: WebAuthProvider;
  clerkPublishableKey?: string;
  apiBaseUrl?: string;
  posthogKey?: string;
  posthogHost?: string;
  posthogUpstreamAssetsHost?: string;
}

function readConfigEnv(name: string): string {
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  const fromNode = proc?.env?.[name];
  if (typeof fromNode === "string" && fromNode.trim() !== "") {
    return fromNode.trim();
  }
  const meta = import.meta.env as unknown as Record<string, string | undefined>;
  const fromMeta = meta?.[name];
  if (typeof fromMeta === "string" && fromMeta.trim() !== "") {
    return fromMeta.trim();
  }
  return "";
}

function normalizeCspOrigin(raw: string | undefined, allowHttp: boolean): string | null {
  if (!raw) {
    return null;
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  const allowedProtocol =
    parsed.protocol === "https:" || (allowHttp && parsed.protocol === "http:");
  if (!allowedProtocol || !parsed.hostname) {
    return null;
  }
  const origin = parsed.origin;
  if (origin === "null" || /[\s;,'"]/.test(origin)) {
    return null;
  }
  return origin;
}

function clerkOriginFromKey(
  publishableKey: string | undefined,
  allowHttp: boolean
): string | null {
  if (!publishableKey) {
    return null;
  }
  try {
    const scriptUrl = clerkJSScriptUrl({ publishableKey });
    const origin = normalizeCspOrigin(scriptUrl, allowHttp);
    if (!origin) {
      return null;
    }
    const hostname = new URL(origin).hostname;
    if (!hostname.includes(".") && hostname !== "localhost") {
      return null;
    }
    return origin;
  } catch {
    return null;
  }
}

function posthogAssetsOriginForHost(
  posthogOrigin: string | null,
  upstreamAssetsHost: string
): string | null {
  if (posthogOrigin === "https://us.i.posthog.com") {
    return "https://us-assets.i.posthog.com";
  }
  if (posthogOrigin === "https://eu.i.posthog.com") {
    return "https://eu-assets.i.posthog.com";
  }
  const host = upstreamAssetsHost.trim() || DEFAULT_POSTHOG_ASSETS_HOST;
  const candidate = host.includes("://") ? host : `https://${host}`;
  return normalizeCspOrigin(candidate, false);
}

function addCspOrigin(
  sources: string[],
  origin: string | null,
  requestOrigin: string | null
): void {
  if (!origin || origin === requestOrigin || sources.includes(origin)) {
    return;
  }
  sources.push(origin);
}

export function buildHtmlCsp(requestUrl: string, options?: HtmlCspOptions): string {
  let isHttp = false;
  let requestOrigin: string | null = null;
  try {
    const parsed = new URL(requestUrl);
    isHttp = parsed.protocol === "http:";
    requestOrigin = parsed.origin === "null" ? null : parsed.origin;
  } catch {
    isHttp = false;
  }

  const runtime = getPublicRuntimeConfig();
  const authProvider = options?.authProvider ?? runtime.authProvider;
  const clerkPublishableKey = options?.clerkPublishableKey ?? runtime.clerkPublishableKey;
  const apiBaseUrl = options?.apiBaseUrl ?? runtime.apiBaseUrl;
  const posthogKey = options?.posthogKey ?? readConfigEnv("VITE_POSTHOG_KEY");
  const posthogHost = options?.posthogHost ?? readConfigEnv("VITE_POSTHOG_HOST");
  const posthogUpstreamAssetsHost =
    options?.posthogUpstreamAssetsHost ??
    (readConfigEnv("VITE_POSTHOG_UPSTREAM_ASSETS_HOST") || DEFAULT_POSTHOG_ASSETS_HOST);

  const clerkOrigin =
    authProvider === "clerk" ? clerkOriginFromKey(clerkPublishableKey, isHttp) : null;

  const formActionSources = ["'self'"];
  addCspOrigin(formActionSources, normalizeCspOrigin(apiBaseUrl, isHttp), requestOrigin);
  addCspOrigin(formActionSources, clerkOrigin, requestOrigin);

  const scriptSources = ["'self'", "'unsafe-inline'", "'wasm-unsafe-eval'"];
  if (clerkOrigin) {
    addCspOrigin(scriptSources, clerkOrigin, requestOrigin);
    addCspOrigin(scriptSources, CLOUDFLARE_TURNSTILE_ORIGIN, requestOrigin);
  }
  // The hosted zone injects a versioned Cloudflare Web Analytics beacon.
  // Restrict the exception to its HTTPS path, leaving self-hosted CSP unchanged.
  if (requestOrigin === "https://gitslice.io" && clerkOrigin === "https://clerk.gitslice.io") {
    scriptSources.push("https://static.cloudflareinsights.com/beacon.min.js/");
  }
  if (posthogKey) {
    if (posthogHost) {
      const phOrigin = normalizeCspOrigin(posthogHost, isHttp);
      if (phOrigin && phOrigin !== requestOrigin) {
        addCspOrigin(scriptSources, phOrigin, requestOrigin);
        addCspOrigin(
          scriptSources,
          posthogAssetsOriginForHost(phOrigin, posthogUpstreamAssetsHost),
          requestOrigin
        );
      }
    } else {
      addCspOrigin(
        scriptSources,
        posthogAssetsOriginForHost(null, posthogUpstreamAssetsHost),
        requestOrigin
      );
    }
  }

  const formAction = formActionSources.join(" ");
  const scriptSrc = scriptSources.join(" ");
  const styleSrc = isHttp ? "'self' 'unsafe-inline' https: http:" : "'self' 'unsafe-inline' https:";
  const imgSrc = isHttp ? "'self' data: blob: https: http:" : "'self' data: blob: https:";
  const fontSrc = isHttp ? "'self' data: https: http:" : "'self' data: https:";
  const connectSrc = isHttp ? "'self' https: http: wss: ws:" : "'self' https: wss:";
  const frameSrc = isHttp ? "'self' https: http:" : "'self' https:";

  return [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    `form-action ${formAction}`,
    `script-src ${scriptSrc}`,
    `style-src ${styleSrc}`,
    `img-src ${imgSrc}`,
    `font-src ${fontSrc}`,
    `connect-src ${connectSrc}`,
    `frame-src ${frameSrc}`,
    "worker-src 'self' blob:"
  ].join("; ");
}

export function withSecurityHeaders(request: Request, response: Response): Response {
  const headers = new Headers(response.headers);
  if (!headers.has("X-Content-Type-Options")) {
    headers.set("X-Content-Type-Options", "nosniff");
  }
  if (!headers.has("Referrer-Policy")) {
    headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  }

  const contentType = (headers.get("Content-Type") ?? "").toLowerCase();
  if (contentType.includes("text/html")) {
    if (!headers.has("X-Frame-Options")) {
      headers.set("X-Frame-Options", "DENY");
    }
    if (!headers.has("Permissions-Policy")) {
      headers.set("Permissions-Policy", BASE_PERMISSIONS_POLICY);
    }
    if (!headers.has("Content-Security-Policy")) {
      headers.set("Content-Security-Policy", buildHtmlCsp(request.url));
    }
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}
