import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { AutomationRun, AutomationRunLog as AutomationRunLogEntry } from "../../api/types";
import { useApi } from "../../api/useApi";
import { isFinalAutomationStatus } from "../../lib/checkStatus";
import { cn } from "../../lib/cn";
import { getErrorMessage } from "../../lib/errors";
import type { RunLogEvent } from "../../lib/liveEvents";
import { shortChangesetId } from "../../lib/objectId";
import { useStickToBottomScroll } from "../../lib/useStickToBottomScroll";
import { automationRunStepsQuery } from "../../queries/automations";
import { automationRunLogsQuery } from "../../queries/checks";
import {
  LIVE_EVENTS_FALLBACK_POLL_MS,
  useLiveEventsStatus,
  useRunLogListener,
  useWatchScope
} from "../LiveEventsProvider";
import { CopyButton } from "../ui/CopyButton";
import { RunArtifactsStrip } from "./RunArtifactsStrip";
import { downloadTextFile, LiveElapsedDuration } from "./RunBadges";

export { isFinalAutomationStatus };

function parsePositiveSeq(raw: string | undefined): number | null {
  if (!raw) {
    return null;
  }
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * Merges durable log entries (`cached`) with live push chunks (`buffered`).
 * - Positive numeric sequences are deduplicated and ordered strictly ascending.
 * - Provisional unsequenced chunks (`seq` missing or `"0"`) are preserved while
 *   no sequenced durable rows have arrived yet (avoiding silent drops when the
 *   initial snapshot returns `[]`), and superseded once durable sequenced rows
 *   reconcile.
 */
export function mergeAutomationRunLogs(
  cached: readonly AutomationRunLogEntry[] | undefined,
  buffered: readonly AutomationRunLogEntry[]
): AutomationRunLogEntry[] {
  const bySeq = new Map<number, AutomationRunLogEntry>();
  const cachedUnsequenced: AutomationRunLogEntry[] = [];

  for (const entry of cached ?? []) {
    const seq = parsePositiveSeq(entry.seq);
    if (seq !== null) {
      if (!bySeq.has(seq)) {
        bySeq.set(seq, entry);
      }
    } else if (entry.chunk) {
      cachedUnsequenced.push(entry);
    }
  }

  const hasDurableSequenced = bySeq.size > 0;
  const unsequencedSignatures = new Set(
    cachedUnsequenced.map((e) => `${e.createdAt ?? ""}\0${e.chunk ?? ""}`)
  );
  const bufferedUnsequenced: AutomationRunLogEntry[] = [];

  for (const entry of buffered) {
    const seq = parsePositiveSeq(entry.seq);
    if (seq !== null) {
      if (!bySeq.has(seq)) {
        bySeq.set(seq, entry);
      }
    } else if (entry.chunk && !hasDurableSequenced) {
      const sig = `${entry.createdAt ?? ""}\0${entry.chunk}`;
      if (!unsequencedSignatures.has(sig)) {
        unsequencedSignatures.add(sig);
        bufferedUnsequenced.push(entry);
      }
    }
  }

  const sequenced = Array.from(bySeq.entries())
    .sort(([a], [b]) => a - b)
    .map(([, entry]) => entry);

  return [...sequenced, ...cachedUnsequenced, ...bufferedUnsequenced];
}

/** Extracts deduplicated created changeset IDs from automation run outputs. */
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

export interface AutomationRunLogProps {
  run: AutomationRun;
  hideOutputs?: boolean;
  maxLogHeightClassName?: string;
  showArtifacts?: boolean;
}

// AutomationRunLog shows a run's log (and child pipeline steps for action === "steps"),
// streaming live log chunks and status updates via LiveEvents with degraded fallback
// polling when disconnected.
export function AutomationRunLog({
  run,
  hideOutputs = false,
  maxLogHeightClassName = "max-h-96",
  showArtifacts = true
}: AutomationRunLogProps) {
  const api = useApi();
  const runId = run.id ?? "";
  const isPipeline = run.action === "steps";
  const isActive = Boolean(runId) && !isFinalAutomationStatus(run.status);
  const [openStepId, setOpenStepId] = useState("");
  const [bufferedLogs, setBufferedLogs] = useState<AutomationRunLogEntry[]>([]);
  const [showJumpToBottom, setShowJumpToBottom] = useState(false);
  const preRef = useRef<HTMLPreElement | null>(null);
  const { connected: liveConnected } = useLiveEventsStatus();

  useEffect(() => {
    setBufferedLogs([]);
    setShowJumpToBottom(false);
  }, [runId]);

  useWatchScope({
    automationRunIds: runId ? [runId] : [],
    logRunIds: isActive ? [runId] : [],
    enabled: isActive
  });

  const handleLiveLogChunk = useCallback((event: RunLogEvent) => {
    if (!event.chunk) {
      return;
    }
    setBufferedLogs((prev) => {
      const seq = parsePositiveSeq(event.offset);
      if (seq !== null && prev.some((entry) => parsePositiveSeq(entry.seq) === seq)) {
        return prev;
      }
      return [
        ...prev,
        {
          chunk: event.chunk,
          ...(event.offset ? { seq: event.offset } : {}),
          ...(event.timestamp ? { createdAt: event.timestamp } : {})
        }
      ];
    });
  }, []);

  useRunLogListener(runId, handleLiveLogChunk, isActive);

  const pollInterval = !isActive
    ? false
    : liveConnected
      ? false
      : LIVE_EVENTS_FALLBACK_POLL_MS;

  const logsQuery = useQuery({
    ...automationRunLogsQuery(api, runId),
    enabled: Boolean(runId),
    refetchInterval: pollInterval
  });
  const stepsQuery = useQuery({
    ...automationRunStepsQuery(api, runId),
    enabled: Boolean(runId && isPipeline),
    refetchInterval: pollInterval
  });

  // Drop provisional unsequenced buffered chunks once durable sequenced rows arrive.
  useEffect(() => {
    const durable = logsQuery.data;
    if (!durable || !durable.some((entry) => parsePositiveSeq(entry.seq) !== null)) {
      return;
    }
    setBufferedLogs((prev) => {
      const next = prev.filter((entry) => parsePositiveSeq(entry.seq) !== null);
      return next.length === prev.length ? prev : next;
    });
  }, [logsQuery.data]);

  const mergedEntries = useMemo(
    () => mergeAutomationRunLogs(logsQuery.data, bufferedLogs),
    [bufferedLogs, logsQuery.data]
  );
  const text = useMemo(
    () => mergedEntries.map((log) => log.chunk ?? "").join(""),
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
  const steps = stepsQuery.data ?? [];
  const isQueued = (run.status ?? "").toLowerCase() === "queued";
  const queueReason = isQueued ? (run.queueReason ?? "").trim() : "";
  const downloadFilename = `${(run.automationId || runId || "automation-run").replace(/[^a-zA-Z0-9._-]+/g, "-")}.log`;

  return (
    <div className="border-t border-slate-100 dark:border-zinc-800 bg-slate-950 px-3 py-3 md:px-5">
      {showArtifacts && runId ? <RunArtifactsStrip runId={runId} variant="dark" /> : null}
      {queueReason ? (
        <div
          className="mb-2 rounded-md border border-amber-800/70 bg-amber-950/40 px-3 py-2 font-mono text-xs text-amber-200"
          role="status"
        >
          Queued: {queueReason}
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
          <div className="border-b border-zinc-800 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            Pipeline steps ({steps.length})
          </div>
          {stepsQuery.isPending ? (
            <p className="px-3 py-2 font-mono text-xs text-slate-400">
              Loading steps...
            </p>
          ) : steps.length === 0 ? (
            <p className="px-3 py-2 font-mono text-xs text-slate-400">
              No steps started yet.
            </p>
          ) : (
            <ul className="divide-y divide-zinc-800">
              {steps.map((step, idx) => {
                const sid = step.id ?? "";
                const expanded = openStepId === sid;
                const stepNum =
                  (step.stepIndex ?? 0) > 0 ? (step.stepIndex as number) : idx + 1;
                const label = step.stepId || `step_${stepNum}`;
                const stepOutputs = Object.entries(step.outputs ?? {}).sort(
                  ([a], [b]) => a.localeCompare(b)
                );
                const stepStatus = (step.status ?? "").toLowerCase();
                const stepActive = !isFinalAutomationStatus(stepStatus);
                return (
                  <li key={sid || `step-${stepNum}`}>
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs hover:bg-zinc-900">
                      <button
                        aria-expanded={expanded}
                        className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-left"
                        onClick={() => setOpenStepId(expanded ? "" : sid)}
                        type="button"
                      >
                        <span className="font-mono text-slate-400">
                          {stepNum}.
                        </span>
                        <span className="font-mono font-semibold text-slate-100">
                          {label}
                        </span>
                        <AutomationStatusBadge status={step.status} />
                        <span className="text-slate-400">{step.action}</span>
                        <LiveElapsedDuration
                          active={stepActive}
                          className="text-[11px] text-slate-400"
                          end={step.finishedAt}
                          start={step.startedAt || step.createdAt}
                        />
                        {step.templateId ? (
                          <span className="font-mono text-[11px] text-indigo-300">
                            uses {step.templateId}
                          </span>
                        ) : null}
                      </button>
                      <div className="flex shrink-0 items-center gap-3">
                        {sid ? (
                          <Link
                            className="text-[11px] font-medium text-sky-300 underline-offset-2 hover:text-sky-200 hover:underline"
                            params={{ runId: sid }}
                            to="/runs/$runId"
                          >
                            Open step ↗
                          </Link>
                        ) : null}
                        <button
                          aria-expanded={expanded}
                          className="text-[11px] text-slate-400 hover:text-slate-200"
                          onClick={() => setOpenStepId(expanded ? "" : sid)}
                          type="button"
                        >
                          {expanded ? "Hide log" : "View log"}
                        </button>
                      </div>
                    </div>
                    {stepOutputs.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5 px-3 pb-2">
                        {stepOutputs.map(([k, v]) => (
                          <OutputChip compact key={k} k={k} v={v} />
                        ))}
                      </div>
                    ) : null}
                    {step.error ? (
                      <p
                        className={cn(
                          "px-3 pb-2 font-mono text-xs",
                          stepStatus === "canceled" ? "text-slate-400" : "text-rose-300"
                        )}
                      >
                        {step.error}
                      </p>
                    ) : null}
                    {expanded ? <AutomationRunLog run={step} /> : null}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : null}

      {text || !isPipeline ? (
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            {isActive ? (
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-semibold",
                  liveConnected
                    ? "bg-emerald-400/10 text-emerald-200"
                    : "bg-amber-400/10 text-amber-200"
                )}
                data-testid="automation-log-live-badge"
              >
                <span
                  aria-hidden
                  className={cn(
                    "h-1.5 w-1.5 animate-pulse rounded-full",
                    liveConnected ? "bg-emerald-300" : "bg-amber-300"
                  )}
                />
                {liveConnected ? "Live" : "Live (polling)"}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-md bg-white/10 px-2 py-0.5 text-xs font-semibold text-slate-200">
                <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-slate-400" />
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
        <p className="text-sm text-rose-200">{getErrorMessage(logsQuery.error, "Request failed.")}</p>
      ) : text ? (
        <div className="relative">
          <pre
            className={cn(
              maxLogHeightClassName,
              "overflow-auto whitespace-pre-wrap break-words rounded-md bg-zinc-950 p-3 font-mono text-xs leading-5 text-slate-100"
            )}
            ref={preRef}
          >
            {text}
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
    </div>
  );
}

export function AutomationStatusBadge({ status }: { status?: string }) {
  const s = (status ?? "queued").toLowerCase();
  const tone =
    s === "succeeded"
      ? "border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200"
      : s === "failed" || s === "errored" || s === "timed_out"
        ? "border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 text-rose-800 dark:text-rose-200"
        : s === "waiting"
          ? "border-sky-200 dark:border-sky-900/60 bg-sky-50 dark:bg-sky-950/30 text-sky-900 dark:text-sky-200"
          : s === "running"
            ? "border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200"
            : "border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 text-slate-700 dark:text-zinc-300";
  const dotTone =
    s === "succeeded"
      ? "bg-emerald-500"
      : s === "failed" || s === "errored" || s === "timed_out"
        ? "bg-rose-500"
        : s === "waiting"
          ? "animate-pulse bg-sky-500"
          : s === "running"
            ? "animate-pulse bg-amber-500"
            : "bg-slate-400";
  const label =
    s === "timed_out" ? "Timed out" : s.charAt(0).toUpperCase() + s.slice(1);
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-semibold md:text-xs",
        tone
      )}
      title={s}
    >
      <span aria-hidden className={cn("h-1.5 w-1.5 rounded-full", dotTone)} />
      {label}
    </span>
  );
}
