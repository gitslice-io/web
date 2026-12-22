import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearch } from "@tanstack/react-router";

import type { Slice } from "../../api/types";
import { useApi } from "../../api/useApi";
import { isHomeSlice } from "../../lib/sliceOrder";
import { toSliceRouteParams } from "../../lib/sliceRoutes";
import { canAdmin, membershipFor } from "../../lib/accounts";
import { seedSliceCache, slicesListKey } from "../../queries/slices";
import { useSelection } from "../../state/selection";
import { InfoPopover } from "../ui/InfoPopover";
import { MonorepoCard } from "./MonorepoCard";
import {
  SliceLoadingBlock,
  SliceNotice,
  VisibilityBadge,
  formatPathPreview,
  getErrorMessage,
  sliceDisplayName
} from "./SlicePageParts";

interface SlicesSearch {
  account?: string;
}

const PAGE_SIZE = 100;

export function SlicesList() {
  const api = useApi();
  const queryClient = useQueryClient();
  const selection = useSelection();
  const search = useSearch({ strict: false }) as SlicesSearch;
  const explicitAccount = (search.account || "").trim();
  // The account picked in the top bar's switcher, or ?account= to look at one.
  const effectiveAccount = (explicitAccount || selection.activeAccount || selection.account || "").trim();
  const activeMembership = membershipFor(selection.memberships, effectiveAccount);
  const isPersonalContext = !explicitAccount && (activeMembership?.kind ?? "personal") === "personal";
  // Only the active account's slices: agents and organizations are a switch
  // away in the top bar, each with its own list.
  const slicesQuery = useQuery({
    enabled: Boolean(effectiveAccount),
    queryKey: slicesListKey(effectiveAccount),
    queryFn: () => listAllSlices(api, effectiveAccount)
  });
  const slices = slicesQuery.data ?? [];
  useEffect(() => {
    if (slicesQuery.data?.length) {
      seedSliceCache(queryClient, slicesQuery.data, slicesQuery.dataUpdatedAt);
    }
  }, [queryClient, slicesQuery.data, slicesQuery.dataUpdatedAt]);
  const homeSlice = slices.find((slice) => isHomeSlice(slice));
  const viewSlices = homeSlice ? slices.filter((slice) => slice !== homeSlice) : slices;
  const showEmptyStarterLink =
    isPersonalContext &&
    slicesQuery.isSuccess &&
    viewSlices.length === 0 &&
    !homeSlice?.lastActivityAt &&
    (selection.memberships?.length ?? 1) <= 1;

  return (
    <div className="grid gap-8">
      {showEmptyStarterLink ? (
        <p className="text-xs leading-5 text-slate-600 dark:text-zinc-400">
          New to Gitslice?{" "}
          <Link
            className="font-medium text-zinc-950 underline decoration-slate-300 underline-offset-4 hover:decoration-zinc-950 dark:text-zinc-50 dark:decoration-zinc-600 dark:hover:decoration-zinc-50"
            to="/doc"
          >
            Try a 60-second lazy workspace on the Linux kernel →
          </Link>
        </p>
      ) : null}

      {homeSlice && effectiveAccount ? (
        <MonorepoCard account={effectiveAccount} homeSlice={homeSlice} />
      ) : null}

      <section>
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-1.5">
            <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
              {isPersonalContext ? "Slices" : `Slices in ${effectiveAccount}`}
            </h2>
            {!slicesQuery.isLoading && viewSlices.length > 0 ? (
              <span className="rounded-full bg-slate-100 px-1.5 py-px text-[11px] font-medium tabular-nums text-slate-600 dark:bg-zinc-800 dark:text-zinc-400">
                {viewSlices.length}
              </span>
            ) : null}
            {effectiveAccount ? (
              <InfoPopover docHash="core-primitives" docSection="concepts" label="About Slices">
                Slices are focused folder views and permission boundaries over your files in{" "}
                <span className="whitespace-nowrap font-mono">//{effectiveAccount}</span>—for scoped
                checkouts, selective sharing, or Git mirrors.
              </InfoPopover>
            ) : null}
          </div>
          {canAdmin(activeMembership) ? (
            <Link
              className="inline-flex shrink-0 items-center justify-center rounded-md bg-zinc-950 px-2.5 py-1 text-xs font-semibold text-white transition hover:bg-zinc-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2 active:scale-[0.98] dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white dark:focus-visible:ring-offset-zinc-950"
              search={{ account: effectiveAccount }}
              to="/slices/new"
            >
              New slice
            </Link>
          ) : null}
        </div>

        <div className="mt-3">
          {selection.isLoading ? (
            <SliceLoadingBlock />
          ) : selection.error ? (
            <SliceNotice title="Could not load your home account" tone="error">
              {getErrorMessage(selection.error)}
            </SliceNotice>
          ) : !effectiveAccount ? (
            <SliceNotice title="Select an account">
              Your signed-in session did not return a home account.
            </SliceNotice>
          ) : slicesQuery.isLoading ? (
            <SliceLoadingBlock />
          ) : slicesQuery.isError ? (
            <SliceNotice title="Could not load slices" tone="error">
              {getErrorMessage(slicesQuery.error)}
            </SliceNotice>
          ) : slices.length === 0 ? (
            <SliceNotice title="No slices yet">
              {effectiveAccount} has no slices yet. Slices are focused folder views and permission
              boundaries over your files.
            </SliceNotice>
          ) : viewSlices.length === 0 ? (
            <SliceNotice title="No scoped slices yet">
              Browse all files in{" "}
              <span className="whitespace-nowrap font-mono">//{effectiveAccount}</span> above.
              Slices are focused folder views and permission boundaries over your files—create one
              to scope checkouts, share specific folders, or mirror a folder to Git.
            </SliceNotice>
          ) : (
            <ul className="divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm shadow-slate-200/50 dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900 dark:shadow-black/50">
              {viewSlices.map((slice) => {
                const sliceId = slice.id ?? "";
                const routeParams = toSliceRouteParams(slice.ref);
                const name = formatHomeSliceName(slice);
                const description = (slice.description ?? "").trim();
                const paths = slice.definition?.includedPaths ?? [];
                const body = (
                  <>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-zinc-950 dark:text-zinc-50">
                        {name}
                      </span>
                      {description ? (
                        <span className="mt-1 line-clamp-1 text-xs leading-5 text-slate-600 dark:text-zinc-300 sm:line-clamp-2">
                          {description}
                        </span>
                      ) : null}
                      {paths.length > 0 ? (
                        <span className="mt-1 block truncate font-mono text-xs text-slate-500 dark:text-zinc-400">
                          {formatPathPreview(paths)}
                        </span>
                      ) : null}
                    </span>
                    <span className="flex shrink-0 items-center gap-2 pt-0.5">
                      <VisibilityBadge visibility={slice.definition?.visibility} />
                      {routeParams ? (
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
                  <li key={sliceId || name}>
                    {routeParams ? (
                      <Link
                        className="group flex items-start justify-between gap-3 px-4 py-3 transition hover:bg-slate-50 dark:hover:bg-zinc-950"
                        params={routeParams}
                        to="/slices/$account/$slice"
                      >
                        {body}
                      </Link>
                    ) : (
                      <div className="flex items-start justify-between gap-3 px-4 py-3">{body}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}

async function listAllSlices(api: ReturnType<typeof useApi>, account: string) {
  const slices: Slice[] = [];
  let cursor = "";

  do {
    const response = await api.listSlices({
      account,
      cursor,
      pageSize: PAGE_SIZE
    });

    slices.push(...(response.slices ?? []));
    cursor = response.nextCursor ?? "";
  } while (cursor);

  return slices;
}

function formatHomeSliceName(slice: Slice) {
  const account = slice.ref?.account;
  const slug = slice.ref?.slice;
  if (account && slug) {
    return `${account}/${slug}`;
  }
  return sliceDisplayName(slice);
}
