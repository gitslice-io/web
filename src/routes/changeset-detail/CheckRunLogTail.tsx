import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";

import type { CheckRun, CheckRunLog } from "../../api/types";
import { useApi, type ApiClient } from "../../api/useApi";
import { useAppAuth } from "../../auth/AppAuthProvider";
import { cn } from "../../lib/cn";
import { downloadApiFile, formatFileSize } from "../../lib/downloads";
import { useConnectStream } from "../../lib/useConnectStream";
import { useStickToBottomScroll } from "../../lib/useStickToBottomScroll";
import { isTerminalCheckStatus } from "../../lib/checkStatus";
import { automationRunArtifactsQuery } from "../../queries/checks";
import { errorMessage } from "./status";
import { AutomationRunLog } from "../../components/automations/AutomationRunLog";

export const MAX_CHECK_LOG_CHARS = 512 * 1024;

export interface CheckLogBuffer {
  text: string;
  chunkCount: number;
  lastSeq: number;
  contiguousSeq: number;
  seenSeqs: ReadonlySet<number>;
}

const EMPTY_SEEN_SEQS: ReadonlySet<number> = new Set<number>();

export function createEmptyCheckLogBuffer(): CheckLogBuffer {
  return {
    text: "",
    chunkCount: 0,
    lastSeq: 0,
    contiguousSeq: 0,
    seenSeqs: EMPTY_SEEN_SEQS
  };
}

export function appendCheckLogChunk(
  current: CheckLogBuffer,
  nextLog: CheckRunLog,
  maxChars: number = MAX_CHECK_LOG_CHARS
): CheckLogBuffer {
  const nextSeq = Number(nextLog.seq ?? 0);
  const validSeq = Number.isFinite(nextSeq) && nextSeq > 0 ? nextSeq : undefined;
  if (nextLog.stream === "heartbeat" || (validSeq === undefined && !(nextLog.chunk ?? ""))) {
    return current;
  }
  if (
    validSeq !== undefined &&
    (validSeq <= current.contiguousSeq || current.seenSeqs.has(validSeq))
  ) {
    return current;
  }

  let nextContiguous = current.contiguousSeq;
  let nextSeen = current.seenSeqs;
  if (validSeq !== undefined) {
    if (validSeq === nextContiguous + 1) {
      nextContiguous = validSeq;
      if (nextSeen.size > 0 && nextSeen.has(nextContiguous + 1)) {
        const shrunk = new Set(nextSeen);
        while (shrunk.has(nextContiguous + 1)) {
          nextContiguous += 1;
          shrunk.delete(nextContiguous);
        }
        nextSeen = shrunk.size > 0 ? shrunk : EMPTY_SEEN_SEQS;
      }
    } else {
      const updated = new Set(nextSeen);
      updated.add(validSeq);
      nextSeen = updated;
    }
  }

  const combined = current.text + (nextLog.chunk ?? "");
  const text = combined.length > maxChars ? combined.slice(combined.length - maxChars) : combined;
  return {
    text,
    chunkCount: current.chunkCount + 1,
    lastSeq: validSeq !== undefined ? Math.max(current.lastSeq, validSeq) : current.lastSeq,
    contiguousSeq: nextContiguous,
    seenSeqs: nextSeen
  };
}

export function CheckRunLogTail({
  api,
  run
}: {
  api: ApiClient;
  run: CheckRun;
}) {
  const [logBuffer, setLogBuffer] = useState<CheckLogBuffer>(createEmptyCheckLogBuffer);
  const preRef = useRef<HTMLPreElement | null>(null);
  const runId = run.id ?? "";

  useEffect(() => {
    setLogBuffer(createEmptyCheckLogBuffer());
  }, [runId]);

  const { streamError, streamClosed } = useConnectStream<CheckRunLog>({
    streamKey: runId,
    attemptDeps: [api],
    enabled: Boolean(runId),
    openStream: (afterSeq, signal) => api.streamCheckRun({ runId, afterSeq }, signal),
    getSeq: (log) => log.seq,
    onItem: (log) => {
      setLogBuffer((current) => appendCheckLogChunk(current, log));
    },
    reconnectOnError: () => !isTerminalCheckStatus(run.status),
    formatError: errorMessage
  });

  const logText = logBuffer.text;
  const live = !isTerminalCheckStatus(run.status) && !streamClosed;

  useStickToBottomScroll({
    containerRef: preRef,
    pinDeps: [logText],
    thresholdPx: 48
  });

  return (
    <div className="border-t border-slate-100 dark:border-zinc-800 bg-slate-950 px-3 py-3 md:px-5">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-semibold",
              live
                ? "bg-emerald-400/10 text-emerald-200"
                : "bg-white/10 dark:bg-zinc-900/10 text-slate-200"
            )}
          >
            <span
              className={cn(
                "h-1.5 w-1.5 rounded-full",
                live ? "animate-pulse bg-emerald-300" : "bg-slate-400"
              )}
            />
            {live ? "Live tail" : "Log replay"}
          </span>
          <span className="truncate font-mono text-xs text-slate-400 dark:text-zinc-500">
            {run.checkName || run.id}
          </span>
        </div>
        <span className="font-mono text-xs text-slate-500 dark:text-zinc-400">
          {logBuffer.chunkCount ? `${logBuffer.chunkCount} chunks` : "after_seq=0"}
        </span>
      </div>

      {streamError ? (
        <div className="mb-2 rounded-md border border-rose-300/30 bg-rose-400/10 px-3 py-2 text-sm text-rose-100">
          {streamError}
        </div>
      ) : null}

      {logText ? (
        <pre
          className="max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-md bg-zinc-950 p-3 font-mono text-xs leading-5 text-slate-100"
          ref={preRef}
        >
          {logText}
        </pre>
      ) : (
        <div className="rounded-md bg-zinc-950 p-3 font-mono text-xs leading-5 text-slate-400 dark:text-zinc-500">
          {streamClosed
            ? "No log output returned for this run."
            : "Waiting for log output..."}
        </div>
      )}
    </div>
  );
}

// AutomationCheckDetails shows what an automation reported on a check: its
// downloadable artifacts, annotations, and automation run log.
export function AutomationCheckDetails({ run }: { run: CheckRun }) {
  const annotations = run.annotations ?? [];
  return (
    <div className="border-t border-slate-100 dark:border-zinc-800">
      {run.automationRunId ? <RunArtifactsStrip runId={run.automationRunId} /> : null}
      {annotations.length > 0 ? (
        <ul aria-label="Annotations" className="divide-y divide-slate-100 dark:divide-zinc-800 px-3 md:px-5">
          {annotations.map((a, i) => (
            <li className="flex gap-2 py-2 text-sm" key={`${a.path}:${a.startLine}:${i}`}>
              <span
                className={cn(
                  "mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full",
                  a.level === "notice" ? "bg-sky-500" : a.level === "warning" ? "bg-amber-500" : "bg-rose-500"
                )}
              />
              <span className="min-w-0">
                <code className="break-all font-mono text-xs text-slate-600 dark:text-zinc-400">
                  {a.path}
                  {a.startLine ? `:${a.startLine}` : ""}
                  {a.endLine && a.endLine !== a.startLine ? `-${a.endLine}` : ""}
                </code>
                <span className="block text-slate-800 dark:text-zinc-200">{a.message}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      <AutomationRunLog run={{ id: run.automationRunId, status: isTerminalCheckStatus(run.status) ? "succeeded" : "running" }} />
    </div>
  );
}

export function RunArtifactsStrip({ runId }: { runId: string }) {
  const api = useApi();
  const { getToken, isLoaded, isSignedIn } = useAppAuth();
  const [downloadError, setDownloadError] = useState("");
  const artifactsQuery = useQuery({
    ...automationRunArtifactsQuery(api, runId),
    enabled: Boolean(runId && api.listAutomationRunArtifacts)
  });

  const artifacts = artifactsQuery.data ?? [];
  if (artifacts.length === 0) {
    return null;
  }

  return (
    <div className="border-b border-slate-100 bg-slate-50/70 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-950/50 md:px-5">
      <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-zinc-400">
        <span>Artifacts ({artifacts.length})</span>
        {downloadError ? (
          <span className="normal-case font-normal text-rose-700 dark:text-rose-300">
            {downloadError}
          </span>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {artifacts.map((art) => (
          <button
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-800 shadow-2xs transition hover:border-slate-300 hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:border-zinc-600 dark:hover:bg-zinc-800"
            key={art.name}
            onClick={() => {
              if (!art.downloadUrl || !art.name) return;
              setDownloadError("");
              void downloadApiFile(
                art.downloadUrl,
                art.name,
                isLoaded && isSignedIn ? getToken : undefined
              ).catch((err) =>
                setDownloadError(err instanceof Error ? err.message : "Download failed")
              );
            }}
            title={art.sha256 ? `SHA-256: ${art.sha256}` : art.name}
            type="button"
          >
            <span className="font-mono">{art.name}</span>
            <span className="text-[11px] text-slate-400 dark:text-zinc-500">
              {formatFileSize(art.sizeBytes)}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
