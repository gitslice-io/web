import { useEffect, useState } from "react";

import type { WorkflowPipelineStep, WorkflowRun, WorkflowRunSummary } from "../../api/types";
import {
  deriveWorkflowRunStatus,
  formatEvidenceKindLabel,
  humanizeStatus,
  statusBadgeClass,
  statusDotClass
} from "../../lib/checkStatus";
import { cn } from "../../lib/cn";
import { formatDurationMs } from "../../lib/runStats";
import { formatDuration, parseTime } from "../../lib/time";
import { useInBrowser } from "../../lib/useInBrowser";

export { formatDurationMs };

export function StatusDot({
  status,
  className
}: {
  status?: string;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn("inline-block h-1.5 w-1.5 shrink-0 rounded-full", statusDotClass(status), className)}
    />
  );
}

export function StatusBadge({
  status,
  run,
  label,
  className
}: {
  status?: string;
  run?: Pick<WorkflowRun | WorkflowRunSummary | WorkflowPipelineStep, "phase" | "conclusion"> | null;
  label?: string;
  className?: string;
}) {
  const resolved = run ? deriveWorkflowRunStatus(run) : (status || "pending").trim().toLowerCase();
  const displayLabel = label ?? humanizeStatus(resolved);
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-semibold md:text-xs",
        statusBadgeClass(resolved),
        className
      )}
      title={resolved}
    >
      <StatusDot status={resolved} />
      {displayLabel}
    </span>
  );
}

export function EvidenceKindBadge({
  evidenceKind,
  className
}: {
  evidenceKind?: string;
  className?: string;
}) {
  const normalized = (evidenceKind ?? "").trim().toLowerCase();
  if (!normalized) {
    return null;
  }
  const label = formatEvidenceKindLabel(normalized);
  const tone =
    normalized === "user_attestation"
      ? "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200"
      : normalized === "administrative_override"
        ? "border-violet-200 bg-violet-50 text-violet-900 dark:border-violet-900/60 dark:bg-violet-950/40 dark:text-violet-200"
        : "border-slate-200 bg-white text-slate-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400";
  const title =
    normalized === "user_attestation"
      ? "Local container CI attestation uploaded via gs ci"
      : normalized === "administrative_override"
        ? "Administrative override recorded by an account admin"
        : normalized === "external_attestation"
          ? "External CI system attestation"
          : normalized === "runner_execution"
            ? "Executed on a self-hosted or pool runner"
            : "Executed on Gitslice hosted runtime";

  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md border px-1.5 py-0.5 text-[11px] font-medium",
        tone,
        className
      )}
      title={title}
    >
      {label}
    </span>
  );
}

/**
 * SSR-safe duration indicator.
 * - Completed runs render a deterministic duration on both SSR and client.
 * - Active runs avoid calling `Date.now()` during SSR/hydration and tick once per
 *   second in the browser after mount so there is never a React hydration mismatch.
 */
export function LiveElapsedDuration({
  active,
  className,
  durationMs,
  end,
  start
}: {
  active: boolean;
  className?: string;
  durationMs?: number | string | bigint;
  end?: string | Date | null;
  start?: string | Date | null;
}) {
  const inBrowser = useInBrowser();
  const [nowMs, setNowMs] = useState<number | null>(null);

  const hasEnd = Boolean(parseTime(end));
  const hasStart = Boolean(parseTime(start));
  const shouldTick = inBrowser && active && !hasEnd && hasStart;

  useEffect(() => {
    if (!shouldTick) {
      setNowMs(null);
      return;
    }
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [shouldTick]);

  let label = "";
  const numericDuration =
    typeof durationMs === "bigint"
      ? Number(durationMs)
      : typeof durationMs === "string"
        ? Number(durationMs)
        : typeof durationMs === "number"
          ? durationMs
          : 0;

  if (!active && Number.isFinite(numericDuration) && numericDuration > 0) {
    label = formatDurationMs(numericDuration, false);
  } else if (hasStart && hasEnd) {
    label = formatDuration(start, end, false);
  } else if (shouldTick && nowMs !== null) {
    label = formatDuration(start, null, true, new Date(nowMs));
  }

  if (!label) {
    return null;
  }

  return (
    <span
      className={cn("font-mono tabular-nums", className)}
      data-testid="live-elapsed-duration"
    >
      {label}
    </span>
  );
}

export function downloadTextFile(content: string, filename: string): void {
  if (typeof document === "undefined" || typeof URL === "undefined" || !URL.createObjectURL) {
    return;
  }
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  try {
    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
