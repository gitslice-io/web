import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";

import type { Issue, Slice } from "../api/types";
import { useApi } from "../api/useApi";
import { useAppAuth } from "../auth/AppAuthProvider";
import { AuthorLabel } from "../components/AccountAvatar";
import { useWatchScope } from "../components/LiveEventsProvider";
import { SliceTabHeader } from "../components/slices/SliceTabHeader";
import {
  SliceLoadingBlock,
  SliceNotice,
  getErrorMessage
} from "../components/slices/SlicePageParts";
import { Button } from "../components/ui/Button";
import { Input } from "../components/ui/Input";
import { SelectMenu } from "../components/ui/SelectMenu";
import { cn } from "../lib/cn";
import { labelToneClass } from "../lib/issueLabels";
import { useSlicePermissions } from "../lib/permissions";
import { isHomeSlice } from "../lib/sliceOrder";
import { formatFullTime, formatRelativeTime } from "../lib/time";
import { accountSlicesListQuery } from "../queries/inbox";
import {
  issueKey,
  issuesAccountKeyPrefix,
  issuesListQuery,
  issuesSliceKeyPrefix
} from "../queries/issues";
import { sliceRefQuery } from "../queries/slices";
import type { IssueStatusFilter } from "./searchSchemas";

export { labelToneClass };

const HOME_EXACT_OPTION = "__home_exact__";

export function SliceIssuesPage() {
  const api = useApi();
  const queryClient = useQueryClient();
  const navigate = useNavigate({ from: "/slices/$account/$slice/issues" });
  const { isLoaded, isSignedIn } = useAppAuth();
  const params = useParams({ from: "/publicApp/slices/$account/$slice/issues" });
  const search = useSearch({ from: "/publicApp/slices/$account/$slice/issues" });
  const account = params.account ?? "";
  const slice = params.slice ?? "";
  const sliceRef = useMemo(() => ({ account, slice }), [account, slice]);

  const exactHome = Boolean(search.exact);
  const isHomeSliceView = slice === "home";
  const isHomeAggregated = isHomeSliceView && !exactHome;
  const listTarget = useMemo(
    () => (isHomeAggregated ? { account } : sliceRef),
    [account, isHomeAggregated, sliceRef]
  );
  const queryScopeSlice = isHomeAggregated ? "" : slice;

  const status: IssueStatusFilter = search.status ?? "open";
  const selectedLabel = search.label ?? "";
  const searchText = search.q ?? "";
  const [debouncedSearchText, setDebouncedSearchText] = useState(searchText);
  const seenLabelsRef = useRef<Set<string>>(new Set());
  const [composerOpen, setComposerOpen] = useState(false);
  const [composerSlice, setComposerSlice] = useState(slice);
  const [newTitle, setNewTitle] = useState("");
  const [newBody, setNewBody] = useState("");
  const [newLabels, setNewLabels] = useState("");
  const [newAssignees, setNewAssignees] = useState("");
  const [formError, setFormError] = useState("");

  useEffect(() => {
    seenLabelsRef.current = new Set();
    setDebouncedSearchText(searchText);
    setComposerOpen(false);
    setComposerSlice(slice);
    setNewTitle("");
    setNewBody("");
    setNewLabels("");
    setNewAssignees("");
    setFormError("");
    // Reset only when switching slices or home aggregation scope.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account, slice, exactHome]);

  useEffect(() => {
    if (searchText === debouncedSearchText) {
      return;
    }
    const timer = window.setTimeout(() => setDebouncedSearchText(searchText), 250);
    return () => window.clearTimeout(timer);
  }, [searchText, debouncedSearchText]);

  // Filter choices live in the URL so navigating into an issue and back returns
  // to the same status/label/search view. Status and label changes push a
  // history entry; typing in the search input replaces the current entry.
  const setFilter = (
    next: { status?: IssueStatusFilter; label?: string; q?: string },
    replace: boolean
  ) =>
    void navigate({
      to: "/slices/$account/$slice/issues",
      params: { account, slice },
      replace,
      resetScroll: false,
      search: (prev) => {
        const nextStatus = next.status ?? prev.status ?? "open";
        const nextLabel = next.label !== undefined ? next.label : (prev.label ?? "");
        const nextQ = next.q !== undefined ? next.q : (prev.q ?? "");
        return {
          status: nextStatus === "open" ? undefined : nextStatus,
          label: nextLabel.trim() === "" ? undefined : nextLabel.trim(),
          q: nextQ.trim() === "" ? undefined : nextQ,
          ...(prev.exact ? { exact: true as const } : {})
        };
      }
    });

  const setStatus = (nextStatus: IssueStatusFilter) => setFilter({ status: nextStatus }, false);
  const setSelectedLabel = (label: string) => setFilter({ label }, false);
  const setSearchText = (q: string) => setFilter({ q }, true);

  const handleSelectSlice = (nextValue: string) => {
    const isAll = nextValue === "";
    const isExactHome = nextValue === HOME_EXACT_OPTION;
    const nextSlice = isAll || isExactHome ? "home" : nextValue;
    void navigate({
      to: "/slices/$account/$slice/issues",
      params: { account, slice: nextSlice },
      replace: false,
      resetScroll: false,
      search: (prev) => ({
        ...(prev.status ? { status: prev.status } : {}),
        ...(prev.label ? { label: prev.label } : {}),
        ...(prev.q ? { q: prev.q } : {}),
        ...(isExactHome ? { exact: true as const } : {})
      })
    });
  };

  const sliceQ = useQuery({
    ...sliceRefQuery(api, account, slice),
    enabled: Boolean(isLoaded && account && slice)
  });
  const slicePermissions = useSlicePermissions(sliceQ.data ?? sliceRef);

  const canFetchAccountSlices = Boolean(
    isLoaded && account && typeof api.listSlices === "function"
  );
  const accountSlicesQ = useQuery({
    ...accountSlicesListQuery(api, account),
    enabled: canFetchAccountSlices
  });

  const accountSlices = useMemo(() => {
    return (accountSlicesQ.data ?? [])
      .filter((item): item is Slice & { ref: { account: string; slice: string } } =>
        Boolean(item?.ref?.account && item?.ref?.slice)
      )
      .sort((a, b) => {
        const homeDiff = Number(isHomeSlice(a)) - Number(isHomeSlice(b));
        if (homeDiff !== 0) return homeDiff;
        return a.ref.slice.localeCompare(b.ref.slice);
      });
  }, [accountSlicesQ.data]);

  const watchedSliceRefs = useMemo(() => {
    if (!account || !slice) return [];
    if (!isHomeAggregated) return [sliceRef];
    const refs = [sliceRef];
    for (const item of accountSlices) {
      if (refs.length >= 16) break;
      if (item.ref.account === account && item.ref.slice === slice) continue;
      refs.push(item.ref);
    }
    return refs;
  }, [account, accountSlices, isHomeAggregated, slice, sliceRef]);

  useWatchScope({
    sliceRefs: watchedSliceRefs,
    enabled: Boolean(isLoaded && isSignedIn && watchedSliceRefs.length > 0)
  });

  const sliceOptions = useMemo(() => {
    if (!canFetchAccountSlices || accountSlices.length === 0) {
      return undefined;
    }
    const options: { value: string; label: string }[] = [
      { value: "", label: `All slices in ${account}` }
    ];
    const seen = new Set<string>();
    let hasHome = false;
    let hasNonHome = false;
    for (const item of accountSlices) {
      if (isHomeSlice(item)) {
        hasHome = true;
        continue;
      }
      const name = item.ref.slice;
      if (seen.has(name)) continue;
      seen.add(name);
      hasNonHome = true;
      options.push({ value: name, label: name });
    }
    if (hasHome || isHomeSliceView) {
      options.push({ value: HOME_EXACT_OPTION, label: "home only" });
    }
    if (!isHomeSliceView && slice && !seen.has(slice)) {
      hasNonHome = true;
      options.push({ value: slice, label: slice });
    }
    return hasNonHome || exactHome ? options : undefined;
  }, [account, accountSlices, canFetchAccountSlices, exactHome, isHomeSliceView, slice]);

  const sliceSelectValue = isHomeAggregated
    ? ""
    : isHomeSliceView && exactHome
      ? HOME_EXACT_OPTION
      : slice;

  const composerSliceOptions = useMemo(() => {
    if (!isHomeAggregated || accountSlices.length <= 1) {
      return undefined;
    }
    const seen = new Set<string>();
    const options: { value: string; label: string }[] = [];
    if (slice) {
      seen.add(slice);
      options.push({ value: slice, label: slice });
    }
    for (const item of accountSlices) {
      const name = item.ref.slice;
      if (!name || seen.has(name)) continue;
      seen.add(name);
      options.push({ value: name, label: name });
    }
    return options.length > 1 ? options : undefined;
  }, [accountSlices, isHomeAggregated, slice]);

  const issuesQ = useQuery({
    ...issuesListQuery(api, listTarget, {
      status,
      label: selectedLabel,
      query: debouncedSearchText.trim()
    }),
    enabled: Boolean(isLoaded && account && slice),
    placeholderData: (previousData, previousQuery) =>
      previousQuery?.queryKey[1] === account && previousQuery?.queryKey[2] === queryScopeSlice
        ? previousData
        : undefined
  });

  useEffect(() => {
    const items = issuesQ.data?.issues;
    if (!items?.length || !account || !slice) {
      return;
    }
    for (const item of items) {
      const num = Number(item.number ?? 0);
      const itemAccount = item.slice?.account?.trim() || account;
      const itemSlice = item.slice?.slice?.trim() || slice;
      if (Number.isSafeInteger(num) && num > 0 && itemAccount && itemSlice) {
        queryClient.setQueryData(issueKey(itemAccount, itemSlice, num), item, {
          updatedAt: issuesQ.dataUpdatedAt
        });
      }
    }
  }, [account, issuesQ.data, issuesQ.dataUpdatedAt, queryClient, slice]);

  const createMutation = useMutation({
    mutationFn: async () => {
      const labels = newLabels
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const assignees = newAssignees
        .split(",")
        .map((s) => s.trim().replace(/^@/, ""))
        .filter(Boolean);
      const targetSlice = isHomeAggregated ? composerSlice || slice : slice;
      const created = await api.createIssue({
        slice: { account, slice: targetSlice },
        title: newTitle.trim(),
        body: newBody.trim(),
        labels,
        assignees
      });
      return { created, targetSlice };
    },
    onError: (err) => setFormError(getErrorMessage(err)),
    onSuccess: async ({ targetSlice }) => {
      setNewTitle("");
      setNewBody("");
      setNewLabels("");
      setNewAssignees("");
      setComposerSlice(slice);
      setFormError("");
      setComposerOpen(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: issuesSliceKeyPrefix(account, targetSlice) }),
        queryClient.invalidateQueries({ queryKey: issuesAccountKeyPrefix(account) })
      ]);
    }
  });

  const handleCreate = (event: FormEvent) => {
    event.preventDefault();
    if (!newTitle.trim()) {
      setFormError("Enter an issue title.");
      return;
    }
    setFormError("");
    createMutation.mutate();
  };

  const issues = issuesQ.data?.issues ?? [];
  const openCount = issuesQ.data?.openCount ?? 0;
  const closedCount = issuesQ.data?.closedCount ?? 0;
  const allLabels = useMemo(() => {
    const set = seenLabelsRef.current;
    for (const iss of issues) {
      for (const l of iss.labels ?? []) {
        if (l) set.add(l);
      }
    }
    if (selectedLabel) set.add(selectedLabel);
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [issues, selectedLabel]);

  return (
    <section className="mx-auto w-full max-w-[100rem]">
      <h1 className="sr-only">
        {account}/{slice} Issues
      </h1>
      <SliceTabHeader
        account={account}
        active="issues"
        primaryAction={
          isSignedIn ? (
            <Button
              onClick={() => setComposerOpen((prev) => !prev)}
              size="sm"
              variant="primary"
            >
              {composerOpen ? "Close form" : "New issue"}
            </Button>
          ) : undefined
        }
        showSettings={slicePermissions.canAdmin}
        slice={slice}
        sliceRef={sliceRef}
      />

      {composerOpen ? (
        <form
          className="mb-4 rounded-lg border border-slate-200 bg-white p-4 shadow-xs dark:border-zinc-800 dark:bg-zinc-900"
          onSubmit={handleCreate}
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">New issue</h2>
              {composerSliceOptions ? (
                <SelectMenu<string>
                  aria-label="Target slice"
                  onChange={setComposerSlice}
                  options={composerSliceOptions}
                  value={composerSlice}
                />
              ) : null}
            </div>
            <span className="text-xs text-slate-500 dark:text-zinc-400">
              Reference <code className="font-mono">Fixes #N</code> in a changeset to auto-close on submit
            </span>
          </div>
          <div className="space-y-3">
            <Input
              aria-label="Issue title"
              autoFocus
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Short, descriptive title"
              value={newTitle}
            />
            <textarea
              aria-label="Issue description"
              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-zinc-950 outline-none focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50 dark:focus:ring-zinc-800"
              onChange={(e) => setNewBody(e.target.value)}
              placeholder="Describe the bug or proposal (Markdown supported)..."
              rows={4}
              value={newBody}
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                aria-label="Labels"
                onChange={(e) => setNewLabels(e.target.value)}
                placeholder="Labels (comma-separated, e.g. bug, ui)"
                value={newLabels}
              />
              <Input
                aria-label="Assignees"
                onChange={(e) => setNewAssignees(e.target.value)}
                placeholder="Assignees (comma-separated usernames)"
                value={newAssignees}
              />
            </div>
            {formError ? (
              <p className="text-xs text-rose-700 dark:text-rose-300">{formError}</p>
            ) : null}
            <div className="flex justify-end gap-2">
              <Button
                disabled={createMutation.isPending}
                onClick={() => setComposerOpen(false)}
                size="sm"
                type="button"
                variant="secondary"
              >
                Cancel
              </Button>
              <Button
                disabled={createMutation.isPending}
                size="sm"
                type="submit"
                variant="primary"
              >
                {createMutation.isPending ? "Creating..." : "Create issue"}
              </Button>
            </div>
          </div>
        </form>
      ) : null}

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <SelectMenu<"open" | "closed" | "all">
          aria-label="Issue status"
          onChange={setStatus}
          options={[
            { value: "open", label: "Open", count: openCount },
            { value: "closed", label: "Closed", count: closedCount },
            { value: "all", label: "All", count: openCount + closedCount }
          ]}
          value={status}
        />
        {sliceOptions ? (
          <SelectMenu<string>
            aria-label="Filter by slice"
            onChange={handleSelectSlice}
            options={sliceOptions}
            value={sliceSelectValue}
          />
        ) : null}
        <Input
          aria-label="Search issues"
          className="min-w-0 flex-1 sm:max-w-sm"
          onChange={(e) => setSearchText(e.target.value)}
          placeholder="Search title, body, or #number"
          type="search"
          value={searchText}
        />
      </div>

      {allLabels.length > 0 ? (
        <div className="mb-3 flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {selectedLabel ? (
            <button
              className="shrink-0 whitespace-nowrap rounded-full border border-slate-300 bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-zinc-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
              onClick={() => setSelectedLabel("")}
              type="button"
            >
              Clear label: {selectedLabel} ✕
            </button>
          ) : null}
          {allLabels
            .filter((l) => l !== selectedLabel)
            .map((label) => (
              <button
                className={cn(
                  "shrink-0 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-medium transition hover:opacity-85",
                  labelToneClass(label)
                )}
                key={label}
                onClick={() => setSelectedLabel(label)}
                type="button"
              >
                {label}
              </button>
            ))}
        </div>
      ) : null}

      {!isLoaded || issuesQ.isPending ? (
        <SliceLoadingBlock />
      ) : issuesQ.isError ? (
        <SliceNotice title="Could not load issues" tone="error">
          {getErrorMessage(issuesQ.error)}
        </SliceNotice>
      ) : issues.length === 0 ? (
        <SliceNotice
          title={
            searchText.trim() || selectedLabel
              ? "No issues match your filter."
              : status === "closed"
                ? "No closed issues yet."
                : "No open issues yet."
          }
        >
          {searchText.trim() || selectedLabel ? (
            <button
              className="font-medium text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
              onClick={() => setFilter({ label: "", q: "" }, false)}
              type="button"
            >
              Reset filters
            </button>
          ) : (
            "Track bugs, proposals, and tasks here — reference Fixes #N in any changeset to auto-close on submit."
          )}
        </SliceNotice>
      ) : (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xs dark:border-zinc-800 dark:bg-zinc-900">
          <ul className="divide-y divide-slate-200 dark:divide-zinc-800">
            {issues.map((issue) => (
              <IssueListRow
                account={account}
                issue={issue}
                key={
                  issue.id ||
                  `${issue.slice?.account ?? account}/${issue.slice?.slice ?? slice}#${issue.number}`
                }
                onSelectLabel={setSelectedLabel}
                onSelectSlice={isHomeAggregated ? handleSelectSlice : undefined}
                showSliceBadge={isHomeAggregated}
                slice={slice}
              />
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function IssueListRow({
  account,
  issue,
  onSelectLabel,
  onSelectSlice,
  showSliceBadge,
  slice
}: {
  account: string;
  issue: Issue;
  onSelectLabel(label: string): void;
  onSelectSlice?(sliceOption: string): void;
  showSliceBadge?: boolean;
  slice: string;
}) {
  const isClosed = issue.status === "closed";
  const issueNum = String(issue.number ?? "");
  const issueAccount = issue.slice?.account?.trim() || account;
  const issueSlice = issue.slice?.slice?.trim() || slice;
  const author = issue.authorUsername || issue.authorSubjectId || "unknown";
  const timestamp = issue.updatedAt || issue.createdAt || "";
  const linked = issue.linkedChangesets ?? [];

  return (
    <li className="px-3.5 py-3 transition hover:bg-slate-50/80 dark:hover:bg-zinc-950/60 sm:px-4">
      <div className="flex items-start gap-2.5">
        <span
          aria-label={isClosed ? "Closed" : "Open"}
          className={cn(
            "mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full",
            isClosed ? "bg-violet-500" : "bg-emerald-500"
          )}
          title={isClosed ? "Closed" : "Open"}
        />
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <Link
              className="font-semibold text-zinc-950 underline-offset-2 hover:text-sky-700 hover:underline dark:text-zinc-50 dark:hover:text-sky-300"
              params={{ account: issueAccount, slice: issueSlice, number: issueNum }}
              to="/slices/$account/$slice/issues/$number"
            >
              {issue.title}
            </Link>
            <span className="font-mono text-xs text-slate-400 dark:text-zinc-500">
              #{issueNum}
            </span>
            {(issue.labels ?? []).map((label) => (
              <button
                className={cn(
                  "rounded-full border px-2 py-0.5 text-[11px] font-medium leading-4",
                  labelToneClass(label)
                )}
                key={label}
                onClick={() => onSelectLabel(label)}
                type="button"
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 dark:text-zinc-400">
            {showSliceBadge && issueSlice ? (
              onSelectSlice ? (
                <button
                  className="inline-flex max-w-48 shrink-0 items-center truncate rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-100 hover:text-zinc-950 dark:border-zinc-700 dark:bg-zinc-800/80 dark:text-zinc-300 dark:hover:border-zinc-600 dark:hover:text-zinc-50"
                  onClick={() =>
                    onSelectSlice(issueSlice === "home" ? HOME_EXACT_OPTION : issueSlice)
                  }
                  title={`Filter to slice ${issueAccount}/${issueSlice}`}
                  type="button"
                >
                  {issueSlice}
                </button>
              ) : (
                <span className="inline-flex max-w-48 shrink-0 items-center truncate rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-700 dark:border-zinc-700 dark:bg-zinc-800/80 dark:text-zinc-300">
                  {issueSlice}
                </span>
              )
            ) : null}
            <span className="inline-flex items-center gap-1">
              <span>opened by</span>
              <AuthorLabel className="font-medium text-slate-700 dark:text-zinc-300" name={author} />
            </span>
            {timestamp ? (
              <time dateTime={timestamp} title={formatFullTime(timestamp)}>
                {formatRelativeTime(timestamp)}
              </time>
            ) : null}
            {(issue.commentCount ?? 0) > 0 ? (
              <span>
                {issue.commentCount} {issue.commentCount === 1 ? "comment" : "comments"}
              </span>
            ) : null}
            {(issue.assignees ?? []).length > 0 ? (
              <span>assigned to {(issue.assignees ?? []).join(", ")}</span>
            ) : null}
            {linked.map((cs) => (
              <Link
                className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] text-slate-700 hover:border-slate-300 hover:text-zinc-950 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
                key={cs.changesetId}
                params={{ id: cs.handle || cs.changesetId || "" }}
                title={`${cs.relation === "fixes" ? "Fixes" : "Mentions"}: ${cs.title}`}
                to="/cs/$id"
              >
                <span>{cs.relation === "fixes" ? "Fixes" : "CS"}</span>
                <span>{cs.handle || cs.changesetId}</span>
              </Link>
            ))}
          </div>
        </div>
      </div>
    </li>
  );
}
