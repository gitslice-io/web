// Defensive HTTP security headers applied by the web SSR worker to
// first-party HTML and non-proxy responses without weakening stricter
// upstream headers (such as sandboxed CSP on /repo-images/).

const BASE_PERMISSIONS_POLICY = "camera=(), microphone=(), geolocation=()";

export function buildHtmlCsp(requestUrl: string): string {
  let isHttp = false;
  try {
    isHttp = new URL(requestUrl).protocol === "http:";
  } catch {
    isHttp = false;
  }

  const formAction = isHttp ? "'self' https: http:" : "'self' https:";
  const scriptSrc = isHttp
    ? "'self' 'unsafe-inline' 'wasm-unsafe-eval' https: http:"
    : "'self' 'unsafe-inline' 'wasm-unsafe-eval' https:";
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
