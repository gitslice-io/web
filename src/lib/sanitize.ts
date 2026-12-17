// Untrusted HTML (notebook outputs, Markdown) goes through DOMPurify before it
// reaches the page. DOMPurify loads on first use.
interface SanitizeConfig {
  ALLOW_DATA_ATTR?: boolean;
  FORBID_TAGS?: string[];
  USE_PROFILES?: { html?: boolean; svg?: boolean; svgFilters?: boolean };
}

type Purifier = {
  sanitize(dirty: string, cfg?: SanitizeConfig): string;
};

const HTML_PROFILE_CONFIG: SanitizeConfig = {
  ALLOW_DATA_ATTR: false,
  FORBID_TAGS: ["form"],
  USE_PROFILES: { html: true }
};

const SVG_PROFILE_CONFIG: SanitizeConfig = {
  ALLOW_DATA_ATTR: false,
  FORBID_TAGS: ["form"],
  USE_PROFILES: { svg: true, svgFilters: true }
};

function configForProfile(profile: "html" | "svg"): SanitizeConfig {
  return profile === "svg" ? SVG_PROFILE_CONFIG : HTML_PROFILE_CONFIG;
}

let cachedPurifier: Purifier | null = null;
let cachedPurifierWindow: Window | null = null;

export function sanitizeHtmlSync(html: string, profile: "html" | "svg" = "html"): string | null {
  if (typeof window === "undefined" || !cachedPurifier || cachedPurifierWindow !== window) {
    return null;
  }
  return cachedPurifier.sanitize(html, configForProfile(profile));
}

export async function sanitizeHtml(html: string, profile: "html" | "svg" = "html") {
  if (!cachedPurifier || cachedPurifierWindow !== window) {
    const { default: createDOMPurify } = await import("dompurify");
    const purifier = createDOMPurify(window);
    purifier.addHook("afterSanitizeAttributes", (node) => {
      if (node.tagName.toUpperCase() === "A") {
        const href = (node.getAttribute("href") ?? node.getAttribute("xlink:href") ?? "").trim();
        if (!href) {
          return;
        }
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
  return cachedPurifier.sanitize(html, configForProfile(profile));
}

// ANSI colour and cursor escape sequences, as tracebacks and logs carry them.
// eslint-disable-next-line no-control-regex
const ANSI_PATTERN = /\u001b\[[0-9;?]*[ -/]*[@-~]/g;

export function stripAnsi(text: string) {
  return text.replace(ANSI_PATTERN, "");
}
