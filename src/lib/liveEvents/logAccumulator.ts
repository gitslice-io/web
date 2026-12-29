import type { WorkflowRunLog } from "../../api/types";
import type { RunLogEvent } from "./scope";

export type NormalizedLogStream = "stdout" | "stderr";

export type AccumulatedRunLogEntry = WorkflowRunLog;

export interface RunLogGapInfo {
  droppedThroughSeq: number;
  reason: string;
}

export interface RunLogAccumulatorState {
  executionEpoch: number;
  hasBoundEpoch: boolean;
  hasDurableSequenced: boolean;
  bySeq: Map<number, AccumulatedRunLogEntry>;
  unsequenced: AccumulatedRunLogEntry[];
  highWaterSeq: number;
  gap: RunLogGapInfo | null;
  snapshot: AccumulatedRunLogEntry[];
}

export interface AccumulateLiveChunkResult {
  state: RunLogAccumulatorState;
  changed: boolean;
  epochReset: boolean;
  ignoredStale: boolean;
}

export const EMPTY_RUN_LOG_SNAPSHOT: AccumulatedRunLogEntry[] = [];

export function parsePositiveSeq(raw: string | number | undefined): number | null {
  if (raw === undefined || raw === null) {
    return null;
  }
  const trimmed = String(raw).trim();
  if (!trimmed) {
    return null;
  }
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : null;
}

export function normalizeExecutionEpoch(raw: number | undefined): number {
  return typeof raw === "number" && Number.isFinite(raw) && raw > 0 ? Math.trunc(raw) : 0;
}

export function normalizeLogStream(raw: string | undefined): NormalizedLogStream {
  return (raw ?? "").trim().toLowerCase() === "stderr" ? "stderr" : "stdout";
}

export type EpochTransition = "same" | "bind" | "reset" | "stale";

/**
 * Compares an incoming log chunk's authoritative `execution_epoch` against the
 * accumulator's currently bound epoch:
 * - `"stale"`: lower epoch than bound (ignored).
 * - `"reset"`: higher epoch — starts a fresh sequence space.
 * - `"bind"`: first explicit positive epoch observed for this run.
 * - `"same"`: compatible with the current epoch.
 */
export function classifyEpochTransition(
  currentEpoch: number,
  hasBoundEpoch: boolean,
  incomingEpoch: number
): EpochTransition {
  if (incomingEpoch <= 0) {
    return "same";
  }
  if (!hasBoundEpoch || currentEpoch <= 0) {
    return "bind";
  }
  if (incomingEpoch < currentEpoch) {
    return "stale";
  }
  if (incomingEpoch > currentEpoch) {
    return "reset";
  }
  return "same";
}

function buildSnapshot(
  bySeq: ReadonlyMap<number, AccumulatedRunLogEntry>,
  unsequenced: readonly AccumulatedRunLogEntry[]
): AccumulatedRunLogEntry[] {
  if (bySeq.size === 0 && unsequenced.length === 0) {
    return EMPTY_RUN_LOG_SNAPSHOT;
  }
  const sequenced = Array.from(bySeq.entries())
    .sort(([a], [b]) => a - b)
    .map(([, entry]) => entry);
  return unsequenced.length > 0 ? [...sequenced, ...unsequenced] : sequenced;
}

function unsequencedSignature(entry: AccumulatedRunLogEntry): string {
  return `${entry.createdAt ?? ""}\0${normalizeLogStream(entry.stream)}\0${entry.chunk ?? ""}`;
}

export function createEmptyRunLogAccumulator(): RunLogAccumulatorState {
  return {
    executionEpoch: 0,
    hasBoundEpoch: false,
    hasDurableSequenced: false,
    bySeq: new Map(),
    unsequenced: [],
    highWaterSeq: 0,
    gap: null,
    snapshot: EMPTY_RUN_LOG_SNAPSHOT
  };
}

/**
 * Ingests a single live push `run.log` event into the epoch- and sequence-aware
 * accumulator.
 */
export function appendLiveChunkToAccumulator(
  state: RunLogAccumulatorState,
  event: Pick<RunLogEvent, "chunk" | "seq" | "timestamp" | "stream" | "executionEpoch">
): AccumulateLiveChunkResult {
  const chunk = event.chunk ?? "";
  if (!chunk) {
    return { state, changed: false, epochReset: false, ignoredStale: false };
  }

  const incomingEpoch = normalizeExecutionEpoch(event.executionEpoch);
  const transition = classifyEpochTransition(state.executionEpoch, state.hasBoundEpoch, incomingEpoch);
  if (transition === "stale") {
    return { state, changed: false, epochReset: false, ignoredStale: true };
  }

  const epochReset = transition === "reset";
  const nextEpoch = epochReset
    ? incomingEpoch
    : incomingEpoch > 0
      ? incomingEpoch
      : state.executionEpoch;
  const nextHasBoundEpoch = epochReset || transition === "bind" || state.hasBoundEpoch || nextEpoch > 0;
  const nextHasDurableSequenced = epochReset ? false : state.hasDurableSequenced;
  const nextBySeq = epochReset ? new Map<number, AccumulatedRunLogEntry>() : new Map(state.bySeq);
  const nextUnsequenced = epochReset ? [] : state.unsequenced.slice();
  let nextHighWater = epochReset ? 0 : state.highWaterSeq;
  const nextGap = epochReset ? null : state.gap;

  const seq = parsePositiveSeq(event.seq);
  const stream = normalizeLogStream(event.stream);
  const entry: AccumulatedRunLogEntry = {
    chunk,
    stream,
    ...(seq !== null ? { seq: String(seq) } : {}),
    ...(event.timestamp ? { createdAt: event.timestamp } : {}),
    ...(nextEpoch > 0 ? { executionEpoch: nextEpoch } : {})
  };

  if (seq !== null) {
    if (!epochReset && nextBySeq.has(seq)) {
      const existing = nextBySeq.get(seq)!;
      const missingStream = !existing.stream && Boolean(entry.stream);
      const missingEpoch = !(existing.executionEpoch && existing.executionEpoch > 0) && nextEpoch > 0;
      if (!missingStream && !missingEpoch) {
        return { state, changed: false, epochReset: false, ignoredStale: false };
      }
      nextBySeq.set(seq, { ...existing, ...entry });
    } else {
      nextBySeq.set(seq, entry);
    }
    if (seq > nextHighWater) {
      nextHighWater = seq;
    }
  } else {
    if (nextHasDurableSequenced) {
      return { state, changed: false, epochReset: false, ignoredStale: false };
    }
    const sig = unsequencedSignature(entry);
    if (nextUnsequenced.some((existing) => unsequencedSignature(existing) === sig)) {
      return { state, changed: false, epochReset: false, ignoredStale: false };
    }
    nextUnsequenced.push(entry);
  }

  return {
    state: {
      executionEpoch: nextEpoch,
      hasBoundEpoch: nextHasBoundEpoch,
      hasDurableSequenced: nextHasDurableSequenced,
      bySeq: nextBySeq,
      unsequenced: nextUnsequenced,
      highWaterSeq: nextHighWater,
      gap: nextGap,
      snapshot: buildSnapshot(nextBySeq, nextUnsequenced)
    },
    changed: true,
    epochReset,
    ignoredStale: false
  };
}

/**
 * Records a server `run.log.gap` control frame when live retention has moved
 * past the caller's resume cursor (`after_seq + 1 < min_retained_seq`).
 */
export function recordLogGapInAccumulator(
  state: RunLogAccumulatorState,
  input: { droppedThroughSeq?: string | number; reason?: string }
): RunLogAccumulatorState {
  const dropped = parsePositiveSeq(input.droppedThroughSeq) ?? 0;
  const reason = (input.reason ?? "").trim() || "retention_window_trimmed";
  const prevDropped = state.gap?.droppedThroughSeq ?? 0;
  const nextDropped = Math.max(prevDropped, dropped);
  const nextHighWater = Math.max(state.highWaterSeq, nextDropped);
  if (
    state.gap &&
    state.gap.droppedThroughSeq === nextDropped &&
    state.gap.reason === reason &&
    nextHighWater === state.highWaterSeq
  ) {
    return state;
  }
  return {
    ...state,
    highWaterSeq: nextHighWater,
    gap: {
      droppedThroughSeq: nextDropped,
      reason
    }
  };
}

/**
 * Reconciles durable log entries returned by `WorkflowService.ListRunLogs` into
 * the accumulator. Durable sequenced entries are authoritative for their
 * sequence numbers and supersede provisional unsequenced live chunks, while
 * newer live chunks (`seq > durableMaxSeq`) remain preserved.
 */
export function reconcileDurableLogsInAccumulator(
  state: RunLogAccumulatorState,
  durable: readonly AccumulatedRunLogEntry[] | undefined
): RunLogAccumulatorState {
  if (!durable || durable.length === 0) {
    return state;
  }

  // Inspect max durable executionEpoch to handle epoch advancement cleanly.
  let maxDurableEpoch = 0;
  for (const raw of durable) {
    const ep = normalizeExecutionEpoch(raw.executionEpoch);
    if (ep > maxDurableEpoch) {
      maxDurableEpoch = ep;
    }
  }

  const epochTransition = classifyEpochTransition(
    state.executionEpoch,
    state.hasBoundEpoch,
    maxDurableEpoch
  );
  if (epochTransition === "stale") {
    return state;
  }

  const epochReset = epochTransition === "reset";
  const nextEpoch = epochReset
    ? maxDurableEpoch
    : maxDurableEpoch > 0
      ? maxDurableEpoch
      : state.executionEpoch;
  const nextHasBoundEpoch =
    epochReset || epochTransition === "bind" || state.hasBoundEpoch || nextEpoch > 0;
  const nextBySeq = epochReset ? new Map<number, AccumulatedRunLogEntry>() : new Map(state.bySeq);
  let nextHighWater = epochReset ? 0 : state.highWaterSeq;
  let sawDurableSequenced = false;
  const durableUnsequenced: AccumulatedRunLogEntry[] = [];
  const durableUnseqSigs = new Set<string>();

  for (const raw of durable) {
    const entryEpoch = normalizeExecutionEpoch(raw.executionEpoch);
    if (nextEpoch > 0 && entryEpoch > 0 && entryEpoch < nextEpoch) {
      continue;
    }
    const seq = parsePositiveSeq(raw.seq);
    const stream = normalizeLogStream(raw.stream);
    const effectiveEpoch = entryEpoch > 0 ? entryEpoch : nextEpoch;
    const normalized: AccumulatedRunLogEntry = {
      ...raw,
      stream,
      ...(seq !== null ? { seq: String(seq) } : {}),
      ...(effectiveEpoch > 0 ? { executionEpoch: effectiveEpoch } : {})
    };

    if (seq !== null) {
      sawDurableSequenced = true;
      nextBySeq.set(seq, normalized);
      if (seq > nextHighWater) {
        nextHighWater = seq;
      }
    } else if (normalized.chunk) {
      const sig = unsequencedSignature(normalized);
      if (!durableUnseqSigs.has(sig)) {
        durableUnseqSigs.add(sig);
        durableUnsequenced.push(normalized);
      }
    }
  }

  const nextHasDurableSequenced = (epochReset ? false : state.hasDurableSequenced) || sawDurableSequenced;
  let nextUnsequenced: AccumulatedRunLogEntry[];
  if (nextHasDurableSequenced) {
    nextUnsequenced = durableUnsequenced;
  } else {
    nextUnsequenced = [...durableUnsequenced];
    const priorUnseq = epochReset ? [] : state.unsequenced;
    for (const entry of priorUnseq) {
      const sig = unsequencedSignature(entry);
      if (!durableUnseqSigs.has(sig)) {
        durableUnseqSigs.add(sig);
        nextUnsequenced.push(entry);
      }
    }
  }

  const nextGap = epochReset ? null : state.gap;
  const nextSnapshot = buildSnapshot(nextBySeq, nextUnsequenced);

  if (
    !epochReset &&
    nextEpoch === state.executionEpoch &&
    nextHasBoundEpoch === state.hasBoundEpoch &&
    nextHasDurableSequenced === state.hasDurableSequenced &&
    nextHighWater === state.highWaterSeq &&
    nextSnapshot.length === state.snapshot.length &&
    nextSnapshot.every(
      (item, idx) =>
        item.seq === state.snapshot[idx]?.seq &&
        item.chunk === state.snapshot[idx]?.chunk &&
        item.stream === state.snapshot[idx]?.stream &&
        item.createdAt === state.snapshot[idx]?.createdAt &&
        item.executionEpoch === state.snapshot[idx]?.executionEpoch
    )
  ) {
    return state;
  }

  return {
    executionEpoch: nextEpoch,
    hasBoundEpoch: nextHasBoundEpoch,
    hasDurableSequenced: nextHasDurableSequenced,
    bySeq: nextBySeq,
    unsequenced: nextUnsequenced,
    highWaterSeq: nextHighWater,
    gap: nextGap,
    snapshot: nextSnapshot
  };
}

/**
 * Pure one-shot merge of durable log entries with live push chunks using the
 * unified epoch- and sequence-aware accumulator.
 */
export function mergeAccumulatedRunLogs(
  durable: readonly AccumulatedRunLogEntry[] | undefined,
  live: readonly AccumulatedRunLogEntry[]
): AccumulatedRunLogEntry[] {
  let acc = createEmptyRunLogAccumulator();
  if (durable && durable.length > 0) {
    acc = reconcileDurableLogsInAccumulator(acc, durable);
  }
  for (const entry of live) {
    acc = appendLiveChunkToAccumulator(acc, {
      chunk: entry.chunk ?? "",
      seq: entry.seq ?? "",
      timestamp: entry.createdAt ?? "",
      stream: entry.stream,
      executionEpoch: entry.executionEpoch
    }).state;
  }
  return acc.snapshot;
}
