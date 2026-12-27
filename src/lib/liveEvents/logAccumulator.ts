import type { AutomationRunLog } from "../../api/types";
import type { RunLogEvent } from "./scope";

export type NormalizedLogStream = "stdout" | "stderr";

export interface RunLogSourceIdentity {
  sourceRunId: string;
  sourceKind: string;
  sourceAttempt: number;
}

export interface AccumulatedRunLogEntry extends AutomationRunLog {
  sourceRunId?: string;
  sourceKind?: string;
  sourceAttempt?: number;
}

export interface RunLogAccumulatorState {
  source: RunLogSourceIdentity;
  hasBoundSource: boolean;
  hasDurableSequenced: boolean;
  bySeq: Map<number, AccumulatedRunLogEntry>;
  unsequenced: AccumulatedRunLogEntry[];
  highWaterSeq: number;
  snapshot: AccumulatedRunLogEntry[];
}

export interface AccumulateLiveChunkResult {
  state: RunLogAccumulatorState;
  changed: boolean;
  sourceReset: boolean;
  ignoredStale: boolean;
}

const EMPTY_SOURCE: RunLogSourceIdentity = {
  sourceRunId: "",
  sourceKind: "",
  sourceAttempt: 0
};

export const EMPTY_RUN_LOG_SNAPSHOT: AccumulatedRunLogEntry[] = [];

export function parsePositiveSeq(raw: string | undefined): number | null {
  if (!raw) {
    return null;
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : null;
}

export function normalizeLogStream(raw: string | undefined): NormalizedLogStream {
  return (raw ?? "").trim().toLowerCase() === "stderr" ? "stderr" : "stdout";
}

function normalizeSourceIdentity(input?: {
  sourceRunId?: string;
  sourceKind?: string;
  sourceAttempt?: number;
}): RunLogSourceIdentity {
  const sourceRunId = (input?.sourceRunId ?? "").trim();
  const sourceKind = (input?.sourceKind ?? "").trim().toLowerCase();
  const rawAttempt = input?.sourceAttempt;
  const sourceAttempt =
    typeof rawAttempt === "number" && Number.isFinite(rawAttempt) && rawAttempt > 0
      ? Math.trunc(rawAttempt)
      : 0;
  return { sourceRunId, sourceKind, sourceAttempt };
}

function hasSourceMetadata(source: RunLogSourceIdentity): boolean {
  return Boolean(source.sourceRunId || source.sourceKind || source.sourceAttempt > 0);
}

export type SourceTransition = "same" | "bind" | "reset" | "stale";

/**
 * Compares an incoming log chunk's authoritative source identity against the
 * accumulator's currently bound source.
 *
 * - `"stale"`: lower attempt number than the bound source (ignored).
 * - `"reset"`: higher attempt number, different source run ID, or different
 *   source kind (automation vs check) — starts a fresh sequence space.
 * - `"bind"`: first explicit source metadata observed for this run.
 * - `"same"`: compatible with the current source.
 */
export function classifySourceTransition(
  current: RunLogSourceIdentity,
  hasBoundSource: boolean,
  incoming: RunLogSourceIdentity
): SourceTransition {
  if (!hasSourceMetadata(incoming)) {
    return "same";
  }
  if (!hasBoundSource) {
    return "bind";
  }
  if (incoming.sourceAttempt > 0 && current.sourceAttempt > 0) {
    if (incoming.sourceAttempt < current.sourceAttempt) {
      return "stale";
    }
    if (incoming.sourceAttempt > current.sourceAttempt) {
      return "reset";
    }
  }
  if (incoming.sourceKind && current.sourceKind && incoming.sourceKind !== current.sourceKind) {
    return "reset";
  }
  if (incoming.sourceRunId && current.sourceRunId && incoming.sourceRunId !== current.sourceRunId) {
    return "reset";
  }
  return "same";
}

function mergeSourceIdentity(
  current: RunLogSourceIdentity,
  incoming: RunLogSourceIdentity
): RunLogSourceIdentity {
  return {
    sourceRunId: incoming.sourceRunId || current.sourceRunId,
    sourceKind: incoming.sourceKind || current.sourceKind,
    sourceAttempt: incoming.sourceAttempt > 0 ? incoming.sourceAttempt : current.sourceAttempt
  };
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
    source: EMPTY_SOURCE,
    hasBoundSource: false,
    hasDurableSequenced: false,
    bySeq: new Map(),
    unsequenced: [],
    highWaterSeq: 0,
    snapshot: EMPTY_RUN_LOG_SNAPSHOT
  };
}

/**
 * Ingests a single live push `run.log` event into the sequence- and
 * source-aware accumulator.
 */
export function appendLiveChunkToAccumulator(
  state: RunLogAccumulatorState,
  event: Pick<
    RunLogEvent,
    "chunk" | "offset" | "timestamp" | "stream" | "sourceRunId" | "sourceKind" | "sourceAttempt"
  >
): AccumulateLiveChunkResult {
  const chunk = event.chunk ?? "";
  if (!chunk) {
    return { state, changed: false, sourceReset: false, ignoredStale: false };
  }

  const incomingSource = normalizeSourceIdentity({
    sourceRunId: event.sourceRunId,
    sourceKind: event.sourceKind,
    sourceAttempt: event.sourceAttempt
  });
  const transition = classifySourceTransition(state.source, state.hasBoundSource, incomingSource);
  if (transition === "stale") {
    return { state, changed: false, sourceReset: false, ignoredStale: true };
  }

  const sourceReset = transition === "reset";
  const nextSource = sourceReset
    ? incomingSource
    : mergeSourceIdentity(state.source, incomingSource);
  const nextHasBoundSource =
    sourceReset || transition === "bind" || state.hasBoundSource || hasSourceMetadata(nextSource);
  const nextHasDurableSequenced = sourceReset ? false : state.hasDurableSequenced;
  const nextBySeq = sourceReset ? new Map<number, AccumulatedRunLogEntry>() : new Map(state.bySeq);
  const nextUnsequenced = sourceReset ? [] : state.unsequenced.slice();
  let nextHighWater = sourceReset ? 0 : state.highWaterSeq;

  const seq = parsePositiveSeq(event.offset);
  const stream = normalizeLogStream(event.stream);
  const entry: AccumulatedRunLogEntry = {
    chunk,
    stream,
    ...(seq !== null ? { seq: String(seq) } : {}),
    ...(event.timestamp ? { createdAt: event.timestamp } : {}),
    ...(nextSource.sourceRunId ? { sourceRunId: nextSource.sourceRunId } : {}),
    ...(nextSource.sourceKind ? { sourceKind: nextSource.sourceKind } : {}),
    ...(nextSource.sourceAttempt > 0 ? { sourceAttempt: nextSource.sourceAttempt } : {})
  };

  if (seq !== null) {
    if (!sourceReset && nextBySeq.has(seq)) {
      const existing = nextBySeq.get(seq)!;
      const missingStream = !existing.stream && Boolean(entry.stream);
      const missingSource =
        (!existing.sourceRunId && Boolean(entry.sourceRunId)) ||
        (!existing.sourceKind && Boolean(entry.sourceKind)) ||
        (!(existing.sourceAttempt && existing.sourceAttempt > 0) &&
          Boolean(entry.sourceAttempt && entry.sourceAttempt > 0));
      if (!missingStream && !missingSource) {
        return { state, changed: false, sourceReset: false, ignoredStale: false };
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
      return { state, changed: false, sourceReset: false, ignoredStale: false };
    }
    const sig = unsequencedSignature(entry);
    if (nextUnsequenced.some((existing) => unsequencedSignature(existing) === sig)) {
      return { state, changed: false, sourceReset: false, ignoredStale: false };
    }
    nextUnsequenced.push(entry);
  }

  return {
    state: {
      source: nextSource,
      hasBoundSource: nextHasBoundSource,
      hasDurableSequenced: nextHasDurableSequenced,
      bySeq: nextBySeq,
      unsequenced: nextUnsequenced,
      highWaterSeq: nextHighWater,
      snapshot: buildSnapshot(nextBySeq, nextUnsequenced)
    },
    changed: true,
    sourceReset,
    ignoredStale: false
  };
}

/**
 * Reconciles durable log entries returned by `ListAutomationRunLogs` into the
 * accumulator. Durable sequenced entries are authoritative for their sequence
 * numbers and supersede provisional unsequenced live chunks, while newer live
 * chunks (`seq > durableMaxSeq`) remain preserved.
 */
export function reconcileDurableLogsInAccumulator(
  state: RunLogAccumulatorState,
  durable: readonly AccumulatedRunLogEntry[] | undefined
): RunLogAccumulatorState {
  if (!durable || durable.length === 0) {
    return state;
  }

  let nextBySeq = new Map(state.bySeq);
  let nextHighWater = state.highWaterSeq;
  let sawDurableSequenced = false;
  const durableUnsequenced: AccumulatedRunLogEntry[] = [];
  const durableUnseqSigs = new Set<string>();

  for (const raw of durable) {
    const seq = parsePositiveSeq(raw.seq);
    const stream = normalizeLogStream(raw.stream);
    const normalized: AccumulatedRunLogEntry = {
      ...raw,
      stream,
      ...(seq !== null ? { seq: String(seq) } : {}),
      ...(raw.sourceRunId || state.source.sourceRunId
        ? { sourceRunId: raw.sourceRunId || state.source.sourceRunId }
        : {}),
      ...(raw.sourceKind || state.source.sourceKind
        ? { sourceKind: raw.sourceKind || state.source.sourceKind }
        : {}),
      ...(raw.sourceAttempt || state.source.sourceAttempt > 0
        ? { sourceAttempt: raw.sourceAttempt || state.source.sourceAttempt }
        : {})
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

  const nextHasDurableSequenced = state.hasDurableSequenced || sawDurableSequenced;
  let nextUnsequenced: AccumulatedRunLogEntry[];
  if (nextHasDurableSequenced) {
    // Provisional live unsequenced chunks are superseded once durable sequenced rows arrive;
    // keep any unsequenced rows that came from durable storage itself.
    nextUnsequenced = durableUnsequenced;
  } else {
    nextUnsequenced = [...durableUnsequenced];
    for (const entry of state.unsequenced) {
      const sig = unsequencedSignature(entry);
      if (!durableUnseqSigs.has(sig)) {
        durableUnseqSigs.add(sig);
        nextUnsequenced.push(entry);
      }
    }
  }

  const nextSnapshot = buildSnapshot(nextBySeq, nextUnsequenced);

  // Preserve referential identity if the resulting snapshot is unchanged.
  if (
    nextHasDurableSequenced === state.hasDurableSequenced &&
    nextHighWater === state.highWaterSeq &&
    nextSnapshot.length === state.snapshot.length &&
    nextSnapshot.every(
      (item, idx) =>
        item.seq === state.snapshot[idx]?.seq &&
        item.chunk === state.snapshot[idx]?.chunk &&
        item.stream === state.snapshot[idx]?.stream &&
        item.createdAt === state.snapshot[idx]?.createdAt &&
        item.sourceRunId === state.snapshot[idx]?.sourceRunId &&
        item.sourceKind === state.snapshot[idx]?.sourceKind &&
        item.sourceAttempt === state.snapshot[idx]?.sourceAttempt
    )
  ) {
    return state;
  }

  return {
    source: state.source,
    hasBoundSource: state.hasBoundSource,
    hasDurableSequenced: nextHasDurableSequenced,
    bySeq: nextBySeq,
    unsequenced: nextUnsequenced,
    highWaterSeq: nextHighWater,
    snapshot: nextSnapshot
  };
}

/**
 * Pure one-shot merge of durable log entries with live push chunks using the
 * unified sequence- and source-aware accumulator.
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
      offset: entry.seq ?? "",
      timestamp: entry.createdAt ?? "",
      stream: entry.stream,
      sourceRunId: entry.sourceRunId,
      sourceKind: entry.sourceKind,
      sourceAttempt: entry.sourceAttempt
    }).state;
  }
  return acc.snapshot;
}
