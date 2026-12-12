// Untrusted HTML (notebook outputs, Markdown) goes through DOMPurify before it
// reaches the page. DOMPurify loads on first use.
type Purifier = {
  sanitize(dirty: string, cfg?: { USE_PROFILES?: { html?: boolean; svg?: boolean; svgFilters?: boolean } }): string;
};

let cachedPurifier: Purifier | null = null;
let cachedPurifierWindow: Window | null = null;

export function sanitizeHtmlSync(html: string, profile: "html" | "svg" = "html"): string | null {
  if (typeof window === "undefined" || !cachedPurifier || cachedPurifierWindow !== window) {
    return null;
  }
  return cachedPurifier.sanitize(html, {
    USE_PROFILES: profile === "svg" ? { svg: true, svgFilters: true } : { html: true }
  });
}

export async function sanitizeHtml(html: string, profile: "html" | "svg" = "html") {
  if (!cachedPurifier || cachedPurifierWindow !== window) {
    const { default: createDOMPurify } = await import("dompurify");
    const purifier = createDOMPurify(window);
    purifier.addHook("afterSanitizeAttributes", (node) => {
      if (node.tagName === "A" && node.hasAttribute("href")) {
        const href = (node.getAttribute("href") ?? "").trim();
        if (href.startsWith("#")) {
          node.removeAttribute("target");
          node.removeAttribute("rel");
        } else {
          node.setAttribute("target", "_blank");
          node.setAttribute("rel", "noopener noreferrer");
        }
      }
    });
    cachedPurifier = purifier;
    cachedPurifierWindow = window;
  }
  return cachedPurifier.sanitize(html, { USE_PROFILES: profile === "svg" ? { svg: true, svgFilters: true } : { html: true } });
}

// ANSI colour and cursor escape sequences, as tracebacks and logs carry them.
// eslint-disable-next-line no-control-regex
const ANSI_PATTERN = /\u001b\[[0-9;?]*[ -/]*[@-~]/g;

export function stripAnsi(text: string) {
  return text.replace(ANSI_PATTERN, "");
}
