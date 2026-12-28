import { Link } from "@tanstack/react-router";
import { useEffect, useLayoutEffect, useRef } from "react";

import { cn } from "../../lib/cn";

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

// Preserve the horizontal scroll offset when switching tabs within the same
// slice so narrow screens don't jump back to scrollLeft=0 on adjacent tabs.
let lastNavScroll: { key: string; left: number } | null = null;

export type SliceNavTab = "code" | "automations" | "access" | "changesets" | "issues" | "releases" | "settings";

export function SliceNavBar({
  account,
  active,
  className,
  showSettings = false,
  slice
}: {
  account: string;
  active: SliceNavTab;
  className?: string;
  showSettings?: boolean;
  slice: string;
}) {
  const navRef = useRef<HTMLElement>(null);
  const sliceKey = account && slice ? `${account}/${slice}` : "";

  // Each tab is its own route, so the bar remounts on every switch and its
  // horizontal scroll resets. Restore the previous offset for the same slice
  // first, then adjust before paint if the active tab is clipped.
  useIsomorphicLayoutEffect(() => {
    const nav = navRef.current;
    const current = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !current) {
      return;
    }
    if (lastNavScroll && lastNavScroll.key === sliceKey) {
      nav.scrollLeft = lastNavScroll.left;
    }
    if (nav.scrollWidth <= nav.clientWidth) {
      return;
    }
    const navBox = nav.getBoundingClientRect();
    const tabBox = current.getBoundingClientRect();
    if (tabBox.left < navBox.left || tabBox.right > navBox.right) {
      nav.scrollLeft += tabBox.left - navBox.left - (navBox.width - tabBox.width) / 2;
    }
    lastNavScroll = { key: sliceKey, left: nav.scrollLeft };
  }, [active, showSettings, sliceKey]);

  if (!account || !slice) {
    return null;
  }
  const sliceLabel = `${account}/${slice}`;
  const params = { account, slice };

  const tabClass = (isActive: boolean) =>
    cn(
      "inline-flex shrink-0 items-center gap-1.5 rounded-t border-b-2 px-2 py-2 text-xs font-medium whitespace-nowrap transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sky-500 sm:px-3 sm:text-sm",
      isActive
        ? "border-zinc-950 text-zinc-950 dark:border-zinc-50 dark:text-zinc-50"
        : "border-transparent text-slate-600 hover:border-slate-300 hover:text-zinc-950 dark:text-zinc-400 dark:hover:border-zinc-700 dark:hover:text-zinc-100"
    );

  return (
    <nav
      aria-label="Slice navigation"
      onScroll={(event) => {
        if (sliceKey) {
          lastNavScroll = { key: sliceKey, left: event.currentTarget.scrollLeft };
        }
      }}
      ref={navRef}
      className={cn(
        "mb-2 flex shrink-0 items-center gap-0.5 overflow-x-auto overscroll-x-contain border-b border-slate-200 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden dark:border-zinc-800 sm:gap-1",
        className
      )}
    >
      <Link
        aria-current={active === "code" ? "page" : undefined}
        className={tabClass(active === "code")}
        params={params}
        to="/slices/$account/$slice"
      >
        Code
      </Link>
      <Link
        aria-current={active === "changesets" ? "page" : undefined}
        className={tabClass(active === "changesets")}
        search={{ slice: sliceLabel }}
        to="/changesets"
      >
        Changesets
      </Link>
      <Link
        aria-current={active === "issues" ? "page" : undefined}
        className={tabClass(active === "issues")}
        params={params}
        to="/slices/$account/$slice/issues"
      >
        Issues
      </Link>
      <Link
        aria-current={active === "releases" ? "page" : undefined}
        className={tabClass(active === "releases")}
        params={params}
        to="/slices/$account/$slice/releases"
      >
        Releases
      </Link>
      {(["automations", "access"] as const).map((view) => (
        <Link
          key={view}
          aria-current={active === view ? "page" : undefined}
          className={tabClass(active === view)}
          params={params}
          search={{ sliceView: view }}
          to="/slices/$account/$slice"
        >
          {view === "automations" ? "Automations" : "Access"}
        </Link>
      ))}
      {showSettings ? (
        <Link
          aria-current={active === "settings" ? "page" : undefined}
          className={tabClass(active === "settings")}
          params={params}
          to="/slices/$account/$slice/settings"
        >
          Settings
        </Link>
      ) : null}
    </nav>
  );
}
