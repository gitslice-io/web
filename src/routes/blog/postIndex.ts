import { blogPostIndex } from "virtual:blog-meta";

import type { BlogPost, BlogPostMeta } from "./frontmatter";

export type { BlogPost, BlogPostMeta };
export { blogPostIndex };

export interface BlogPostBody {
  markdown: string;
  html: string;
}

// Each post body is pre-rendered (and syntax-highlighted in production builds)
// into its own lazy chunk via scripts/vite-blog-plugin.mjs so neither the 25
// Markdown articles nor the YAML/Markdown parsers enter the main bundle.
const postBodyLoaders = import.meta.glob<BlogPostBody>("./content/*.md", {
  import: "default",
  query: "?blog-post"
});

const postMetaBySlug = new Map<string, BlogPostMeta>(
  blogPostIndex.map((post) => [post.slug, post])
);

const bodyLoadersBySlug = new Map<string, () => Promise<BlogPostBody>>(
  Object.entries(postBodyLoaders).map(([filePath, loader]) => [
    filePath.replace(/^.*\/([^/]+)\.md$/, "$1"),
    loader
  ])
);

export function getPostMeta(slug: string): BlogPostMeta | undefined {
  return postMetaBySlug.get(slug);
}

export async function loadPostBody(slug: string): Promise<BlogPostBody | undefined> {
  const loader = bodyLoadersBySlug.get(slug);
  if (!loader) {
    return undefined;
  }
  return loader();
}

export async function loadPostMarkdown(slug: string): Promise<string | undefined> {
  const body = await loadPostBody(slug);
  return body?.markdown;
}

export async function loadPost(slug: string): Promise<BlogPost | undefined> {
  const meta = postMetaBySlug.get(slug);
  if (!meta) {
    return undefined;
  }
  const body = await loadPostBody(slug);
  if (!body) {
    return undefined;
  }
  return { ...meta, markdown: body.markdown };
}
