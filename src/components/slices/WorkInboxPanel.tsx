import { MirrorAlerts } from "../notification-center/MirrorAlerts";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";

import type { Changeset, Notification } from "../../api/types";
import { useApi } from "../../api/useApi";
import { summarizeApprovals } from "../../lib/approvalSummary";
import { isMergeableStatus } from "../../lib/changesetStatus";
import { cn } from "../../lib/cn";
import { useSharedSlices } from "../../lib/permissions";
import { isHomeSlice } from "../../lib/sliceOrder";
import {
  accountSlicesListQuery,
  dedupeInboxChangesets,
  workInboxChangesetsQuery
} from "../../queries/inbox";
import { notificationsQuery } from "../../queries/notifications";
import { useSelection } from "../../state/selection";
import { ChangesetMetaLine } from "../changesets/ChangesetMetaLine";
import { notificationKindMeta, safeInternalHref } from "../notification-center/notificationMeta";
import { Timestamp } from "../Timestamp";

export type InboxFilter = "all" | "needs_review" | "failing_ci" | "ready_to_land";

interface ClassifiedChangeset {
  changeset: Changeset;
  failingCI: boolean;
  runningCI: boolean;
  needsReview: boolean;
  readyToLand: boolean;
  signalLabel: string;
  signalTone: "rose" | "amber" | "sky" | "emerald" | "neutral";
}

function classifyChangeset(
  cs: Changeset,
  viewer?: { account?: string; subjectId?: string }
): ClassifiedChangeset {
  const checks = cs.checkSummary;
  const failedCount = (checks?.failed ?? 0) + (checks?.requiredFailed ?? 0);
  const failingCI = failedCount > 0;
  const runningCI = !failingCI && ((checks?.running ?? 0) > 0 || (checks?.queued ?? 0) > 0);
  const ciApprovalNeeded = Boolean(cs.ciApprovalStatus?.required && !cs.ciApprovalStatus?.approved);
  const approvals = summarizeApprovals(cs, viewer);
  const hasFeedback = (cs.changesRequestedCount ?? 0) > 0 || (cs.unresolvedThreadCount ?? 0) > 0;
  const needsApproval = approvals.hasRequirements && !approvals.satisfied;
  const blocked = Boolean(cs.submitBlockedReason?.trim());

  const requiredChecksTotal = checks?.requiredTotal ?? 0;
  const requiredChecksPassed = checks?.requiredPassed ?? 0;
  const requiredChecksMet =
    requiredChecksTotal === 0 || requiredChecksPassed >= requiredChecksTotal;

  const needsReview = needsApproval || ciApprovalNeeded || hasFeedback;
  const statusNormalized = (cs.status ?? "").toLowerCase();
  const readyToLand =
    !failingCI &&
    !runningCI &&
    !ciApprovalNeeded &&
    !blocked &&
    !hasFeedback &&
    approvals.satisfied &&
    requiredChecksMet &&
    (isMergeableStatus(cs.status) || statusNormalized === "published");

  let signalLabel = "In progress";
  let signalTone: ClassifiedChangeset["signalTone"] = "neutral";

  if (failingCI) {
    const count = checks?.failed || checks?.requiredFailed || 1;
    signalLabel = `${count} CI check${count === 1 ? "" : "s"} failed`;
    signalTone = "rose";
  } else if (ciApprovalNeeded) {
    signalLabel = "CI approval needed";
    signalTone = "amber";
  } else if (hasFeedback) {
    signalLabel =
      (cs.changesRequestedCount ?? 0) > 0
        ? "Changes requested"
        : `${cs.unresolvedThreadCount} open thread${cs.unresolvedThreadCount === 1 ? "" : "s"}`;
    signalTone = "amber";
  } else if (needsApproval) {
    signalLabel = approvals.badgeLabel;
    signalTone = "sky";
  } else if (runningCI) {
    signalLabel = "CI running";
    signalTone = "amber";
  } else if (readyToLand) {
    signalLabel = "Ready to land";
    signalTone = "emerald";
  } else if (blocked) {
    signalLabel = "Blocked";
    signalTone = "amber";
  }

  return {
    changeset: cs,
    failingCI,
    runningCI,
    needsReview,
    readyToLand,
    signalLabel,
    signalTone
  };
}

const SIGNAL_TEXT_CLASSES: Record<ClassifiedChangeset["signalTone"], string> = {
  rose: "text-rose-700 dark:text-rose-300",
  amber: "text-amber-800 dark:text-amber-200",
  sky: "text-sky-700 dark:text-sky-300",
  emerald: "text-emerald-700 dark:text-emerald-300",
  neutral: "text-slate-600 dark:text-zinc-400"
};

const SIGNAL_DOT_CLASSES: Record<ClassifiedChangeset["signalTone"], string> = {
  rose: "bg-rose-500",
  amber: "bg-amber-500",
  sky: "bg-sky-500",
  emerald: "bg-emerald-500",
  neutral: "bg-slate-400 dark:bg-zinc-500"
};

const FILTER_OPTIONS: ReadonlyArray<{ id: InboxFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "needs_review", label: "Needs review" },
  { id: "failing_ci", label: "Failing CI" },
  { id: "ready_to_land", label: "Ready to land" }
];

function NotificationStrip({ notifications, unreadCount }: { notifications: readonly Notification[]; unreadCount?: number }) {
  if (notifications.length === 0) {
    return null;
  }
  const visible = notifications.slice(0, 4);

  return (
    <div className="border-b border-slate-200/80 bg-sky-50/35 px-4 py-3 dark:border-zinc-800 dark:bg-sky-950/15">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
            Unread alerts
          </span>
          <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-sky-100 px-1.5 py-px text-[11px] font-semibold tabular-nums text-sky-800 dark:bg-sky-950/80 dark:text-sky-300">
            {unreadCount ?? notifications.length}
          </span>
        </div>
        <Link
          className="text-xs font-medium text-sky-700 transition hover:text-sky-900 hover:underline dark:text-sky-400 dark:hover:text-sky-300"
          to="/notifications"
        >
          View all →
        </Link>
      </div>
      <ul className="mt-1 divide-y divide-slate-200/70 dark:divide-zinc-800/80">
        {visible.map((item, idx) => {
          const meta = notificationKindMeta(item.kind);
          const href = safeInternalHref(item.href);
          return (
            <li key={item.id || `${href}-${idx}`}>
              <Link
                className="flex items-center justify-between gap-3 py-1.5 text-xs transition hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sky-500 dark:hover:bg-zinc-800/60"
                to={href as never}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    aria-hidden="true"
                    className={cn("size-2 shrink-0 rounded-full", meta.dotClass)}
                  />
                  <span className="sr-only">
                    {meta.label}
                  </span>
                  <span className="truncate font-medium text-zinc-900 dark:text-zinc-100">
                    {item.title}
                  </span>
                </span>
                {item.createdAt ? (
                  <Timestamp
                    className="shrink-0 text-[11px] text-slate-500 dark:text-zinc-400"
                    relative
                    value={item.createdAt}
                  />
                ) : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function OnboardingQuickStartCard({ account }: { account: string }) {
  const steps = [
    {
      step: "1",
      title: "Connect a GitHub repo",
      description: "Mirror an existing repository read-only or open GitHub PRs from scoped slices.",
      cta: "Connect GitHub →",
      link: (
        <Link
          className="mt-3 inline-flex items-center text-xs font-semibold text-sky-700 transition hover:text-sky-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:text-sky-400 dark:hover:text-sky-300"
          to="/connect/github"
        >
          Connect GitHub →
        </Link>
      )
    },
    {
      step: "2",
      title: "Create a scoped slice",
      description: "Define a fast sparse checkout, access boundary, or isolated agent workspace.",
      cta: "New slice →",
      link: (
        <Link
          className="mt-3 inline-flex items-center text-xs font-semibold text-sky-700 transition hover:text-sky-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:text-sky-400 dark:hover:text-sky-300"
          search={account ? { account } : undefined}
          to="/slices/new"
        >
          New slice →
        </Link>
      )
    },
    {
      step: "3",
      title: "Try live SCIP search",
      description: "Jump across compiler-precise symbol definitions and references with sym: queries.",
      cta: "Explore code intel →",
      link: (
        <Link
          className="mt-3 inline-flex items-center text-xs font-semibold text-sky-700 transition hover:text-sky-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:text-sky-400 dark:hover:text-sky-300"
          params={{ section: "search" }}
          to="/doc/$section"
        >
          Explore code intel →
        </Link>
      )
    }
  ];

  return (
    <div className="p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
            Get started in 60 seconds
          </h3>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-zinc-400">
            Bring in a repository, carve a slice, or jump straight into semantic code search.
          </p>
        </div>
      </div>
      <ol className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-3 md:grid-cols-3">
        {steps.map((item) => (
          <li
            className="flex min-w-0 flex-col justify-between rounded-lg border border-slate-200/90 bg-slate-50/60 p-3.5 transition hover:border-slate-300 hover:bg-slate-50 dark:border-zinc-800 dark:bg-zinc-950/60 dark:hover:border-zinc-700 dark:hover:bg-zinc-900/80"
            key={item.step}
          >
            <div>
              <div className="flex items-center gap-2">
                <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-zinc-950 font-mono text-[11px] font-semibold text-white dark:bg-zinc-100 dark:text-zinc-950">
                  {item.step}
                </span>
                <span className="text-xs font-semibold text-zinc-950 dark:text-zinc-50">
                  {item.title}
                </span>
              </div>
              <p className="mt-2 text-xs leading-5 text-slate-600 dark:text-zinc-400">
                {item.description}
              </p>
            </div>
            <div>{item.link}</div>
          </li>
        ))}
      </ol>
    </div>
  );
}

const DEFAULT_VISIBLE_CHANGESETS = 8;

export function WorkInboxPanel() {
  const api = useApi();
  const selection = useSelection();
  const effectiveAccount = (selection.activeAccount || selection.account || "").trim();
  const [filter, setFilter] = useState<InboxFilter>("all");
  const [expanded, setExpanded] = useState(false);

  const slicesQuery = useQuery({
    ...accountSlicesListQuery(api, effectiveAccount),
    enabled: Boolean(effectiveAccount)
  });
  const shared = useSharedSlices(Boolean(effectiveAccount));

  const changesetsQuery = useInfiniteQuery({
    ...workInboxChangesetsQuery(api, effectiveAccount),
    enabled: Boolean(effectiveAccount)
  });

  const inboxNotificationsQuery = useQuery({
    ...notificationsQuery(api, {
      unreadOnly: true,
      includeActionItems: true,
      limit: 15
    }),
    enabled: Boolean(effectiveAccount)
  });

  const mirrorAlerts = inboxNotificationsQuery.data?.mirrorAlerts ?? [];
  const unreadNotifications = useMemo(
    () => (inboxNotificationsQuery.data?.notifications ?? []).filter((item) => !item.read),
    [inboxNotificationsQuery.data?.notifications]
  );

  const loadedChangesets = useMemo(
    () => dedupeInboxChangesets(changesetsQuery.data?.pages),
    [changesetsQuery.data?.pages]
  );

  const classified = useMemo(
    () =>
      loadedChangesets.map((cs) =>
        classifyChangeset(cs, { account: selection.account, subjectId: selection.subjectId })
      ),
    [loadedChangesets, selection.account, selection.subjectId]
  );

  const counts = useMemo(() => {
    let needsReview = 0;
    let failingCI = 0;
    let readyToLand = 0;
    for (const item of classified) {
      if (item.needsReview) needsReview++;
      if (item.failingCI) failingCI++;
      if (item.readyToLand) readyToLand++;
    }
    return {
      all: classified.length,
      needs_review: needsReview,
      failing_ci: failingCI,
      ready_to_land: readyToLand
    };
  }, [classified]);

  const filteredChangesets = useMemo(() => {
    switch (filter) {
      case "needs_review":
        return classified.filter((item) => item.needsReview);
      case "failing_ci":
        return classified.filter((item) => item.failingCI);
      case "ready_to_land":
        return classified.filter((item) => item.readyToLand);
      case "all":
      default:
        return classified;
    }
  }, [classified, filter]);

  if (!effectiveAccount) {
    return null;
  }

  const hasChangesetsError = changesetsQuery.isError && loadedChangesets.length === 0;
  const hasMore = Boolean(changesetsQuery.hasNextPage);
  const fetchingOnboardingSignals = slicesQuery.isLoading || shared.isLoading;
  const isLoading =
    changesetsQuery.isLoading ||
    (!hasChangesetsError && classified.length === 0 && fetchingOnboardingSignals);
  const slicesErrored = slicesQuery.isError || shared.isError;
  const isBrandNewUser =
    !hasChangesetsError &&
    !slicesErrored &&
    !inboxNotificationsQuery.isLoading &&
    !unreadNotifications.length &&
    !mirrorAlerts.length &&
    !shared.data?.length &&
    !(slicesQuery.data ?? []).some((slice) => !isHomeSlice(slice)) &&
    classified.length === 0;
  const visibleChangesets = expanded
    ? filteredChangesets
    : filteredChangesets.slice(0, DEFAULT_VISIBLE_CHANGESETS);
  const hiddenLoadedCount = Math.max(0, filteredChangesets.length - visibleChangesets.length);

  return (
    <section
      aria-label="Needs your attention"
      className="overflow-hidden rounded-xl border border-slate-200/90 bg-white shadow-2xs dark:border-zinc-800 dark:bg-zinc-900/90"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 bg-slate-50/70 px-4 py-3 dark:border-zinc-800 dark:bg-zinc-950/60">
        <div className="flex min-w-0 items-center gap-2">
          <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
            Needs your attention
          </h2>
        </div>
        <div className="flex items-center gap-3 text-xs">
          <Link
            className="font-medium text-slate-600 transition hover:text-zinc-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:text-zinc-400 dark:hover:text-zinc-100"
            to="/changesets"
          >
            View all →
          </Link>
        </div>
      </div>

      {mirrorAlerts.length ? (
        <div className="px-4 py-3">
          <MirrorAlerts alerts={mirrorAlerts} />
        </div>
      ) : null}
      <NotificationStrip notifications={unreadNotifications} unreadCount={inboxNotificationsQuery.data?.unreadCount} />

      {isLoading ? (
        <div className="space-y-2.5 p-4" data-testid="work-inbox-loading">
          <div className="h-4 w-48 animate-pulse rounded bg-slate-200/80 dark:bg-zinc-800" />
          <div className="h-12 w-full animate-pulse rounded-lg bg-slate-100 dark:bg-zinc-800/60" />
          <div className="h-12 w-full animate-pulse rounded-lg bg-slate-100 dark:bg-zinc-800/60" />
        </div>
      ) : hasChangesetsError ? (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 text-sm text-slate-600 dark:text-zinc-400" role="alert">
          <span>Could not load open changesets across your slices.</span>
          <div className="flex items-center gap-3 text-xs">
            <button
              className="font-medium text-sky-700 transition hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:text-sky-400"
              onClick={() => { void changesetsQuery.refetch(); }}
              type="button"
            >
              Try again
            </button>
            <Link
              className="font-medium text-slate-600 underline hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-100"
              to="/changesets"
            >
              Browse changesets
            </Link>
          </div>
        </div>
      ) : isBrandNewUser ? (
        <OnboardingQuickStartCard account={effectiveAccount} />
      ) : !classified.length && mirrorAlerts.length ? null : classified.length === 0 ? (
        <p className="px-4 py-4 text-sm text-slate-600 dark:text-zinc-400">
          All caught up — no open changesets across your slices.
        </p>
      ) : (
        <div>
          <div
            aria-label="Filter open changesets"
            className="grid grid-cols-2 gap-1 border-b border-slate-200 p-2 sm:flex sm:flex-wrap sm:gap-3 sm:px-4 sm:py-0 dark:border-zinc-800"
            role="group"
          >
            {FILTER_OPTIONS.map((option) => {
              const active = filter === option.id;
              const count = counts[option.id];
              const countLabel = hasMore ? `${count}+` : String(count);
              return (
                <button
                  aria-pressed={active}
                  className={cn(
                    "inline-flex min-h-9 items-center justify-between gap-1.5 rounded-md px-2 text-xs font-medium transition focus-visible:ring-2 focus-visible:ring-sky-500 sm:rounded-none sm:border-b-2 sm:px-1",
                    active
                      ? "border-zinc-950 bg-slate-100 text-zinc-950 sm:bg-transparent dark:border-zinc-50 dark:bg-zinc-800 dark:text-zinc-50 dark:sm:bg-transparent"
                      : "border-transparent text-slate-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-100"
                  )}
                  key={option.id}
                  onClick={() => { setFilter(option.id); setExpanded(false); }}
                  type="button"
                >
                  <span>{option.label}</span>
                  <span
                    className="text-[11px] tabular-nums text-slate-500 dark:text-zinc-400"
                    title={hasMore ? `At least ${count} in the ${classified.length} loaded open changesets` : undefined}
                  >
                    {countLabel}
                  </span>
                </button>
              );
            })}
          </div>

          {changesetsQuery.isError && loadedChangesets.length > 0 && !changesetsQuery.isFetchNextPageError ? (
            <div
              className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200/80 bg-amber-50/70 px-4 py-2 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200"
              role="alert"
            >
              <span>Could not refresh open changesets — showing cached results.</span>
              <button
                className="font-medium underline hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                onClick={() => { void changesetsQuery.refetch(); }}
                type="button"
              >
                Try again
              </button>
            </div>
          ) : null}

          {hasMore ? (
            <p className="border-b border-slate-200/70 bg-slate-50/50 px-4 py-2 text-xs text-slate-600 dark:border-zinc-800 dark:bg-zinc-950/30 dark:text-zinc-400" role="status">
              Showing the {classified.length} most recently updated open changesets across all your slices — filter counts reflect loaded items.{" "}
              <Link className="underline hover:text-zinc-950 dark:hover:text-zinc-200" to="/changesets">
                View all
              </Link>
            </p>
          ) : null}

          {filteredChangesets.length === 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-5 text-xs text-slate-500 dark:text-zinc-400">
              <span>
                {hasMore
                  ? `No matches in the ${classified.length} most recent open changesets.`
                  : "No open changesets match this filter."}
              </span>
              <div className="flex items-center gap-3">
                {hasMore ? (
                  <button
                    className="font-medium text-sky-700 transition hover:underline disabled:opacity-60 dark:text-sky-400"
                    disabled={changesetsQuery.isFetchingNextPage}
                    onClick={() => { void changesetsQuery.fetchNextPage(); }}
                    type="button"
                  >
                    {changesetsQuery.isFetchingNextPage ? "Loading…" : "Load more"}
                  </button>
                ) : null}
                <button
                  className="font-medium text-sky-700 transition hover:underline dark:text-sky-400"
                  onClick={() => setFilter("all")}
                  type="button"
                >
                  Show all open ({hasMore ? `${counts.all}+` : counts.all})
                </button>
              </div>
            </div>
          ) : (
            <ul className="divide-y divide-slate-200/80 dark:divide-zinc-800">
              {visibleChangesets.map((entry) => {
                const cs = entry.changeset;
                const csRouteId = cs.handle || cs.id || "";
                const sliceLabel =
                  cs.authoringSlice?.account && cs.authoringSlice?.slice
                    ? `${cs.authoringSlice.account}/${cs.authoringSlice.slice}`
                    : "";
                const title = (cs.title ?? "").trim() || "Untitled changeset";

                return (
                  <li
                    className="flex min-w-0 flex-col gap-1.5 px-4 py-3 transition hover:bg-slate-50/80 dark:hover:bg-zinc-800/40 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
                    key={cs.id || csRouteId}
                  >
                    <div className="min-w-0 flex-1">
                      <Link
                        className="line-clamp-2 text-sm font-semibold leading-5 text-zinc-950 underline-offset-2 [overflow-wrap:anywhere] hover:text-sky-700 hover:underline focus-visible:ring-2 focus-visible:ring-sky-500 dark:text-zinc-50 dark:hover:text-sky-400"
                        params={{ id: csRouteId }}
                        title={title}
                        to="/cs/$id"
                      >
                        {title}
                      </Link>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 [overflow-wrap:anywhere] dark:text-zinc-400">
                        {sliceLabel ? (
                          <span className="truncate font-medium text-slate-700 dark:text-zinc-300" title={sliceLabel}>
                            {sliceLabel}
                          </span>
                        ) : null}
                        {cs.status === "draft" && entry.signalTone !== "neutral" ? <span>Draft</span> : null}
                        {cs.handle ? <span className="max-w-full truncate font-mono text-[11px]">#{cs.handle}</span> : null}
                        <ChangesetMetaLine changeset={cs} />
                        {cs.updatedAt || cs.createdAt ? (
                          <Timestamp relative value={cs.updatedAt || cs.createdAt} />
                        ) : null}
                      </div>
                    </div>
                    <span
                      className={cn(
                        "inline-flex items-center gap-1.5 text-xs font-medium sm:max-w-[40%]",
                        SIGNAL_TEXT_CLASSES[entry.signalTone]
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className={cn(
                          "size-1.5 shrink-0 rounded-full",
                          SIGNAL_DOT_CLASSES[entry.signalTone],
                          entry.runningCI && "motion-safe:animate-pulse"
                        )}
                      />
                      {entry.signalTone === "neutral" && cs.status === "draft" ? "Draft" : entry.signalLabel}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}

          {changesetsQuery.isFetchNextPageError ? (
            <div className="flex items-center justify-between gap-2 border-t border-slate-200 px-4 py-2.5 text-xs text-rose-700 dark:border-zinc-800 dark:text-rose-300" role="alert">
              <span>Could not load more changesets.</span>
              <button
                className="font-medium underline"
                onClick={() => { void changesetsQuery.fetchNextPage(); }}
                type="button"
              >
                Try again
              </button>
            </div>
          ) : null}

          {hiddenLoadedCount > 0 ? (
            <button
              aria-expanded={false}
              className="w-full border-t border-slate-200 px-4 py-3 text-xs font-medium text-sky-700 hover:underline dark:border-zinc-800 dark:text-sky-300"
              onClick={() => setExpanded(true)}
              type="button"
            >
              Show {hiddenLoadedCount} more changeset{hiddenLoadedCount === 1 ? "" : "s"}
            </button>
          ) : hasMore && filteredChangesets.length > 0 ? (
            <button
              className="w-full border-t border-slate-200 px-4 py-3 text-xs font-medium text-sky-700 hover:underline disabled:opacity-60 dark:border-zinc-800 dark:text-sky-300"
              disabled={changesetsQuery.isFetchingNextPage}
              onClick={() => {
                setExpanded(true);
                void changesetsQuery.fetchNextPage();
              }}
              type="button"
            >
              {changesetsQuery.isFetchingNextPage ? "Loading more changesets…" : "Load more changesets"}
            </button>
          ) : expanded && filteredChangesets.length > DEFAULT_VISIBLE_CHANGESETS ? (
            <button
              aria-expanded={true}
              className="w-full border-t border-slate-200 px-4 py-3 text-xs font-medium text-sky-700 hover:underline dark:border-zinc-800 dark:text-sky-300"
              onClick={() => setExpanded(false)}
              type="button"
            >
              Show fewer
            </button>
          ) : null}
        </div>
      )}
    </section>
  );
}
