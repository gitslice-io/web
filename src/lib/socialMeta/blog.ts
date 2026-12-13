import {
  SITE_ORIGIN,
  clip,
  jsonLdScript,
  mergeKeywords,
  shortHash,
  type HeadMeta,
  type HeadScript
} from "./shared";

export interface BlogPostSocial {
  slug: string;
  title: string;
  dek: string;
  date: string;
  readingMinutes: number;
  category: string;
  tags: string[];
  keywords: string[];
  image: string;
  imageAlt: string;
  highlights: string[];
}

const BLOG_LIST_IMAGE = "/blog/og/index.png";
const BLOG_LIST_DESCRIPTION =
  "Product updates, benchmarks, self-hosting guides, and engineering notes from Gitslice — Git-compatible source infrastructure built for parallel teams and coding agents.";
const BLOG_LIST_KEYWORDS = [
  "Gitslice blog",
  "self-hosted Git",
  "coding agents",
  "AI agent source control",
  "monorepo infrastructure",
  "stacked changesets",
  "lazy workspaces",
  "GitHub Actions CI",
  "Git mirrors",
  "version control benchmarks"
];

export function blogListHead(
  posts: readonly BlogPostSocial[],
  origin = SITE_ORIGIN
): {
  meta: HeadMeta[];
  links: Array<{ rel: string; href: string }>;
  scripts: HeadScript[];
} {
  const base = origin.replace(/\/+$/, "");
  const url = `${base}/blogs`;
  const latest = posts[0]?.date ?? "";
  const image = `${base}${BLOG_LIST_IMAGE}?v=${shortHash(`${latest}\n${posts.length}`)}`;
  const imageAlt = "Gitslice Engineering Blog — product updates, agent-scale benchmarks, and self-hosting guides";
  const keywords = mergeKeywords(
    BLOG_LIST_KEYWORDS,
    posts.flatMap((post) => post.tags)
  );

  const structuredData = {
    "@context": "https://schema.org",
    "@type": "Blog",
    name: "Gitslice Blog",
    description: BLOG_LIST_DESCRIPTION,
    url,
    publisher: {
      "@type": "Organization",
      name: "Gitslice",
      url: base,
      logo: {
        "@type": "ImageObject",
        url: `${base}/brand/gitslice-mark.png`
      }
    },
    blogPost: posts.map((post) => ({
      "@type": "BlogPosting",
      headline: post.title,
      description: post.dek,
      datePublished: post.date,
      url: `${base}/blogs/${encodeURIComponent(post.slug)}`,
      image: `${base}${post.image}`,
      keywords: mergeKeywords(post.keywords, post.tags).join(", ")
    }))
  };

  return {
    meta: [
      { title: "Blog · Gitslice" },
      { name: "description", content: BLOG_LIST_DESCRIPTION },
      { name: "keywords", content: keywords.join(", ") },
      { name: "robots", content: "index, follow, max-image-preview:large, max-snippet:-1" },
      { property: "og:type", content: "website" },
      { property: "og:site_name", content: "Gitslice" },
      { property: "og:locale", content: "en_US" },
      { property: "og:title", content: "Gitslice Blog" },
      { property: "og:description", content: BLOG_LIST_DESCRIPTION },
      { property: "og:url", content: url },
      { property: "og:image", content: image },
      { property: "og:image:secure_url", content: image },
      { property: "og:image:type", content: "image/png" },
      { property: "og:image:width", content: "1200" },
      { property: "og:image:height", content: "630" },
      { property: "og:image:alt", content: imageAlt },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: "Gitslice Blog" },
      { name: "twitter:description", content: BLOG_LIST_DESCRIPTION },
      { name: "twitter:image", content: image },
      { name: "twitter:image:alt", content: imageAlt }
    ],
    links: [{ rel: "canonical", href: url }],
    scripts: [jsonLdScript(structuredData)]
  };
}

export function blogPostHead(
  post: BlogPostSocial | undefined,
  origin = SITE_ORIGIN
): {
  meta: HeadMeta[];
  links?: Array<{ rel: string; href: string }>;
  scripts?: HeadScript[];
} {
  if (!post) {
    return {
      meta: [
        { title: "Post not found · Blog · Gitslice" },
        { name: "robots", content: "noindex, follow" }
      ]
    };
  }

  const base = origin.replace(/\/+$/, "");
  const url = `${base}/blogs/${encodeURIComponent(post.slug)}`;
  const description = clip(post.dek);
  const imageVersion = shortHash(`${post.slug}\n${post.title}\n${post.date}\n${post.highlights.join("|")}`);
  const image = `${base}${post.image}?v=${imageVersion}`;
  const keywords = mergeKeywords(post.keywords, post.tags);

  const structuredData = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BlogPosting",
        headline: post.title,
        description,
        image: {
          "@type": "ImageObject",
          url: image,
          width: 1200,
          height: 630
        },
        datePublished: post.date,
        dateModified: post.date,
        articleSection: post.category,
        keywords: keywords.join(", "),
        timeRequired: `PT${Math.max(1, Math.round(post.readingMinutes))}M`,
        inLanguage: "en-US",
        mainEntityOfPage: {
          "@type": "WebPage",
          "@id": url
        },
        author: {
          "@type": "Organization",
          name: "Gitslice",
          url: base
        },
        publisher: {
          "@type": "Organization",
          name: "Gitslice",
          url: base,
          logo: {
            "@type": "ImageObject",
            url: `${base}/brand/gitslice-mark.png`
          }
        }
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          {
            "@type": "ListItem",
            position: 1,
            name: "Home",
            item: `${base}/`
          },
          {
            "@type": "ListItem",
            position: 2,
            name: "Blog",
            item: `${base}/blogs`
          },
          {
            "@type": "ListItem",
            position: 3,
            name: post.title,
            item: url
          }
        ]
      }
    ]
  };

  return {
    meta: [
      { title: `${post.title} · Gitslice` },
      { name: "description", content: description },
      { name: "keywords", content: keywords.join(", ") },
      { name: "author", content: "Gitslice" },
      { name: "robots", content: "index, follow, max-image-preview:large, max-snippet:-1" },
      { property: "og:type", content: "article" },
      { property: "og:site_name", content: "Gitslice" },
      { property: "og:locale", content: "en_US" },
      { property: "og:title", content: post.title },
      { property: "og:description", content: description },
      { property: "og:url", content: url },
      { property: "og:image", content: image },
      { property: "og:image:secure_url", content: image },
      { property: "og:image:type", content: "image/png" },
      { property: "og:image:width", content: "1200" },
      { property: "og:image:height", content: "630" },
      { property: "og:image:alt", content: post.imageAlt },
      { property: "article:published_time", content: post.date },
      { property: "article:modified_time", content: post.date },
      { property: "article:author", content: base },
      { property: "article:section", content: post.category },
      ...post.tags.map((tag) => ({ property: "article:tag", content: tag })),
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: post.title },
      { name: "twitter:description", content: description },
      { name: "twitter:image", content: image },
      { name: "twitter:image:alt", content: post.imageAlt }
    ],
    links: [{ rel: "canonical", href: url }],
    scripts: [jsonLdScript(structuredData)]
  };
}
