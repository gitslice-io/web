import {
  autoUpdate,
  flip,
  offset,
  shift,
  useFloating
} from "@floating-ui/react";
import {
  useCallback,
  useEffect,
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
import { ModalDialog } from "../ui/ModalDialog";
import {
  POPOVER_ENTER_CLASS,
  POPOVER_SURFACE_BASE_CLASS,
  topLayerPortalContainer
} from "../ui/OverlaySurface";
import { preloadHoverMarkdownDeps } from "./symbol-popover/HoverMarkdown";
import {
  SymbolHeaderBadges,
  SymbolLocationsPanel
} from "./symbol-popover/SymbolLocationsPanel";
import {
  groupReferencesByFile,
  precisionBadgeMeta,
  shortSymbolLabel,
  type SymbolPopoverAnchor,
  type SymbolTab
} from "./symbol-popover/symbolHelpers";

export { precisionBadgeMeta, type SymbolPopoverAnchor };

export interface SymbolPopoverProps {
  anchor: SymbolPopoverAnchor | null;
  data: ResolveSymbolResponse | null | undefined;
  error?: unknown;
  isLoading: boolean;
  onClose(): void;
  onJumpToLocation(location: CodeIntelLocation): void;
  pathPrefix?: string;
}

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
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const { floatingStyles, isPositioned, placement, refs } = useFloating({
    open: open && !isMobile,
    placement: "bottom-start",
    strategy: "fixed",
    // Position with top/left so `.surface-popover-enter`'s transform keyframes
    // animate in place instead of overriding Floating UI's translate(x, y).
    transform: false,
    whileElementsMounted: autoUpdate,
    middleware: [offset(6), flip({ padding: 8 }), shift({ padding: 8 })]
  });

  const setPopoverRef = useCallback(
    (node: HTMLDivElement | null) => {
      popoverRef.current = node;
      refs.setFloating(node);
    },
    [refs]
  );

  useEffect(() => {
    if (!anchor) {
      refs.setPositionReference(null);
      return;
    }
    const rect = anchor.rect;
    refs.setPositionReference({
      getBoundingClientRect: () => ({
        x: rect.left,
        y: rect.top,
        top: rect.top,
        left: rect.left,
        bottom: rect.bottom,
        right: rect.right,
        width: rect.width,
        height: rect.height
      })
    });
  }, [anchor, refs]);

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

  const groupedRefs = useMemo(() => groupReferencesByFile(references), [references]);

  if (!open || !anchor) {
    return null;
  }

  const handleSelectLocation = (location: CodeIntelLocation) => {
    onJumpToLocation(location);
    onClose();
  };

  const headerBadges = <SymbolHeaderBadges data={data} />;
  const body = (
    <SymbolLocationsPanel
      activeTab={activeTab}
      anchor={anchor}
      data={data}
      definitions={definitions}
      error={error}
      groupedRefs={groupedRefs}
      implementations={implementations}
      isLoading={isLoading}
      onSelectLocation={handleSelectLocation}
      onSelectTab={setActiveTab}
      pathPrefix={pathPrefix}
      referencesCount={references.length}
      totalReferences={totalReferences}
    />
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
        POPOVER_SURFACE_BASE_CLASS,
        isPositioned && POPOVER_ENTER_CLASS
      )}
      data-side={placement.startsWith("top") ? "top" : "bottom"}
      data-testid="symbol-popover"
      ref={setPopoverRef}
      role="dialog"
      style={
        isPositioned
          ? floatingStyles
          : { ...floatingStyles, opacity: 0, pointerEvents: "none" }
      }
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
