import { Suspense, lazy, useEffect, useState } from "react";

import { isUnauthenticatedError } from "../../api/rpcError";
import type {
  CheckVerdict,
  PatchsetCIApprovalStatus,
  WorkflowRun
} from "../../api/types";
import { useApi } from "../../api/useApi";
import {
  LIVE_EVENTS_FALLBACK_POLL_MS,
  useLiveEventsStatus,
  useWatchScope
} from "../../components/LiveEventsProvider";
import {
  deriveWorkflowRunStatus,
  isTerminalCheckStatus,
  isWorkflowRunActive,
  isWorkflowRunFailure
} from "../../lib/checkStatus";
import { cn } from "../../lib/cn";
import { usePatchsetChecksAndRuns } from "../../queries/checks";
import type { ApprovalSummary } from "./approvalSummary";

const LazyApprovalsCard = lazy(() =>
  import("./ApprovalsCard").then((mod) => ({ default: mod.ApprovalsCard }))
);
const LazyChangesetChecksPanel = lazy(() =>
  import("./ChangesetChecksPanel").then((mod) => ({
    default: mod.ChangesetChecksPanel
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

  const {
    checksQuery,
    runsQuery,
    checksResponse,
    verdicts,
    runs
  } = usePatchsetChecksAndRuns({
    api,
    changesetId,
    patchsetId,
    enabled:
      Boolean(changesetId && patchsetId) &&
      !signedOut &&
      (typeof api.listChecks === "function" || typeof api.listRuns === "function"),
    fallbackPollMs: liveConnected ? false : LIVE_EVENTS_FALLBACK_POLL_MS
  });

  const activeRootRuns = runs.filter((r) => !r.parentRunId && !r.supersededByRunId);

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
  const rawChecksSummary = summarizeChecksAndWorkflows(
    verdicts,
    activeRootRuns,
    checksSignedOut,
    checksResponse?.evaluationStatus === "config_error"
  );
  const checksSummary: ChecksSummary | null =
    rawChecksSummary ??
    (ciApprovalPending
      ? { label: "CI awaiting approval", tone: "running", live: false }
      : secretsApprovalPending
        ? { label: "CI ran without secrets", tone: "running", live: false }
        : null);

  return {
    checksQuery,
    runsQuery,
    checksResponse,
    verdicts,
    runs: activeRootRuns,
    checksSignedOut,
    checksSummary,
    ciApprovalApplies,
    ciApprovalPending,
    secretsApprovalApplies,
    secretsApprovalPending
  };
}

export function summarizeChecksAndWorkflows(
  verdicts: readonly CheckVerdict[],
  workflowRuns: readonly WorkflowRun[],
  signedOut: boolean,
  hasConfigError = false
): ChecksSummary | null {
  if (signedOut) {
    return { label: "Sign in for checks", tone: "muted", live: false };
  }

  if (hasConfigError) {
    return { label: "Check config error", tone: "failed", live: false };
  }

  const applicable = verdicts.filter(
    (v) => v.status !== "not_applicable" && v.applicability !== "not_applicable"
  );
  const activeRuns = workflowRuns.filter((r) => !r.parentRunId && !r.supersededByRunId);

  const totalChecks = applicable.length;
  const totalRuns = activeRuns.length;
  if (totalChecks === 0 && totalRuns === 0) {
    return null;
  }

  const failedChecks = applicable.filter((v) => {
    const s = (v.status ?? "").toLowerCase();
    return s === "failed" || s === "errored" || s === "timed_out";
  }).length;
  const failedRuns = activeRuns.filter((r) => isWorkflowRunFailure(r)).length;

  const runningChecks = applicable.filter((v) => !isTerminalCheckStatus(v.status)).length;
  const runningRuns = activeRuns.filter((r) => isWorkflowRunActive(r)).length;

  const passedChecks = applicable.filter((v) => {
    const s = (v.status ?? "").toLowerCase();
    return s === "passed" || s === "succeeded" || s === "overridden";
  }).length;
  const overriddenChecks = applicable.filter(
    (v) => (v.status ?? "").toLowerCase() === "overridden"
  ).length;
  const skippedChecks = applicable.filter(
    (v) => (v.status ?? "").toLowerCase() === "skipped"
  ).length;
  const canceledChecks = applicable.filter(
    (v) => (v.status ?? "").toLowerCase() === "canceled"
  ).length;

  const succeededRuns = activeRuns.filter((r) => {
    const s = deriveWorkflowRunStatus(r);
    return s === "succeeded" || s === "passed";
  }).length;
  const canceledRuns = activeRuns.filter((r) => deriveWorkflowRunStatus(r) === "canceled").length;

  const live = runningChecks > 0 || runningRuns > 0;

  if (failedChecks > 0) {
    return {
      label: `${failedChecks}/${totalChecks} check${totalChecks === 1 ? "" : "s"} failed`,
      tone: "failed",
      live
    };
  }
  if (failedRuns > 0) {
    return {
      label: `${failedRuns} workflow${failedRuns === 1 ? "" : "s"} failed`,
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
    return { label: "Workflows running", tone: "running", live: true };
  }
  if (totalChecks > 0) {
    if (canceledChecks > 0 && passedChecks === 0 && skippedChecks === 0) {
      return {
        label: `${canceledChecks}/${totalChecks} check${totalChecks === 1 ? "" : "s"} canceled`,
        tone: "muted",
        live: false
      };
    }
    if (skippedChecks > 0 && passedChecks < totalChecks) {
      return {
        label:
          passedChecks > 0
            ? `${passedChecks}/${totalChecks} check${totalChecks === 1 ? "" : "s"} passed · ${skippedChecks} skipped`
            : `${skippedChecks}/${totalChecks} check${totalChecks === 1 ? "" : "s"} skipped`,
        tone: "muted",
        live: false
      };
    }
    if (overriddenChecks > 0) {
      return {
        label: `${passedChecks}/${totalChecks} check${totalChecks === 1 ? "" : "s"} passed (${overriddenChecks} overridden)`,
        tone: "passed",
        live: false
      };
    }
    return {
      label: `${passedChecks}/${totalChecks} check${totalChecks === 1 ? "" : "s"} passed`,
      tone: "passed",
      live: false
    };
  }
  if (succeededRuns === 0 && canceledRuns > 0) {
    return {
      label: `${canceledRuns} workflow${canceledRuns === 1 ? "" : "s"} canceled`,
      tone: "muted",
      live: false
    };
  }
  const completedCount = succeededRuns > 0 ? succeededRuns : totalRuns;
  return {
    label: `${completedCount} workflow${completedCount === 1 ? "" : "s"} succeeded`,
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
    checksQuery,
    checksResponse,
    verdicts,
    runs,
    checksSignedOut,
    checksSummary,
    ciApprovalApplies,
    ciApprovalPending,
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
      checksResponse?.evaluationStatus === "config_error" ||
      verdicts.length > 0 ||
      runs.length > 0);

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
          {showApprovals || checksSummary ? (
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
          {showApprovals || checksSummary || changesRequestedCount > 0 ? (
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
        <span className="shrink-0 text-[11px] font-medium text-slate-400 max-sm:hidden dark:text-zinc-500">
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
                <LazyChangesetChecksPanel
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
