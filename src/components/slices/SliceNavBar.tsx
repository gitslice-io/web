import { Link } from "@tanstack/react-router";

import { cn } from "../../lib/cn";

export type SliceNavTab = "code" | "changesets" | "issues" | "releases" | "settings";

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
  if (!account || !slice) {
    return null;
  }
  const sliceLabel = `${account}:${slice}`;
  const params = { account, slice };

  const tabClass = (isActive: boolean) =>
    cn(
      "inline-flex shrink-0 items-center gap-1.5 border-b-2 px-2.5 py-2 text-sm font-medium transition whitespace-nowrap sm:px-3",
      isActive
        ? "border-zinc-950 text-zinc-950 dark:border-zinc-50 dark:text-zinc-50"
        : "border-transparent text-slate-600 hover:border-slate-300 hover:text-zinc-950 dark:text-zinc-400 dark:hover:border-zinc-700 dark:hover:text-zinc-100"
    );

  return (
    <nav
      aria-label="Slice navigation"
      className={cn(
        "mb-3 flex items-center gap-0.5 overflow-x-auto border-b border-slate-200 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden dark:border-zinc-800 sm:gap-1",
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
