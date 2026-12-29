import type { CheckEvidence, CheckVerdict, WorkflowPipelineStep, WorkflowRun, WorkflowRunSummary } from "../api/types";

// Unified status helpers across CheckVerdict, CheckEvidence, WorkflowRun,
// WorkflowPipelineStep, and RunnerRecentRun. Loaders, queries, and UI panels
// share this single source of truth without cross-importing routes.

export type UnifiedStatus =
  | "pending"
  | "queued"
  | "running"
  | "waiting"
  | "passed"
  | "succeeded"
  | "failed"
  | "errored"
  | "skipped"
  | "canceled"
  | "timed_out"
  | "not_applicable"
  | "overridden";

const TERMINAL_CHECK_STATUSES = new Set<string>([
  "passed",
  "failed",
  "errored",
  "skipped",
  "canceled",
  "not_applicable",
  "overridden"
]);

const ACTIVE_RUN_PHASES = new Set<string>(["queued", "running", "waiting", "pending"]);

export function normalizeCheckStatus(status?: string): string {
  return (status || "pending").trim().toLowerCase();
}

export function isTerminalCheckStatus(status?: string): boolean {
  return TERMINAL_CHECK_STATUSES.has(normalizeCheckStatus(status));
}

export function deriveWorkflowRunStatus(
  run: Pick<WorkflowRun | WorkflowRunSummary | WorkflowPipelineStep, "phase" | "conclusion"> | null | undefined
): UnifiedStatus {
  const phase = (run?.phase ?? "").trim().toLowerCase();
  const conclusion = (run?.conclusion ?? "").trim().toLowerCase();
  if (phase === "completed" || (!phase && conclusion)) {
    switch (conclusion) {
      case "success":
      case "succeeded":
      case "passed":
        return "succeeded";
      case "failure":
      case "failed":
        return "failed";
      case "error":
      case "errored":
      case "infra_error":
        return "errored";
      case "canceled":
      case "cancelled":
        return "canceled";
      case "timed_out":
      case "timeout":
        return "timed_out";
      case "skipped":
        return "skipped";
      default:
        return "succeeded";
    }
  }
  switch (phase) {
    case "queued":
      return "queued";
    case "running":
      return "running";
    case "waiting":
      return "waiting";
    case "skipped":
      return "skipped";
    case "canceled":
    case "cancelled":
      return "canceled";
    case "pending":
    default:
      return "pending";
  }
}

export function isWorkflowRunTerminal(
  run: Pick<WorkflowRun | WorkflowRunSummary | WorkflowPipelineStep, "phase" | "conclusion"> | null | undefined
): boolean {
  const phase = (run?.phase ?? "").trim().toLowerCase();
  if (phase === "completed" || phase === "skipped" || phase === "canceled") {
    return true;
  }
  return Boolean(!phase && (run?.conclusion ?? "").trim());
}

export function isWorkflowRunActive(
  run: Pick<WorkflowRun | WorkflowRunSummary | WorkflowPipelineStep, "phase"> | null | undefined
): boolean {
  const phase = (run?.phase ?? "").trim().toLowerCase();
  return ACTIVE_RUN_PHASES.has(phase);
}

export function isWorkflowRunFailure(
  run: Pick<WorkflowRun | WorkflowRunSummary | WorkflowPipelineStep, "phase" | "conclusion"> | null | undefined
): boolean {
  const status = deriveWorkflowRunStatus(run);
  return status === "failed" || status === "errored" || status === "timed_out";
}

export function sortCheckVerdicts(verdicts: readonly CheckVerdict[]): CheckVerdict[] {
  return [...verdicts].sort((left, right) =>
    (left.checkKey ?? "").localeCompare(right.checkKey ?? "")
  );
}

export function shouldShowExitCode(
  run: Pick<WorkflowRun, "phase" | "conclusion" | "exitCode"> | null | undefined
): boolean {
  if (!run || typeof run.exitCode !== "number" || run.exitCode === 0) {
    return false;
  }
  const status = deriveWorkflowRunStatus(run);
  return status === "failed" || status === "errored" || status === "timed_out";
}

// safeDetailsUrl allows only http(s) links out of a check or run.
export function safeDetailsUrl(url?: string): string {
  if (!url) return "";
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.toString() : "";
  } catch {
    return "";
  }
}

export function formatEvidenceKindLabel(evidenceKind?: string): string {
  switch ((evidenceKind ?? "").trim().toLowerCase()) {
    case "platform_execution":
      return "Hosted";
    case "runner_execution":
      return "Runner";
    case "user_attestation":
      return "Local CI";
    case "external_attestation":
      return "External";
    case "administrative_override":
      return "Admin override";
    default:
      return evidenceKind?.trim() || "";
  }
}

export function isUserAttestationEvidence(
  evidence?: Pick<CheckEvidence, "evidenceKind"> | null
): boolean {
  return (evidence?.evidenceKind ?? "").trim().toLowerCase() === "user_attestation";
}

export function formatWaitingReason(waitingReason?: string): string {
  switch ((waitingReason ?? "").trim().toLowerCase()) {
    case "steps":
    case "pipeline_children":
      return "Waiting on pipeline steps";
    case "external_callback":
      return "Waiting for external callback";
    case "retry_backoff":
      return "Waiting before retry";
    case "concurrency":
    case "concurrency_slot":
      return "Waiting for concurrency slot";
    case "runner_capacity":
      return "Waiting for runner capacity";
    case "ci_approval":
      return "Waiting for CI approval";
    case "secret_approval":
      return "Waiting for secrets approval";
    case "slice_grant":
      return "Waiting for slice binding grant";
    default:
      return waitingReason?.trim() ? `Waiting: ${waitingReason.replace(/_/g, " ")}` : "";
  }
}

export function formatRunReason(reason?: string): string {
  const normalized = (reason ?? "").trim().toLowerCase();
  if (!normalized || normalized === "none") {
    return "";
  }
  switch (normalized) {
    case "exit_nonzero":
      return "Non-zero exit code";
    case "runner_lost":
      return "Runner disconnected";
    case "stale_epoch":
      return "Superseded execution epoch";
    case "grant_revoked":
      return "Slice binding grant revoked";
    case "container_startup":
      return "Container startup error";
    case "container_lock_contention":
      return "Container lock contention";
    case "hosted_unavailable":
      return "Hosted execution unavailable";
    case "config_invalid":
      return "Invalid workflow configuration";
    case "permission_denied":
      return "Permission denied";
    case "missing_required_report":
      return "Missing required check report";
    case "dependency_failed":
      return "Previous step failed";
    case "superseded":
      return "Superseded";
    case "user_canceled":
      return "Canceled by user";
    case "callback_timeout":
      return "Callback timed out";
    case "transient_network":
      return "Transient network error";
    case "mirror_unavailable":
      return "Mirror unavailable";
    case "lease_expired":
      return "Runner lease expired";
    default:
      return normalized.replace(/_/g, " ");
  }
}

export function humanizeStatus(status?: string): string {
  switch ((status ?? "").trim().toLowerCase()) {
    case "passed":
      return "Passed";
    case "succeeded":
    case "success":
      return "Succeeded";
    case "failed":
    case "failure":
      return "Failed";
    case "errored":
    case "error":
    case "infra_error":
      return "Errored";
    case "timed_out":
    case "timeout":
      return "Timed out";
    case "running":
      return "Running";
    case "waiting":
      return "Waiting";
    case "queued":
      return "Queued";
    case "pending":
      return "Pending";
    case "skipped":
      return "Skipped";
    case "canceled":
    case "cancelled":
      return "Canceled";
    case "not_applicable":
      return "Not applicable";
    case "overridden":
      return "Overridden";
    default: {
      const s = (status ?? "pending").trim();
      return s ? s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, " ") : "Pending";
    }
  }
}

export function statusBadgeClass(status?: string): string {
  switch ((status ?? "").trim().toLowerCase()) {
    case "passed":
    case "succeeded":
    case "success":
      return "border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200";
    case "overridden":
      return "border-violet-200 dark:border-violet-900/60 bg-violet-50 dark:bg-violet-950/30 text-violet-800 dark:text-violet-200";
    case "failed":
    case "failure":
    case "errored":
    case "error":
    case "infra_error":
    case "timed_out":
    case "timeout":
      return "border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 text-rose-800 dark:text-rose-200";
    case "running":
    case "waiting":
      return "border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200";
    case "skipped":
    case "not_applicable":
      return "border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 text-slate-500 dark:text-zinc-400";
    case "canceled":
    case "cancelled":
      return "border-slate-300 dark:border-zinc-700 bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300";
    case "queued":
    case "pending":
    default:
      return "border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 text-slate-700 dark:text-zinc-300";
  }
}

export function statusDotClass(status?: string): string {
  switch ((status ?? "").trim().toLowerCase()) {
    case "passed":
    case "succeeded":
    case "success":
      return "bg-emerald-500";
    case "overridden":
      return "bg-violet-500";
    case "failed":
    case "failure":
    case "errored":
    case "error":
    case "infra_error":
    case "timed_out":
    case "timeout":
      return "bg-rose-500";
    case "running":
    case "waiting":
      return "animate-pulse bg-amber-500";
    case "skipped":
    case "not_applicable":
    case "canceled":
    case "cancelled":
      return "bg-slate-400";
    case "queued":
    case "pending":
    default:
      return "bg-slate-300 dark:bg-zinc-600";
  }
}
