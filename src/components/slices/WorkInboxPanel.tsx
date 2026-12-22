import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";

import type { Changeset, Notification } from "../../api/types";
import { useApi } from "../../api/useApi";
import { summarizeApprovals } from "../../lib/approvalSummary";
import { isMergeableStatus } from "../../lib/changesetStatus";
import { cn } from "../../lib/cn";
import { isHomeSlice } from "../../lib/sliceOrder";
import { accountSlicesListQuery, workInboxChangesetsQuery } from "../../queries/inbox";
import { notificationsQuery } from "../../queries/notifications";
import { useSelection } from "../../state/selection";
import { ChangesetMetaLine } from "../changesets/ChangesetMetaLine";
import { StatusBadge } from "../changesets/StatusBadge";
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

const SIGNAL_BADGE_CLASSES: Record<ClassifiedChangeset["signalTone"], string> = {
  rose: "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300",
  amber: "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200",
  sky: "border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-900/60 dark:bg-sky-950/40 dark:text-sky-300",
  emerald: "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300",
  neutral: "border-slate-200 bg-slate-50 text-slate-700 dark:border-zinc-700 dark:bg-zinc-800/70 dark:text-zinc-300"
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

function NotificationStrip({ notifications }: { notifications: readonly Notification[] }) {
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
            {notifications.length}
          </span>
        </div>
        <Link
          className="text-xs font-medium text-sky-700 transition hover:text-sky-900 hover:underline dark:text-sky-400 dark:hover:text-sky-300"
          to="/notifications"
        >
          View all →
        </Link>
      </div>
      <ul className="mt-2 divide-y divide-slate-200/70 overflow-hidden rounded-lg border border-slate-200/80 bg-white dark:divide-zinc-800/80 dark:border-zinc-800 dark:bg-zinc-900">
        {visible.map((item, idx) => {
          const meta = notificationKindMeta(item.kind);
          const href = safeInternalHref(item.href);
          return (
            <li key={item.id || `${href}-${idx}`}>
              <Link
                className="flex items-center justify-between gap-3 px-3 py-2 text-xs transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sky-500 dark:hover:bg-zinc-800/60"
                to={href as never}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    aria-hidden="true"
                    className={cn("size-2 shrink-0 rounded-full", meta.dotClass)}
                  />
                  <span
                    className={cn(
                      "hidden shrink-0 rounded-full border px-1.5 py-px text-[10px] font-medium sm:inline-flex",
                      meta.badgeClass
                    )}
                  >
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

export function WorkInboxPanel() {
  const api = useApi();
  const selection = useSelection();
  const effectiveAccount = (selection.activeAccount || selection.account || "").trim();
  const [filter, setFilter] = useState<InboxFilter>("all");

  const slicesQuery = useQuery({
    ...accountSlicesListQuery(api, effectiveAccount),
    enabled: Boolean(effectiveAccount)
  });
  const slices = slicesQuery.data ?? [];
  const viewSlices = useMemo(() => slices.filter((slice) => !isHomeSlice(slice)), [slices]);

  const changesetsQuery = useQuery({
    ...workInboxChangesetsQuery(api, slices),
    enabled: Boolean(effectiveAccount && slicesQuery.isSuccess && slices.length > 0)
  });

  const inboxNotificationsQuery = useQuery({
    ...notificationsQuery(api, {
      unreadOnly: true,
      includeActionItems: true,
      limit: 15
    }),
    enabled: Boolean(effectiveAccount)
  });

  const unreadNotifications = useMemo(
    () => (inboxNotificationsQuery.data?.notifications ?? []).filter((item) => !item.read),
    [inboxNotificationsQuery.data?.notifications]
  );

  const classified = useMemo(
    () =>
      (changesetsQuery.data ?? []).map((cs) =>
        classifyChangeset(cs, { account: selection.account, subjectId: selection.subjectId })
      ),
    [changesetsQuery.data, selection.account, selection.subjectId]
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

  const isBrandNewUser =
    slicesQuery.isSuccess &&
    !changesetsQuery.isLoading &&
    viewSlices.length === 0 &&
    classified.length === 0;

  const isLoading = slicesQuery.isLoading || (slices.length > 0 && changesetsQuery.isLoading);
  const totalAttentionCount = classified.length + unreadNotifications.length;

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
          {totalAttentionCount > 0 ? (
            <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-zinc-950 px-1.5 py-px text-[11px] font-semibold tabular-nums text-white dark:bg-zinc-100 dark:text-zinc-950">
              {totalAttentionCount}
            </span>
          ) : null}
        </div>
        <div className="flex items-center gap-3 text-xs">
          <Link
            className="font-medium text-slate-600 transition hover:text-zinc-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:text-zinc-400 dark:hover:text-zinc-100"
            to="/changesets"
          >
            All changesets →
          </Link>
        </div>
      </div>

      <NotificationStrip notifications={unreadNotifications} />

      {isLoading ? (
        <div className="space-y-2.5 p-4" data-testid="work-inbox-loading">
          <div className="h-4 w-48 animate-pulse rounded bg-slate-200/80 dark:bg-zinc-800" />
          <div className="h-12 w-full animate-pulse rounded-lg bg-slate-100 dark:bg-zinc-800/60" />
          <div className="h-12 w-full animate-pulse rounded-lg bg-slate-100 dark:bg-zinc-800/60" />
        </div>
      ) : isBrandNewUser ? (
        <OnboardingQuickStartCard account={effectiveAccount} />
      ) : classified.length === 0 ? (
        <div className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5 text-xs text-slate-600 dark:text-zinc-400">
            <span
              aria-hidden="true"
              className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 ring-1 ring-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-400 dark:ring-emerald-900/60"
            >
              <svg
                className="size-3.5"
                fill="none"
                stroke="currentColor"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2.2}
                viewBox="0 0 24 24"
              >
                <polyline points="20 6 9 17 4 12" />
              </svg>
            </span>
            <span>
              All caught up — no open changesets waiting across your slices.
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Link
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 hover:text-zinc-950 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-zinc-700 dark:hover:bg-zinc-800"
              to="/connect/github"
            >
              Connect GitHub
            </Link>
            <Link
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 hover:text-zinc-950 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-zinc-700 dark:hover:bg-zinc-800"
              search={{ account: effectiveAccount }}
              to="/slices/new"
            >
              New slice
            </Link>
          </div>
        </div>
      ) : (
        <div>
          <div
            aria-label="Filter open changesets"
            className="flex flex-wrap items-center gap-1.5 border-b border-slate-100 px-4 py-2.5 dark:border-zinc-800/80"
            role="group"
          >
            {FILTER_OPTIONS.map((option) => {
              const active = filter === option.id;
              const count = counts[option.id];
              return (
                <button
                  aria-pressed={active}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500",
                    active
                      ? "border-zinc-950 bg-zinc-950 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-950"
                      : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-zinc-950 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:border-zinc-700 dark:hover:text-zinc-100"
                  )}
                  key={option.id}
                  onClick={() => setFilter(option.id)}
                  type="button"
                >
                  <span>{option.label}</span>
                  <span
                    className={cn(
                      "rounded-full px-1.5 py-px font-mono text-[10px] tabular-nums",
                      active
                        ? "bg-white/20 text-white dark:bg-zinc-900/15 dark:text-zinc-950"
                        : "bg-slate-100 text-slate-500 dark:bg-zinc-800 dark:text-zinc-400"
                    )}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          {filteredChangesets.length === 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-5 text-xs text-slate-500 dark:text-zinc-400">
              <span>No open changesets match this filter.</span>
              <button
                className="font-medium text-sky-700 transition hover:underline dark:text-sky-400"
                onClick={() => setFilter("all")}
                type="button"
              >
                Show all open ({counts.all})
              </button>
            </div>
          ) : (
            <ul className="divide-y divide-slate-200/80 dark:divide-zinc-800">
              {filteredChangesets.map((entry) => {
                const cs = entry.changeset;
                const csRouteId = cs.handle || cs.id || "";
                const sliceLabel =
                  cs.authoringSlice?.account && cs.authoringSlice?.slice
                    ? `${cs.authoringSlice.account}/${cs.authoringSlice.slice}`
                    : "";
                const title = (cs.title ?? "").trim() || "Untitled changeset";

                return (
                  <li
                    className="flex flex-col gap-2.5 px-4 py-3 transition hover:bg-slate-50/80 dark:hover:bg-zinc-800/40 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
                    key={cs.id || csRouteId}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {sliceLabel ? (
                          <span className="inline-flex max-w-full items-center truncate rounded border border-slate-200/90 bg-slate-50 px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-600 dark:border-zinc-700/80 dark:bg-zinc-950 dark:text-zinc-300">
                            {sliceLabel}
                          </span>
                        ) : null}
                        <StatusBadge status={cs.status} />
                        <span
                          className={cn(
                            "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium",
                            SIGNAL_BADGE_CLASSES[entry.signalTone]
                          )}
                        >
                          <span
                            aria-hidden="true"
                            className={cn(
                              "size-1.5 shrink-0 rounded-full",
                              SIGNAL_DOT_CLASSES[entry.signalTone],
                              entry.runningCI && "animate-pulse"
                            )}
                          />
                          {entry.signalLabel}
                        </span>
                      </div>

                      <div className="mt-1.5 flex items-baseline gap-2">
                        <Link
                          className="truncate text-sm font-medium text-zinc-950 transition hover:text-sky-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:text-zinc-50 dark:hover:text-sky-400"
                          params={{ id: csRouteId }}
                          to="/cs/$id"
                        >
                          {title}
                        </Link>
                        {cs.handle ? (
                          <span className="shrink-0 font-mono text-[11px] text-slate-400 dark:text-zinc-500">
                            #{cs.handle}
                          </span>
                        ) : null}
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 dark:text-zinc-400">
                        <ChangesetMetaLine changeset={cs} />
                        {cs.updatedAt || cs.createdAt ? (
                          <Timestamp
                            className="text-[11px] text-slate-400 dark:text-zinc-500"
                            relative
                            value={cs.updatedAt || cs.createdAt}
                          />
                        ) : null}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center">
                      <Link
                        className="inline-flex items-center justify-center rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-zinc-900 shadow-2xs transition hover:border-sky-300 hover:bg-sky-50 hover:text-sky-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:border-sky-700 dark:hover:bg-sky-950/40 dark:hover:text-sky-300"
                        params={{ id: csRouteId }}
                        to="/cs/$id"
                      >
                        Review →
                      </Link>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
