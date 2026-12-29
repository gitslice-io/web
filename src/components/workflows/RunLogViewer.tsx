import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";

import type {
  WorkflowPipelineStep,
  WorkflowRun,
  WorkflowRunLog as WorkflowRunLogEntry
} from "../../api/types";
import { useApi } from "../../api/useApi";
import {
  deriveWorkflowRunStatus,
  formatWaitingReason,
  isWorkflowRunActive,
  isWorkflowRunTerminal
} from "../../lib/checkStatus";
import { cn } from "../../lib/cn";
import { formatFileSize } from "../../lib/downloads";
import { getErrorMessage } from "../../lib/errors";
import {
  mergeAccumulatedRunLogs,
  normalizeLogStream,
  type AccumulatedRunLogEntry,
  type LogSubscriptionPriority
} from "../../lib/liveEvents";
import { shortChangesetId } from "../../lib/objectId";
import { useStickToBottomScroll } from "../../lib/useStickToBottomScroll";
import { checkEvidenceLogQuery } from "../../queries/checks";
import { workflowRunLogsQuery, workflowRunStepsQuery } from "../../queries/workflows";
import {
  LIVE_EVENTS_FALLBACK_POLL_MS,
  useAccumulatedRunLogs,
  useLiveEventsStatus,
  useLogSubscriptionStatus,
  useRunLogGap,
  useWatchScope
} from "../LiveEventsProvider";
import { CopyButton } from "../ui/CopyButton";
import { RunArtifactsStrip } from "./RunArtifactsStrip";
import { downloadTextFile, LiveElapsedDuration, StatusBadge } from "./StatusBadge";

/**
 * Merges durable log entries (`cached`) with live push chunks (`buffered`)
 * using the unified epoch- and sequence-aware log accumulator.
 */
export function mergeWorkflowRunLogs(
  cached: readonly AccumulatedRunLogEntry[] | undefined,
  buffered: readonly AccumulatedRunLogEntry[]
): AccumulatedRunLogEntry[] {
  return mergeAccumulatedRunLogs(cached, buffered);
}

export interface PipelineStepRow {
  key: string;
  stepNum: number;
  label: string;
  stepKey: string;
  action: string;
  condition: string;
  status: string;
  skipReason: string;
  childRunId: string;
  childRun?: WorkflowRun;
}

/**
 * Combines declared `WorkflowRun.pipelineSteps` (including `skipped` and
 * `pending` steps that have no child run yet) with hydrated child
 * `WorkflowRun` records so pipeline views always display every step.
 */
export function buildPipelineStepRows(
  declared: readonly WorkflowPipelineStep[] | undefined,
  childRuns: readonly WorkflowRun[] | undefined
): PipelineStepRow[] {
  const children = childRuns ?? [];
  if (!declared || declared.length === 0) {
    return children.map((child, idx) => {
      const sid = (child.id ?? "").trim();
      const stepNum = (child.stepIndex ?? 0) > 0 ? (child.stepIndex as number) : idx + 1;
      const stepKey = (child.stepKey ?? "").trim();
      return {
        key: sid || `step-${stepNum}`,
        stepNum,
        label: stepKey || `step_${stepNum}`,
        stepKey,
        action: (child.action ?? "").trim(),
        condition: "",
        status: deriveWorkflowRunStatus(child),
        skipReason: "",
        childRunId: sid,
        childRun: child
      };
    });
  }

  const byId = new Map<string, WorkflowRun>();
  const byIndex = new Map<number, WorkflowRun>();
  const byStepKey = new Map<string, WorkflowRun>();
  for (const child of children) {
    if (child.id) {
      byId.set(child.id, child);
    }
    if ((child.stepIndex ?? 0) > 0 && !byIndex.has(child.stepIndex!)) {
      byIndex.set(child.stepIndex!, child);
    }
    if (child.stepKey && !byStepKey.has(child.stepKey)) {
      byStepKey.set(child.stepKey, child);
    }
  }

  const matchedChildIds = new Set<string>();
  const sortedDeclared = declared
    .slice()
    .sort((a, b) => (a.index ?? 0) - (b.index ?? 0));

  const rows: PipelineStepRow[] = sortedDeclared.map((decl, idx) => {
    const stepNum = (decl.index ?? 0) > 0 ? (decl.index as number) : idx + 1;
    const declChildId = (decl.childRunId ?? "").trim();
    const declId = (decl.id ?? "").trim();
    const child =
      (declChildId ? byId.get(declChildId) : undefined) ??
      byIndex.get(stepNum) ??
      (declId ? byStepKey.get(declId) : undefined);

    if (child?.id) {
      matchedChildIds.add(child.id);
    }
    const childRunId = (child?.id || declChildId).trim();
    const status = child ? deriveWorkflowRunStatus(child) : deriveWorkflowRunStatus(decl);
    const stepKey = declId || (child?.stepKey ?? "").trim();
    const label = (decl.name || stepKey || `step_${stepNum}`).trim();
    const action = (child?.action || decl.action || "").trim();
    const childRun: WorkflowRun | undefined =
      child ??
      (childRunId
        ? {
            id: childRunId,
            stepIndex: stepNum,
            stepKey: stepKey || label,
            action,
            phase: decl.phase,
            conclusion: decl.conclusion
          }
        : undefined);

    return {
      key: childRunId || `declared-${stepNum}-${stepKey || idx}`,
      stepNum,
      label,
      stepKey,
      action,
      condition: (decl.condition ?? "").trim(),
      status,
      skipReason: (decl.skipReason ?? "").trim(),
      childRunId,
      childRun
    };
  });

  for (const child of children) {
    const sid = (child.id ?? "").trim();
    if (sid && matchedChildIds.has(sid)) {
      continue;
    }
    const stepNum = (child.stepIndex ?? 0) > 0 ? (child.stepIndex as number) : rows.length + 1;
    const stepKey = (child.stepKey ?? "").trim();
    rows.push({
      key: sid || `extra-${stepNum}`,
      stepNum,
      label: stepKey || `step_${stepNum}`,
      stepKey,
      action: (child.action ?? "").trim(),
      condition: "",
      status: deriveWorkflowRunStatus(child),
      skipReason: "",
      childRunId: sid,
      childRun: child
    });
  }

  return rows;
}

interface LogRenderSegment {
  stream: "stdout" | "stderr";
  text: string;
}

function buildLogRenderSegments(entries: readonly WorkflowRunLogEntry[]): {
  segments: LogRenderSegment[];
  hasStderr: boolean;
  plainText: string;
} {
  if (entries.length === 0) {
    return { segments: [], hasStderr: false, plainText: "" };
  }
  const segments: LogRenderSegment[] = [];
  let hasStderr = false;
  let plainText = "";

  for (const entry of entries) {
    const chunk = entry.chunk ?? "";
    if (!chunk) {
      continue;
    }
    plainText += chunk;
    const stream = normalizeLogStream(entry.stream);
    if (stream === "stderr") {
      hasStderr = true;
    }
    const last = segments[segments.length - 1];
    if (last && last.stream === stream) {
      last.text += chunk;
    } else {
      segments.push({ stream, text: chunk });
    }
  }

  return { segments, hasStderr, plainText };
}

/** Extracts deduplicated created changeset IDs from workflow run outputs. */
export function extractCreatedChangesetIds(outputs?: Record<string, string>): string[] {
  if (!outputs) return [];
  const seen = new Set<string>();
  const ids: string[] = [];
  const add = (raw?: string) => {
    const trimmed = (raw ?? "").trim();
    if (!trimmed) return;
    const key = shortChangesetId(trimmed) || trimmed;
    if (seen.has(key)) return;
    seen.add(key);
    ids.push(trimmed);
  };
  add(outputs.changeset_id);
  for (const part of (outputs.changeset_ids ?? "").split(",")) {
    add(part);
  }
  return ids;
}

export function OutputChip({ k, v, compact = false }: { k: string; v: string; compact?: boolean }) {
  const baseClass = compact
    ? "rounded border border-zinc-700 bg-zinc-950 px-1.5 py-px font-mono text-[11px] text-slate-300"
    : "rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 font-mono text-[11px] text-slate-200";
  if (k === "changeset_id") {
    const handle = shortChangesetId(v);
    if (handle) {
      return (
        <span className={baseClass}>
          {k}=
          <Link
            className="text-sky-300 underline-offset-2 hover:text-sky-200 hover:underline"
            params={{ id: handle }}
            title={`Open changeset ${v.trim()}`}
            to="/cs/$id"
          >
            {handle}
          </Link>
        </span>
      );
    }
  }
  if (k === "changeset_ids") {
    const parts = v
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
    if (parts.length > 0) {
      return (
        <span className={baseClass}>
          {k}=
          {parts.map((part, idx) => {
            const handle = shortChangesetId(part);
            return (
              <Fragment key={`${part}-${idx}`}>
                {idx > 0 ? ", " : null}
                {handle ? (
                  <Link
                    className="text-sky-300 underline-offset-2 hover:text-sky-200 hover:underline"
                    params={{ id: handle }}
                    title={`Open changeset ${part}`}
                    to="/cs/$id"
                  >
                    {handle}
                  </Link>
                ) : (
                  part
                )}
              </Fragment>
            );
          })}
        </span>
      );
    }
  }
  return (
    <span className={baseClass}>
      {k}={v}
    </span>
  );
}

export interface RunLogViewerProps {
  /** WorkflowRun mode: streams live logs, pipeline steps, outputs, and artifacts. */
  run?: WorkflowRun;
  /** Evidence log mode: loads immutable attestation log via `CheckService.GetCheckEvidenceLog`. */
  evidenceId?: string;
  /** Optional filename prefix when viewing check evidence logs. */
  evidenceLabel?: string;
  hideOutputs?: boolean;
  maxLogHeightClassName?: string;
  showArtifacts?: boolean;
  /** Admission priority against the shared 8-log stream cap (default: "normal"). */
  priority?: LogSubscriptionPriority;
  /** Optional handler to retry a single pipeline step when allowed. */
  onRerunStep?: (stepKey: string) => void;
  rerunningStepKey?: string;
}

/**
 * Unified log viewer rendering BOTH:
 * 1. `WorkflowRun` live + durable paginated logs (`WorkflowService.ListRunLogs` +
 *    `WatchEvents` `run.log` / `run.log.gap`) along with pipeline steps, outputs,
 *    and artifacts; AND
 * 2. Immutable `CheckEvidence` logs (`CheckService.GetCheckEvidenceLog`) for
 *    local `gs ci` (`user_attestation`) or external attestations without a `WorkflowRun`.
 */
export function RunLogViewer(props: RunLogViewerProps) {
  if (!props.run && props.evidenceId) {
    return (
      <EvidenceLogViewer
        evidenceId={props.evidenceId}
        evidenceLabel={props.evidenceLabel}
        maxLogHeightClassName={props.maxLogHeightClassName}
      />
    );
  }
  if (!props.run) {
    return null;
  }
  return (
    <WorkflowRunLogViewer
      hideOutputs={props.hideOutputs}
      maxLogHeightClassName={props.maxLogHeightClassName}
      onRerunStep={props.onRerunStep}
      priority={props.priority}
      rerunningStepKey={props.rerunningStepKey}
      run={props.run}
      showArtifacts={props.showArtifacts}
    />
  );
}

function EvidenceLogViewer({
  evidenceId,
  evidenceLabel = "check-evidence",
  maxLogHeightClassName = "max-h-96"
}: {
  evidenceId: string;
  evidenceLabel?: string;
  maxLogHeightClassName?: string;
}) {
  const api = useApi();
  const logQuery = useQuery({
    ...checkEvidenceLogQuery(api, evidenceId),
    enabled: Boolean(evidenceId && typeof api.getCheckEvidenceLog === "function")
  });
  const text = logQuery.data?.content ?? "";
  const totalBytes = logQuery.data?.totalBytes;
  const truncated = Boolean(logQuery.data?.truncated);
  const downloadFilename = `${evidenceLabel.replace(/[^a-zA-Z0-9._-]+/g, "-")}.log`;

  return (
    <div
      className="border-t border-slate-100 bg-slate-950 px-3 py-3 dark:border-zinc-800 md:px-5"
      data-testid="evidence-log-viewer"
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-md bg-white/10 px-2 py-0.5 text-xs font-semibold text-slate-200">
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-amber-300" />
            Attestation log
          </span>
          {totalBytes ? (
            <span className="font-mono text-[11px] text-slate-400">
              {formatFileSize(totalBytes)}
              {truncated ? " (truncated)" : ""}
            </span>
          ) : null}
        </div>
        {text ? (
          <div className="flex items-center gap-1.5">
            <CopyButton
              ariaLabel="Copy attestation log"
              className="border-zinc-700 bg-zinc-900 text-slate-200 hover:border-zinc-600 hover:bg-zinc-800 dark:border-zinc-700 dark:bg-zinc-900 dark:text-slate-200"
              copiedLabel="Copied"
              label="Copy log"
              size="xs"
              value={text}
              variant="secondary"
            />
            <button
              className="inline-flex min-h-6 items-center rounded-md border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-xs font-medium text-slate-200 transition hover:border-zinc-600 hover:bg-zinc-800"
              onClick={() => downloadTextFile(text, downloadFilename)}
              type="button"
            >
              Download
            </button>
          </div>
        ) : null}
      </div>

      {logQuery.isError ? (
        <p className="text-sm text-rose-200">
          {getErrorMessage(logQuery.error, "Could not load evidence log.")}
        </p>
      ) : text ? (
        <pre
          className={cn(
            maxLogHeightClassName,
            "overflow-auto whitespace-pre-wrap break-words rounded-md bg-zinc-950 p-3 font-mono text-xs leading-5 text-slate-100"
          )}
        >
          {text}
        </pre>
      ) : (
        <p className="rounded-md bg-zinc-950 p-3 font-mono text-xs text-slate-400">
          {logQuery.isPending ? "Loading attestation log..." : "No log output."}
        </p>
      )}
    </div>
  );
}

function WorkflowRunLogViewer({
  run,
  hideOutputs = false,
  maxLogHeightClassName = "max-h-96",
  showArtifacts = true,
  priority = "normal",
  onRerunStep,
  rerunningStepKey
}: {
  run: WorkflowRun;
  hideOutputs?: boolean;
  maxLogHeightClassName?: string;
  showArtifacts?: boolean;
  priority?: LogSubscriptionPriority;
  onRerunStep?: (stepKey: string) => void;
  rerunningStepKey?: string;
}) {
  const api = useApi();
  const runId = run.id ?? "";
  const isPipeline = run.action === "steps" || (run.pipelineSteps?.length ?? 0) > 0;
  const isActive = Boolean(runId) && isWorkflowRunActive(run);
  const canReadLogs = run.allowedActions?.readLogs !== false;
  const canReadArtifacts = run.allowedActions?.readArtifacts !== false;
  const [openStepId, setOpenStepId] = useState("");
  const [showJumpToBottom, setShowJumpToBottom] = useState(false);
  const preRef = useRef<HTMLPreElement | null>(null);
  const { connected: liveConnected } = useLiveEventsStatus();
  const logStatus = useLogSubscriptionStatus(runId);
  const logGap = useRunLogGap(runId);

  useEffect(() => {
    setShowJumpToBottom(false);
    setOpenStepId("");
  }, [runId]);

  useWatchScope({
    runIds: runId ? [runId] : [],
    logRunIds: isActive && canReadLogs ? [runId] : [],
    logPriority: priority,
    enabled: isActive
  });

  const logIsLive = isActive && logStatus.isLive;
  const logOverflowed = isActive && logStatus.overflow;

  const logPollInterval =
    !isActive || !canReadLogs ? false : logIsLive ? false : LIVE_EVENTS_FALLBACK_POLL_MS;
  const stepsPollInterval = !isActive ? false : liveConnected ? false : LIVE_EVENTS_FALLBACK_POLL_MS;

  const logsQuery = useQuery({
    ...workflowRunLogsQuery(api, runId),
    enabled: Boolean(runId && canReadLogs && typeof api.listRunLogs === "function"),
    refetchInterval: logPollInterval
  });
  const stepsQuery = useQuery({
    ...workflowRunStepsQuery(api, runId),
    enabled: Boolean(runId && isPipeline && typeof api.listRuns === "function"),
    refetchInterval: stepsPollInterval
  });

  const mergedEntries = useAccumulatedRunLogs(runId, logsQuery.data);
  const { segments, hasStderr, plainText: text } = useMemo(
    () => buildLogRenderSegments(mergedEntries),
    [mergedEntries]
  );

  const { stickToBottom } = useStickToBottomScroll({
    containerRef: preRef,
    pinDeps: [text],
    thresholdPx: 48
  });

  useEffect(() => {
    const node = preRef.current;
    if (!node) {
      setShowJumpToBottom(false);
      return;
    }
    const updateScrollState = () => {
      const distanceFromBottom = node.scrollHeight - node.scrollTop - node.clientHeight;
      setShowJumpToBottom(distanceFromBottom > 48);
    };
    updateScrollState();
    node.addEventListener("scroll", updateScrollState, { passive: true });
    return () => node.removeEventListener("scroll", updateScrollState);
  }, [text]);

  const jumpToBottom = useCallback(() => {
    stickToBottom();
    const node = preRef.current;
    if (node) {
      node.scrollTop = node.scrollHeight;
    }
    setShowJumpToBottom(false);
  }, [stickToBottom]);

  const outputs = hideOutputs
    ? []
    : Object.entries(run.outputs ?? {}).sort(([a], [b]) => a.localeCompare(b));
  const stepRows = useMemo(
    () => buildPipelineStepRows(run.pipelineSteps, stepsQuery.data),
    [run.pipelineSteps, stepsQuery.data]
  );
  const hasDeclaredSteps = (run.pipelineSteps?.length ?? 0) > 0;
  const skippedCount = useMemo(
    () => stepRows.filter((row) => row.status === "skipped").length,
    [stepRows]
  );
  const phase = (run.phase ?? "").toLowerCase();
  const isQueued = phase === "queued";
  const queueReason = isQueued ? (run.queueReason ?? "").trim() : "";
  const waitingNotice =
    phase === "waiting" && run.waitingReason ? formatWaitingReason(run.waitingReason) : "";
  const downloadFilename = `${(run.workflowId || runId || "workflow-run").replace(/[^a-zA-Z0-9._-]+/g, "-")}.log`;

  return (
    <div className="border-t border-slate-100 bg-slate-950 px-3 py-3 dark:border-zinc-800 md:px-5">
      {showArtifacts && runId && canReadArtifacts ? (
        <RunArtifactsStrip runId={runId} variant="dark" />
      ) : null}
      {queueReason ? (
        <div
          className="mb-2 rounded-md border border-amber-800/70 bg-amber-950/40 px-3 py-2 font-mono text-xs text-amber-200"
          role="status"
        >
          Queued: {queueReason}
        </div>
      ) : null}
      {waitingNotice && !isPipeline ? (
        <div
          className="mb-2 rounded-md border border-sky-800/70 bg-sky-950/40 px-3 py-2 font-mono text-xs text-sky-200"
          role="status"
        >
          {waitingNotice}
        </div>
      ) : null}
      {logGap ? (
        <div
          className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-700/70 bg-amber-950/50 px-3 py-2 text-xs text-amber-200"
          data-testid="run-log-gap-banner"
          role="status"
        >
          <span>
            Live log window trimmed through seq #{logGap.droppedThroughSeq} (
            <code className="font-mono">{logGap.reason}</code>).
          </span>
          <button
            className="rounded border border-amber-600/70 bg-amber-900/50 px-2 py-0.5 text-[11px] font-medium text-amber-100 hover:bg-amber-900"
            onClick={() => void logsQuery.refetch()}
            type="button"
          >
            Reload archived logs
          </button>
        </div>
      ) : null}
      {outputs.length > 0 ? (
        <div className="mb-2 flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            Outputs
          </span>
          {outputs.map(([k, v]) => (
            <OutputChip key={k} k={k} v={v} />
          ))}
        </div>
      ) : null}
      {isPipeline ? (
        <div className="mb-2 rounded-md border border-zinc-800 bg-zinc-900/70">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            <span>Pipeline steps ({stepRows.length})</span>
            {skippedCount > 0 ? (
              <span className="font-normal normal-case text-slate-400">
                {skippedCount} skipped
              </span>
            ) : null}
          </div>
          {!hasDeclaredSteps && stepsQuery.isPending ? (
            <p className="px-3 py-2 font-mono text-xs text-slate-400">
              Loading steps...
            </p>
          ) : stepRows.length === 0 ? (
            <p className="px-3 py-2 font-mono text-xs text-slate-400">
              No steps started yet.
            </p>
          ) : (
            <ul className="divide-y divide-zinc-800">
              {stepRows.map((row) => {
                const sid = row.childRunId;
                const step = row.childRun;
                const canExpand = Boolean(sid && step);
                const expanded = canExpand && openStepId === sid;
                const stepOutputs = Object.entries(step?.outputs ?? {}).sort(
                  ([a], [b]) => a.localeCompare(b)
                );
                const stepActive =
                  canExpand && !isWorkflowRunTerminal(step) && row.status !== "pending";
                const showCondition =
                  Boolean(row.condition) && row.condition !== "success";
                const canRetryStep = Boolean(
                  onRerunStep &&
                    row.stepKey &&
                    step &&
                    isWorkflowRunTerminal(step) &&
                    (step.allowedActions?.rerun ?? run.allowedActions?.rerun)
                );

                return (
                  <li data-step-status={row.status} key={row.key}>
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs hover:bg-zinc-900">
                      {canExpand ? (
                        <button
                          aria-expanded={expanded}
                          className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-left"
                          onClick={() => setOpenStepId(expanded ? "" : sid)}
                          type="button"
                        >
                          <span className="font-mono text-slate-400">
                            {row.stepNum}.
                          </span>
                          <span className="font-mono font-semibold text-slate-100">
                            {row.label}
                          </span>
                          {row.stepKey && row.label !== row.stepKey ? (
                            <span className="font-mono text-[11px] text-slate-500">
                              {row.stepKey}
                            </span>
                          ) : null}
                          <StatusBadge status={row.status} />
                          {row.action ? (
                            <span className="text-slate-400">{row.action}</span>
                          ) : null}
                          {showCondition ? (
                            <span className="rounded border border-zinc-700 bg-zinc-950 px-1.5 py-px font-mono text-[10px] text-slate-400">
                              if: {row.condition}
                            </span>
                          ) : null}
                          {step ? (
                            <LiveElapsedDuration
                              active={stepActive}
                              className="text-[11px] text-slate-400"
                              end={step.finishedAt}
                              start={step.startedAt || step.createdAt}
                            />
                          ) : null}
                          {step?.templateId ? (
                            <span className="font-mono text-[11px] text-indigo-300">
                              uses {step.templateId}
                            </span>
                          ) : null}
                        </button>
                      ) : (
                        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-left">
                          <span className="font-mono text-slate-500">
                            {row.stepNum}.
                          </span>
                          <span
                            className={cn(
                              "font-mono font-semibold",
                              row.status === "skipped" ? "text-slate-400 line-through" : "text-slate-200"
                            )}
                          >
                            {row.label}
                          </span>
                          {row.stepKey && row.label !== row.stepKey ? (
                            <span className="font-mono text-[11px] text-slate-500">
                              {row.stepKey}
                            </span>
                          ) : null}
                          <StatusBadge status={row.status} />
                          {row.action ? (
                            <span className="text-slate-500">{row.action}</span>
                          ) : null}
                          {showCondition ? (
                            <span className="rounded border border-zinc-700 bg-zinc-950 px-1.5 py-px font-mono text-[10px] text-slate-400">
                              if: {row.condition}
                            </span>
                          ) : null}
                        </div>
                      )}
                      <div className="flex shrink-0 items-center gap-3">
                        {canRetryStep ? (
                          <button
                            className="text-[11px] font-medium text-amber-300 underline-offset-2 hover:text-amber-200 hover:underline disabled:opacity-50"
                            disabled={rerunningStepKey === row.stepKey}
                            onClick={() => onRerunStep?.(row.stepKey)}
                            type="button"
                          >
                            {rerunningStepKey === row.stepKey ? "Retrying…" : "Retry step"}
                          </button>
                        ) : null}
                        {sid ? (
                          <Link
                            className="text-[11px] font-medium text-sky-300 underline-offset-2 hover:text-sky-200 hover:underline"
                            params={{ runId: sid }}
                            to="/runs/$runId"
                          >
                            Open step ↗
                          </Link>
                        ) : null}
                        {canExpand ? (
                          <button
                            aria-expanded={expanded}
                            className="text-[11px] text-slate-400 hover:text-slate-200"
                            onClick={() => setOpenStepId(expanded ? "" : sid)}
                            type="button"
                          >
                            {expanded ? "Hide log" : "View log"}
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-500">
                            {row.status === "skipped" ? "No run" : "Not started"}
                          </span>
                        )}
                      </div>
                    </div>
                    {row.skipReason ? (
                      <p className="px-3 pb-2 font-mono text-xs text-slate-400">
                        {row.skipReason}
                      </p>
                    ) : null}
                    {stepOutputs.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5 px-3 pb-2">
                        {stepOutputs.map(([k, v]) => (
                          <OutputChip compact key={k} k={k} v={v} />
                        ))}
                      </div>
                    ) : null}
                    {step?.error ? (
                      <p
                        className={cn(
                          "px-3 pb-2 font-mono text-xs",
                          row.status === "canceled" ? "text-slate-400" : "text-rose-300"
                        )}
                      >
                        {step.error}
                      </p>
                    ) : null}
                    {expanded && step ? (
                      <RunLogViewer priority={priority} run={step} />
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : null}

      {!canReadLogs ? (
        <p className="rounded-md bg-zinc-950 p-3 font-mono text-xs text-slate-400">
          Logs are restricted for your access tier.
        </p>
      ) : (
        <>
          {text || !isPipeline ? (
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                {isActive ? (
                  <span
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-semibold",
                      logIsLive
                        ? "bg-emerald-400/10 text-emerald-200"
                        : "bg-amber-400/10 text-amber-200"
                    )}
                    data-log-state={logStatus.state}
                    data-testid="run-log-live-badge"
                    title={
                      logOverflowed
                        ? "Maximum of 8 concurrent live log streams active; this panel is updating via fallback polling."
                        : undefined
                    }
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        "h-1.5 w-1.5 animate-pulse rounded-full",
                        logIsLive ? "bg-emerald-300" : "bg-amber-300"
                      )}
                    />
                    {logIsLive
                      ? "Live"
                      : logOverflowed
                        ? "Polling (stream limit)"
                        : "Live (polling)"}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-md bg-white/10 px-2 py-0.5 text-xs font-semibold text-slate-200">
                    <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-slate-400" />
                    Log
                  </span>
                )}
                {mergedEntries.length > 0 ? (
                  <span className="font-mono text-[11px] text-slate-400">
                    {mergedEntries.length} {mergedEntries.length === 1 ? "chunk" : "chunks"}
                  </span>
                ) : null}
              </div>
              {text ? (
                <div className="flex items-center gap-1.5">
                  <CopyButton
                    ariaLabel="Copy log output"
                    className="border-zinc-700 bg-zinc-900 text-slate-200 hover:border-zinc-600 hover:bg-zinc-800 dark:border-zinc-700 dark:bg-zinc-900 dark:text-slate-200"
                    copiedLabel="Copied"
                    label="Copy log"
                    size="xs"
                    value={text}
                    variant="secondary"
                  />
                  <button
                    className="inline-flex min-h-6 items-center rounded-md border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-xs font-medium text-slate-200 transition hover:border-zinc-600 hover:bg-zinc-800"
                    onClick={() => downloadTextFile(text, downloadFilename)}
                    type="button"
                  >
                    Download
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}

          {logsQuery.isError ? (
            <p className="text-sm text-rose-200">
              {getErrorMessage(logsQuery.error, "Request failed.")}
            </p>
          ) : text ? (
            <div className="relative">
              <pre
                className={cn(
                  maxLogHeightClassName,
                  "overflow-auto whitespace-pre-wrap break-words rounded-md bg-zinc-950 p-3 font-mono text-xs leading-5 text-slate-100"
                )}
                ref={preRef}
              >
                {hasStderr
                  ? segments.map((seg, idx) =>
                      seg.stream === "stderr" ? (
                        <span className="text-rose-300" data-stream="stderr" key={idx}>
                          {seg.text}
                        </span>
                      ) : (
                        <span data-stream="stdout" key={idx}>
                          {seg.text}
                        </span>
                      )
                    )
                  : text}
              </pre>
              {showJumpToBottom ? (
                <button
                  className="absolute bottom-3 right-3 inline-flex items-center gap-1 rounded-full border border-zinc-700 bg-zinc-900/95 px-3 py-1 text-xs font-semibold text-slate-100 shadow-md backdrop-blur transition hover:border-zinc-500 hover:bg-zinc-800"
                  onClick={jumpToBottom}
                  type="button"
                >
                  Jump to bottom ↓
                </button>
              ) : null}
            </div>
          ) : isPipeline || queueReason ? null : (
            <p className="rounded-md bg-zinc-950 p-3 font-mono text-xs text-slate-400">
              {logsQuery.isPending ? "Loading log..." : "No log output."}
            </p>
          )}
        </>
      )}
    </div>
  );
}
