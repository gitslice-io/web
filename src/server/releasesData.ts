// Native gitslice:cli ReleaseService lookups, R2 fallback helpers, semver
// ordering, and release-notes normalization shared by /releases handlers.

import cliReleasesData from "../routes/cliReleases.json";

// Tags and asset names: letters, digits, '.', '_', '+' and '-', starting with
// a letter or digit. This keeps every key inside releases/ (no '/' or '..').
export const RELEASE_SEGMENT_RE = /^[A-Za-z0-9][A-Za-z0-9._+-]*$/;

// The part of an R2 bucket binding that serving releases uses.
export interface ReleaseObject {
  body: ReadableStream | null;
  size: number;
  text(): Promise<string>;
}

export interface ReleaseBucket {
  get(key: string): Promise<ReleaseObject | null>;
}


export interface ReleaseNotes {
  date?: string;
  commit?: string;
  summary?: string;
  items: string[];
}

export interface NativeReleaseAsset {
  name?: string;
  contentType?: string;
  content_type?: string;
  sizeBytes?: string | number;
  size_bytes?: string | number;
  sha256?: string;
  downloadUrl?: string;
  download_url?: string;
}

export interface NativeRelease {
  id?: string;
  tagName?: string;
  tag_name?: string;
  commitId?: string;
  commit_id?: string;
  title?: string;
  body?: string;
  prerelease?: boolean;
  draft?: boolean;
  publishedAt?: string;
  published_at?: string;
  createdAt?: string;
  created_at?: string;
  assets?: NativeReleaseAsset[];
}

const CLI_RELEASE_SLICE = { account: "gitslice", slice: "cli" } as const;
const PLAIN_SEMVER = /^v(\d+)\.(\d+)\.(\d+)$/;

function parsePlainSemver(tag: string | null | undefined): [number, number, number] | null {
  if (!tag) {
    return null;
  }
  const match = PLAIN_SEMVER.exec(tag.trim());
  if (!match) {
    return null;
  }
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function compareSemver(a: [number, number, number], b: [number, number, number]): number {
  if (a[0] !== b[0]) return a[0] - b[0];
  if (a[1] !== b[1]) return a[1] - b[1];
  return a[2] - b[2];
}

export function normalizedBaseUrl(apiBaseUrl: string | null | undefined): string | null {
  const trimmed = typeof apiBaseUrl === "string" ? apiBaseUrl.trim().replace(/\/+$/, "") : "";
  return trimmed || null;
}

function nativeTagName(rel: NativeRelease): string {
  return String(rel.tagName ?? rel.tag_name ?? "").trim();
}

export function nativeReleaseAssets(rel: NativeRelease): Array<{
  name: string;
  sha256: string;
  sizeBytes?: string;
  downloadUrl: string;
}> {
  const id = String(rel.id ?? "").trim();
  const list = Array.isArray(rel.assets) ? rel.assets : [];
  const out: Array<{ name: string; sha256: string; sizeBytes?: string; downloadUrl: string }> = [];
  for (const a of list) {
    const name = String(a?.name ?? "").trim();
    if (!name || !RELEASE_SEGMENT_RE.test(name)) {
      continue;
    }
    const rawSize = a?.sizeBytes ?? a?.size_bytes;
    const sizeBytes = rawSize !== undefined && rawSize !== null && String(rawSize) !== "" ? String(rawSize) : undefined;
    const rawUrl = String(a?.downloadUrl ?? a?.download_url ?? "").trim();
    const downloadUrl =
      rawUrl && rawUrl.startsWith("/")
        ? rawUrl
        : `/v1/releases/${encodeURIComponent(id)}/assets/${encodeURIComponent(name)}`;
    out.push({
      name,
      sha256: String(a?.sha256 ?? "").trim(),
      sizeBytes,
      downloadUrl
    });
  }
  return out;
}

async function listNativeReleases(apiBaseUrl: string, fetchFn: typeof fetch): Promise<NativeRelease[]> {
  const res = await fetchFn(`${apiBaseUrl}/gitslice.core.v1.ReleaseService/ListReleases`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ slice: CLI_RELEASE_SLICE, includeDrafts: false, limit: 25 })
  });
  if (!res.ok) {
    throw new Error(`ListReleases answered ${res.status}`);
  }
  const data = (await res.json()) as { releases?: unknown };
  return Array.isArray(data?.releases) ? (data.releases as NativeRelease[]) : [];
}

export async function getNativeRelease(apiBaseUrl: string, fetchFn: typeof fetch, tag: string): Promise<NativeRelease | null> {
  const res = await fetchFn(`${apiBaseUrl}/gitslice.core.v1.ReleaseService/GetRelease`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ slice: CLI_RELEASE_SLICE, tagName: tag })
  });
  if (res.status === 404) {
    return null;
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    if (text.includes('"not_found"')) {
      return null;
    }
    throw new Error(`GetRelease answered ${res.status}`);
  }
  const rel = (await res.json()) as NativeRelease;
  if (!rel || !rel.id || rel.draft) {
    return null;
  }
  return rel;
}

export function parseNativeReleaseNotes(rel: NativeRelease): ReleaseNotes | null {
  const body = String(rel.body ?? "").trim();
  if (!body) {
    return null;
  }
  const summaryParts: string[] = [];
  const items: string[] = [];
  for (const rawLine of body.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) {
      continue;
    }
    if (line.startsWith("- ") || line.startsWith("* ")) {
      const item = line.slice(2).trim();
      if (item) {
        items.push(item);
      }
    } else if (items.length === 0) {
      summaryParts.push(line);
    }
  }
  const summary = summaryParts.join(" ").trim() || undefined;
  if (!summary && items.length === 0) {
    return null;
  }
  const rawDate = String(rel.publishedAt ?? rel.published_at ?? rel.createdAt ?? rel.created_at ?? "").trim();
  const date = rawDate.length >= 10 ? rawDate.slice(0, 10) : undefined;
  const rawCommit = String(rel.commitId ?? rel.commit_id ?? "").trim().replace(/^sha256:/, "");
  const commit = rawCommit ? rawCommit.slice(0, 12) : undefined;
  return { date, commit, summary, items };
}


function normalizeReleaseNotes(raw: unknown): ReleaseNotes | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }
  const rec = raw as { date?: unknown; commit?: unknown; summary?: unknown; items?: unknown };
  const date = typeof rec.date === "string" && rec.date.trim() ? rec.date.trim() : undefined;
  const commit = typeof rec.commit === "string" && rec.commit.trim() ? rec.commit.trim() : undefined;
  const summary = typeof rec.summary === "string" && rec.summary.trim() ? rec.summary.trim() : undefined;
  const items = Array.isArray(rec.items)
    ? rec.items
        .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
        .map((item) => item.trim())
    : [];
  if (!summary && items.length === 0) {
    return null;
  }
  return { date, commit, summary, items };
}

export function bundledReleaseNotes(tag: string): ReleaseNotes | null {
  const list = Array.isArray(cliReleasesData.releases) ? cliReleasesData.releases : [];
  const match = list.find((entry) => entry && entry.tag === tag);
  return match ? normalizeReleaseNotes(match) : null;
}

export async function loadR2ReleaseNotes(bucket: ReleaseBucket, tag: string): Promise<ReleaseNotes | null> {
  try {
    const obj = await bucket.get(`releases/${tag}/notes.json`);
    if (obj) {
      const parsed = normalizeReleaseNotes(JSON.parse(await obj.text()));
      if (parsed) {
        return parsed;
      }
    }
  } catch {
    // Fall back to bundled release notes if R2 notes.json is missing or malformed.
  }
  return bundledReleaseNotes(tag);
}


async function latestNativeTag(apiBaseUrl: string, fetchFn: typeof fetch): Promise<string | null> {
  const releases = await listNativeReleases(apiBaseUrl, fetchFn);
  let bestTag: string | null = null;
  let bestVer: [number, number, number] | null = null;
  for (const rel of releases) {
    if (!rel || rel.draft || rel.prerelease) {
      continue;
    }
    const tag = nativeTagName(rel);
    const ver = parsePlainSemver(tag);
    if (!ver) {
      continue;
    }
    const assets = nativeReleaseAssets(rel);
    // Wait until checksums.txt is uploaded last before advertising as latest.
    if (!assets.some((a) => a.name === "checksums.txt")) {
      continue;
    }
    if (!bestVer || compareSemver(ver, bestVer) > 0) {
      bestTag = tag;
      bestVer = ver;
    }
  }
  return bestTag;
}

async function latestR2Tag(bucket: ReleaseBucket): Promise<string | null> {
  const latest = await bucket.get("releases/latest.json");
  if (!latest) {
    return null;
  }
  try {
    const tag = (JSON.parse(await latest.text()) as { tag?: unknown }).tag;
    return typeof tag === "string" && RELEASE_SEGMENT_RE.test(tag) ? tag : null;
  } catch {
    return null;
  }
}

export async function latestTag(
  bucket: ReleaseBucket | null | undefined,
  apiBaseUrl: string | null,
  fetchFn: typeof fetch
): Promise<string | null> {
  const tasks: Array<Promise<string | null>> = [];
  const kinds: Array<"native" | "r2"> = [];
  if (apiBaseUrl) {
    tasks.push(latestNativeTag(apiBaseUrl, fetchFn));
    kinds.push("native");
  }
  if (bucket) {
    tasks.push(latestR2Tag(bucket));
    kinds.push("r2");
  }
  const results = await Promise.allSettled(tasks);
  let nativeTag: string | null = null;
  let r2Tag: string | null = null;
  let succeeded = 0;
  let firstError: unknown = null;
  for (let i = 0; i < results.length; i++) {
    const r = results[i];
    if (r.status === "fulfilled") {
      succeeded++;
      if (kinds[i] === "native") {
        nativeTag = r.value;
      } else {
        r2Tag = r.value;
      }
    } else if (!firstError) {
      firstError = r.reason;
    }
  }
  if (succeeded === 0) {
    throw firstError ?? new Error("all release sources failed");
  }
  if (nativeTag && r2Tag) {
    const nv = parsePlainSemver(nativeTag);
    const rv = parsePlainSemver(r2Tag);
    if (nv && rv) {
      return compareSemver(nv, rv) >= 0 ? nativeTag : r2Tag;
    }
    return nativeTag;
  }
  return nativeTag ?? r2Tag;
}

