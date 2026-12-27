import type { SliceRef } from "../../api/types";
import type { ApiClient } from "../../api/useApi";

export const LIVE_EVENTS_FALLBACK_POLL_MS = 15_000;
export const DEFAULT_SCOPE_DEBOUNCE_MS = 100;
export const DEFAULT_INVALIDATION_DEBOUNCE_MS = 150;
export const DEFAULT_HIDDEN_PAUSE_MS = 15_000;
export const DEFAULT_RECONNECT_BASE_MS = 1_000;
export const DEFAULT_RECONNECT_MAX_MS = 30_000;
export const DEFAULT_RECONNECT_JITTER_RATIO = 0.25;

// Match backend WatchEvents subscription caps so merged scopes never trigger InvalidArgument.
export const MAX_WATCH_EXPLICIT_TARGETS = 64;
export const MAX_WATCH_SLICE_REFS = 16;
export const MAX_WATCH_ACCOUNT_RUNNERS = 8;
export const MAX_WATCH_ACCOUNT_AUTOMATIONS = 8;
export const MAX_WATCH_LOG_RUN_IDS = 8;

export type LogSubscriptionPriority = "foreground" | "normal";

export type LogSubscriptionState = "live" | "connecting" | "overflow" | "unsubscribed";

export interface LogSourceCursor {
  sourceRunId: string;
  sourceKind: string;
  sourceAttempt: number;
  seq: number;
}

export interface WatchScope {
  changesetIds?: readonly (string | undefined | null)[];
  automationRunIds?: readonly (string | undefined | null)[];
  sliceRefs?: readonly (SliceRef | undefined | null)[];
  accountRunners?: readonly (string | undefined | null)[];
  accountAutomations?: readonly (string | undefined | null)[];
  logRunIds?: readonly (string | undefined | null)[];
  /** Priority for log admission against the 8-stream cap (default: "normal"). */
  logPriority?: LogSubscriptionPriority;
  includeInbox?: boolean;
  enabled?: boolean;
}

export interface NormalizedSliceRef {
  account: string;
  slice: string;
}

export interface NormalizedWatchScope {
  changesetIds: string[];
  automationRunIds: string[];
  sliceRefs: NormalizedSliceRef[];
  accountRunners: string[];
  accountAutomations: string[];
  logRunIds: string[];
  logPriority?: LogSubscriptionPriority;
  includeInbox: boolean;
}

export interface MergedWatchScopeAdmission {
  scope: NormalizedWatchScope;
  admittedLogRunIds: string[];
  droppedLogRunIds: string[];
}

export interface RunLogEvent {
  runId: string;
  chunk: string;
  offset: string;
  timestamp: string;
  stream?: string;
  sourceRunId?: string;
  sourceKind?: string;
  sourceAttempt?: number;
}

export type RunLogListener = (event: RunLogEvent) => void;

export type LiveEventsClient = Partial<Pick<ApiClient, "watchEvents">>;

const EMPTY_SCOPE: NormalizedWatchScope = {
  changesetIds: [],
  automationRunIds: [],
  sliceRefs: [],
  accountRunners: [],
  accountAutomations: [],
  logRunIds: [],
  includeInbox: false
};

function normalizeStringList(values?: readonly (string | undefined | null)[]): string[] {
  if (!values || values.length === 0) {
    return [];
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    const trimmed = (raw ?? "").trim();
    if (!trimmed || seen.has(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    out.push(trimmed);
  }
  out.sort((a, b) => a.localeCompare(b));
  return out;
}

function normalizeSliceRefs(refs?: readonly (SliceRef | undefined | null)[]): NormalizedSliceRef[] {
  if (!refs || refs.length === 0) {
    return [];
  }
  const seen = new Set<string>();
  const out: NormalizedSliceRef[] = [];
  for (const raw of refs) {
    const account = (raw?.account ?? "").trim();
    const slice = (raw?.slice ?? "").trim();
    if (!account || !slice) {
      continue;
    }
    const key = `${account}/${slice}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    out.push({ account, slice });
  }
  out.sort((a, b) => `${a.account}/${a.slice}`.localeCompare(`${b.account}/${b.slice}`));
  return out;
}

export function normalizeWatchScope(scope: WatchScope | null | undefined): NormalizedWatchScope {
  if (!scope || scope.enabled === false) {
    return EMPTY_SCOPE;
  }
  const logRunIds = normalizeStringList(scope.logRunIds);
  const logPriority =
    logRunIds.length > 0 && scope.logPriority === "foreground" ? "foreground" : undefined;
  return {
    changesetIds: normalizeStringList(scope.changesetIds),
    automationRunIds: normalizeStringList(scope.automationRunIds),
    sliceRefs: normalizeSliceRefs(scope.sliceRefs),
    accountRunners: normalizeStringList(scope.accountRunners),
    accountAutomations: normalizeStringList(scope.accountAutomations),
    logRunIds,
    ...(logPriority ? { logPriority } : {}),
    includeInbox: Boolean(scope.includeInbox)
  };
}

/**
 * Merges active scopes with explicit 8-log admission accounting:
 * - Foreground scopes (`logPriority === "foreground"`) are admitted ahead of normal scopes.
 * - Within each priority tier, registration order is preserved so opening a 9th panel
 *   never silently evicts or churns an already-streaming panel.
 * - Both `admittedLogRunIds` and `droppedLogRunIds` are explicitly reported so non-admitted
 *   panels keep bounded fallback polling and surface their status instead of believing they are live.
 */
export function mergeWatchScopesWithAdmission(
  scopes: Iterable<NormalizedWatchScope>
): MergedWatchScopeAdmission {
  const changesetIds: string[] = [];
  const automationRunIds: string[] = [];
  const sliceRefs: NormalizedSliceRef[] = [];
  const accountRunners: string[] = [];
  const accountAutomations: string[] = [];
  const foregroundLogIds: string[] = [];
  const foregroundSeen = new Set<string>();
  const normalLogIds: string[] = [];
  const normalSeen = new Set<string>();
  let includeInbox = false;

  for (const scope of scopes) {
    changesetIds.push(...scope.changesetIds);
    automationRunIds.push(...scope.automationRunIds);
    sliceRefs.push(...scope.sliceRefs);
    accountRunners.push(...scope.accountRunners);
    accountAutomations.push(...scope.accountAutomations);
    if (scope.includeInbox) {
      includeInbox = true;
    }
    if (scope.logRunIds.length > 0) {
      if (scope.logPriority === "foreground") {
        for (const id of scope.logRunIds) {
          if (!foregroundSeen.has(id)) {
            foregroundSeen.add(id);
            foregroundLogIds.push(id);
          }
        }
      } else {
        for (const id of scope.logRunIds) {
          if (!normalSeen.has(id)) {
            normalSeen.add(id);
            normalLogIds.push(id);
          }
        }
      }
    }
  }

  const prioritizedLogIds: string[] = [...foregroundLogIds];
  for (const id of normalLogIds) {
    if (!foregroundSeen.has(id)) {
      prioritizedLogIds.push(id);
    }
  }

  const admittedLogRunIds = prioritizedLogIds
    .slice(0, MAX_WATCH_LOG_RUN_IDS)
    .sort((a, b) => a.localeCompare(b));
  const droppedLogRunIds = prioritizedLogIds
    .slice(MAX_WATCH_LOG_RUN_IDS)
    .sort((a, b) => a.localeCompare(b));

  const mergedChangesetIds = normalizeStringList(changesetIds).slice(0, MAX_WATCH_EXPLICIT_TARGETS);
  const remainingTargetSlots = Math.max(0, MAX_WATCH_EXPLICIT_TARGETS - mergedChangesetIds.length);
  const mergedAutomationRunIds = normalizeStringList(automationRunIds).slice(
    0,
    remainingTargetSlots
  );

  return {
    scope: {
      changesetIds: mergedChangesetIds,
      automationRunIds: mergedAutomationRunIds,
      sliceRefs: normalizeSliceRefs(sliceRefs).slice(0, MAX_WATCH_SLICE_REFS),
      accountRunners: normalizeStringList(accountRunners).slice(0, MAX_WATCH_ACCOUNT_RUNNERS),
      accountAutomations: normalizeStringList(accountAutomations).slice(
        0,
        MAX_WATCH_ACCOUNT_AUTOMATIONS
      ),
      logRunIds: admittedLogRunIds,
      includeInbox
    },
    admittedLogRunIds,
    droppedLogRunIds
  };
}

export function mergeWatchScopes(scopes: Iterable<NormalizedWatchScope>): NormalizedWatchScope {
  return mergeWatchScopesWithAdmission(scopes).scope;
}

export function isWatchScopeEmpty(scope: NormalizedWatchScope): boolean {
  return (
    !scope.includeInbox &&
    scope.changesetIds.length === 0 &&
    scope.automationRunIds.length === 0 &&
    scope.sliceRefs.length === 0 &&
    scope.accountRunners.length === 0 &&
    scope.accountAutomations.length === 0 &&
    scope.logRunIds.length === 0
  );
}

export function serializeWatchScope(scope: NormalizedWatchScope): string {
  return JSON.stringify({
    c: scope.changesetIds,
    a: scope.automationRunIds,
    s: scope.sliceRefs.map((ref) => `${ref.account}/${ref.slice}`),
    r: scope.accountRunners,
    aa: scope.accountAutomations,
    l: scope.logRunIds,
    ...(scope.logPriority === "foreground" ? { lp: "f" } : {}),
    i: scope.includeInbox ? 1 : 0
  });
}
