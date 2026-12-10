// Shared constants, types, and formatting helpers for server-rendered <head>
// Open Graph, Twitter card, and JSON-LD metadata.

export type HeadMeta =
  | { title: string }
  | { name: string; content: string }
  | { property: string; content: string };

export type HeadScript = { type: string; children: string };

export const DESCRIPTION_LIMIT = 300;
export const SITE_ORIGIN = "https://gitslice.io";

export const SITE_TITLE = "Gitslice — Version Control for Teams & Coding Agents";

export const SITE_DESCRIPTION =
  "Git-compatible version control for teams and coding agents. Instant lazy workspaces, path-scoped slices, conflict-free parallel landing, and GitHub mirroring.";

export const DEFAULT_OG_IMAGE_PATH = "/og-default.png";
export const DEFAULT_OG_IMAGE_ALT =
  "Gitslice — Git-compatible version control for teams and coding agents";

export function defaultOgImageUrl(origin = SITE_ORIGIN): string {
  const base = origin.replace(/\/+$/, "");
  const version = shortHash(`${SITE_TITLE}\n${SITE_DESCRIPTION}`);
  return `${base}${DEFAULT_OG_IMAGE_PATH}?v=${version}`;
}

export function defaultSocialImageMeta(origin = SITE_ORIGIN, alt = DEFAULT_OG_IMAGE_ALT): HeadMeta[] {
  const image = defaultOgImageUrl(origin);
  return [
    { property: "og:image", content: image },
    { property: "og:image:secure_url", content: image },
    { property: "og:image:type", content: "image/png" },
    { property: "og:image:width", content: "1200" },
    { property: "og:image:height", content: "630" },
    { property: "og:image:alt", content: alt },
    { name: "twitter:card", content: "summary_large_image" },
    { name: "twitter:image", content: image },
    { name: "twitter:image:alt", content: alt }
  ];
}

// The first paragraph of Markdown text as plain words: no headings, list
// markers, code fences or emphasis, which a preview shows as noise.
export function firstParagraph(markdown: string): string {
  const paragraph = markdown
    .trim()
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .find((block) => block && !block.startsWith("```"));
  return (paragraph ?? "")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s*(?:[-*+]|\d+\.)\s+/gm, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[`*_~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function clip(text: string, limit = DESCRIPTION_LIMIT): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= limit) {
    return flat;
  }
  return `${flat.slice(0, limit - 1).trimEnd()}…`;
}

// shortHash is a small stable hash (FNV-1a) for cache-busting URLs.
export function shortHash(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

export function jsonLdScript(data: Record<string, unknown>): HeadScript {
  return {
    type: "application/ld+json",
    children: JSON.stringify(data).replace(/</g, "\\u003c")
  };
}

export function mergeKeywords(keywords: readonly string[], tags: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of [...keywords, ...tags]) {
    const trimmed = raw.trim();
    if (!trimmed) {
      continue;
    }
    const key = trimmed.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    out.push(trimmed);
  }
  return out;
}
