import { Suspense, lazy, useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { RpcError, isDefiniteClientError, isUnauthenticatedError } from "../../api/rpcError";
import type { CheckRun, AutomationRun, PatchsetCIApprovalStatus } from "../../api/types";
import { useApi } from "../../api/useApi";
import { cn } from "../../lib/cn";
import { isFinalAutomationStatus, isTerminalCheckStatus } from "../../lib/checkStatus";
import { checkRunsQuery, automationRunsQuery } from "../../queries/checks";
import {
  LIVE_EVENTS_FALLBACK_POLL_MS,
  useLiveEventsStatus,
  useWatchScope
} from "../../components/LiveEventsProvider";
import type { ApprovalSummary } from "./approvalSummary";
import { groupAutomationsAndChecks } from "./automationGrouping";

const LazyApprovalsCard = lazy(() =>
  import("./ApprovalsCard").then((mod) => ({ default: mod.ApprovalsCard }))
);
const LazyAutomationsChecksPanel = lazy(() =>
  import("./AutomationsChecksPanel").then((mod) => ({
    default: mod.AutomationsChecksPanel
  }))
);

export interface ChecksSummary {
  label: string;
  tone: "passed" | "running" | "failed" | "muted";
  live: boolean;
}

export function useChangesetChecksSummary({
  changesetId,
  ciApprovalStatus,
  patchsetId,
  signedOut = false,
  terminal = false
}: {
  changesetId: string;
  ciApprovalStatus?: PatchsetCIApprovalStatus;
  patchsetId: string;
  signedOut?: boolean;
  terminal?: boolean;
}) {
  const api = useApi();
  const { connected: liveConnected } = useLiveEventsStatus();

  useWatchScope({
    changesetIds: changesetId ? [changesetId] : [],
    enabled: Boolean(changesetId) && !signedOut
  });

  const checkQueryOpts = useMemo(
    () => checkRunsQuery(api, changesetId, patchsetId),
    [api, changesetId, patchsetId]
  );
  const automationQueryOpts = useMemo(
    () => automationRunsQuery(api, changesetId),
    [api, changesetId]
  );

  const checksQuery = useQuery({
    ...checkQueryOpts,
    enabled:
      Boolean(changesetId && patchsetId) &&
      !signedOut &&
      typeof api.listCheckRuns === "function",
    placeholderData: (previousData, previousQuery) =>
      previousQuery?.queryKey[1] === changesetId ? previousData : undefined,
    retry: (failures, error) => !isUnauthenticatedError(error) && failures < 3,
    refetchInterval: (query) =>
      query.state.data?.some((run) => !isTerminalCheckStatus(run.status))
        ? liveConnected
          ? false
          : LIVE_EVENTS_FALLBACK_POLL_MS
        : false
  });

  const automationsQuery = useQuery({
    ...automationQueryOpts,
    enabled:
      Boolean(changesetId) &&
      !signedOut &&
      typeof api.listAutomationRuns === "function",
    retry: (failures, error) =>
      !isDefiniteClientError(error) &&
      !isUnauthenticatedError(error) &&
      !(error instanceof RpcError && error.status === 503) &&
      failures < 3,
    refetchInterval: (query) =>
      query.state.data?.some((run) => !isFinalAutomationStatus(run.status))
        ? liveConnected
          ? false
          : LIVE_EVENTS_FALLBACK_POLL_MS
        : false
  });

  const checkRuns = checksQuery.data ?? [];
  const automationRuns = automationsQuery.isError ? [] : (automationsQuery.data ?? []);
  const grouped = useMemo(
    () => groupAutomationsAndChecks(automationRuns, checkRuns, patchsetId),
    [automationRuns, checkRuns, patchsetId]
  );

  const patchsetMatchesStatus = Boolean(
    !ciApprovalStatus?.patchsetId || ciApprovalStatus.patchsetId === patchsetId
  );
  const ciApprovalApplies = Boolean(ciApprovalStatus?.required && patchsetMatchesStatus);
  const ciApprovalPending = Boolean(!terminal && ciApprovalApplies && !ciApprovalStatus?.approved);
  const secretsApprovalApplies = Boolean(
    ciApprovalStatus?.secretsApprovalRequired && patchsetMatchesStatus
  );
  const secretsApprovalPending = Boolean(
    !terminal && !ciApprovalPending && secretsApprovalApplies && !ciApprovalStatus?.secretsApproved
  );

  const checksSignedOut =
    signedOut || (checksQuery.isError && isUnauthenticatedError(checksQuery.error));
  const rawChecksSummary = summarizeChecksAndAutomations(
    grouped.activeCheckRuns,
    grouped.primaryAutomations,
    checksSignedOut
  );
  const checksSummary: ChecksSummary | null =
    rawChecksSummary ??
    (ciApprovalPending
      ? { label: "CI awaiting approval", tone: "running", live: false }
      : secretsApprovalPending
        ? { label: "CI ran without secrets", tone: "running", live: false }
        : null);

  return {
    checkRuns,
    checksQuery,
    checksSignedOut,
    checksSummary,
    ciApprovalApplies,
    ciApprovalPending,
    grouped,
    secretsApprovalApplies,
    secretsApprovalPending
  };
}

export function summarizeChecksAndAutomations(
  checkRuns: readonly CheckRun[],
  primaryAutomations: readonly { automation: AutomationRun; checks: CheckRun[] }[],
  signedOut: boolean
): ChecksSummary | null {
  if (signedOut) {
    return { label: "Sign in for checks", tone: "muted", live: false };
  }

  const totalChecks = checkRuns.length;
  const totalAutomations = primaryAutomations.length;
  if (totalChecks === 0 && totalAutomations === 0) {
    return null;
  }

  const failedChecks = checkRuns.filter((run) => {
    const s = (run.status ?? "").toLowerCase();
    return s === "failed" || s === "errored" || s === "timed_out";
  }).length;
  const failedAutomations = primaryAutomations.filter(({ automation }) => {
    const s = (automation.status ?? "").toLowerCase();
    return s === "failed" || s === "errored" || s === "timed_out";
  }).length;
  const runningChecks = checkRuns.filter((run) => !isTerminalCheckStatus(run.status)).length;
  const runningAutomations = primaryAutomations.filter(
    ({ automation }) => !isFinalAutomationStatus(automation.status)
  ).length;
  const passedChecks = checkRuns.filter((run) => {
    const s = (run.status ?? "").toLowerCase();
    return s === "passed" || s === "succeeded";
  }).length;
  const canceledChecks = checkRuns.filter((run) => {
    const s = (run.status ?? "").toLowerCase();
    return s === "canceled";
  }).length;
  const succeededAutomations = primaryAutomations.filter(({ automation }) => {
    const s = (automation.status ?? "").toLowerCase();
    return s === "succeeded" || s === "passed";
  }).length;
  const canceledAutomations = primaryAutomations.filter(({ automation }) => {
    const s = (automation.status ?? "").toLowerCase();
    return s === "canceled";
  }).length;

  const live = runningChecks > 0 || runningAutomations > 0;

  if (failedChecks > 0) {
    return {
      label: `${failedChecks}/${totalChecks} check${totalChecks === 1 ? "" : "s"} failed`,
      tone: "failed",
      live
    };
  }
  if (failedAutomations > 0) {
    return {
      label: `${failedAutomations} automation${failedAutomations === 1 ? "" : "s"} failed`,
      tone: "failed",
      live
    };
  }
  if (live) {
    if (totalChecks > 0) {
      return {
        label: `Checks ${passedChecks}/${totalChecks}`,
        tone: "running",
        live: true
      };
    }
    return { label: "Automations running", tone: "running", live: true };
  }
  if (totalChecks > 0) {
    if (canceledChecks > 0) {
      return {
        label:
          passedChecks > 0
            ? `${passedChecks}/${totalChecks} check${totalChecks === 1 ? "" : "s"} passed · ${canceledChecks} canceled`
            : `${canceledChecks}/${totalChecks} check${totalChecks === 1 ? "" : "s"} canceled`,
        tone: "muted",
        live: false
      };
    }
    return {
      label: `${passedChecks}/${totalChecks} check${totalChecks === 1 ? "" : "s"} passed`,
      tone: "passed",
      live: false
    };
  }
  if (succeededAutomations === 0 && canceledAutomations > 0) {
    return {
      label: `${canceledAutomations} automation${canceledAutomations === 1 ? "" : "s"} canceled`,
      tone: "muted",
      live: false
    };
  }
  const completedCount = succeededAutomations > 0 ? succeededAutomations : totalAutomations;
  return {
    label: `${completedCount} automation${completedCount === 1 ? "" : "s"} succeeded`,
    tone: "passed",
    live: false
  };
}

export function ReadinessStrip({
  approvalSummary,
  canApproveCI = false,
  changesRequestedCount = 0,
  changesetId,
  ciApprovalStatus,
  isAccountAdmin = false,
  patchsetId,
  pathPrefix,
  signedOut = false,
  terminal = false,
  unresolvedThreadCount = 0
}: {
  approvalSummary: ApprovalSummary;
  canApproveCI?: boolean;
  changesRequestedCount?: number;
  changesetId: string;
  ciApprovalStatus?: PatchsetCIApprovalStatus;
  isAccountAdmin?: boolean;
  patchsetId: string;
  pathPrefix?: string;
  signedOut?: boolean;
  terminal?: boolean;
  unresolvedThreadCount?: number;
}) {
  const {
    checkRuns,
    checksQuery,
    checksSignedOut,
    checksSummary,
    ciApprovalApplies,
    ciApprovalPending,
    grouped,
    secretsApprovalApplies,
    secretsApprovalPending
  } = useChangesetChecksSummary({
    changesetId,
    ciApprovalStatus,
    patchsetId,
    signedOut,
    terminal
  });

  const [expanded, setExpanded] = useState(ciApprovalPending || secretsApprovalPending);
  useEffect(() => {
    if (ciApprovalPending || secretsApprovalPending) {
      setExpanded(true);
    }
  }, [ciApprovalPending, secretsApprovalPending]);
  const showApprovals =
    !terminal &&
    (approvalSummary.hasRequirements || approvalSummary.currentApprovals.length > 0);
  const showChecks =
    Boolean(changesetId && patchsetId) &&
    (ciApprovalApplies ||
      secretsApprovalApplies ||
      checksSignedOut ||
      checksQuery.isError ||
      checkRuns.length > 0 ||
      grouped.primaryAutomations.length > 0 ||
      grouped.skippedAutomations.length > 0);

  const showReviewFeedback =
    !terminal && (changesRequestedCount > 0 || unresolvedThreadCount > 0);
  if (!showApprovals && !showChecks && !showReviewFeedback) {
    return null;
  }

  const hasRedBlocker =
    !terminal && (checksSummary?.tone === "failed" || changesRequestedCount > 0);
  const hasAmberAttention =
    !terminal &&
    !hasRedBlocker &&
    (ciApprovalPending || approvalSummary.badgeTone === "needed" || unresolvedThreadCount > 0);
  const stripToneClass = hasRedBlocker
    ? "bg-rose-50/45 dark:bg-rose-950/20"
    : hasAmberAttention
      ? "bg-amber-50/35 dark:bg-amber-950/15"
      : undefined;

  const hasExpandableDetails = showApprovals || showChecks;
  const summaryBadges = (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
      {hasExpandableDetails ? (
        <svg
          aria-hidden="true"
          className="readiness-chevron h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-zinc-500"
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="2.2"
          viewBox="0 0 16 16"
        >
          <path d="m6 4 4 4-4 4" />
        </svg>
      ) : null}

      {showApprovals ? (
        <span
          className={cn(
            "inline-flex items-center gap-1.5 font-medium",
            approvalSummary.badgeTone === "met" || approvalSummary.badgeTone === "approved"
              ? "text-emerald-700 dark:text-emerald-300"
              : approvalSummary.badgeTone === "needed"
                ? "text-amber-800 dark:text-amber-200"
                : "text-slate-600 dark:text-zinc-400"
          )}
        >
          <StatusGlyph
            tone={
              approvalSummary.badgeTone === "met" || approvalSummary.badgeTone === "approved"
                ? "passed"
                : approvalSummary.badgeTone === "needed"
                  ? "needed"
                  : "muted"
            }
          />
          <span>{approvalSummary.badgeLabel}</span>
        </span>
      ) : null}

      {showApprovals && checksSummary ? (
        <span aria-hidden="true" className="text-slate-400 dark:text-zinc-600">
          ·
        </span>
      ) : null}

      {checksSummary ? (
        <span
          className={cn(
            "inline-flex items-center gap-1.5 font-medium",
            checksSummary.tone === "passed" && "text-emerald-700 dark:text-emerald-300",
            checksSummary.tone === "running" && "text-amber-800 dark:text-amber-200",
            checksSummary.tone === "failed" && "text-rose-700 dark:text-rose-300",
            checksSummary.tone === "muted" && "text-slate-500 dark:text-zinc-400"
          )}
        >
          <StatusGlyph
            live={checksSummary.live}
            tone={checksSummary.tone === "running" ? "needed" : checksSummary.tone}
          />
          <span>{checksSummary.label}</span>
        </span>
      ) : null}

      {!terminal && changesRequestedCount > 0 ? (
        <>
          {(showApprovals || checksSummary) ? (
            <span aria-hidden="true" className="text-slate-400 dark:text-zinc-600">
              ·
            </span>
          ) : null}
          <span className="inline-flex items-center gap-1 font-medium text-rose-700 dark:text-rose-300">
            <StatusGlyph tone="failed" />
            <span>
              {changesRequestedCount === 1
                ? "Changes requested"
                : `${changesRequestedCount} requested changes`}
            </span>
          </span>
        </>
      ) : null}

      {!terminal && unresolvedThreadCount > 0 ? (
        <>
          {(showApprovals || checksSummary || changesRequestedCount > 0) ? (
            <span aria-hidden="true" className="text-slate-400 dark:text-zinc-600">
              ·
            </span>
          ) : null}
          <span className="inline-flex items-center gap-1 font-medium text-amber-800 dark:text-amber-200">
            <span>
              {unresolvedThreadCount} unresolved{" "}
              {unresolvedThreadCount === 1 ? "thread" : "threads"}
            </span>
          </span>
        </>
      ) : null}
    </div>
  );

  if (!hasExpandableDetails) {
    return (
      <div
        className={cn(
          "border-t border-slate-100 px-3 py-1.5 text-xs dark:border-zinc-800 md:px-4 md:py-2",
          stripToneClass
        )}
      >
        {summaryBadges}
      </div>
    );
  }

  return (
    <details
      className="readiness-details border-t border-slate-100 dark:border-zinc-800"
      open={expanded}
    >
      <summary
        className={cn(
          "flex cursor-pointer select-none items-center justify-between gap-2 px-3 py-1.5 text-xs transition hover:bg-slate-50/80 dark:hover:bg-zinc-800/40 md:px-4 md:py-2",
          stripToneClass
        )}
        onClick={(event) => {
          event.preventDefault();
          setExpanded((current) => !current);
        }}
      >
        {summaryBadges}
        <span className="shrink-0 text-[11px] font-medium text-slate-400 dark:text-zinc-500 max-sm:hidden">
          {expanded ? "Hide" : "Details"}
        </span>
      </summary>

      {expanded ? (
        <div className="border-t border-slate-100 bg-slate-50/40 dark:border-zinc-800 dark:bg-zinc-950/30">
          <Suspense
            fallback={
              <div className="px-4 py-3 text-xs text-slate-500 dark:text-zinc-400">
                Loading checks and approvals…
              </div>
            }
          >
            {showApprovals ? (
              <LazyApprovalsCard
                embedded
                pathPrefix={pathPrefix}
                summary={approvalSummary}
                terminal={terminal}
              />
            ) : null}
            {showChecks ? (
              <div className={cn(showApprovals && "border-t border-slate-100 dark:border-zinc-800")}>
                <LazyAutomationsChecksPanel
                  canApproveCI={canApproveCI}
                  changesetId={changesetId}
                  ciApprovalStatus={ciApprovalStatus}
                  embedded
                  isAccountAdmin={isAccountAdmin}
                  patchsetId={patchsetId}
                  signedOut={signedOut}
                  terminal={terminal}
                />
              </div>
            ) : null}
          </Suspense>
        </div>
      ) : null}
    </details>
  );
}

function StatusGlyph({
  live = false,
  tone
}: {
  live?: boolean;
  tone: "passed" | "needed" | "failed" | "muted";
}) {
  if (tone === "passed") {
    return (
      <svg
        aria-hidden="true"
        className="h-3.5 w-3.5 shrink-0"
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2.5"
        viewBox="0 0 24 24"
      >
        <polyline points="20 6 9 17 4 12" />
      </svg>
    );
  }
  if (tone === "failed") {
    return (
      <span
        aria-hidden="true"
        className="inline-block h-2 w-2 shrink-0 rounded-full bg-rose-500"
      />
    );
  }
  if (tone === "needed") {
    return (
      <span
        aria-hidden="true"
        className={cn(
          "inline-block h-2 w-2 shrink-0 rounded-full bg-amber-500",
          live && "animate-pulse"
        )}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-slate-400 dark:bg-zinc-500"
    />
  );
}
