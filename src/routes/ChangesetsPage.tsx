import { useInfiniteQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";

import { useApi } from "../api/useApi";
import { useAppAuth } from "../auth/AppAuthProvider";
import { Breadcrumb, type Crumb } from "../components/Breadcrumb";
import { PageHeader } from "../components/PageHeader";
import { SliceNavBar } from "../components/slices/SliceNavBar";
import {
  SliceLoadingBlock,
  SliceNotice,
  getErrorMessage
} from "../components/slices/SlicePageParts";
import { Button } from "../components/ui/Button";
import { cn } from "../lib/cn";
import { useSlicePermissions } from "../lib/permissions";
import { sliceBreadcrumbItems } from "../lib/sliceRoutes";
import { changesetsListQuery } from "../queries/changesets";
import { useSelection } from "../state/selection";
import {
  ChangesetsTable,
  type ChangesetsQueryKey
} from "./changesets-list/ChangesetsTable";
import {
  evaluateListTriage,
  matchesOpenTriageFilter,
  type ListTriageInfo,
  type OpenTriageFilter
} from "./changesets-list/changesetListReadiness";
import {
  ChangesetsToolbar,
  MissingSliceState
} from "./changesets-list/ChangesetsToolbar";
import { parseStatusTab, type StatusTab } from "../lib/changesetFilters";
import { parseSliceSearch } from "./stackPageUtils";

export function ChangesetsPage() {
  const api = useApi();
  const { isLoaded, isSignedIn } = useAppAuth();
  const { accounts: viewerAccounts } = useSelection();
  const canManage = Boolean(isLoaded && isSignedIn);
  const navigate = useNavigate();
  // Validated by the route (searchSchemas): the slice, the status group (open
  // when absent) and the typed text.
  const search = useSearch({ from: "/publicApp/changesets" });
  const sliceRef = parseSliceSearch(search.slice);
  const slicePermissions = useSlicePermissions(sliceRef ?? undefined);
  const account = sliceRef?.account ?? "";
  const slice = sliceRef?.slice ?? "";
  // Which changesets to list lives in the URL, so a view can be shared.
  const tab = parseStatusTab(search.status);
  const typed = search.q ?? "";
  const queryKey = useMemo<ChangesetsQueryKey>(
    () => ["changesets", account, slice],
    [account, slice]
  );

  const changesetsQuery = useInfiniteQuery({
    ...changesetsListQuery(api, { account, slice }, tab, typed),
    // Wait for Clerk before fetching so a signed-in user's token is attached on
    // the first request (this public page renders before auth resolves). See
    // ChangesetDetailPage for the same reasoning.
    enabled: Boolean(isLoaded && account && slice),
    // Keep the list on screen, dimmed, only when switching status/search within
    // the same slice so navigating to another slice never flashes stale rows.
    placeholderData: (previousData, previousQuery) =>
      previousQuery?.queryKey[1] === account && previousQuery?.queryKey[2] === slice
        ? previousData
        : undefined
  });

  // The server's order: most recently updated first, page after page.
  const changesets = useMemo(
    () => changesetsQuery.data?.pages.flatMap((page) => page.changesets ?? []) ?? [],
    [changesetsQuery.data?.pages]
  );
  const urlTriage: OpenTriageFilter = search.triage ?? "all";
  const [triageFilter, setTriageFilter] = useState<OpenTriageFilter>(urlTriage);
  useEffect(() => {
    setTriageFilter(tab === "open" ? urlTriage : "all");
  }, [account, slice, tab, urlTriage]);

  const selectTriageFilter = (next: OpenTriageFilter) => {
    setTriageFilter(next);
    void navigate({
      replace: true,
      resetScroll: false,
      search: {
        slice: search.slice,
        status: tab === "open" ? undefined : tab,
        q: typed.trim() === "" ? undefined : typed,
        triage: next === "all" ? undefined : next
      },
      to: "/changesets"
    });
  };

  const viewer = useMemo(
    () => (viewerAccounts[0] ? { account: viewerAccounts[0] } : undefined),
    [viewerAccounts]
  );

  const triageById = useMemo(() => {
    const map = new Map<string, ListTriageInfo>();
    for (const cs of changesets) {
      if (cs.id) {
        map.set(cs.id, evaluateListTriage(cs, viewer));
      }
    }
    return map;
  }, [changesets, viewer]);

  const triageCounts = useMemo(() => {
    let ready = 0;
    let failing = 0;
    let needsReview = 0;
    let mine = 0;
    for (const cs of changesets) {
      const triage = (cs.id ? triageById.get(cs.id) : undefined) ?? evaluateListTriage(cs, viewer);
      if (triage.isReadyToMerge) ready++;
      if (triage.hasFailedCI) failing++;
      if (triage.isNeedsReview) needsReview++;
      if (matchesOpenTriageFilter(cs, triage, "mine", viewerAccounts)) mine++;
    }
    return { ready, failing, needsReview, mine };
  }, [changesets, triageById, viewer, viewerAccounts]);

  const activeTriageFilter: OpenTriageFilter = tab === "open" ? triageFilter : "all";
  const visibleChangesets = useMemo(() => {
    if (activeTriageFilter === "all") {
      return changesets;
    }
    return changesets.filter((cs) => {
      const triage = (cs.id ? triageById.get(cs.id) : undefined) ?? evaluateListTriage(cs, viewer);
      return matchesOpenTriageFilter(cs, triage, activeTriageFilter, viewerAccounts);
    });
  }, [activeTriageFilter, changesets, triageById, viewer, viewerAccounts]);

  const showTriageBar =
    tab === "open" &&
    changesets.length > 0 &&
    (triageCounts.failing > 0 ||
      triageCounts.needsReview > 0 ||
      (triageCounts.ready > 0 && triageCounts.ready < changesets.length) ||
      (triageCounts.mine > 0 && triageCounts.mine < changesets.length) ||
      activeTriageFilter !== "all");

  const filtered = tab !== "open" || typed.trim() !== "";
  const queryError = changesetsQuery.error;
  const loadMoreFailed = changesetsQuery.isFetchNextPageError;

  // A tab is a place to go back to, so choosing one adds a history entry;
  // typing only refines the one you are on.
  const setView = (next: { status?: StatusTab; q?: string }, replace: boolean) =>
    void navigate({
      replace,
      resetScroll: false,
      search: (prev) => {
        const status = next.status ?? parseStatusTab(prev.status);
        const q = next.q ?? (prev.q ?? "");
        return {
          ...prev,
          // Open and no text are the defaults, and keep the address clean.
          status: status === "open" ? undefined : status,
          q: q.trim() === "" ? undefined : q,
          triage: status === "open" ? prev.triage : undefined
        };
      },
      to: "/changesets"
    });

  const breadcrumbItems: Crumb[] = [{ label: "Home", to: "/" }];
  if (sliceRef) {
    breadcrumbItems.push(...sliceBreadcrumbItems(sliceRef, viewerAccounts));
  } else {
    breadcrumbItems.push({ label: "Changesets" });
  }

  const triageChips = (
    [
      { id: "ready", label: "Ready to submit", count: triageCounts.ready, show: triageCounts.ready > 0 || activeTriageFilter === "ready", tone: "emerald" },
      { id: "failing", label: "Failing CI", count: triageCounts.failing, show: triageCounts.failing > 0 || activeTriageFilter === "failing", tone: "rose" },
      { id: "needs_review", label: "Needs approval", count: triageCounts.needsReview, show: triageCounts.needsReview > 0 || activeTriageFilter === "needs_review", tone: "amber" },
      { id: "mine", label: "Mine", count: triageCounts.mine, show: triageCounts.mine > 0 || activeTriageFilter === "mine", tone: "neutral" }
    ] as const
  ).filter((chip) => chip.show);

  return (
    <section className="mx-auto w-full max-w-[100rem]">
      {sliceRef ? (
        <h1 className="sr-only">
          {account}:{slice} Changesets
        </h1>
      ) : null}
      <PageHeader
        breadcrumb={<Breadcrumb items={breadcrumbItems} />}
        layout={sliceRef ? "tabs" : "default"}
        title={
          sliceRef ? undefined : (
            <h1 className="truncate text-base font-semibold tracking-normal text-zinc-950 dark:text-zinc-50 sm:text-lg">
              Changesets
            </h1>
          )
        }
      />
      {sliceRef ? (
        <SliceNavBar
          account={account}
          active="changesets"
          showSettings={slicePermissions.canAdmin}
          slice={slice}
        />
      ) : null}
      {!sliceRef ? (
        <p className="mb-4 text-sm leading-6 text-slate-600 dark:text-zinc-400">
          Open a slice and use its Changesets tab to see the slice-scoped review queue.
        </p>
      ) : null}
      <div className="mt-0">
        {!sliceRef ? (
          <MissingSliceState
            navigateToChangeset={(id) => {
              void navigate({ params: { id }, to: "/cs/$id" });
            }}
          />
        ) : (
          <>
            <ChangesetsToolbar
              onSearch={(q) => setView({ q }, true)}
              onTab={(status) => setView({ status }, false)}
              tab={tab}
              typed={typed}
            />
            {!isLoaded || changesetsQuery.isPending ? (
              <SliceLoadingBlock />
            ) : changesetsQuery.isError && !changesetsQuery.data ? (
              <SliceNotice title="Could not load changesets" tone="error">
                {getErrorMessage(queryError)}
              </SliceNotice>
            ) : changesets.length === 0 ? (
              <SliceNotice title={filtered ? "No changesets match." : "No changesets for this slice yet."}>
                {filtered ? (
                  <>
                    Nothing in {tab === "all" ? "any status" : `the ${tab} changesets`}
                    {typed.trim() ? ` matches "${typed.trim()}"` : ""}.{" "}
                    <button
                      className="font-medium text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
                      onClick={() => setView({ status: "all", q: "" }, false)}
                      type="button"
                    >
                      Show all changesets
                    </button>
                  </>
                ) : (
                  "New changesets created from the slice workspace will appear here."
                )}
              </SliceNotice>
            ) : (
              <div className={cn("transition-opacity", changesetsQuery.isPlaceholderData && "opacity-60")}>
                {showTriageBar && triageChips.length > 0 ? (
                  <div
                    aria-label="Quick triage filters"
                    className="mb-2.5 flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                    role="group"
                  >
                    {triageChips.map((chip) => {
                      const pressed = activeTriageFilter === chip.id;
                      const activeClass =
                        chip.tone === "rose"
                          ? "border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200"
                          : chip.tone === "emerald"
                            ? "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200"
                            : chip.tone === "amber"
                              ? "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200"
                              : "border-slate-300 bg-slate-100 text-zinc-950 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-50";
                      return (
                        <button
                          aria-pressed={pressed}
                          className={cn(
                            "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-medium transition",
                            pressed
                              ? activeClass
                              : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-zinc-950 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:border-zinc-700 dark:hover:text-zinc-100"
                          )}
                          key={chip.id}
                          onClick={() =>
                            selectTriageFilter(activeTriageFilter === chip.id ? "all" : chip.id)
                          }
                          type="button"
                        >
                          <span>{chip.label}</span>
                          <span className="rounded-full bg-black/5 px-1.5 text-[11px] tabular-nums dark:bg-white/10">
                            {chip.count}
                          </span>
                        </button>
                      );
                    })}
                    {activeTriageFilter !== "all" ? (
                      <button
                        className="shrink-0 whitespace-nowrap rounded-full px-2 py-1 text-xs font-medium text-slate-500 transition hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-100"
                        onClick={() => selectTriageFilter("all")}
                        type="button"
                      >
                        Clear
                      </button>
                    ) : null}
                  </div>
                ) : null}
                {visibleChangesets.length === 0 ? (
                  <SliceNotice title="No open changesets match this filter.">
                    <button
                      className="font-medium text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
                      onClick={() => selectTriageFilter("all")}
                      type="button"
                    >
                      Show all open changesets
                    </button>
                  </SliceNotice>
                ) : (
                  <ChangesetsTable
                    api={api}
                    canManage={canManage}
                    changesets={visibleChangesets}
                    queryKey={queryKey}
                    tab={tab}
                    triageById={triageById}
                    viewer={viewer}
                  />
                )}
                <div className="mt-3 flex items-center justify-between gap-3 text-sm text-slate-500 dark:text-zinc-400">
                  <span>
                    {activeTriageFilter !== "all"
                      ? `${visibleChangesets.length} of ${changesets.length} ${changesets.length === 1 ? "changeset" : "changesets"}`
                      : `${changesets.length} ${changesets.length === 1 ? "changeset" : "changesets"}`}
                    {changesetsQuery.hasNextPage ? " so far" : ""}
                  </span>
                  {changesetsQuery.hasNextPage ? (
                    <Button
                      disabled={changesetsQuery.isFetchingNextPage}
                      onClick={() => void changesetsQuery.fetchNextPage()}
                      size="md"
                    >
                      {changesetsQuery.isFetchingNextPage ? "Loading…" : "Show more"}
                    </Button>
                  ) : null}
                </div>
                {loadMoreFailed ? (
                  <div className="mt-3">
                    <SliceNotice title="Could not load more changesets" tone="error">
                      {getErrorMessage(queryError)}
                    </SliceNotice>
                  </div>
                ) : null}
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
