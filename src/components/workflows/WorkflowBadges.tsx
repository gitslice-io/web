import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";

import type {
  WorkflowDefinition,
  WorkflowDefinitionProblem,
  WorkflowRunSummary
} from "../../api/types";
import { deriveWorkflowRunStatus, humanizeStatus } from "../../lib/checkStatus";
import { cn } from "../../lib/cn";
import { formatDepotPath } from "../../lib/repoPaths";
import { formatFullTime, formatUTCDate, parseTime } from "../../lib/time";
import { useInBrowser } from "../../lib/useInBrowser";
import {
  formatNextRunCountdown,
  getWorkflowCapabilities,
  isWorkflowDisabled,
  type WorkflowCapabilityKind
} from "../../lib/workflows";
import { Timestamp } from "../Timestamp";
import { Alert } from "../ui/Alert";
import { StatusDot } from "./StatusBadge";

const CAPABILITY_STYLES: Record<WorkflowCapabilityKind, string> = {
  scheduled:
    "border-violet-200 bg-violet-50 text-violet-800 dark:border-violet-900/60 dark:bg-violet-950/40 dark:text-violet-200",
  manual:
    "border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-900/60 dark:bg-sky-950/40 dark:text-sky-200",
  triggered:
    "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200",
  check:
    "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200"
};

export function WorkflowCapabilityBadges({
  definition,
  className
}: {
  definition: WorkflowDefinition;
  className?: string;
}) {
  const caps = getWorkflowCapabilities(definition);
  const disabled = isWorkflowDisabled(definition);

  return (
    <span className={cn("inline-flex flex-wrap items-center gap-1", className)}>
      {caps.map((cap) => (
        <span
          className={cn(
            "inline-flex items-center rounded border px-1.5 py-px text-[11px] font-medium",
            CAPABILITY_STYLES[cap.kind]
          )}
          key={cap.kind}
        >
          {cap.label}
        </span>
      ))}
      {definition.required ? (
        <span className="inline-flex items-center rounded border border-amber-300 bg-amber-50 px-1.5 py-px text-[11px] font-semibold text-amber-900 dark:border-amber-800/80 dark:bg-amber-950/50 dark:text-amber-200">
          Required
        </span>
      ) : null}
      {disabled ? (
        <span className="inline-flex items-center rounded border border-slate-300 bg-slate-100 px-1.5 py-px text-[11px] font-medium text-slate-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-400">
          Disabled
        </span>
      ) : null}
    </span>
  );
}

/**
 * SSR-safe client-only countdown until a scheduled workflow's next fire time.
 */
export function NextRunCountdown({
  nextFireAt,
  className
}: {
  nextFireAt?: string | null;
  className?: string;
}) {
  const inBrowser = useInBrowser();
  const [nowMs, setNowMs] = useState<number | null>(null);
  const parsed = parseTime(nextFireAt);

  useEffect(() => {
    if (!inBrowser || !parsed) {
      setNowMs(null);
      return;
    }
    const update = () => setNowMs(Date.now());
    update();
    const diff = parsed.getTime() - Date.now();
    const intervalMs = diff > 0 && diff < 120_000 ? 1000 : 30_000;
    const id = window.setInterval(update, intervalMs);
    return () => window.clearInterval(id);
  }, [inBrowser, nextFireAt]);

  if (!parsed) {
    return null;
  }

  const countdown = inBrowser && nowMs !== null ? formatNextRunCountdown(nextFireAt, nowMs) : "";
  const label = countdown ? `Next ${countdown}` : `Next ${formatUTCDate(parsed)}`;

  return (
    <time
      className={cn(
        "inline-flex items-center rounded border border-violet-200/80 bg-violet-50/70 px-1.5 py-px font-mono text-[11px] tabular-nums text-violet-800 dark:border-violet-900/60 dark:bg-violet-950/40 dark:text-violet-200",
        className
      )}
      data-testid="next-run-countdown"
      dateTime={parsed.toISOString()}
      title={inBrowser ? formatFullTime(parsed) : undefined}
    >
      {label}
    </time>
  );
}

export function LastRunPill({
  run,
  className
}: {
  run?: WorkflowRunSummary;
  className?: string;
}) {
  if (!run?.id) {
    return (
      <span className={cn("text-xs text-slate-400 dark:text-zinc-500", className)}>
        No runs yet
      </span>
    );
  }
  const status = deriveWorkflowRunStatus(run);
  const when = run.finishedAt || run.startedAt || run.createdAt;
  return (
    <Link
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-medium text-slate-700 transition hover:border-sky-300 hover:bg-sky-50/60 hover:text-sky-800 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:border-sky-800 dark:hover:bg-sky-950/40 dark:hover:text-sky-200",
        className
      )}
      params={{ runId: run.id }}
      title={`Open run ${run.id}`}
      to="/runs/$runId"
    >
      <StatusDot status={status} />
      <span>{humanizeStatus(status)}</span>
      {when ? (
        <span className="text-[11px] font-normal text-slate-500 dark:text-zinc-400">
          <Timestamp relative value={when} />
        </span>
      ) : null}
      {run.isPreview ? (
        <span className="rounded bg-amber-100 px-1 py-px text-[10px] font-semibold uppercase text-amber-800 dark:bg-amber-950/60 dark:text-amber-200">
          preview
        </span>
      ) : null}
    </Link>
  );
}

export function WorkflowProblemsBanner({
  problems
}: {
  problems: WorkflowDefinitionProblem[];
}) {
  if (!problems.length) {
    return null;
  }
  return (
    <div aria-label="Workflow configuration problems" className="grid gap-2" role="region">
      {problems.map((problem, index) => {
        const fileLabel = problem.file ? formatDepotPath(problem.file) : formatDepotPath(problem.folder ?? "");
        const title = problem.name
          ? `${problem.name} (${fileLabel || "workflow config"})`
          : `${fileLabel || "Workflow config"} problem`;
        return (
          <Alert key={`${problem.folder ?? ""}:${problem.file ?? ""}:${problem.name ?? ""}:${index}`} title={title} tone="warning">
            <span className="break-words text-xs">{problem.message || "Invalid workflow definition."}</span>
          </Alert>
        );
      })}
    </div>
  );
}
