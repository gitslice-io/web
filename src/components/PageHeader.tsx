import { useEffect, useRef, type ReactNode } from "react";

import { cn } from "../lib/cn";
import { ActionMenu, type ActionMenuItem } from "./source/ActionMenu";

interface PageHeaderProps {
  /** Pass a <Breadcrumb .../> element. */
  breadcrumb?: ReactNode;
  /** Optional second line under the breadcrumb (e.g. an entity title + badge). */
  title?: ReactNode;
  /** Optional single always-visible action node (rendered left of the menu). */
  primaryAction?: ReactNode;
  /** Items for the right-aligned "⋯" dropdown. Empty/undefined => no dropdown. */
  actions?: ActionMenuItem[];
  /** Accessible label for the dropdown trigger. */
  menuLabel?: string;
  /** Extra classes, such as hiding the header on phones. */
  className?: string;
  /**
   * `tabs` keeps breadcrumb and actions on one fixed-height row at every
   * breakpoint. Use it above a tab bar (e.g. SliceNavBar) so switching tabs
   * never shifts the tabs vertically.
   */
  layout?: "default" | "tabs";
}

export function PageHeader({
  breadcrumb,
  title,
  primaryAction,
  actions,
  menuLabel = "Actions",
  className,
  layout = "default"
}: PageHeaderProps) {
  const headerRef = useRef<HTMLElement>(null);

  // Publish the sticky header's height so other sticky elements (e.g. the diff
  // file switcher) can pin themselves directly below it instead of being hidden
  // underneath. The breadcrumb can wrap to two lines on mobile, so measure it
  // rather than hardcoding an offset.
  useEffect(() => {
    const element = headerRef.current;
    if (!element || typeof ResizeObserver === "undefined") {
      return;
    }

    const root = document.documentElement;
    const update = () => {
      root.style.setProperty(
        "--page-header-height",
        `${element.offsetHeight}px`
      );
    };

    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);

    return () => {
      observer.disconnect();
      root.style.removeProperty("--page-header-height");
    };
  }, []);

  const hasActions = Boolean(primaryAction) || Boolean(actions && actions.length > 0);
  const isTabs = layout === "tabs";

  return (
    <header
      className={cn(
        "sticky top-0 z-30 flex border-b border-slate-200 dark:border-zinc-800 bg-white/95 dark:bg-zinc-950/95 backdrop-blur",
        isTabs
          ? cn(
              // One row at every breakpoint with a fixed height when no second
              // title line is present, so the tab bar under it sits at the exact
              // same vertical offset whether or not the active tab contributes an
              // action button.
              "mb-1.5 min-h-[3.25rem] shrink-0 flex-row items-center justify-between gap-2 sm:gap-3",
              title ? "py-2.5" : "h-[3.25rem] py-0"
            )
          : "mb-4 flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3",
        className
      )}
      data-layout={layout}
      ref={headerRef}
    >
      <div className={cn("min-w-0", isTabs ? "flex-1 [&_ol]:flex-nowrap" : "sm:flex-1")}>
        {breadcrumb}
        {title ? <div className="mt-1 min-w-0">{title}</div> : null}
      </div>
      {hasActions ? (
        <div
          className={cn(
            "flex items-center gap-2",
            isTabs ? "shrink-0 flex-nowrap" : "flex-wrap sm:flex-nowrap sm:shrink-0"
          )}
        >
          {primaryAction}
          {actions && actions.length > 0 ? (
            <ActionMenu items={actions} label={menuLabel} />
          ) : null}
        </div>
      ) : null}
    </header>
  );
}
