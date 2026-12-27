import { autoUpdate, computePosition, flip, offset, shift } from "@floating-ui/react";
import * as TanstackRouter from "@tanstack/react-router";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";

import { cn } from "../../lib/cn";
import type { DocSection } from "../../lib/docSections";

function resolveUseRouter(): typeof TanstackRouter.useRouter | null {
  try {
    return typeof TanstackRouter.useRouter === "function" ? TanstackRouter.useRouter : null;
  } catch {
    return null;
  }
}

const optionalUseRouter = resolveUseRouter();

export interface InfoPopoverProps {
  /** Accessible name for the trigger button (e.g. "About Monorepo"). */
  label: string;
  /** Concise explanation shown when the popover is opened. */
  children: ReactNode;
  /** Optional documentation section slug to link to (`/doc/$section`). */
  docSection?: DocSection;
  /** Optional anchor ID inside `/doc/$section` (e.g. `"groups"`). */
  docHash?: string;
  /** Optional custom link label (defaults to "Learn more"). */
  docLabel?: string;
  className?: string;
}

function supportsNativePopover(): boolean {
  return (
    typeof HTMLElement !== "undefined" &&
    Object.prototype.hasOwnProperty.call(HTMLElement.prototype, "popover")
  );
}

function supportsCssPositionArea(): boolean {
  return (
    typeof CSS !== "undefined" &&
    typeof CSS.supports === "function" &&
    CSS.supports("position-area: block-end")
  );
}

function isPanelCurrentlyOpen(panel: HTMLElement): boolean {
  if (panel.dataset.fallbackOpen === "true") {
    return true;
  }
  try {
    return panel.matches(":popover-open");
  } catch {
    return false;
  }
}

function clearPanelPosition(panel: HTMLElement) {
  delete panel.dataset.positioned;
  delete panel.dataset.side;
}

function positionPanelNearTrigger(trigger: HTMLElement, panel: HTMLElement) {
  void computePosition(trigger, panel, {
    placement: "bottom-start",
    strategy: "fixed",
    middleware: [offset(6), flip({ padding: 8 }), shift({ padding: 8 })]
  }).then(({ x, y, placement }) => {
    if (!isPanelCurrentlyOpen(panel)) {
      return;
    }
    panel.style.setProperty("--info-popover-top", `${Math.round(y)}px`);
    panel.style.setProperty("--info-popover-left", `${Math.round(x)}px`);
    panel.dataset.side = placement.startsWith("top") ? "top" : "bottom";
    panel.dataset.positioned = "true";
  });
}

function DocLink({
  docHash,
  docLabel,
  docSection,
  onClick
}: {
  docHash?: string;
  docLabel: string;
  docSection: DocSection;
  onClick: () => void;
}) {
  const router = optionalUseRouter ? optionalUseRouter({ warn: false }) : null;
  const linkClassName =
    "font-medium text-sky-700 underline-offset-2 hover:underline dark:text-sky-300";

  if (router) {
    const RouterLink = TanstackRouter.Link;
    return (
      <RouterLink
        className={linkClassName}
        hash={docHash}
        onClick={onClick}
        params={{ section: docSection }}
        to="/doc/$section"
      >
        {docLabel} →
      </RouterLink>
    );
  }

  const href = docHash ? `/doc/${docSection}#${docHash}` : `/doc/${docSection}`;
  return (
    <a className={linkClassName} href={href} onClick={onClick}>
      {docLabel} →
    </a>
  );
}

/**
 * Compact "?" trigger paired with a native `popover="auto"` disclosure panel.
 * Uses CSS Anchor Positioning (`position-area`) when supported, with a viewport-
 * clamped fallback for browsers without anchor positioning and a state fallback
 * for runtimes without the Popover API (including jsdom).
 */
export function InfoPopover({
  children,
  className,
  docHash,
  docLabel = "Learn more",
  docSection,
  label
}: InfoPopoverProps) {
  const rawId = useId();
  const popoverId = `info-popover-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [fallbackOpen, setFallbackOpen] = useState(false);

  const close = useCallback(() => {
    const panel = panelRef.current;
    if (supportsNativePopover() && panel && typeof panel.hidePopover === "function") {
      try {
        panel.hidePopover();
      } catch {
        // Ignore if already hidden.
      }
      return;
    }
    setFallbackOpen(false);
    setOpen(false);
  }, []);

  // Listen to native popover `toggle` events to keep `aria-expanded` in sync
  // and position the panel in browsers that support Popover but not `position-area`.
  useEffect(() => {
    const panel = panelRef.current;
    if (!panel || !supportsNativePopover()) {
      return;
    }

    const handleToggle = (event: Event) => {
      const nextOpen = (event as ToggleEvent).newState === "open";
      setOpen(nextOpen);
      if (nextOpen && !supportsCssPositionArea() && triggerRef.current) {
        positionPanelNearTrigger(triggerRef.current, panel);
      } else if (!nextOpen) {
        clearPanelPosition(panel);
      }
    };

    panel.addEventListener("toggle", handleToggle);
    return () => {
      panel.removeEventListener("toggle", handleToggle);
    };
  }, []);

  // Reposition fallback-anchored popovers on viewport/ancestor resize or scroll while open.
  useEffect(() => {
    const panel = panelRef.current;
    if (!open || supportsCssPositionArea()) {
      if (!open && panel) {
        clearPanelPosition(panel);
      }
      return;
    }
    const trigger = triggerRef.current;
    if (!trigger || !panel) {
      return;
    }

    const stopAutoUpdate = autoUpdate(trigger, panel, () =>
      positionPanelNearTrigger(trigger, panel)
    );
    return () => {
      stopAutoUpdate();
      clearPanelPosition(panel);
    };
  }, [open]);

  // Fallback dismiss behavior (outside click + Escape) when native Popover API is unavailable.
  useEffect(() => {
    if (!fallbackOpen) {
      return;
    }

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target;
      if (
        target instanceof Node &&
        !triggerRef.current?.contains(target) &&
        !panelRef.current?.contains(target)
      ) {
        setFallbackOpen(false);
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setFallbackOpen(false);
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [fallbackOpen]);

  const handleClick = () => {
    if (supportsNativePopover()) {
      return;
    }
    setFallbackOpen((current) => {
      const next = !current;
      setOpen(next);
      return next;
    });
  };

  return (
    <span className={cn("inline-flex shrink-0 items-center", className)}>
      <button
        aria-controls={popoverId}
        aria-expanded={open}
        aria-label={label}
        className="inline-flex h-6 w-6 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-300"
        onClick={handleClick}
        ref={triggerRef}
        type="button"
        {...({ popovertarget: popoverId } as Record<string, unknown>)}
      >
        <svg
          aria-hidden="true"
          className="h-4 w-4"
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="1.75"
          viewBox="0 0 24 24"
        >
          <circle cx="12" cy="12" r="9" />
          <path d="M9.5 9.25a2.5 2.5 0 0 1 4.6 1.35c0 1.4-2.1 1.9-2.1 3.15" />
          <circle cx="12" cy="17.25" fill="currentColor" r="0.6" stroke="none" />
        </svg>
      </button>
      <div
        className="info-popover-panel surface-popover surface-popover-enter rounded-xl bg-white px-3.5 py-2.5 text-xs leading-5 text-slate-600 dark:bg-zinc-900 dark:text-zinc-300"
        data-fallback-open={fallbackOpen ? "true" : undefined}
        id={popoverId}
        ref={panelRef}
        {...({ popover: "auto" } as Record<string, unknown>)}
      >
        <div>{children}</div>
        {docSection ? (
          <div className="mt-1.5">
            <DocLink docHash={docHash} docLabel={docLabel} docSection={docSection} onClick={close} />
          </div>
        ) : null}
      </div>
    </span>
  );
}
