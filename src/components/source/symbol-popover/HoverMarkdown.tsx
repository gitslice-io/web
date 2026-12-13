import { useEffect, useMemo, useState } from "react";

import { sanitizeHtml, sanitizeHtmlSync } from "../../../lib/sanitize";

type MarkedFn = (src: string, options?: { async?: false }) => string;

let cachedMarked: MarkedFn | null = null;
let hoverMarkdownPreloadPromise: Promise<void> | null = null;

export function preloadHoverMarkdownDeps(): Promise<void> {
  if (typeof window === "undefined") {
    return Promise.resolve();
  }
  if (!hoverMarkdownPreloadPromise) {
    hoverMarkdownPreloadPromise = Promise.all([
      import("marked").then((m) => {
        cachedMarked = m.marked as unknown as MarkedFn;
      }),
      sanitizeHtml("")
    ])
      .then(() => undefined)
      .catch(() => {
        hoverMarkdownPreloadPromise = null;
      });
  }
  return hoverMarkdownPreloadPromise;
}

function renderHoverHtmlSync(markdown: string): string | null {
  if (!cachedMarked) {
    return null;
  }
  try {
    const parsed = cachedMarked(markdown, { async: false });
    return sanitizeHtmlSync(parsed);
  } catch {
    return null;
  }
}

export function HoverMarkdown({ markdown }: { markdown: string }) {
  const syncHtml = useMemo(() => renderHoverHtmlSync(markdown), [markdown]);
  const [asyncResult, setAsyncResult] = useState<{ markdown: string; html: string } | null>(null);

  useEffect(() => {
    if (syncHtml !== null) {
      return;
    }
    let active = true;
    async function render() {
      try {
        await preloadHoverMarkdownDeps();
        const next = renderHoverHtmlSync(markdown);
        if (active && next !== null) {
          setAsyncResult({ markdown, html: next });
          return;
        }
        const { marked } = await import("marked");
        const parsed = marked(markdown, { async: false });
        const clean = await sanitizeHtml(parsed);
        if (active) {
          setAsyncResult({ markdown, html: clean });
        }
      } catch {
        // Keep fallback <pre> rendered if dynamic markdown load fails.
      }
    }
    void render();
    return () => {
      active = false;
    };
  }, [markdown, syncHtml]);

  const html = syncHtml ?? (asyncResult?.markdown === markdown ? asyncResult.html : null);

  if (html !== null) {
    return (
      <div
        className="prose prose-slate dark:prose-invert prose-xs max-h-40 max-w-none overflow-y-auto text-xs leading-5 prose-p:my-1 prose-pre:my-1 prose-pre:overflow-x-auto prose-pre:rounded prose-pre:border prose-pre:border-slate-200 prose-pre:bg-white prose-pre:px-2.5 prose-pre:py-1.5 prose-pre:text-[11px] prose-pre:text-slate-900 prose-code:text-[11px] prose-code:text-slate-900 prose-code:before:content-none prose-code:after:content-none dark:prose-pre:border-zinc-800 dark:prose-pre:bg-zinc-900 dark:prose-pre:text-zinc-100 dark:prose-code:text-zinc-100 [&_pre]:!bg-none [&_pre]:text-slate-900 [&_pre_code]:text-slate-900 dark:[&_pre]:text-zinc-100 dark:[&_pre_code]:text-zinc-100"
        data-testid="symbol-hover-markdown"
        dangerouslySetInnerHTML={{ __html: html }}
      />
    );
  }

  return (
    <pre
      className="max-h-40 overflow-auto whitespace-pre-wrap font-mono text-[11px] leading-5 text-slate-700 dark:text-zinc-300"
      data-testid="symbol-hover-fallback"
    >
      {markdown}
    </pre>
  );
}
