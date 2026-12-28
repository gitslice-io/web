import { MirrorAlerts } from "../notification-center/MirrorAlerts";
import { useInfiniteQuery, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Check } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import type { Changeset, Notification, SliceRef } from "../../api/types";
import { useApi } from "../../api/useApi";
import { summarizeApprovals } from "../../lib/approvalSummary";
import { isMergeableStatus } from "../../lib/changesetStatus";
import { cn } from "../../lib/cn";
import {
  matchesChangesetId,
  MAX_WATCH_EXPLICIT_TARGETS,
  MAX_WATCH_SLICE_REFS
} from "../../lib/liveEvents";
import { useSharedSlices } from "../../lib/permissions";
import { isHomeSlice } from "../../lib/sliceOrder";
import { changesetKey } from "../../queries/changesets";
import {
  accountSlicesListQuery,
  dedupeInboxChangesets,
  workInboxChangesetsQuery
} from "../../queries/inbox";
import { notificationsQuery } from "../../queries/notifications";
import { useSelection } from "../../state/selection";
import { ChangesetMetaLine } from "../changesets/ChangesetMetaLine";
import {
  LIVE_EVENTS_FALLBACK_POLL_MS,
  useLiveEventsStatus,
  useWatchScope
} from "../LiveEventsProvider";
import { notificationKindMeta, safeInternalHref } from "../notification-center/notificationMeta";
import { Timestamp } from "../Timestamp";
import { Icon } from "../ui/Icon";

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
export const INBOX_EXIT_CONFIRM_MS = 550;
export const INBOX_EXIT_COLLAPSE_MS = 300;

type ExitOutcome = "landed" | "closed";
type ExitPhase = "confirming" | "collapsing";

interface ExitingInboxEntry {
  key: string;
  entry: ClassifiedChangeset;
  anchorIndex: number;
  outcome: ExitOutcome;
  phase: ExitPhase;
}

function changesetEntryKey(cs: Changeset): string {
  return (cs.id || cs.handle || "").trim();
}

function extractChangesetTokenFromHref(href?: string): string {
  const safe = safeInternalHref(href);
  const match = /^\/cs\/([^/?#]+)/.exec(safe);
  return match?.[1] ? decodeURIComponent(match[1]) : "";
}

function matchesSubmittedNotification(cs: Changeset, notifications: readonly Notification[]): boolean {
  for (const item of notifications) {
    if (item.kind !== "changeset.submitted") {
      continue;
    }
    if (matchesChangesetId(item.changesetId, cs.id) || matchesChangesetId(item.changesetId, cs.handle)) {
      return true;
    }
    const hrefToken = extractChangesetTokenFromHref(item.href);
    if (hrefToken && (matchesChangesetId(hrefToken, cs.id) || matchesChangesetId(hrefToken, cs.handle))) {
      return true;
    }
  }
  return false;
}

function detectExitOutcome(
  cs: Changeset,
  notifications: readonly Notification[],
  queryClient: QueryClient
): ExitOutcome {
  if (matchesSubmittedNotification(cs, notifications)) {
    return "landed";
  }
  for (const candidate of [cs.id, cs.handle]) {
    const trimmed = (candidate ?? "").trim();
    if (!trimmed) {
      continue;
    }
    const cached = queryClient.getQueryData<Changeset>(changesetKey(trimmed));
    if ((cached?.status ?? "").toLowerCase() === "submitted") {
      return "landed";
    }
  }
  return "closed";
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export function WorkInboxPanel() {
  const api = useApi();
  const queryClient = useQueryClient();
  const selection = useSelection();
  const effectiveAccount = (selection.activeAccount || selection.account || "").trim();
  const [filter, setFilter] = useState<InboxFilter>("all");
  const [expanded, setExpanded] = useState(false);
  const [exitingEntries, setExitingEntries] = useState<ExitingInboxEntry[]>([]);
  const { connected: liveConnected } = useLiveEventsStatus();

  const exitTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>[]>>(new Map());
  const prevSnapshotRef = useRef<{
    account: string;
    filter: InboxFilter;
    loadedKeys: Set<string>;
    visible: Array<{ key: string; entry: ClassifiedChangeset }>;
  }>({
    account: "",
    filter: "all",
    loadedKeys: new Set(),
    visible: []
  });

  const clearExitTimers = (key?: string) => {
    if (key) {
      const timers = exitTimersRef.current.get(key);
      if (timers) {
        for (const t of timers) {
          clearTimeout(t);
        }
        exitTimersRef.current.delete(key);
      }
      return;
    }
    for (const timers of exitTimersRef.current.values()) {
      for (const t of timers) {
        clearTimeout(t);
      }
    }
    exitTimersRef.current.clear();
  };

  useEffect(() => () => clearExitTimers(), []);

  const slicesQuery = useQuery({
    ...accountSlicesListQuery(api, effectiveAccount),
    enabled: Boolean(effectiveAccount)
  });
  const shared = useSharedSlices(Boolean(effectiveAccount));

  const changesetsQuery = useInfiniteQuery({
    ...workInboxChangesetsQuery(api, effectiveAccount),
    enabled: Boolean(effectiveAccount),
    refetchInterval: liveConnected ? false : LIVE_EVENTS_FALLBACK_POLL_MS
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
  const allNotifications = inboxNotificationsQuery.data?.notifications ?? [];
  const unreadNotifications = useMemo(
    () => allNotifications.filter((item) => !item.read),
    [allNotifications]
  );

  const loadedChangesets = useMemo(
    () => dedupeInboxChangesets(changesetsQuery.data?.pages),
    [changesetsQuery.data?.pages]
  );

  const watchedChangesetIds = useMemo(
    () =>
      loadedChangesets
        .map((cs) => changesetEntryKey(cs))
        .filter(Boolean)
        .slice(0, MAX_WATCH_EXPLICIT_TARGETS),
    [loadedChangesets]
  );

  const watchedSliceRefs = useMemo<SliceRef[]>(() => {
    const seen = new Set<string>();
    const refs: SliceRef[] = [];
    const add = (account?: string, slice?: string) => {
      if (refs.length >= MAX_WATCH_SLICE_REFS) {
        return;
      }
      const a = (account ?? "").trim();
      const s = (slice ?? "").trim();
      if (!a || !s) {
        return;
      }
      const key = `${a}/${s}`;
      if (seen.has(key)) {
        return;
      }
      seen.add(key);
      refs.push({ account: a, slice: s });
    };
    for (const cs of loadedChangesets) {
      add(cs.authoringSlice?.account, cs.authoringSlice?.slice);
    }
    for (const item of slicesQuery.data ?? []) {
      add(item.ref?.account, item.ref?.slice);
    }
    for (const grant of shared.data ?? []) {
      add(grant.slice?.ref?.account, grant.slice?.ref?.slice);
    }
    return refs;
  }, [loadedChangesets, shared.data, slicesQuery.data]);

  useWatchScope({
    includeInbox: true,
    changesetIds: watchedChangesetIds,
    sliceRefs: watchedSliceRefs,
    enabled: Boolean(effectiveAccount)
  });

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

  const visibleChangesets = useMemo(
    () => (expanded ? filteredChangesets : filteredChangesets.slice(0, DEFAULT_VISIBLE_CHANGESETS)),
    [expanded, filteredChangesets]
  );

  // Detect changesets that drop out of `loadedChangesets` on live refreshes and
  // animate them out with a brief Landed/Closed confirmation beat before collapsing.
  useEffect(() => {
    const prev = prevSnapshotRef.current;
    const currentLoadedKeys = new Set(
      loadedChangesets.map((cs) => changesetEntryKey(cs)).filter(Boolean)
    );
    const currentVisible = visibleChangesets
      .map((entry) => ({ key: changesetEntryKey(entry.changeset), entry }))
      .filter((item) => Boolean(item.key));

    const accountChanged = prev.account !== effectiveAccount;
    const filterChanged = prev.filter !== filter;

    if (accountChanged || filterChanged) {
      clearExitTimers();
      setExitingEntries([]);
      prevSnapshotRef.current = {
        account: effectiveAccount,
        filter,
        loadedKeys: currentLoadedKeys,
        visible: currentVisible
      };
      return;
    }

    if (changesetsQuery.isLoading || !changesetsQuery.data) {
      return;
    }

    // Cancel any exiting rows that re-appeared in the active open list.
    setExitingEntries((current) => {
      if (current.length === 0) {
        return current;
      }
      let changed = false;
      const kept = current.filter((item) => {
        if (currentLoadedKeys.has(item.key)) {
          clearExitTimers(item.key);
          changed = true;
          return false;
        }
        return true;
      });
      return changed ? kept : current;
    });

    if (prev.loadedKeys.size > 0 && !prefersReducedMotion()) {
      const removed: ExitingInboxEntry[] = [];
      for (let idx = 0; idx < prev.visible.length; idx++) {
        const item = prev.visible[idx];
        if (!currentLoadedKeys.has(item.key) && !exitTimersRef.current.has(item.key)) {
          removed.push({
            key: item.key,
            entry: item.entry,
            anchorIndex: idx,
            outcome: detectExitOutcome(item.entry.changeset, allNotifications, queryClient),
            phase: "confirming"
          });
        }
      }

      if (removed.length > 0) {
        setExitingEntries((current) => {
          const existingKeys = new Set(current.map((e) => e.key));
          const additions = removed.filter((r) => !existingKeys.has(r.key));
          return additions.length > 0 ? [...current, ...additions] : current;
        });

        for (const item of removed) {
          const collapseTimer = setTimeout(() => {
            setExitingEntries((current) =>
              current.map((entry) =>
                entry.key === item.key ? { ...entry, phase: "collapsing" } : entry
              )
            );
          }, INBOX_EXIT_CONFIRM_MS);

          const removeTimer = setTimeout(() => {
            exitTimersRef.current.delete(item.key);
            setExitingEntries((current) => current.filter((entry) => entry.key !== item.key));
          }, INBOX_EXIT_CONFIRM_MS + INBOX_EXIT_COLLAPSE_MS);

          exitTimersRef.current.set(item.key, [collapseTimer, removeTimer]);
        }
      }
    }

    prevSnapshotRef.current = {
      account: effectiveAccount,
      filter,
      loadedKeys: currentLoadedKeys,
      visible: currentVisible
    };
  }, [
    allNotifications,
    changesetsQuery.data,
    changesetsQuery.isLoading,
    effectiveAccount,
    filter,
    loadedChangesets,
    queryClient,
    visibleChangesets
  ]);

  // If a `changeset.submitted` notification arrives slightly after the changeset
  // dropped from the open list, upgrade its in-flight exit badge to "Landed".
  useEffect(() => {
    if (exitingEntries.length === 0 || allNotifications.length === 0) {
      return;
    }
    setExitingEntries((current) => {
      let changed = false;
      const next = current.map((item) => {
        if (item.outcome === "closed" && matchesSubmittedNotification(item.entry.changeset, allNotifications)) {
          changed = true;
          return { ...item, outcome: "landed" as const };
        }
        return item;
      });
      return changed ? next : current;
    });
  }, [allNotifications, exitingEntries.length]);

  const displayRows = useMemo(() => {
    const activeKeys = new Set<string>();
    const rows: Array<{ key: string; entry: ClassifiedChangeset; exiting: ExitingInboxEntry | null }> = [];
    for (const entry of visibleChangesets) {
      const key = changesetEntryKey(entry.changeset);
      if (key) {
        activeKeys.add(key);
      }
      rows.push({ key, entry, exiting: null });
    }
    const sortedExiting = exitingEntries
      .filter((item) => !activeKeys.has(item.key))
      .sort((a, b) => a.anchorIndex - b.anchorIndex);
    for (const item of sortedExiting) {
      const insertAt = Math.min(Math.max(0, item.anchorIndex), rows.length);
      rows.splice(insertAt, 0, { key: item.key, entry: item.entry, exiting: item });
    }
    return rows;
  }, [exitingEntries, visibleChangesets]);

  if (!effectiveAccount) {
    return null;
  }

  const hasChangesetsError = changesetsQuery.isError && loadedChangesets.length === 0;
  const hasMore = Boolean(changesetsQuery.hasNextPage);
  const hasDisplayedChangesets = classified.length > 0 || exitingEntries.length > 0;
  const fetchingOnboardingSignals = slicesQuery.isLoading || shared.isLoading;
  const isLoading =
    changesetsQuery.isLoading ||
    (!hasChangesetsError && !hasDisplayedChangesets && fetchingOnboardingSignals);
  const slicesErrored = slicesQuery.isError || shared.isError;
  const isBrandNewUser =
    !hasChangesetsError &&
    !slicesErrored &&
    !inboxNotificationsQuery.isLoading &&
    !unreadNotifications.length &&
    !mirrorAlerts.length &&
    !shared.data?.length &&
    !(slicesQuery.data ?? []).some((slice) => !isHomeSlice(slice)) &&
    !hasDisplayedChangesets;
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
      ) : !hasDisplayedChangesets && mirrorAlerts.length ? null : !hasDisplayedChangesets ? (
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

          {displayRows.length === 0 ? (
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
              {displayRows.map(({ key: rowKey, entry, exiting }) => {
                const cs = entry.changeset;
                const csRouteId = cs.handle || cs.id || "";
                const sliceLabel =
                  cs.authoringSlice?.account && cs.authoringSlice?.slice
                    ? `${cs.authoringSlice.account}/${cs.authoringSlice.slice}`
                    : "";
                const title = (cs.title ?? "").trim() || "Untitled changeset";
                const isLandedExit = exiting?.outcome === "landed";

                return (
                  <li
                    className={cn(
                      "grid transition-[grid-template-rows,opacity,transform] duration-300 ease-out motion-reduce:transition-none",
                      exiting?.phase === "collapsing"
                        ? "grid-rows-[0fr] -translate-y-1 border-transparent opacity-0"
                        : "grid-rows-[1fr] translate-y-0 opacity-100"
                    )}
                    data-changeset-exiting={exiting ? exiting.phase : undefined}
                    data-exit-outcome={exiting ? exiting.outcome : undefined}
                    key={rowKey || csRouteId}
                  >
                    <div className="overflow-hidden">
                      <div
                        className={cn(
                          "flex min-w-0 flex-col gap-1.5 px-4 py-3 transition-colors duration-300 sm:flex-row sm:items-center sm:justify-between sm:gap-4",
                          exiting
                            ? isLandedExit
                              ? "pointer-events-none bg-emerald-50/75 dark:bg-emerald-950/35"
                              : "pointer-events-none bg-slate-50/90 dark:bg-zinc-800/50"
                            : "hover:bg-slate-50/80 dark:hover:bg-zinc-800/40"
                        )}
                      >
                        <div className="min-w-0 flex-1">
                          <Link
                            className={cn(
                              "line-clamp-2 text-sm font-semibold leading-5 underline-offset-2 [overflow-wrap:anywhere] focus-visible:ring-2 focus-visible:ring-sky-500",
                              exiting
                                ? "text-slate-600 dark:text-zinc-300"
                                : "text-zinc-950 hover:text-sky-700 hover:underline dark:text-zinc-50 dark:hover:text-sky-400"
                            )}
                            params={{ id: csRouteId }}
                            tabIndex={exiting ? -1 : undefined}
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
                            {!exiting && cs.status === "draft" && entry.signalTone !== "neutral" ? <span>Draft</span> : null}
                            {cs.handle ? <span className="max-w-full truncate font-mono text-[11px]">#{cs.handle}</span> : null}
                            <ChangesetMetaLine changeset={cs} />
                            {cs.updatedAt || cs.createdAt ? (
                              <Timestamp relative value={cs.updatedAt || cs.createdAt} />
                            ) : null}
                          </div>
                        </div>
                        {exiting ? (
                          <span
                            className={cn(
                              "inline-flex items-center gap-1.5 text-xs font-medium sm:max-w-[40%]",
                              isLandedExit
                                ? "text-emerald-700 dark:text-emerald-300"
                                : "text-slate-600 dark:text-zinc-400"
                            )}
                            role="status"
                          >
                            {isLandedExit ? (
                              <Icon className="text-emerald-600 dark:text-emerald-400" icon={Check} size="xs" />
                            ) : (
                              <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-slate-400 dark:bg-zinc-500" />
                            )}
                            {isLandedExit ? "Landed" : "Closed"}
                          </span>
                        ) : (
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
                        )}
                      </div>
                    </div>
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
