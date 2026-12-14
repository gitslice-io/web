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
