import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from "react";
import { createPortal } from "react-dom";

import type {
  CodeIntelLocation,
  ResolveSymbolResponse
} from "../../api/types";
import { cn } from "../../lib/cn";
import { sanitizeHtml, sanitizeHtmlSync } from "../../lib/sanitize";
import { ModalDialog } from "../ui/ModalDialog";
import { POPOVER_SURFACE_CLASS, topLayerPortalContainer } from "../ui/OverlaySurface";

export interface SymbolPopoverAnchor {
  col: number;
  line: number;
  rect: {
    bottom: number;
    height: number;
    left: number;
    right: number;
    top: number;
    width: number;
  };
  symbolHint?: string;
}

export interface SymbolPopoverProps {
  anchor: SymbolPopoverAnchor | null;
  data: ResolveSymbolResponse | null | undefined;
  error?: unknown;
  isLoading: boolean;
  onClose(): void;
  onJumpToLocation(location: CodeIntelLocation): void;
  pathPrefix?: string;
}

type SymbolTab = "definitions" | "implementations" | "references";

const MOBILE_BREAKPOINT_PX = 640;

function useIsMobileViewport(active: boolean): boolean {
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    if (!active || typeof window === "undefined") {
      return;
    }
    const update = () => {
      setIsMobile(window.innerWidth < MOBILE_BREAKPOINT_PX);
    };
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [active]);

  return isMobile;
}

export function precisionBadgeMeta(precision: string | undefined): {
  className: string;
  label: "Precise" | "Mapped" | "Heuristic";
  title: string;
} {
  switch (precision) {
    case "precise":
      return {
        label: "Precise",
        className:
          "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/55 dark:text-emerald-300",
        title: "Resolved from exact SCIP compiler index"
      };
    case "precise_mapped":
      return {
        label: "Mapped",
        className:
          "border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-800/70 dark:bg-sky-950/55 dark:text-sky-300",
        title: "Diff-mapped from ancestor SCIP compiler index"
      };
    default:
      return {
        label: "Heuristic",
        className:
          "border-slate-200 bg-slate-100 text-slate-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
        title: "Import- and scope-aware heuristic resolution"
      };
  }
}

function formatDisplayPath(path: string | undefined, pathPrefix?: string): { dir: string; file: string } {
  const raw = path ?? "";
  let trimmed = raw;
  if (pathPrefix && trimmed.startsWith(pathPrefix)) {
    trimmed = trimmed.slice(pathPrefix.length);
  }
  trimmed = trimmed.replace(/^\/+/, "");
  const slash = trimmed.lastIndexOf("/");
  if (slash === -1) {
    return { dir: "", file: trimmed || raw };
  }
  return {
    dir: trimmed.slice(0, slash + 1),
    file: trimmed.slice(slash + 1)
  };
}

function groupReferencesByFile(
  references: readonly CodeIntelLocation[]
): Array<{ path: string; locations: CodeIntelLocation[] }> {
  const groups = new Map<string, CodeIntelLocation[]>();
  for (const ref of references) {
    const key = ref.path ?? "";
    const existing = groups.get(key);
    if (existing) {
      existing.push(ref);
    } else {
      groups.set(key, [ref]);
    }
  }
  return Array.from(groups.entries()).map(([path, locations]) => ({
    path,
    locations
  }));
}

function shortSymbolLabel(symbol: string | undefined): string {
  if (!symbol) {
    return "";
  }
  const parts = symbol.split(/[\s/#.()]+/).filter(Boolean);
  return parts[parts.length - 1] ?? symbol;
}

export function SymbolPopover({
  anchor,
  data,
  error,
  isLoading,
  onClose,
  onJumpToLocation,
  pathPrefix
}: SymbolPopoverProps) {
  const open = anchor !== null;
  const isMobile = useIsMobileViewport(open);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState({ top: 16, left: 16 });

  useEffect(() => {
    if (open) {
      void preloadHoverMarkdownDeps();
    }
  }, [open]);

  const definitions = data?.definitions ?? [];
  const implementations = data?.implementations ?? [];
  const references = data?.references ?? [];
  const totalReferences = data?.totalReferences ?? references.length;

  const defaultTab: SymbolTab =
    definitions.length > 0
      ? "definitions"
      : implementations.length > 0
        ? "implementations"
        : "references";
  const anchorKey = anchor ? `${anchor.line}:${anchor.col}:${anchor.symbolHint ?? ""}` : "";
  const [userTab, setUserTab] = useState<{ key: string; tab: SymbolTab } | null>(null);
  const activeTab: SymbolTab =
    userTab &&
    userTab.key === anchorKey &&
    (userTab.tab !== "implementations" || implementations.length > 0)
      ? userTab.tab
      : defaultTab;
  const setActiveTab = (tab: SymbolTab) => setUserTab({ key: anchorKey, tab });

  // Clamp floating popover to desktop viewport.
  useLayoutEffect(() => {
    if (!open || isMobile || !anchor || !popoverRef.current || typeof window === "undefined") {
      return;
    }
    const recompute = () => {
      if (!popoverRef.current || !anchor) {
        return;
      }
      const margin = 8;
      const box = popoverRef.current.getBoundingClientRect();
      const width = box.width || 448;
      const height = box.height || 260;
      const vw = window.innerWidth;
      const vh = window.innerHeight;

      let left = anchor.rect.left;
      left = Math.min(Math.max(margin, left), Math.max(margin, vw - width - margin));

      let top = anchor.rect.bottom + 6;
      if (top + height > vh - margin) {
        const above = anchor.rect.top - height - 6;
        if (above >= margin) {
          top = above;
        } else {
          top = Math.max(margin, vh - height - margin);
        }
      }

      setCoords({ top: Math.round(top), left: Math.round(left) });
    };

    recompute();
    window.addEventListener("resize", recompute);
    return () => window.removeEventListener("resize", recompute);
  }, [open, isMobile, anchor, isLoading, data, activeTab]);

  // Dismiss desktop floating popover on outside mousedown or Escape.
  useEffect(() => {
    if (!open || isMobile || typeof document === "undefined") {
      return;
    }
    const onMouseDown = (event: MouseEvent) => {
      const target = event.target;
      if (target instanceof Node && !popoverRef.current?.contains(target)) {
        onClose();
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, isMobile, onClose]);

  const titleText =
    data?.displayName ||
    anchor?.symbolHint ||
    shortSymbolLabel(data?.symbol) ||
    "Symbol";
  const precision = data ? precisionBadgeMeta(data.precision) : null;

  const groupedRefs = useMemo(() => groupReferencesByFile(references), [references]);

  if (!open || !anchor) {
    return null;
  }

  const headerBadges = (
    <div className="mt-1 flex flex-wrap items-center gap-1.5">
      {data?.kind ? (
        <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-600 dark:border-zinc-700 dark:bg-zinc-800/80 dark:text-zinc-300">
          {data.kind}
        </span>
      ) : null}
      {precision ? (
        <span
          className={cn(
            "inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold tracking-wide",
            precision.className
          )}
          title={
            data?.indexerName
              ? `${precision.title} (${data.indexerName}${data.indexerVersion ? ` ${data.indexerVersion}` : ""})`
              : precision.title
          }
        >
          {precision.label}
        </span>
      ) : null}
      {data?.indexerName ? (
        <span className="truncate font-mono text-[10px] text-slate-400 dark:text-zinc-500">
          {data.indexerName}
          {data.indexerVersion ? ` ${data.indexerVersion}` : ""}
        </span>
      ) : null}
    </div>
  );

  const body = (
    <div className="flex min-h-0 flex-1 flex-col">
      {isLoading ? (
        <div
          aria-live="polite"
          className="space-y-2.5 px-3.5 py-3.5"
          data-testid="symbol-popover-loading"
        >
          <div className="h-3.5 w-2/3 animate-pulse rounded bg-slate-200 dark:bg-zinc-800" />
          <div className="h-12 w-full animate-pulse rounded bg-slate-100 dark:bg-zinc-800/70" />
          <div className="h-3 w-1/2 animate-pulse rounded bg-slate-100 dark:bg-zinc-800/70" />
        </div>
      ) : error ? (
        <div className="px-3.5 py-3 text-xs text-rose-700 dark:text-rose-300">
          Unable to resolve symbol details.
        </div>
      ) : !data ||
        (!data.hoverMarkdown &&
          definitions.length === 0 &&
          implementations.length === 0 &&
          references.length === 0) ? (
        <div className="px-3.5 py-3 text-xs text-slate-500 dark:text-zinc-400">
          No semantic symbol information available at line {anchor.line}, col {anchor.col}.
        </div>
      ) : (
        <>
          {data.hoverMarkdown ? (
            <div className="border-b border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 dark:border-zinc-800 dark:bg-zinc-950/60">
              <HoverMarkdown markdown={data.hoverMarkdown} />
            </div>
          ) : null}

          <div
            aria-label="Symbol navigation sections"
            className="flex shrink-0 items-center gap-1 border-b border-slate-200/80 px-2.5 py-1.5 text-xs dark:border-zinc-800"
            role="tablist"
          >
            <TabButton
              active={activeTab === "definitions"}
              count={definitions.length}
              label="Definitions"
              onClick={() => setActiveTab("definitions")}
            />
            {implementations.length > 0 ? (
              <TabButton
                active={activeTab === "implementations"}
                count={implementations.length}
                label="Implementations"
                onClick={() => setActiveTab("implementations")}
              />
            ) : null}
            <TabButton
              active={activeTab === "references"}
              count={totalReferences}
              label="References"
              onClick={() => setActiveTab("references")}
            />
          </div>

          <div
            className="min-h-0 flex-1 overflow-y-auto px-2 py-2"
            role="tabpanel"
          >
            {activeTab === "definitions" ? (
              definitions.length > 0 ? (
                <ul className="space-y-1">
                  {definitions.map((loc, idx) => (
                    <LocationRow
                      key={`def-${loc.path}-${loc.startLine}-${loc.startCol}-${idx}`}
                      location={loc}
                      onSelect={(target) => {
                        onJumpToLocation(target);
                        onClose();
                      }}
                      pathPrefix={pathPrefix}
                    />
                  ))}
                </ul>
              ) : (
                <p className="px-2 py-2 text-xs text-slate-500 dark:text-zinc-400">
                  No definitions found in this slice.
                </p>
              )
            ) : activeTab === "implementations" ? (
              <ul className="space-y-1">
                {implementations.map((loc, idx) => (
                  <LocationRow
                    key={`impl-${loc.path}-${loc.startLine}-${loc.startCol}-${idx}`}
                    location={loc}
                    onSelect={(target) => {
                      onJumpToLocation(target);
                      onClose();
                    }}
                    pathPrefix={pathPrefix}
                  />
                ))}
              </ul>
            ) : groupedRefs.length > 0 ? (
              <div className="space-y-2.5">
                {totalReferences > references.length ? (
                  <p className="px-1.5 text-[11px] text-slate-500 dark:text-zinc-400">
                    Showing {references.length} of {totalReferences} references
                  </p>
                ) : null}
                {groupedRefs.map((group) => {
                  const { dir, file } = formatDisplayPath(group.path, pathPrefix);
                  return (
                    <div className="space-y-0.5" key={group.path}>
                      <div className="flex items-center justify-between gap-2 px-1.5 py-0.5 font-mono text-[11px]">
                        <span className="min-w-0 truncate" title={group.path}>
                          {dir ? (
                            <span className="text-slate-400 dark:text-zinc-500">{dir}</span>
                          ) : null}
                          <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                            {file}
                          </span>
                        </span>
                        <span className="shrink-0 rounded-full bg-slate-100 px-1.5 py-0.2 text-[10px] font-medium tabular-nums text-slate-600 dark:bg-zinc-800 dark:text-zinc-400">
                          {group.locations.length}
                        </span>
                      </div>
                      <ul className="space-y-0.5">
                        {group.locations.map((loc, idx) => (
                          <li key={`ref-${loc.path}-${loc.startLine}-${loc.startCol}-${idx}`}>
                            <button
                              className="flex w-full items-baseline gap-2 rounded-md px-2 py-1 text-left font-mono text-xs transition hover:bg-slate-100 dark:hover:bg-zinc-800/80"
                              onClick={() => {
                                onJumpToLocation(loc);
                                onClose();
                              }}
                              type="button"
                            >
                              <span className="shrink-0 text-[11px] font-semibold tabular-nums text-sky-700 dark:text-sky-300">
                                L{loc.startLine ?? 1}
                              </span>
                              <span className="min-w-0 flex-1 truncate text-slate-700 dark:text-zinc-300">
                                {loc.linePreview?.trim() || loc.enclosingSymbol || group.path}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="px-2 py-2 text-xs text-slate-500 dark:text-zinc-400">
                No references found in this slice.
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );

  if (isMobile) {
    return (
      <ModalDialog
        closeLabel="Close"
        maxWidthClassName="max-w-lg"
        onClose={onClose}
        open={open}
        subtitle={headerBadges}
        title={<span className="break-all font-mono text-sm">{titleText}</span>}
      >
        {body}
      </ModalDialog>
    );
  }

  if (typeof document === "undefined") {
    return null;
  }

  return createPortal(
    <div
      aria-label={`Symbol details for ${titleText}`}
      className={cn(
        "fixed z-[100] flex max-h-[min(32rem,calc(100dvh-1.5rem))] w-[min(29rem,calc(100vw-1rem))] flex-col overflow-hidden border border-slate-200/90 dark:border-zinc-700/90",
        POPOVER_SURFACE_CLASS
      )}
      data-testid="symbol-popover"
      ref={popoverRef}
      role="dialog"
      style={{ top: coords.top, left: coords.left }}
    >
      <div className="flex shrink-0 items-start justify-between gap-2 border-b border-slate-200/90 px-3.5 py-2.5 dark:border-zinc-800">
        <div className="min-w-0 flex-1">
          <div className="truncate font-mono text-sm font-semibold text-zinc-950 dark:text-zinc-50" title={titleText}>
            {titleText}
          </div>
          {headerBadges}
        </div>
        <button
          aria-label="Close symbol details"
          className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-slate-400 transition hover:bg-slate-100 hover:text-zinc-900 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
          onClick={onClose}
          type="button"
        >
          ×
        </button>
      </div>
      {body}
      <div className="flex shrink-0 items-center justify-between gap-2 border-t border-slate-200/80 bg-slate-50/70 px-3.5 py-1.5 text-[11px] text-slate-500 dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-400">
        <span>Cmd/Ctrl+Click jumps to definition</span>
        <span>Esc to close</span>
      </div>
    </div>,
    topLayerPortalContainer(document.activeElement)
  );
}

function TabButton({
  active,
  count,
  label,
  onClick
}: {
  active: boolean;
  count: number;
  label: string;
  onClick(): void;
}) {
  return (
    <button
      aria-selected={active}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium transition",
        active
          ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950"
          : "text-slate-600 hover:bg-slate-100 hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-50"
      )}
      onClick={onClick}
      role="tab"
      type="button"
    >
      <span>{label}</span>
      <span
        className={cn(
          "rounded-full px-1.5 text-[10px] font-semibold tabular-nums",
          active
            ? "bg-white/20 text-white dark:bg-zinc-900/15 dark:text-zinc-950"
            : "bg-slate-200/80 text-slate-700 dark:bg-zinc-800 dark:text-zinc-300"
        )}
      >
        {count}
      </span>
    </button>
  );
}

function LocationRow({
  location,
  onSelect,
  pathPrefix
}: {
  location: CodeIntelLocation;
  onSelect(location: CodeIntelLocation): void;
  pathPrefix?: string;
}) {
  const { dir, file } = formatDisplayPath(location.path, pathPrefix);
  const line = location.startLine ?? 1;
  return (
    <li>
      <button
        className="w-full rounded-md px-2 py-1.5 text-left transition hover:bg-slate-100 dark:hover:bg-zinc-800/80"
        onClick={() => onSelect(location)}
        type="button"
      >
        <div className="flex items-baseline justify-between gap-2 font-mono text-xs">
          <span className="min-w-0 truncate" title={location.path}>
            {dir ? <span className="text-slate-400 dark:text-zinc-500">{dir}</span> : null}
            <span className="font-semibold text-zinc-900 dark:text-zinc-100">{file}</span>
          </span>
          <span className="shrink-0 font-semibold tabular-nums text-sky-700 dark:text-sky-300">
            :{line}
          </span>
        </div>
        {location.linePreview?.trim() ? (
          <div className="mt-0.5 truncate font-mono text-[11px] text-slate-600 dark:text-zinc-400">
            {location.linePreview.trim()}
          </div>
        ) : null}
      </button>
    </li>
  );
}

type MarkedFn = (src: string, options?: { async?: false }) => string;

let cachedMarked: MarkedFn | null = null;
let hoverMarkdownPreloadPromise: Promise<void> | null = null;

function preloadHoverMarkdownDeps(): Promise<void> {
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

function HoverMarkdown({ markdown }: { markdown: string }) {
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
