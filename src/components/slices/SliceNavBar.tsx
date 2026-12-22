import { Link } from "@tanstack/react-router";
import { useEffect, useLayoutEffect, useRef } from "react";

import { cn } from "../../lib/cn";

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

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

  // Each tab is its own route, so the bar remounts on every switch and its
  // horizontal scroll resets. Adjust before paint on narrow screens so the
  // active tab is in view without a visible post-paint jump.
  useIsomorphicLayoutEffect(() => {
    const nav = navRef.current;
    const current = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !current || nav.scrollWidth <= nav.clientWidth) {
      return;
    }
    const navBox = nav.getBoundingClientRect();
    const tabBox = current.getBoundingClientRect();
    if (tabBox.left < navBox.left || tabBox.right > navBox.right) {
      nav.scrollLeft += tabBox.left - navBox.left - (navBox.width - tabBox.width) / 2;
    }
  }, [active, showSettings]);

  if (!account || !slice) {
    return null;
  }
  const sliceLabel = `${account}/${slice}`;
  const params = { account, slice };

  const tabClass = (isActive: boolean) =>
    cn(
      "inline-flex shrink-0 items-center gap-1.5 border-b-2 px-1.5 py-1.5 text-[13px] font-medium transition whitespace-nowrap sm:px-3 sm:text-sm",
      isActive
        ? "border-zinc-950 text-zinc-950 dark:border-zinc-50 dark:text-zinc-50"
        : "border-transparent text-slate-600 hover:border-slate-300 hover:text-zinc-950 dark:text-zinc-400 dark:hover:border-zinc-700 dark:hover:text-zinc-100"
    );

  return (
    <nav
      aria-label="Slice navigation"
      ref={navRef}
      className={cn(
        "mb-2 flex items-center gap-0.5 overflow-x-auto overscroll-x-contain border-b border-slate-200 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden dark:border-zinc-800 sm:gap-1",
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
