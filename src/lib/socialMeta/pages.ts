import {
  DEFAULT_OG_IMAGE_ALT,
  SITE_DESCRIPTION,
  SITE_ORIGIN,
  SITE_TITLE,
  defaultOgImageUrl,
  defaultSocialImageMeta,
  jsonLdScript,
  type HeadMeta,
  type HeadScript
} from "./shared";

const HOME_KEYWORDS = [
  "Gitslice",
  "Git-compatible version control",
  "coding agents",
  "AI agent source control",
  "lazy workspaces",
  "path-scoped slices",
  "parallel landing",
  "stacked changesets",
  "GitHub mirroring",
  "monorepo"
];

export function homeHead(origin = SITE_ORIGIN): {
  meta: HeadMeta[];
  links: Array<{ rel: string; href: string }>;
  scripts: HeadScript[];
} {
  const base = origin.replace(/\/+$/, "");
  const url = `${base}/`;
  const image = defaultOgImageUrl(base);
  const imageAlt = DEFAULT_OG_IMAGE_ALT;

  const structuredData = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebSite",
        name: "Gitslice",
        url,
        description: SITE_DESCRIPTION
      },
      {
        "@type": "SoftwareApplication",
        name: "Gitslice",
        url,
        applicationCategory: "DeveloperApplication",
        operatingSystem: "Linux, macOS, Windows",
        license: "https://www.apache.org/licenses/LICENSE-2.0",
        description: SITE_DESCRIPTION,
        sameAs: ["https://github.com/gitslice-io/gitslice"],
        publisher: {
          "@type": "Organization",
          name: "Gitslice",
          url: base,
          logo: {
            "@type": "ImageObject",
            url: `${base}/brand/gitslice-mark.png`
          }
        }
      }
    ]
  };

  return {
    meta: [
      { title: SITE_TITLE },
      { name: "description", content: SITE_DESCRIPTION },
      { name: "keywords", content: HOME_KEYWORDS.join(", ") },
      { name: "robots", content: "index, follow, max-image-preview:large, max-snippet:-1" },
      { property: "og:type", content: "website" },
      { property: "og:site_name", content: "Gitslice" },
      { property: "og:locale", content: "en_US" },
      { property: "og:title", content: SITE_TITLE },
      { property: "og:description", content: SITE_DESCRIPTION },
      { property: "og:url", content: url },
      { property: "og:image", content: image },
      { property: "og:image:secure_url", content: image },
      { property: "og:image:type", content: "image/png" },
      { property: "og:image:width", content: "1200" },
      { property: "og:image:height", content: "630" },
      { property: "og:image:alt", content: imageAlt },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: SITE_TITLE },
      { name: "twitter:description", content: SITE_DESCRIPTION },
      { name: "twitter:image", content: image },
      { name: "twitter:image:alt", content: imageAlt }
    ],
    links: [{ rel: "canonical", href: url }],
    scripts: [jsonLdScript(structuredData)]
  };
}

export function staticPageHead(
  title: string,
  description: string,
  path: string,
  origin = SITE_ORIGIN,
  options?: { robots?: string; structuredData?: Record<string, unknown> }
): {
  meta: HeadMeta[];
  links: Array<{ rel: string; href: string }>;
  scripts?: HeadScript[];
} {
  const base = origin.replace(/\/+$/, "");
  const fullTitle = `${title} · Gitslice`;
  const url = `${base}${path}`;
  return {
    meta: [
      { title: fullTitle },
      { name: "description", content: description },
      ...(options?.robots ? [{ name: "robots", content: options.robots }] : []),
      { property: "og:type", content: "website" },
      { property: "og:site_name", content: "Gitslice" },
      { property: "og:title", content: fullTitle },
      { property: "og:description", content: description },
      { property: "og:url", content: url },
      { name: "twitter:title", content: fullTitle },
      { name: "twitter:description", content: description },
      ...defaultSocialImageMeta(base)
    ],
    links: [{ rel: "canonical", href: url }],
    ...(options?.structuredData ? { scripts: [jsonLdScript(options.structuredData)] } : {})
  };
}

export function accountHead(
  account: string,
  origin = SITE_ORIGIN
): {
  meta: HeadMeta[];
  links: Array<{ rel: string; href: string }>;
} {
  const clean = account.trim();
  const title = clean ? `${clean} · Gitslice` : SITE_TITLE;
  const description = clean
    ? `Browse public slices, repositories, and activity for ${clean} on Gitslice.`
    : SITE_DESCRIPTION;
  const base = origin.replace(/\/+$/, "");
  const url = clean ? `${base}/accounts/${encodeURIComponent(clean)}` : `${base}/`;
  return {
    meta: [
      { title },
      { name: "description", content: description },
      { property: "og:type", content: "website" },
      { property: "og:site_name", content: "Gitslice" },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:url", content: url },
      { name: "twitter:title", content: title },
      { name: "twitter:description", content: description },
      ...defaultSocialImageMeta(base)
    ],
    links: [{ rel: "canonical", href: url }]
  };
}
