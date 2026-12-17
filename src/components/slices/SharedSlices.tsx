import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";

import { useSharedSlices } from "../../lib/permissions";
import { toSliceRouteParams } from "../../lib/sliceRoutes";
import { seedSliceCache } from "../../queries/slices";
import { VisibilityBadge, formatPathPreview } from "./SlicePageParts";

/**
 * Slices other accounts shared with the signed-in person or agent
 * (design/26_slice_members.md), with their role on each. Nothing shows when
 * none are shared or the server does not support it.
 */
export function SharedSlices() {
  const queryClient = useQueryClient();
  const sharedQuery = useSharedSlices();
  const shared = (sharedQuery.data ?? []).filter((item) => item.slice?.ref);
  useEffect(() => {
    if (sharedQuery.data?.length) {
      seedSliceCache(
        queryClient,
        sharedQuery.data.map((item) => item.slice),
        sharedQuery.dataUpdatedAt
      );
    }
  }, [queryClient, sharedQuery.data, sharedQuery.dataUpdatedAt]);
  if (shared.length === 0) {
    return null;
  }
  return (
    <section>
      <div className="flex items-center gap-1.5">
        <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">Shared with you</h2>
        <span className="rounded-full bg-slate-100 px-1.5 py-px text-[11px] font-medium tabular-nums text-slate-600 dark:bg-zinc-800 dark:text-zinc-400">
          {shared.length}
        </span>
      </div>
      <ul className="mt-3 divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm shadow-slate-200/50 dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900 dark:shadow-black/50">
        {shared.map(({ slice, role }) => {
          const ref = slice!.ref!;
          const params = toSliceRouteParams(ref);
          const includedPaths = slice?.definition?.includedPaths ?? [];
          const pathPreview = includedPaths.length > 0 ? formatPathPreview(includedPaths) : "";
          const rowBody = (
            <>
              <span className="min-w-0 flex-1 sm:flex sm:items-baseline sm:gap-3">
                <span className="block truncate text-sm font-medium text-zinc-950 transition group-hover:text-sky-700 dark:text-zinc-50 dark:group-hover:text-sky-300">
                  {ref.account}/{ref.slice}
                </span>
                {pathPreview ? (
                  <span className="mt-0.5 block truncate font-mono text-xs text-slate-500 dark:text-zinc-400 sm:mt-0">
                    {pathPreview}
                  </span>
                ) : null}
              </span>
              <span className="flex shrink-0 items-center gap-1.5">
                <VisibilityBadge visibility={slice?.definition?.visibility} />
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700 dark:bg-zinc-800 dark:text-zinc-300">
                  {role}
                </span>
                {params ? (
                  <span
                    aria-hidden="true"
                    className="text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-slate-500 dark:text-zinc-700 dark:group-hover:text-zinc-400"
                  >
                    ›
                  </span>
                ) : null}
              </span>
            </>
          );
          return (
            <li key={`${ref.account}/${ref.slice}`}>
              {params ? (
                <Link
                  aria-label={`${ref.account}/${ref.slice}`}
                  className="group flex items-start justify-between gap-3 px-4 py-3 transition hover:bg-slate-50 dark:hover:bg-zinc-950 sm:items-center"
                  params={params as never}
                  to="/slices/$account/$slice"
                >
                  {rowBody}
                </Link>
              ) : (
                <div className="flex items-start justify-between gap-3 px-4 py-3 sm:items-center">
                  {rowBody}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
