import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { highlightToHtml } from "../src/components/source/highlight.ts";
import { parseBlogPostFile } from "../src/routes/blog/frontmatter.ts";
import { renderPost } from "../src/routes/blog/renderPost.ts";

const VIRTUAL_META_ID = "virtual:blog-meta";
const RESOLVED_VIRTUAL_META_ID = `\0${VIRTUAL_META_ID}`;
const BLOG_POST_QUERY = "?blog-post";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONTENT_DIR = path.resolve(__dirname, "../src/routes/blog/content");

const CODE_BLOCK_RE =
  /(<figure class="blog-code[^"]*"><figcaption>[\s\S]*?<\/figcaption>)<pre><code class="language-([^"]+)">([\s\S]*?)<\/code><\/pre>(<\/figure>)/g;

function unescapeHtml(text) {
  return text
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, ">")
    .replace(/&lt;/g, "<")
    .replace(/&amp;/g, "&");
}

async function highlightBlogCodeBlocks(html) {
  const matches = [...html.matchAll(CODE_BLOCK_RE)];
  if (matches.length === 0) {
    return html;
  }
  const highlighted = await Promise.all(
    matches.map(async (match) => {
      const lang = (match[2] || "text").replace(/^(sh|console)$/, "bash");
      const source = unescapeHtml(match[3]);
      try {
        return await highlightToHtml(source, lang);
      } catch {
        return `<pre><code class="language-${match[2]}">${match[3]}</code></pre>`;
      }
    })
  );
  let cursor = 0;
  let out = "";
  for (let i = 0; i < matches.length; i++) {
    const match = matches[i];
    const start = match.index ?? 0;
    out += html.slice(cursor, start);
    out += `${match[1]}${highlighted[i]}${match[4]}`;
    cursor = start + match[0].length;
  }
  out += html.slice(cursor);
  return out;
}

function readBlogMetaIndex(watchFile) {
  const files = fs
    .readdirSync(CONTENT_DIR)
    .filter((name) => name.endsWith(".md"))
    .sort();
  const items = files.map((fileName) => {
    const filePath = path.join(CONTENT_DIR, fileName);
    watchFile?.(filePath);
    const slug = fileName.slice(0, -3);
    const raw = fs.readFileSync(filePath, "utf8");
    const { markdown: _markdown, ...meta } = parseBlogPostFile(slug, raw);
    return meta;
  });
  items.sort((left, right) => right.date.localeCompare(left.date) || left.slug.localeCompare(right.slug));
  return items;
}

export function blogContentPlugin() {
  const shouldHighlight = !process.env.VITEST;

  return {
    name: "gitslice-blog-content",
    resolveId(id) {
      if (id === VIRTUAL_META_ID) {
        return RESOLVED_VIRTUAL_META_ID;
      }
      return null;
    },
    async load(id) {
      if (id === RESOLVED_VIRTUAL_META_ID) {
        const meta = readBlogMetaIndex((filePath) => this.addWatchFile(filePath));
        return `export const blogPostIndex = ${JSON.stringify(meta)};\n`;
      }
      if (!id.endsWith(`.md${BLOG_POST_QUERY}`)) {
        return null;
      }
      const filePath = id.slice(0, -BLOG_POST_QUERY.length);
      this.addWatchFile(filePath);
      const slug = path.basename(filePath, ".md");
      const raw = fs.readFileSync(filePath, "utf8");
      const post = parseBlogPostFile(slug, raw);
      const rendered = renderPost(post.markdown);
      const html = shouldHighlight
        ? await highlightBlogCodeBlocks(rendered.html)
        : rendered.html;
      return `export default ${JSON.stringify({ markdown: post.markdown, html })};\n`;
    },
    configureServer(server) {
      const invalidateMeta = (filePath) => {
        if (!filePath.startsWith(CONTENT_DIR) || !filePath.endsWith(".md")) {
          return;
        }
        const metaMod = server.moduleGraph.getModuleById(RESOLVED_VIRTUAL_META_ID);
        if (metaMod) {
          server.moduleGraph.invalidateModule(metaMod);
        }
      };
      server.watcher.on("add", invalidateMeta);
      server.watcher.on("change", invalidateMeta);
      server.watcher.on("unlink", invalidateMeta);
    }
  };
}
