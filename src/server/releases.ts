// Release downloads are addressed through gitslice.io, so install.sh, gs
// upgrade and the docs never name the store that holds the bytes.
//
// New gs CLI releases are built natively on Gitslice and published directly to
// the public gitslice/cli slice via ReleaseService (backed by ObjectStore).
// Historical releases (v0.4.0-v0.4.46 and agents-demo-2026-10-02) remain in R2
// under releases/<tag>/ as a transparent fallback when a tag is not present in
// gitslice/cli Releases.

// Tags and asset names: letters, digits, '.', '_', '+' and '-', starting with

import {
  RELEASE_SEGMENT_RE,
  bundledReleaseNotes,
  getNativeRelease,
  latestTag,
  loadR2ReleaseNotes,
  nativeReleaseAssets,
  normalizedBaseUrl,
  parseNativeReleaseNotes,
  type ReleaseBucket,
  type ReleaseNotes,
  type ReleaseObject
} from "./releasesData";
import { renderReleaseTagPageHtml } from "./releasesHtml";

export type { ReleaseBucket, ReleaseObject };

const segment = RELEASE_SEGMENT_RE;

// releasePath reports whether a request is for the releases tree, and its
// path segments after /releases when they name something it can serve:
// [], ["latest"], ["badge.json"], ["tag", tag], ["latest", "download", asset]
// or ["download", tag, asset]. Anything else under /releases is not a release.
export function releasePath(request: Request): string[] | null {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return null;
  }
  const { pathname } = new URL(request.url);
  if (pathname !== "/releases" && !pathname.startsWith("/releases/")) {
    return null;
  }
  const parts = pathname.split("/").filter(Boolean).slice(1);
  if (parts.length === 0) {
    return parts;
  }
  if (parts.length === 1 && (parts[0] === "latest" || parts[0] === "badge.json")) {
    return parts;
  }
  if (parts.length === 3 && parts[0] === "latest" && parts[1] === "download" && segment.test(parts[2])) {
    return parts;
  }
  if (parts.length === 2 && parts[0] === "tag" && segment.test(parts[1])) {
    return parts;
  }
  if (parts.length === 3 && parts[0] === "download" && segment.test(parts[1]) && segment.test(parts[2])) {
    return parts;
  }
  return null;
}


export interface ReleaseCacheStore {
  match(request: Request): Promise<Response | undefined>;
  put(request: Request, response: Response): Promise<void>;
}

export interface ReleaseOptions {
  apiBaseUrl?: string;
  fetch?: typeof fetch;
  cache?: ReleaseCacheStore | null;
  waitUntil?: (work: Promise<unknown>) => void;
}

const MUTABLE_RELEASE_TTL_SECONDS = 120;
const IMMUTABLE_RELEASE_TTL_SECONDS = 86400;

function edgeReleaseCache(): ReleaseCacheStore | undefined {
  const caches = (globalThis as { caches?: { default?: ReleaseCacheStore } }).caches;
  return caches?.default;
}

function releaseCacheKey(request: Request, parts: string[]): Request {
  const { origin } = new URL(request.url);
  const canonicalPath = parts.length === 0 ? "/releases" : `/releases/${parts.join("/")}`;
  return new Request(`${origin}${canonicalPath}`, { method: "GET" });
}

function isMutableRedirectPath(parts: string[]): boolean {
  return (
    parts.length === 0 ||
    (parts.length === 1 && parts[0] === "latest") ||
    (parts.length === 3 && parts[0] === "latest" && parts[1] === "download")
  );
}

function shouldCacheReleaseResponse(request: Request, parts: string[], response: Response): boolean {
  if (isMutableRedirectPath(parts)) {
    return response.status === 302;
  }
  return request.method === "GET" && response.status === 200;
}

const textTypes: Record<string, string> = {
  ".tar.gz": "application/gzip",
  ".zip": "application/zip",
  ".txt": "text/plain; charset=utf-8",
  // Shown as text, so the install script can be read before it is run.
  ".sh": "text/plain; charset=utf-8",
  ".json": "application/json",
  // The agents demo release (agents-demo-2026-10-02) holds videos.
  ".mp4": "video/mp4",
  ".srt": "text/plain; charset=utf-8"
};

function contentType(asset: string) {
  const match = Object.keys(textTypes).find((suffix) => asset.endsWith(suffix));
  return match ? textTypes[match] : "application/octet-stream";
}


function redirectTo(location: string, maxAge = MUTABLE_RELEASE_TTL_SECONDS) {
  return new Response(null, {
    status: 302,
    headers: { Location: location, "Cache-Control": `public, max-age=${maxAge}` }
  });
}

async function assetResponse(
  request: Request,
  bucket: ReleaseBucket | null | undefined,
  apiBaseUrl: string | null,
  fetchFn: typeof fetch,
  tag: string,
  asset: string
) {
  let nativeError: unknown = null;
  if (apiBaseUrl) {
    try {
      const rel = await getNativeRelease(apiBaseUrl, fetchFn, tag);
      const match = rel ? nativeReleaseAssets(rel).find((a) => a.name === asset) : undefined;
      if (rel && match) {
        const rangeHeader = request.headers.get("range");
        const upstream = await fetchFn(`${apiBaseUrl}${match.downloadUrl}`, {
          method: request.method,
          ...(rangeHeader ? { headers: { Range: rangeHeader } } : {})
        });
        if (upstream.ok) {
          const headers: Record<string, string> = {
            "Cache-Control": `public, max-age=${IMMUTABLE_RELEASE_TTL_SECONDS}`,
            "Content-Type": contentType(asset),
            ...(asset.endsWith(".txt") || asset.endsWith(".json")
              ? {}
              : { "Content-Disposition": `attachment; filename="${asset}"` })
          };
          const length = upstream.headers.get("Content-Length") ?? (upstream.status === 200 ? match.sizeBytes : undefined);
          if (length) {
            headers["Content-Length"] = length;
          }
          const contentRange = upstream.headers.get("Content-Range");
          if (contentRange) {
            headers["Content-Range"] = contentRange;
          }
          const acceptRanges = upstream.headers.get("Accept-Ranges");
          if (acceptRanges) {
            headers["Accept-Ranges"] = acceptRanges;
          }
          const etag = upstream.headers.get("ETag") ?? (match.sha256 ? `"${match.sha256}"` : null);
          if (etag) {
            headers["ETag"] = etag;
          }
          const sha = upstream.headers.get("X-Checksum-SHA256") ?? match.sha256;
          if (sha) {
            headers["X-Checksum-SHA256"] = sha;
          }
          return new Response(request.method === "HEAD" ? null : upstream.body, {
            status: upstream.status,
            headers
          });
        }
        if (upstream.status !== 404) {
          throw new Error(`release asset download answered ${upstream.status}`);
        }
      }
    } catch (err) {
      nativeError = err;
    }
  }

  if (bucket) {
    const object = await bucket.get(`releases/${tag}/${asset}`);
    if (object) {
      const headers = {
        "Cache-Control": `public, max-age=${IMMUTABLE_RELEASE_TTL_SECONDS}`,
        "Content-Length": String(object.size),
        "Content-Type": contentType(asset),
        ...(asset.endsWith(".txt") || asset.endsWith(".json")
          ? {}
          : { "Content-Disposition": `attachment; filename="${asset}"` })
      };
      return new Response(request.method === "HEAD" ? null : object.body, { headers });
    }
    return null;
  }

  if (nativeError) {
    throw nativeError;
  }
  return null;
}

async function tagPage(
  request: Request,
  bucket: ReleaseBucket | null | undefined,
  apiBaseUrl: string | null,
  fetchFn: typeof fetch,
  tag: string
) {
  let assets: Array<{ name: string; sha: string }> | null = null;
  let notes: ReleaseNotes | null = null;
  let nativeError: unknown = null;

  if (apiBaseUrl) {
    try {
      const rel = await getNativeRelease(apiBaseUrl, fetchFn, tag);
      if (rel) {
        const nativeAssets = nativeReleaseAssets(rel);
        if (nativeAssets.length > 0) {
          assets = nativeAssets
            .filter((a) => a.name !== "checksums.txt")
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((a) => ({ name: a.name, sha: a.sha256 }));
          notes = parseNativeReleaseNotes(rel) ?? bundledReleaseNotes(tag);
        }
      }
    } catch (err) {
      nativeError = err;
    }
  }

  if (!assets && bucket) {
    const [sums, r2Notes] = await Promise.all([
      bucket.get(`releases/${tag}/checksums.txt`),
      loadR2ReleaseNotes(bucket, tag)
    ]);
    if (sums) {
      assets = (await sums.text())
        .split("\n")
        .map((line) => line.trim().split(/\s+/))
        .filter((fields) => fields.length === 2 && segment.test(fields[1].replace(/^\*/, "")))
        .map(([sha, name]) => ({ name: name.replace(/^\*/, ""), sha }));
      notes = r2Notes;
    }
  } else if (!assets && nativeError) {
    throw nativeError;
  }

  if (!assets) {
    return null;
  }
  const html = renderReleaseTagPageHtml(tag, assets, notes);
  return new Response(request.method === "HEAD" ? null : html, {
    headers: {
      "Cache-Control": `public, max-age=${IMMUTABLE_RELEASE_TTL_SECONDS}`,
      "Content-Type": "text/html; charset=utf-8"
    }
  });
}

function plain(status: number, message: string, maxAge = 60) {
  return new Response(message + "\n", {
    status,
    headers: { "Cache-Control": `public, max-age=${maxAge}`, "Content-Type": "text/plain; charset=utf-8" }
  });
}

const notFound = () => plain(404, "No such gs release or file. See https://gitslice.io/releases/latest.");
const unavailable = () => plain(503, "gs releases are unavailable right now; try again in a minute.", 0);

// releaseResponse answers /releases URLs from native gitslice/cli Releases
// first, falling back to R2 for historical releases:
//   /releases, /releases/latest          -> /releases/tag/<latest>
//   /releases/badge.json                 -> Shields.io endpoint JSON for latest
//   /releases/tag/<tag>                  -> a page listing the files
//   /releases/latest/download/<asset>    -> the latest release's file
//   /releases/download/<tag>/<asset>     -> that release's file
// A release or file that isn't there is 404; no configured store, or all
// configured stores failing, is 503.
export async function releaseResponse(
  request: Request,
  bucket: ReleaseBucket | null | undefined,
  options?: ReleaseOptions
): Promise<Response | null> {
  const parts = releasePath(request);
  if (!parts) {
    return null;
  }
  const apiBaseUrl = normalizedBaseUrl(options?.apiBaseUrl);
  const fetchFn = options?.fetch ?? globalThis.fetch;
  if (!bucket && !apiBaseUrl) {
    return unavailable();
  }
  const bypassCache = request.headers.has("range");
  const cache = options?.cache === undefined ? edgeReleaseCache() : options.cache;
  const cacheKey = cache && !bypassCache ? releaseCacheKey(request, parts) : null;
  if (cache && cacheKey) {
    try {
      const cached = await cache.match(cacheKey);
      if (cached) {
        if (request.method === "HEAD") {
          void cached.body?.cancel?.().catch(() => undefined);
          return new Response(null, {
            status: cached.status,
            statusText: cached.statusText,
            headers: cached.headers
          });
        }
        return cached;
      }
    } catch {
      // Fall back to origin/R2 on cache failure.
    }
  }

  let response: Response;
  try {
    if (parts.length === 0 || (parts.length === 1 && parts[0] === "latest")) {
      const tag = await latestTag(bucket, apiBaseUrl, fetchFn);
      response = tag ? redirectTo(`/releases/tag/${tag}`) : notFound();
    } else if (parts.length === 1 && parts[0] === "badge.json") {
      const tag = await latestTag(bucket, apiBaseUrl, fetchFn);
      if (!tag) {
        response = notFound();
      } else {
        const payload = JSON.stringify({
          schemaVersion: 1,
          label: "release",
          message: tag,
          color: "0369a1"
        });
        response = new Response(request.method === "HEAD" ? null : payload, {
          headers: {
            "Cache-Control": `public, max-age=${MUTABLE_RELEASE_TTL_SECONDS}`,
            "Content-Type": "application/json; charset=utf-8"
          }
        });
      }
    } else if (parts.length === 2 && parts[0] === "tag") {
      response = (await tagPage(request, bucket, apiBaseUrl, fetchFn, parts[1])) ?? notFound();
    } else if (parts.length === 3 && parts[0] === "latest" && parts[1] === "download") {
      const tag = await latestTag(bucket, apiBaseUrl, fetchFn);
      // Through the tag's URL, so a cached "latest" never mixes two releases.
      response = tag ? redirectTo(`/releases/download/${tag}/${parts[2]}`) : notFound();
    } else {
      response = (await assetResponse(request, bucket, apiBaseUrl, fetchFn, parts[1], parts[2])) ?? notFound();
    }
  } catch {
    return unavailable();
  }

  if (cache && cacheKey && shouldCacheReleaseResponse(request, parts, response)) {
    const putWork = cache.put(cacheKey, response.clone()).catch(() => undefined);
    if (options?.waitUntil) {
      options.waitUntil(putWork);
    } else {
      await putWork;
    }
  }

  return response;
}
