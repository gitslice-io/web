import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";

import type { Slice } from "../api/types";
import { useApi } from "../api/useApi";
import { useAppAuth } from "../auth/AppAuthProvider";
import { Breadcrumb } from "../components/Breadcrumb";
import { useWatchScope } from "../components/LiveEventsProvider";
import { PageHeader } from "../components/PageHeader";
import { SliceTabHeader } from "../components/slices/SliceTabHeader";
import {
  SliceLoadingBlock,
  SliceNotice,
  getErrorMessage
} from "../components/slices/SlicePageParts";
import { Button, buttonClassName } from "../components/ui/Button";
import { cn } from "../lib/cn";
import { normalizeMemberships } from "../lib/accounts";
import { resolveChangesetPermissions, useSharedSlices, useSlicePermissions } from "../lib/permissions";
import { isHomeSlice } from "../lib/sliceOrder";
import { changesetsListQuery } from "../queries/changesets";
import { accountSlicesListQuery } from "../queries/inbox";
import { sliceRefQuery } from "../queries/slices";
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
  MissingSliceState,
  type ToolbarFilterOption
} from "./changesets-list/ChangesetsToolbar";
import {
  isAllAccessibleTarget,
  parseStatusTab,
  type ChangesetsListTarget,
  type StatusTab
} from "../lib/changesetFilters";
import { parseSliceSearch } from "./stackPageUtils";

const HOME_EXACT_OPTION = "__home_exact__";

export function ChangesetsPage() {
  const api = useApi();
  const { initialSignedIn, isLoaded, isSignedIn } = useAppAuth();
  const { accounts: viewerAccounts, activeAccount, account: personalAccount, memberships, subjectId } = useSelection();
  const signedIn = Boolean(isLoaded && isSignedIn);
  const effectivelySignedIn = isLoaded ? Boolean(isSignedIn) : Boolean(initialSignedIn);
  const shared = useSharedSlices(signedIn);
  const navigate = useNavigate();

  // Three coherent scopes:
  // 1. Top-level `/changesets` (no ?slice=): cross-account personal inbox across
  //    all accounts + shared slices (optionally narrowed by ?account=).
  // 2. `<account>/home` (`/changesets?slice=<account>/home`, without ?exact=1):
  //    aggregated changesets across all slices in `<account>`.
  // 3. `<account>/<slice>` (non-home, or home with ?exact=1): single-slice list.
  const search = useSearch({ from: "/publicApp/changesets" });
  const sliceRef = parseSliceSearch(search.slice);
  const account = sliceRef?.account ?? "";
  const slice = sliceRef?.slice ?? "";
  const exactHome = Boolean(search.exact);
  const isHomeSliceView = Boolean(sliceRef && slice === "home");
  const isHomeAggregated = Boolean(isHomeSliceView && !exactHome);
  const inboxAccountFilter = !sliceRef ? (search.account ?? "").trim() : "";
  const isCrossAccountInbox = Boolean(!sliceRef && effectivelySignedIn);
  const isAggregatedList = isCrossAccountInbox || isHomeAggregated;

  const resolved = useQuery({
    ...sliceRefQuery(api, account, slice),
    enabled: Boolean(signedIn && sliceRef && typeof api.resolveSlice === "function"),
    retry: false
  });
  const target = resolved.data ?? sliceRef ?? undefined;
  const slicePermissions = useSlicePermissions(target);

  // Which changesets to list lives in the URL, so a view can be shared.
  const tab = parseStatusTab(search.status);
  const typed = search.q ?? "";
  const selectedAuthor = (search.author ?? "").trim();

  const listTarget = useMemo<ChangesetsListTarget>(() => {
    if (sliceRef) {
      return isHomeAggregated ? { account } : { account, slice };
    }
    if (inboxAccountFilter) {
      return { account: inboxAccountFilter };
    }
    return { allAccessible: true };
  }, [account, inboxAccountFilter, isHomeAggregated, slice, sliceRef]);

  const queryScopeAccount = isAllAccessibleTarget(listTarget) ? "" : (listTarget.account ?? "");
  const queryScopeSlice = isAllAccessibleTarget(listTarget) ? "" : (listTarget.slice ?? "");
  const queryKey = useMemo<ChangesetsQueryKey>(
    () => ["changesets", queryScopeAccount, queryScopeSlice],
    [queryScopeAccount, queryScopeSlice]
  );

  // Fetch slices for the relevant account to power the Slice dropdown and
  // per-row submit permission checks in aggregated views.
  const slicesFetchAccount = sliceRef ? account : inboxAccountFilter;
  const canFetchAccountSlices = Boolean(
    signedIn && slicesFetchAccount && typeof api.listSlices === "function"
  );
  const accountSlicesQuery = useQuery({
    ...accountSlicesListQuery(api, slicesFetchAccount),
    enabled: canFetchAccountSlices
  });

  const accountSlices = useMemo(() => {
    return (accountSlicesQuery.data ?? [])
      .filter((item): item is Slice & { ref: { account: string; slice: string } } =>
        Boolean(item?.ref?.account && item?.ref?.slice)
      )
      .sort((a, b) => Number(isHomeSlice(a)) - Number(isHomeSlice(b)));
  }, [accountSlicesQuery.data]);

  const sliceByRef = useMemo(() => {
    const map = new Map<string, Slice>();
    for (const item of accountSlices) {
      map.set(`${item.ref.account}/${item.ref.slice}`, item);
    }
    for (const grant of shared.data ?? []) {
      const sl = grant.slice;
      if (sl?.ref?.account && sl.ref.slice) {
        const key = `${sl.ref.account}/${sl.ref.slice}`;
        if (!map.has(key)) {
          map.set(key, sl);
        }
      }
    }
    return map;
  }, [accountSlices, shared.data]);

  const changesetsQuery = useInfiniteQuery({
    ...changesetsListQuery(api, listTarget, tab, typed, selectedAuthor),
    // Wait for Clerk before fetching so a signed-in user's token is attached on
    // the first request (this public page renders before auth resolves). See
    // ChangesetDetailPage for the same reasoning.
    enabled: Boolean(isLoaded && (sliceRef ? account && slice : signedIn)),
    // Keep the list on screen, dimmed, only when switching filters within
    // the same scope so navigating across slices/accounts never flashes stale rows.
    placeholderData: (previousData, previousQuery) =>
      previousQuery?.queryKey[1] === queryScopeAccount && previousQuery?.queryKey[2] === queryScopeSlice
        ? previousData
        : undefined
  });

  // The server's order: most recently updated first, page after page.
  const changesets = useMemo(
    () => changesetsQuery.data?.pages.flatMap((page) => page.changesets ?? []) ?? [],
    [changesetsQuery.data?.pages]
  );

  const watchedSliceRefs = useMemo(() => {
    const seen = new Set<string>();
    const refs: { account: string; slice: string }[] = [];
    const add = (a?: string, s?: string) => {
      const acct = (a ?? "").trim();
      const sl = (s ?? "").trim();
      if (!acct || !sl || refs.length >= 16) return;
      const key = `${acct}/${sl}`;
      if (seen.has(key)) return;
      seen.add(key);
      refs.push({ account: acct, slice: sl });
    };
    if (sliceRef) {
      add(sliceRef.account, sliceRef.slice);
      if (isHomeAggregated) {
        for (const item of accountSlices) {
          add(item.ref.account, item.ref.slice);
        }
      }
    } else {
      for (const item of accountSlices) {
        add(item.ref.account, item.ref.slice);
      }
      for (const cs of changesets) {
        add(cs.authoringSlice?.account, cs.authoringSlice?.slice);
      }
    }
    return refs;
  }, [accountSlices, changesets, isHomeAggregated, sliceRef]);

  useWatchScope({
    sliceRefs: watchedSliceRefs,
    enabled: Boolean(signedIn && watchedSliceRefs.length > 0)
  });

  // Account dropdown in cross-account inbox mode (All accounts + viewer accounts + accounts from results/shared).
  const accountOptions = useMemo<ToolbarFilterOption[] | undefined>(() => {
    if (!isCrossAccountInbox) {
      return undefined;
    }
    const accounts = new Set<string>();
    for (const acct of viewerAccounts) {
      const trimmed = acct.trim();
      if (trimmed) accounts.add(trimmed);
    }
    if (inboxAccountFilter) {
      accounts.add(inboxAccountFilter);
    }
    for (const grant of shared.data ?? []) {
      const acct = grant.slice?.ref?.account?.trim();
      if (acct) accounts.add(acct);
    }
    for (const cs of changesets) {
      const acct = cs.authoringSlice?.account?.trim();
      if (acct) accounts.add(acct);
    }
    if (accounts.size <= 1) {
      return undefined;
    }
    const sorted = Array.from(accounts).sort((a, b) => a.localeCompare(b));
    return [
      { value: "", label: "All accounts" },
      ...sorted.map((acct) => ({ value: acct, label: acct }))
    ];
  }, [changesets, inboxAccountFilter, isCrossAccountInbox, shared.data, viewerAccounts]);

  // Slice dropdown:
  // - Inside `<account>/home` or `<account>/<slice>`: All slices in `<account>` + child slices + `home only`.
  // - In cross-account inbox with `?account=`: All slices + slices in that account.
  // - In cross-account inbox (`All accounts`): All slices + slices seen in changesets/shared.
  const sliceOptions = useMemo<ToolbarFilterOption[] | undefined>(() => {
    if (sliceRef) {
      if (!canFetchAccountSlices || accountSlices.length === 0) {
        return undefined;
      }
      const options: ToolbarFilterOption[] = [{ value: "", label: `All slices in ${account}` }];
      const seen = new Set<string>();
      let hasHome = false;
      for (const item of accountSlices) {
        if (isHomeSlice(item)) {
          hasHome = true;
          continue;
        }
        const refStr = `${item.ref.account}/${item.ref.slice}`;
        if (seen.has(refStr)) continue;
        seen.add(refStr);
        options.push({ value: refStr, label: item.ref.slice });
      }
      if (hasHome || isHomeSliceView) {
        options.push({ value: HOME_EXACT_OPTION, label: "home only" });
      }
      if (!isHomeSliceView) {
        const activeRefStr = `${sliceRef.account}/${sliceRef.slice}`;
        if (!seen.has(activeRefStr)) {
          options.push({ value: activeRefStr, label: sliceRef.slice });
        }
      }
      return options;
    }
    if (!isCrossAccountInbox) {
      return undefined;
    }
    const options: ToolbarFilterOption[] = [{ value: "", label: "All slices" }];
    const seen = new Set<string>();
    if (inboxAccountFilter) {
      for (const item of accountSlices) {
        const refStr = `${item.ref.account}/${item.ref.slice}`;
        if (seen.has(refStr)) continue;
        seen.add(refStr);
        options.push({ value: refStr, label: item.ref.slice });
      }
    } else {
      const dynamic: ToolbarFilterOption[] = [];
      for (const cs of changesets) {
        const a = cs.authoringSlice?.account?.trim();
        const s = cs.authoringSlice?.slice?.trim();
        if (!a || !s) continue;
        const refStr = `${a}/${s}`;
        if (seen.has(refStr)) continue;
        seen.add(refStr);
        dynamic.push({ value: refStr, label: refStr });
      }
      for (const grant of shared.data ?? []) {
        const a = grant.slice?.ref?.account?.trim();
        const s = grant.slice?.ref?.slice?.trim();
        if (!a || !s) continue;
        const refStr = `${a}/${s}`;
        if (seen.has(refStr)) continue;
        seen.add(refStr);
        dynamic.push({ value: refStr, label: refStr });
      }
      dynamic.sort((a, b) => a.label.localeCompare(b.label));
      options.push(...dynamic);
    }
    return options.length > 1 ? options : undefined;
  }, [account, accountSlices, canFetchAccountSlices, changesets, inboxAccountFilter, isCrossAccountInbox, isHomeSliceView, shared.data, sliceRef]);

  const authorOptions = useMemo<ToolbarFilterOption[] | undefined>(() => {
    const names = new Set<string>();
    if (signedIn && personalAccount) {
      names.add(personalAccount);
    }
    if (selectedAuthor) {
      names.add(selectedAuthor);
    }
    for (const cs of changesets) {
      const name = (cs.author ?? "").trim();
      if (name) {
        names.add(name);
      }
    }
    if (names.size === 0) {
      return undefined;
    }
    const sorted = Array.from(names).sort((a, b) => {
      if (personalAccount && a === personalAccount) return -1;
      if (personalAccount && b === personalAccount) return 1;
      return a.localeCompare(b);
    });
    return [
      { value: "", label: "All authors" },
      ...sorted.map((name) => ({
        value: name,
        label: personalAccount && name === personalAccount ? `${name} (me)` : name
      }))
    ];
  }, [changesets, personalAccount, selectedAuthor, signedIn]);

  const urlTriage: OpenTriageFilter = search.triage ?? "all";
  const [triageFilter, setTriageFilter] = useState<OpenTriageFilter>(urlTriage);
  useEffect(() => {
    setTriageFilter(tab === "open" ? urlTriage : "all");
  }, [queryScopeAccount, queryScopeSlice, tab, urlTriage]);

  const selectTriageFilter = (next: OpenTriageFilter) => {
    setTriageFilter(next);
    void navigate({
      replace: true,
      resetScroll: false,
      search: {
        slice: search.slice,
        account: search.account,
        exact: search.exact,
        status: tab === "open" ? undefined : tab,
        q: typed.trim() === "" ? undefined : typed,
        author: selectedAuthor === "" ? undefined : selectedAuthor,
        triage: next === "all" ? undefined : next
      },
      to: "/changesets"
    });
  };

  const viewer = useMemo(
    () => (signedIn ? { account: personalAccount || viewerAccounts[0], subjectId } : undefined),
    [personalAccount, signedIn, subjectId, viewerAccounts]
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

  // Use the same ownership, collaboration and role checks as the detail page.
  const submittable = useMemo(() => {
    const roles = memberships ?? normalizeMemberships(viewerAccounts, undefined);
    return new Set(
      visibleChangesets.filter((changeset) => {
        const csSliceRef = changeset.authoringSlice;
        const resolvedSlice =
          !isAggregatedList && target
            ? target
            : csSliceRef?.account && csSliceRef?.slice
              ? sliceByRef.get(`${csSliceRef.account}/${csSliceRef.slice}`) ?? csSliceRef
              : undefined;
        return resolveChangesetPermissions({
          isSignedIn: signedIn,
          account: viewer?.account ?? "",
          subjectId: viewer?.subjectId ?? "",
          memberships: roles,
          sharedSlices: shared.data,
          changeset,
          slice: resolvedSlice
        }).canSubmit;
      })
    );
  }, [isAggregatedList, memberships, shared.data, signedIn, sliceByRef, target, viewer, viewerAccounts, visibleChangesets]);

  const showTriageBar =
    tab === "open" &&
    changesets.length > 0 &&
    (triageCounts.failing > 0 ||
      triageCounts.needsReview > 0 ||
      (triageCounts.ready > 0 && triageCounts.ready < changesets.length) ||
      (triageCounts.mine > 0 && triageCounts.mine < changesets.length) ||
      activeTriageFilter !== "all");

  const filtered =
    tab !== "open" ||
    typed.trim() !== "" ||
    selectedAuthor !== "" ||
    inboxAccountFilter !== "";
  const queryError = changesetsQuery.error;
  const loadMoreFailed = changesetsQuery.isFetchNextPageError;

  // A tab or filter change is a place to go back to, so choosing one adds a
  // history entry; typing only refines the one you are on.
  const setView = (
    next: {
      slice?: string;
      account?: string;
      exact?: boolean;
      status?: StatusTab;
      q?: string;
      author?: string;
    },
    replace: boolean
  ) =>
    void navigate({
      replace,
      resetScroll: false,
      search: (prev) => {
        const nextSlice = next.slice !== undefined ? next.slice : prev.slice;
        const nextAccount = next.account !== undefined ? next.account : prev.account;
        const nextExact = next.exact !== undefined ? next.exact : Boolean(prev.exact);
        const status = next.status ?? parseStatusTab(prev.status);
        const q = next.q ?? (prev.q ?? "");
        const author = next.author !== undefined ? next.author : (prev.author ?? "");
        const normalizedSlice = nextSlice && nextSlice.trim() !== "" ? nextSlice.trim() : undefined;
        return {
          ...prev,
          slice: normalizedSlice,
          account: normalizedSlice ? undefined : nextAccount && nextAccount.trim() !== "" ? nextAccount.trim() : undefined,
          exact: normalizedSlice && nextExact ? (true as const) : undefined,
          // Open and no text are the defaults, and keep the address clean.
          status: status === "open" ? undefined : status,
          q: q.trim() === "" ? undefined : q,
          author: author.trim() === "" ? undefined : author.trim(),
          triage: status === "open" ? prev.triage : undefined
        };
      },
      to: "/changesets"
    });

  const handleSliceSelect = (value: string) => {
    if (sliceRef) {
      if (value === "") {
        // "All slices in <account>" maps cleanly to `<account>/home` aggregated.
        setView({ slice: `${account}/home`, exact: false }, false);
        return;
      }
      if (value === HOME_EXACT_OPTION) {
        setView({ slice: `${account}/home`, exact: true }, false);
        return;
      }
      setView({ slice: value, exact: false }, false);
      return;
    }
    setView({ slice: value, account: "", exact: false }, false);
  };

  const selectedSliceValue = sliceRef
    ? isHomeAggregated
      ? ""
      : isHomeSliceView && exactHome
        ? HOME_EXACT_OPTION
        : `${sliceRef.account}/${sliceRef.slice}`
    : "";

  const triageChips = (
    [
      { id: "ready", label: "Ready to submit", count: triageCounts.ready, show: triageCounts.ready > 0 || activeTriageFilter === "ready", tone: "emerald" },
      { id: "failing", label: "Failing CI", count: triageCounts.failing, show: triageCounts.failing > 0 || activeTriageFilter === "failing", tone: "rose" },
      { id: "needs_review", label: "Needs approval", count: triageCounts.needsReview, show: triageCounts.needsReview > 0 || activeTriageFilter === "needs_review", tone: "amber" },
      { id: "mine", label: "Mine", count: triageCounts.mine, show: triageCounts.mine > 0 || activeTriageFilter === "mine", tone: "neutral" }
    ] as const
  ).filter((chip) => chip.show);

  const badgeContextAccount = sliceRef ? account : inboxAccountFilter || undefined;
  const fallbackNewSliceAccount = activeAccount || personalAccount || viewerAccounts[0] || "";

  return (
    <section className="mx-auto w-full max-w-[100rem]">
      {sliceRef ? (
        <>
          <h1 className="sr-only">
            {account}/{slice} Changesets
          </h1>
          <SliceTabHeader
            account={account}
            active="changesets"
            showSettings={slicePermissions.canAdmin}
            slice={slice}
            sliceRef={sliceRef}
          />
        </>
      ) : (
        <PageHeader
          breadcrumb={<Breadcrumb items={[{ label: "Home", to: "/" }, { label: "Changesets" }]} />}
          layout="default"
          title={
            <div className="flex min-w-0 items-center gap-2">
              <h1 className="truncate text-base font-semibold tracking-normal text-zinc-950 dark:text-zinc-50 sm:text-lg">
                Changesets
              </h1>
              {isCrossAccountInbox ? (
                <span className="shrink-0 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-xs font-medium text-slate-600 dark:border-zinc-700 dark:bg-zinc-800/80 dark:text-zinc-300">
                  {inboxAccountFilter || "All accounts"}
                </span>
              ) : null}
            </div>
          }
        />
      )}
      <div className="mt-0">
        {!sliceRef && !isCrossAccountInbox ? (
          <MissingSliceState
            navigateToChangeset={(id) => {
              void navigate({ params: { id }, to: "/cs/$id" });
            }}
          />
        ) : (
          <>
            <ChangesetsToolbar
              accountOptions={accountOptions}
              authorOptions={authorOptions}
              onAccountChange={(nextAccount) => setView({ account: nextAccount, slice: "" }, false)}
              onAuthorChange={(author) => setView({ author }, false)}
              onSearch={(q) => setView({ q }, true)}
              onSliceChange={handleSliceSelect}
              onTab={(status) => setView({ status }, false)}
              selectedAccount={inboxAccountFilter}
              selectedAuthor={selectedAuthor}
              selectedSlice={selectedSliceValue}
              sliceOptions={sliceOptions}
              tab={tab}
              typed={typed}
            />
            {changesetsQuery.isError && changesetsQuery.data && !changesetsQuery.isFetchNextPageError ? (
              <div
                className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200/80 bg-amber-50/70 px-4 py-2.5 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200"
                role="alert"
              >
                <span>Could not refresh changesets — showing cached results.</span>
                <button
                  className="font-medium underline hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                  onClick={() => { void changesetsQuery.refetch(); }}
                  type="button"
                >
                  Try again
                </button>
              </div>
            ) : null}
            {(!isLoaded && !changesetsQuery.data) || changesetsQuery.isPending ? (
              <SliceLoadingBlock />
            ) : changesetsQuery.isError && !changesetsQuery.data ? (
              <SliceNotice title="Could not load changesets" tone="error">
                {getErrorMessage(queryError)}
              </SliceNotice>
            ) : changesets.length === 0 ? (
              <div className="space-y-4">
                <SliceNotice
                  title={
                    filtered
                      ? "No changesets match."
                      : isHomeAggregated
                        ? `No open changesets in ${account}.`
                        : sliceRef
                          ? "No changesets for this slice yet."
                          : "No open changesets across your accounts."
                  }
                >
                  {filtered ? (
                    <>
                      Nothing in {tab === "all" ? "any status" : `the ${tab} changesets`}
                      {inboxAccountFilter ? ` for ${inboxAccountFilter}` : ""}
                      {typed.trim() ? ` matches "${typed.trim()}"` : ""}
                      {selectedAuthor ? ` by ${selectedAuthor}` : ""}.{" "}
                      <button
                        className="font-medium text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
                        onClick={() => setView({ status: "all", q: "", author: "", account: "" }, false)}
                        type="button"
                      >
                        Show all changesets
                      </button>
                    </>
                  ) : isAggregatedList ? (
                    <>
                      New changesets across{" "}
                      {isHomeAggregated ? `slices in ${account}` : "your slices"} will appear here.{" "}
                      <button
                        className="font-medium text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
                        onClick={() => setView({ status: "all", q: "", author: "" }, false)}
                        type="button"
                      >
                        Show landed and abandoned changesets
                      </button>
                    </>
                  ) : (
                    "New changesets created from the slice workspace will appear here."
                  )}
                </SliceNotice>
                {isCrossAccountInbox && !filtered ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3.5 text-sm dark:border-zinc-800 dark:bg-zinc-900">
                    <div className="min-w-0">
                      <p className="font-medium text-zinc-950 dark:text-zinc-50">
                        Get started with a repository or slice
                      </p>
                      <p className="mt-0.5 text-xs text-slate-600 dark:text-zinc-400">
                        Connect a GitHub repository or create a new slice to start opening changesets.
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      <Link
                        className={buttonClassName({ size: "sm", variant: "primary" })}
                        to="/connect/github"
                      >
                        Connect GitHub
                      </Link>
                      <Link
                        className={buttonClassName({ size: "sm", variant: "secondary" })}
                        search={fallbackNewSliceAccount ? { account: fallbackNewSliceAccount } : {}}
                        to="/slices/new"
                      >
                        New slice
                      </Link>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : (
              <div className={cn("transition-opacity", changesetsQuery.isPlaceholderData && "opacity-60")}>
                {showTriageBar && triageChips.length > 0 ? (
                  <div
                    aria-label="Quick triage filters"
                    className="mb-3 flex flex-wrap items-center gap-1.5"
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
                            "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 py-1.5 text-xs font-medium transition",
                            pressed
                              ? activeClass
                              : "border-transparent bg-slate-50 text-slate-600 hover:border-slate-300 hover:text-zinc-950 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:border-zinc-700 dark:hover:text-zinc-100"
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
                    submittable={submittable}
                    changesets={visibleChangesets}
                    onSelectSlice={
                      isAggregatedList
                        ? (nextSlice) => setView({ slice: nextSlice, exact: false }, false)
                        : undefined
                    }
                    queryKey={queryKey}
                    selectedAccount={badgeContextAccount}
                    showSliceBadge={isAggregatedList}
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
