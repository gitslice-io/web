// Public pages whose content is static (marketing, docs, blog, legal) and
// never calls the Gitslice API when viewed by an anonymous visitor.
const STATIC_PUBLIC_PATH_RE =
  /^\/(?:(?:doc|blogs)(?:\/.*)?|pricing|security|about|privacy|terms)?\/?$/;

export function isStaticPublicPath(pathname: string): boolean {
  return STATIC_PUBLIC_PATH_RE.test(pathname);
}
