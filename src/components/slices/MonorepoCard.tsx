import { Link } from "@tanstack/react-router";

import type { Slice } from "../../api/types";
import { cn } from "../../lib/cn";
import { toSliceRouteParams } from "../../lib/sliceRoutes";
import { InfoPopover } from "../ui/InfoPopover";
import { VisibilityBadge } from "./SlicePageParts";

interface MonorepoCardProps {
  account: string;
  homeSlice: Slice;
  className?: string;
}

export function MonorepoCard({ account, homeSlice, className }: MonorepoCardProps) {
  const homeRouteParams = toSliceRouteParams(homeSlice.ref);
  if (!homeRouteParams) {
    return null;
  }

  return (
    <section
      aria-label="Monorepo"
      className={cn(
        "overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm shadow-slate-200/50 dark:border-zinc-800 dark:bg-zinc-900 dark:shadow-black/50",
        className
      )}
    >
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 flex-1 items-center justify-between gap-2 px-3.5 py-2.5 sm:px-4 sm:py-3">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <Link
              className="group flex min-w-0 items-center gap-2.5 rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-950 dark:focus-visible:outline-zinc-100"
              params={homeRouteParams}
              title={`Browse //${account}`}
              to="/slices/$account/$slice"
            >
              <span
                aria-hidden="true"
                className="flex size-8 shrink-0 items-center justify-center rounded-md bg-slate-100 text-slate-600 transition group-hover:bg-slate-200/80 group-hover:text-zinc-950 dark:bg-zinc-800 dark:text-zinc-300 dark:group-hover:bg-zinc-700 dark:group-hover:text-zinc-50"
              >
                <svg
                  className="size-4"
                  fill="none"
                  stroke="currentColor"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="1.75"
                  viewBox="0 0 24 24"
                >
                  <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
                </svg>
              </span>
              <span className="sr-only">{`Browse //${account}`}</span>
              <span aria-hidden="true" className="min-w-0">
                <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <span className="text-sm font-semibold text-zinc-950 transition group-hover:text-sky-700 dark:text-zinc-50 dark:group-hover:text-sky-300">
                    All files
                  </span>
                  <span className="truncate font-mono text-xs font-medium text-slate-500 transition group-hover:text-sky-700 dark:text-zinc-400 dark:group-hover:text-sky-300">
                    //{account}
                  </span>
                  <span className="shrink-0 text-xs text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-zinc-950 dark:text-zinc-500 dark:group-hover:text-zinc-100">
                    →
                  </span>
                </span>
                <span className="mt-0.5 block truncate text-xs text-slate-500 dark:text-zinc-400">
                  Every file in this account · scoped slices below
                </span>
              </span>
            </Link>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <VisibilityBadge visibility={homeSlice.definition?.visibility} />
            <InfoPopover docSection="concepts" label="About Monorepo">
              Every file in <span className="whitespace-nowrap font-mono">//{account}</span> lives
              in one unified source tree. Checks, automations, path owners, and secrets attach to
              folders inside it.
            </InfoPopover>
          </div>
        </div>

        <div className="flex items-center gap-4 border-t border-slate-100 bg-slate-50/70 px-3.5 py-2 text-xs font-medium dark:border-zinc-800/80 dark:bg-zinc-950/50 sm:px-4 lg:shrink-0 lg:border-l lg:border-t-0 lg:bg-transparent lg:py-3 dark:lg:bg-transparent">
          <Link
            className="inline-flex items-center gap-1.5 text-slate-600 transition hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-50"
            search={{ slice: `${account}/${homeRouteParams.slice}` }}
            to="/changesets"
          >
            <svg
              aria-hidden="true"
              className="size-3.5 shrink-0 text-slate-400 dark:text-zinc-500"
              fill="none"
              stroke="currentColor"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="1.75"
              viewBox="0 0 24 24"
            >
              <circle cx="6" cy="6" r="2.5" />
              <circle cx="18" cy="18" r="2.5" />
              <path d="M6 8.5V15a3 3 0 0 0 3 3h6.5" />
            </svg>
            Changesets
          </Link>
          <span aria-hidden="true" className="text-slate-300 dark:text-zinc-700 lg:hidden">
            ·
          </span>
          <Link
            className="inline-flex items-center gap-1.5 text-slate-600 transition hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-50"
            params={homeRouteParams}
            search={{ policy: true }}
            to="/slices/$account/$slice"
          >
            <svg
              aria-hidden="true"
              className="size-3.5 shrink-0 text-slate-400 dark:text-zinc-500"
              fill="none"
              stroke="currentColor"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="1.75"
              viewBox="0 0 24 24"
            >
              <path d="M12 3 5 6v6c0 4.5 3 7.5 7 9 4-1.5 7-4.5 7-9V6Z" />
            </svg>
            Folder policy
          </Link>
        </div>
      </div>
    </section>
  );
}
