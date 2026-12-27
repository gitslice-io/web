import { useCallback, useEffect, useRef, useState } from "react";

import type { CheckRun, CheckRunLog } from "../../api/types";
import type { ApiClient } from "../../api/useApi";
import { isTerminalCheckStatus } from "../../lib/checkStatus";
import { cn } from "../../lib/cn";
import { getErrorMessage } from "../../lib/errors";
import { useConnectStream } from "../../lib/useConnectStream";
import { useStickToBottomScroll } from "../../lib/useStickToBottomScroll";
import { CopyButton } from "../ui/CopyButton";
import { AutomationRunLog } from "./AutomationRunLog";
import { RunArtifactsStrip } from "./RunArtifactsStrip";
import { downloadTextFile } from "./RunBadges";

export { RunArtifactsStrip };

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
  maxLogHeightClassName = "max-h-96",
  run
}: {
  api: ApiClient;
  maxLogHeightClassName?: string;
  run: CheckRun;
}) {
  const [logBuffer, setLogBuffer] = useState<CheckLogBuffer>(createEmptyCheckLogBuffer);
  const [showJumpToBottom, setShowJumpToBottom] = useState(false);
  const preRef = useRef<HTMLPreElement | null>(null);
  const runId = run.id ?? "";

  useEffect(() => {
    setLogBuffer(createEmptyCheckLogBuffer());
    setShowJumpToBottom(false);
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
    formatError: (err) => getErrorMessage(err, "Request failed.")
  });

  const logText = logBuffer.text;
  const live = !isTerminalCheckStatus(run.status) && !streamClosed;

  const { stickToBottom } = useStickToBottomScroll({
    containerRef: preRef,
    pinDeps: [logText],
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
  }, [logText]);

  const jumpToBottom = useCallback(() => {
    stickToBottom();
    const node = preRef.current;
    if (node) {
      node.scrollTop = node.scrollHeight;
    }
    setShowJumpToBottom(false);
  }, [stickToBottom]);

  const downloadFilename = `${(run.checkName || runId || "check-run").replace(/[^a-zA-Z0-9._-]+/g, "-")}.log`;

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
        <div className="flex items-center gap-2">
          <span className="font-mono text-xs text-slate-500 dark:text-zinc-400">
            {logBuffer.chunkCount ? `${logBuffer.chunkCount} chunks` : "after_seq=0"}
          </span>
          {logText ? (
            <>
              <CopyButton
                ariaLabel="Copy check log"
                className="border-zinc-700 bg-zinc-900 text-slate-200 hover:border-zinc-600 hover:bg-zinc-800 dark:border-zinc-700 dark:bg-zinc-900 dark:text-slate-200"
                copiedLabel="Copied"
                label="Copy log"
                size="xs"
                value={logText}
                variant="secondary"
              />
              <button
                className="inline-flex min-h-6 items-center rounded-md border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-xs font-medium text-slate-200 transition hover:border-zinc-600 hover:bg-zinc-800"
                onClick={() => downloadTextFile(logText, downloadFilename)}
                type="button"
              >
                Download
              </button>
            </>
          ) : null}
        </div>
      </div>

      {streamError ? (
        <div className="mb-2 rounded-md border border-rose-300/30 bg-rose-400/10 px-3 py-2 text-sm text-rose-100">
          {streamError}
        </div>
      ) : null}

      {logText ? (
        <div className="relative">
          <pre
            className={cn(
              maxLogHeightClassName,
              "overflow-auto whitespace-pre-wrap break-words rounded-md bg-zinc-950 p-3 font-mono text-xs leading-5 text-slate-100"
            )}
            ref={preRef}
          >
            {logText}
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
export function AutomationCheckDetails({
  maxLogHeightClassName,
  run
}: {
  maxLogHeightClassName?: string;
  run: CheckRun;
}) {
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
      <AutomationRunLog
        maxLogHeightClassName={maxLogHeightClassName}
        run={{ id: run.automationRunId, status: isTerminalCheckStatus(run.status) ? "succeeded" : "running" }}
        showArtifacts={false}
      />
    </div>
  );
}
