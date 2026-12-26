import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";

import type { AutomationRun, AutomationRunLog as AutomationRunLogEntry } from "../../api/types";
import { useApi } from "../../api/useApi";
import { isFinalAutomationStatus } from "../../lib/checkStatus";
import { cn } from "../../lib/cn";
import { getErrorMessage } from "../../lib/errors";
import type { RunLogEvent } from "../../lib/liveEvents";
import { shortChangesetId } from "../../lib/objectId";
import { formatDuration } from "../../lib/time";
import { automationRunStepsQuery } from "../../queries/automations";
import { automationRunLogsQuery } from "../../queries/checks";
import {
  LIVE_EVENTS_FALLBACK_POLL_MS,
  useLiveEventsStatus,
  useRunLogListener,
  useWatchScope
} from "../LiveEventsProvider";

export { isFinalAutomationStatus };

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

function OutputChip({ k, v, compact = false }: { k: string; v: string; compact?: boolean }) {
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

// AutomationRunLog shows a run's log (and child pipeline steps for action === "steps"),
// streaming live log chunks and status updates via LiveEvents with degraded fallback
// polling when disconnected.
export function AutomationRunLog({ run }: { run: AutomationRun }) {
  const api = useApi();
  const runId = run.id ?? "";
  const isPipeline = run.action === "steps";
  const isActive = Boolean(runId) && !isFinalAutomationStatus(run.status);
  const [openStepId, setOpenStepId] = useState("");
  const [bufferedLogs, setBufferedLogs] = useState<AutomationRunLogEntry[]>([]);
  const { connected: liveConnected } = useLiveEventsStatus();

  useEffect(() => {
    setBufferedLogs([]);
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
      if (event.offset && event.offset !== "0" && prev.some((entry) => entry.seq === event.offset)) {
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
    refetchInterval: pollInterval,
  });
  const stepsQuery = useQuery({
    ...automationRunStepsQuery(api, runId),
    enabled: Boolean(runId && isPipeline),
    refetchInterval: pollInterval,
  });
  const text = useMemo(() => {
    if (!logsQuery.data) {
      return bufferedLogs.map((log) => log.chunk ?? "").join("");
    }
    const cached = logsQuery.data;
    if (bufferedLogs.length === 0) {
      return cached.map((log) => log.chunk ?? "").join("");
    }
    const seenSeqs = new Set(cached.map((log) => log.seq).filter(Boolean));
    const extras = bufferedLogs.filter((entry) => Boolean(entry.seq) && !seenSeqs.has(entry.seq));
    return [...cached, ...extras].map((log) => log.chunk ?? "").join("");
  }, [bufferedLogs, logsQuery.data]);
  const outputs = Object.entries(run.outputs ?? {}).sort(([a], [b]) =>
    a.localeCompare(b),
  );
  const steps = stepsQuery.data ?? [];
  const isQueued = (run.status ?? "").toLowerCase() === "queued";
  const queueReason = isQueued ? (run.queueReason ?? "").trim() : "";

  return (
    <div className="border-t border-slate-100 dark:border-zinc-800 bg-slate-950 px-3 py-3 md:px-5">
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
                  ([a], [b]) => a.localeCompare(b),
                );
                const stepStatus = (step.status ?? "").toLowerCase();
                const stepDuration = formatDuration(
                  step.startedAt || step.createdAt,
                  step.finishedAt,
                  stepStatus === "running" || stepStatus === "waiting",
                );
                return (
                  <li key={sid}>
                    <button
                      aria-expanded={expanded}
                      className="flex w-full flex-wrap items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-zinc-900"
                      onClick={() => setOpenStepId(expanded ? "" : sid)}
                      type="button"
                    >
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-slate-400">
                          {stepNum}.
                        </span>
                        <span className="font-mono font-semibold text-slate-100">
                          {label}
                        </span>
                        <AutomationStatusBadge status={step.status} />
                        <span className="text-slate-400">{step.action}</span>
                        {stepDuration ? (
                          <span className="font-mono text-[11px] text-slate-400">
                            {stepDuration}
                          </span>
                        ) : null}
                        {step.templateId ? (
                          <span className="font-mono text-[11px] text-indigo-300">
                            uses {step.templateId}
                          </span>
                        ) : null}
                      </span>
                      <span className="text-[11px] text-slate-400">
                        {expanded ? "Hide log" : "View log"}
                      </span>
                    </button>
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
      {logsQuery.isError ? (
        <p className="text-sm text-rose-200">{getErrorMessage(logsQuery.error, "Request failed.")}</p>
      ) : text ? (
        <pre className="max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-md bg-zinc-950 p-3 font-mono text-xs leading-5 text-slate-100">
          {text}
        </pre>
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
        : s === "running" || s === "waiting"
          ? "border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200"
          : "border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 text-slate-700 dark:text-zinc-300";
  const label =
    s === "timed_out" ? "Timed out" : s.charAt(0).toUpperCase() + s.slice(1);
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold md:text-xs",
        tone,
      )}
    >
      {label}
    </span>
  );
}
