import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";

import { highlightToHtml } from "./highlight";
import type { PreviewKind } from "./sourceUtils";
import type { SourceViewMode } from "./SourceViewerToolbar";

export interface HighlightState {
  html: string;
  isLoading: boolean;
  error: string;
}

function readSelectedLineFromHash(maxLines: number): number | null {
  if (typeof window === "undefined") {
    return null;
  }
  const match = /^#L(\d+)$/.exec(window.location.hash);
  if (!match) {
    return null;
  }
  const parsed = Number(match[1]);
  return parsed >= 1 && parsed <= maxLines ? parsed : null;
}

// Update the address bar hash while preserving TanStack Router's history state
// (__TSR_index / __TSR_key) and bypassing its monkey-patched
// window.history.replaceState, which would otherwise trigger a full router.load()
// document-shell re-render and scroll restoration jump.
function replaceHashSilently(nextUrl: string) {
  if (typeof window === "undefined") {
    return;
  }
  const nativeReplaceState =
    typeof History !== "undefined" ? History.prototype.replaceState : undefined;
  if (typeof nativeReplaceState === "function") {
    nativeReplaceState.call(window.history, window.history.state, "", nextUrl);
    return;
  }
  window.history.replaceState(window.history.state, "", nextUrl);
}

export function useLineHashSelection({
  numberedLineCount,
  path,
  previewKind,
  setViewMode,
  shouldRenderRaw
}: {
  numberedLineCount: number;
  path: string;
  previewKind: PreviewKind | null;
  setViewMode: Dispatch<SetStateAction<SourceViewMode>>;
  shouldRenderRaw: boolean;
}) {
  const [selectedLine, setSelectedLine] = useState<number | null>(null);
  const shouldScrollToSelectedRef = useRef(false);

  useEffect(() => {
    const hashLine = readSelectedLineFromHash(numberedLineCount);
    shouldScrollToSelectedRef.current = hashLine !== null;
    setSelectedLine(hashLine);
    if (hashLine !== null && previewKind) {
      setViewMode("raw");
    }
  }, [path, numberedLineCount, previewKind, setViewMode]);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    const onHashChange = () => {
      const hashLine = readSelectedLineFromHash(numberedLineCount);
      if (hashLine !== null) {
        shouldScrollToSelectedRef.current = true;
        setSelectedLine(hashLine);
        if (previewKind) {
          setViewMode("raw");
        }
      }
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, [numberedLineCount, previewKind, setViewMode]);

  useEffect(() => {
    if (
      !shouldScrollToSelectedRef.current ||
      selectedLine === null ||
      !shouldRenderRaw ||
      typeof document === "undefined"
    ) {
      return;
    }
    shouldScrollToSelectedRef.current = false;
    const el = document.getElementById(`L${selectedLine}`);
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ block: "center" });
    }
  }, [selectedLine, shouldRenderRaw, path]);

  const selectLine = useCallback(
    (lineNumber: number) => {
      const next = selectedLine === lineNumber ? null : lineNumber;
      shouldScrollToSelectedRef.current = false;
      setSelectedLine(next);
      if (typeof window !== "undefined") {
        const nextUrl = next
          ? `${window.location.pathname}${window.location.search}#L${next}`
          : `${window.location.pathname}${window.location.search}`;
        replaceHashSilently(nextUrl);
      }
    },
    [selectedLine]
  );

  const jumpToLine = useCallback(
    (lineNumber: number) => {
      const clamped = Math.max(1, Math.min(numberedLineCount || lineNumber, lineNumber));
      shouldScrollToSelectedRef.current = true;
      setSelectedLine(clamped);
      if (typeof window !== "undefined") {
        const nextUrl = `${window.location.pathname}${window.location.search}#L${clamped}`;
        replaceHashSilently(nextUrl);
      }
      if (typeof document !== "undefined") {
        const el = document.getElementById(`L${clamped}`);
        if (el && typeof el.scrollIntoView === "function") {
          el.scrollIntoView({ block: "center" });
        }
      }
    },
    [numberedLineCount]
  );

  return {
    jumpToLine,
    selectLine,
    selectedLine
  };
}

export function useSyntaxHighlight({
  code,
  language,
  shouldRenderRaw
}: {
  code: string;
  language: string;
  shouldRenderRaw: boolean;
}): HighlightState {
  const [highlight, setHighlight] = useState<HighlightState>({
    html: "",
    isLoading: true,
    error: ""
  });

  useEffect(() => {
    let active = true;

    async function highlightCode() {
      if (!shouldRenderRaw) {
        setHighlight({ html: "", isLoading: false, error: "" });
        return;
      }

      setHighlight({ html: "", isLoading: true, error: "" });
      try {
        const html = await highlightToHtml(code, language);
        if (active) {
          setHighlight({ html, isLoading: false, error: "" });
        }
      } catch (error) {
        if (active) {
          setHighlight({
            html: "",
            isLoading: false,
            error: error instanceof Error ? error.message : "Unable to load syntax highlighting"
          });
        }
      }
    }

    highlightCode();

    return () => {
      active = false;
    };
  }, [code, language, shouldRenderRaw]);

  return highlight;
}
