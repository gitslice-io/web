import type { QueryClient, QueryKey } from "@tanstack/react-query";

import type {
  AgentDaemon,
  AutomationRun,
  AutomationRunLog,
  CheckRun,
  GetDaemonStatsResponse,
  ListNotificationsResponse,
  Notification,
  SliceRef,
  WatchEvent,
  WatchEventsRequest
} from "../api/types";
import type { ApiClient } from "../api/useApi";
import {
  accountChangesetsListKeyPrefix,
  allChangesetsListKeyPrefix,
  changesetKey,
  changesetKeyPrefix,
  changesetReviewsKey,
  changesetReviewsKeyPrefix,
  changesetsListKeyPrefix,
  reviewThreadsKey,
  reviewThreadsKeyPrefix
} from "../queries/changesets";
import {
  automationRunArtifactsKey,
  automationRunLogsKey,
  automationRunsAllKeyPrefix,
  automationRunsKey,
  checkRunKey,
  checkRunKeyPrefix,
  checkRunsAllKeyPrefix,
  checkRunsKeyPrefix
} from "../queries/checks";
import {
  automationRunKey,
  automationRunStepsKey,
  automationRunsOfKeyPrefix
} from "../queries/automations";
import { workInboxKeyPrefix } from "../queries/inbox";
import {
  issueCommentsKey,
  issueCommentsSliceKeyPrefix,
  issueDetailSliceKeyPrefix,
  issueKey,
  issuesAccountKeyPrefix,
  issuesSliceKeyPrefix
} from "../queries/issues";
import { notificationsKeyPrefix } from "../queries/notifications";
import { releasesSliceKeyPrefix } from "../queries/releases";
import { runnersKey } from "../queries/runners";
import { sliceGitMirrorKey } from "../queries/slices";
import { isFinalAutomationStatus } from "./checkStatus";
import { shortChangesetId } from "./objectId";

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
export const MAX_WATCH_LOG_RUN_IDS = 8;

export interface WatchScope {
  changesetIds?: readonly (string | undefined | null)[];
  automationRunIds?: readonly (string | undefined | null)[];
  sliceRefs?: readonly (SliceRef | undefined | null)[];
  accountRunners?: readonly (string | undefined | null)[];
  logRunIds?: readonly (string | undefined | null)[];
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
  logRunIds: string[];
  includeInbox: boolean;
}

export interface RunLogEvent {
  runId: string;
  chunk: string;
  offset: string;
  timestamp: string;
}

export type RunLogListener = (event: RunLogEvent) => void;

export type LiveEventsClient = Partial<Pick<ApiClient, "watchEvents">>;

export interface LiveEventsManagerOptions {
  queryClient: QueryClient;
  api?: LiveEventsClient;
  scopeDebounceMs?: number;
  invalidationDebounceMs?: number;
  hiddenPauseMs?: number;
  reconnectBaseMs?: number;
  reconnectMaxMs?: number;
  jitterRatio?: number;
  random?: () => number;
  /** Override document visibility source for tests. */
  getVisibilityState?: () => DocumentVisibilityState;
  /** Override EventTarget for visibilitychange events (defaults to `document`). */
  visibilityTarget?: EventTarget;
  /** Override EventTarget for online events (defaults to `window`). */
  onlineTarget?: EventTarget;
  /** Disable attaching global document/window listeners (default: auto in browser). */
  attachBrowserListeners?: boolean;
}

const EMPTY_SCOPE: NormalizedWatchScope = {
  changesetIds: [],
  automationRunIds: [],
  sliceRefs: [],
  accountRunners: [],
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
  return {
    changesetIds: normalizeStringList(scope.changesetIds),
    automationRunIds: normalizeStringList(scope.automationRunIds),
    sliceRefs: normalizeSliceRefs(scope.sliceRefs),
    accountRunners: normalizeStringList(scope.accountRunners),
    logRunIds: normalizeStringList(scope.logRunIds),
    includeInbox: Boolean(scope.includeInbox)
  };
}

export function mergeWatchScopes(scopes: Iterable<NormalizedWatchScope>): NormalizedWatchScope {
  const changesetIds: string[] = [];
  const automationRunIds: string[] = [];
  const sliceRefs: NormalizedSliceRef[] = [];
  const accountRunners: string[] = [];
  const logRunIds: string[] = [];
  let includeInbox = false;

  for (const scope of scopes) {
    changesetIds.push(...scope.changesetIds);
    automationRunIds.push(...scope.automationRunIds);
    sliceRefs.push(...scope.sliceRefs);
    accountRunners.push(...scope.accountRunners);
    logRunIds.push(...scope.logRunIds);
    if (scope.includeInbox) {
      includeInbox = true;
    }
  }

  const mergedChangesetIds = normalizeStringList(changesetIds).slice(0, MAX_WATCH_EXPLICIT_TARGETS);
  const remainingTargetSlots = Math.max(0, MAX_WATCH_EXPLICIT_TARGETS - mergedChangesetIds.length);
  const mergedAutomationRunIds = normalizeStringList(automationRunIds).slice(0, remainingTargetSlots);

  return {
    changesetIds: mergedChangesetIds,
    automationRunIds: mergedAutomationRunIds,
    sliceRefs: normalizeSliceRefs(sliceRefs).slice(0, MAX_WATCH_SLICE_REFS),
    accountRunners: normalizeStringList(accountRunners).slice(0, MAX_WATCH_ACCOUNT_RUNNERS),
    logRunIds: normalizeStringList(logRunIds).slice(0, MAX_WATCH_LOG_RUN_IDS),
    includeInbox
  };
}

export function isWatchScopeEmpty(scope: NormalizedWatchScope): boolean {
  return (
    !scope.includeInbox &&
    scope.changesetIds.length === 0 &&
    scope.automationRunIds.length === 0 &&
    scope.sliceRefs.length === 0 &&
    scope.accountRunners.length === 0 &&
    scope.logRunIds.length === 0
  );
}

export function serializeWatchScope(scope: NormalizedWatchScope): string {
  return JSON.stringify({
    c: scope.changesetIds,
    a: scope.automationRunIds,
    s: scope.sliceRefs.map((ref) => `${ref.account}/${ref.slice}`),
    r: scope.accountRunners,
    l: scope.logRunIds,
    i: scope.includeInbox ? 1 : 0
  });
}

function matchesChangesetId(a: string | undefined, b: string | undefined): boolean {
  const left = (a ?? "").trim();
  const right = (b ?? "").trim();
  if (!left || !right) {
    return false;
  }
  if (left === right) {
    return true;
  }
  const shortLeft = shortChangesetId(left);
  const shortRight = shortChangesetId(right);
  return Boolean(shortLeft && shortRight && shortLeft === shortRight);
}

/**
 * Patches all cached notifications queries in place when a notification is created or updated.
 * Deduplicates by id so snapshot/reconnect replay never double-counts.
 */
export function patchNotificationCache(
  queryClient: QueryClient,
  notification: Notification,
  options?: { updateOnly?: boolean }
): boolean {
  const queries = queryClient.getQueryCache().findAll({ queryKey: notificationsKeyPrefix });
  const updateOnly = Boolean(options?.updateOnly);
  let patched = false;
  for (const query of queries) {
    const prev = queryClient.getQueryData<ListNotificationsResponse>(query.queryKey);
    if (!prev) {
      continue;
    }
    const opts =
      query.queryKey.length > 1 && typeof query.queryKey[1] === "object" && query.queryKey[1] !== null
        ? (query.queryKey[1] as { unreadOnly?: boolean; limit?: number })
        : {};
    const unreadOnly = Boolean(opts.unreadOnly);
    const limit = typeof opts.limit === "number" && opts.limit > 0 ? opts.limit : 0;

    const existingList = prev.notifications ?? [];
    const existingIndex = notification.id
      ? existingList.findIndex((item) => item.id === notification.id)
      : -1;

    if (existingIndex >= 0) {
      const existing = existingList[existingIndex];
      const nextList =
        unreadOnly && notification.read
          ? existingList.filter((_, idx) => idx !== existingIndex)
          : existingList.map((item, idx) => (idx === existingIndex ? notification : item));
      const readDelta =
        Boolean(existing.read) === Boolean(notification.read)
          ? 0
          : notification.read
            ? -1
            : 1;
      const nextUnread = Math.max(0, (prev.unreadCount ?? 0) + readDelta);
      const baseActionable =
        prev.actionableCount ??
        (prev.unreadCount ?? 0) +
          (prev.pendingClaims?.length ?? 0) +
          (prev.pendingInvitations?.length ?? 0);
      const nextActionable = Math.max(0, baseActionable + readDelta);
      queryClient.setQueryData<ListNotificationsResponse>(query.queryKey, {
        ...prev,
        notifications: nextList,
        unreadCount: nextUnread,
        actionableCount: nextActionable
      });
      patched = true;
      continue;
    }

    if (updateOnly) {
      continue;
    }

    const shouldPrepend = !unreadOnly || !notification.read;
    const combined = shouldPrepend ? [notification, ...existingList] : existingList;
    const nextList = limit > 0 ? combined.slice(0, limit) : combined;
    const delta = notification.read ? 0 : 1;
    const nextUnread = (prev.unreadCount ?? 0) + delta;
    const baseActionable =
      prev.actionableCount ??
      (prev.unreadCount ?? 0) +
        (prev.pendingClaims?.length ?? 0) +
        (prev.pendingInvitations?.length ?? 0);
    queryClient.setQueryData<ListNotificationsResponse>(query.queryKey, {
      ...prev,
      notifications: nextList,
      unreadCount: nextUnread,
      actionableCount: baseActionable + delta
    });
    patched = true;
  }
  return patched;
}

/**
 * Patches matching checkRuns query caches in place without an extra HTTP round-trip.
 */
export function patchCheckRunCache(
  queryClient: QueryClient,
  checkRun: CheckRun,
  fallbackChangesetId?: string
): boolean {
  const csId = (checkRun.changesetId || fallbackChangesetId || "").trim();
  const runId = (checkRun.id ?? "").trim();
  if (!csId && !runId) {
    return false;
  }
  let patched = false;
  if (runId) {
    const detailKey = checkRunKey(runId);
    if (queryClient.getQueryData<CheckRun>(detailKey)) {
      queryClient.setQueryData<CheckRun>(detailKey, checkRun);
      patched = true;
    }
  }
  const queries = queryClient.getQueryCache().findAll({ queryKey: checkRunsAllKeyPrefix });
  for (const query of queries) {
    const key = query.queryKey;
    const cachedCsId = typeof key[1] === "string" ? key[1] : "";
    const cachedPsId = typeof key[2] === "string" ? key[2] : "";
    if (csId && !matchesChangesetId(cachedCsId, csId)) {
      continue;
    }
    const prev = queryClient.getQueryData<CheckRun[]>(key);
    if (!Array.isArray(prev)) {
      continue;
    }
    const existingIndex = runId ? prev.findIndex((item) => item.id === runId) : -1;
    if (existingIndex >= 0) {
      const next = prev.slice();
      next[existingIndex] = checkRun;
      queryClient.setQueryData<CheckRun[]>(key, next);
      patched = true;
      continue;
    }
    if (checkRun.patchsetId && cachedPsId && checkRun.patchsetId === cachedPsId) {
      queryClient.setQueryData<CheckRun[]>(key, [...prev, checkRun]);
      patched = true;
    }
  }
  return patched;
}

/**
 * Patches matching automationRuns, automationRunSteps, and automationRunsOf caches in place.
 */
export function patchAutomationRunCache(
  queryClient: QueryClient,
  run: AutomationRun,
  fallbackChangesetId?: string
): boolean {
  const csId = (run.changesetId || fallbackChangesetId || "").trim();
  const runId = (run.id ?? "").trim();
  const parentRunId = (run.parentRunId ?? "").trim();
  let patched = false;

  // 0. Single automation run detail cache: ["automationRun", runId]
  if (runId) {
    const detailKey = automationRunKey(runId);
    const prevDetail = queryClient.getQueryData<AutomationRun>(detailKey);
    if (prevDetail) {
      const mergedRun: AutomationRun =
        (run.status ?? "").toLowerCase() === "queued" && !run.queueReason && prevDetail.queueReason
          ? { ...run, queueReason: prevDetail.queueReason }
          : run;
      queryClient.setQueryData<AutomationRun>(detailKey, mergedRun);
      patched = true;
    }
  }

  // 1. Changeset-level automation runs cache: ["automationRuns", changesetId]
  if (csId) {
    const csQueries = queryClient.getQueryCache().findAll({ queryKey: automationRunsAllKeyPrefix });
    for (const query of csQueries) {
      const cachedCsId = typeof query.queryKey[1] === "string" ? query.queryKey[1] : "";
      if (!matchesChangesetId(cachedCsId, csId)) {
        continue;
      }
      const prev = queryClient.getQueryData<AutomationRun[]>(query.queryKey);
      if (!Array.isArray(prev)) {
        continue;
      }
      const existingIndex = runId ? prev.findIndex((item) => item.id === runId) : -1;
      if (existingIndex >= 0) {
        const next = prev.slice();
        next[existingIndex] = run;
        queryClient.setQueryData<AutomationRun[]>(query.queryKey, next);
        patched = true;
      } else if (!parentRunId) {
        queryClient.setQueryData<AutomationRun[]>(query.queryKey, [run, ...prev]);
        patched = true;
      }
    }
  }

  // 2. Pipeline child steps cache: ["automationRunSteps", parentRunId]
  if (parentRunId) {
    const stepsKey = automationRunStepsKey(parentRunId);
    const prevSteps = queryClient.getQueryData<AutomationRun[]>(stepsKey);
    if (Array.isArray(prevSteps)) {
      const existingIndex = runId ? prevSteps.findIndex((item) => item.id === runId) : -1;
      let nextSteps: AutomationRun[];
      if (existingIndex >= 0) {
        nextSteps = prevSteps.slice();
        nextSteps[existingIndex] = run;
      } else {
        nextSteps = [...prevSteps, run].sort((a, b) => (a.stepIndex ?? 0) - (b.stepIndex ?? 0));
      }
      queryClient.setQueryData<AutomationRun[]>(stepsKey, nextSteps);
      patched = true;
    }
  }

  // 3. Automation card history cache: ["automationRunsOf", account, automationId]
  const runsOfQueries = queryClient.getQueryCache().findAll({ queryKey: automationRunsOfKeyPrefix });
  for (const query of runsOfQueries) {
    const cachedAccount = typeof query.queryKey[1] === "string" ? query.queryKey[1] : "";
    const cachedAutomationId = typeof query.queryKey[2] === "string" ? query.queryKey[2] : "";
    if (run.account && cachedAccount && run.account !== cachedAccount) {
      continue;
    }
    if (cachedAutomationId && run.automationId && run.automationId !== cachedAutomationId) {
      continue;
    }
    const prev = queryClient.getQueryData<AutomationRun[]>(query.queryKey);
    if (!Array.isArray(prev)) {
      continue;
    }
    const existingIndex = runId ? prev.findIndex((item) => item.id === runId) : -1;
    if (existingIndex >= 0) {
      const next = prev.slice();
      next[existingIndex] = run;
      queryClient.setQueryData<AutomationRun[]>(query.queryKey, next);
      patched = true;
    } else if (!parentRunId && run.automationId && (!cachedAutomationId || cachedAutomationId === run.automationId)) {
      const maxLen = Math.max(prev.length, 5);
      queryClient.setQueryData<AutomationRun[]>(query.queryKey, [run, ...prev].slice(0, maxLen));
      patched = true;
    }
  }

  return patched;
}

/**
 * Patches all cached runner lists and runner stats detail queries in place.
 */
export function patchRunnerCache(
  queryClient: QueryClient,
  runner: AgentDaemon,
  fallbackAccount?: string
): boolean {
  const runnerId = (runner.id ?? "").trim();
  if (!runnerId) {
    return false;
  }
  const account = (runner.account || fallbackAccount || "").trim();
  const queries = queryClient.getQueryCache().findAll({ queryKey: runnersKey });
  let patched = false;

  for (const query of queries) {
    const key = query.queryKey;

    // Runner stats detail cache: ["runners", "stats", daemonId, window]
    if (key[1] === "stats") {
      if (key[2] !== runnerId) {
        continue;
      }
      const prev = queryClient.getQueryData<GetDaemonStatsResponse>(key);
      if (!prev) {
        continue;
      }
      queryClient.setQueryData<GetDaemonStatsResponse>(key, {
        ...prev,
        daemon: runner
      });
      patched = true;
      continue;
    }

    const prev = queryClient.getQueryData<AgentDaemon[]>(key);
    if (!Array.isArray(prev)) {
      continue;
    }
    const existingIndex = prev.findIndex((item) => item.id === runnerId);
    if (existingIndex >= 0) {
      const next = prev.slice();
      next[existingIndex] = runner;
      queryClient.setQueryData<AgentDaemon[]>(key, next);
      patched = true;
      continue;
    }

    // Add newly connected runner to global list or matching account list.
    if (key.length === 1) {
      queryClient.setQueryData<AgentDaemon[]>(key, [...prev, runner]);
      patched = true;
    } else if (key[1] === "forAccount") {
      const targetAccount = typeof key[2] === "string" ? key[2] : "";
      const exposedToTarget = (runner.exposedTo ?? []).some((ref) => ref.account === targetAccount);
      if (targetAccount && (account === targetAccount || exposedToTarget)) {
        queryClient.setQueryData<AgentDaemon[]>(key, [...prev, runner]);
        patched = true;
      }
    }
  }

  return patched;
}

function numericSeq(raw: string | undefined): number {
  if (!raw) {
    return Number.NaN;
  }
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

/**
 * Appends a live log chunk into the cached AutomationRunLog[] entry, deduplicating by seq/offset.
 */
export function patchRunLogCache(
  queryClient: QueryClient,
  runId: string,
  chunk: string,
  offset?: string,
  timestamp?: string
): boolean {
  const trimmedRunId = runId.trim();
  if (!trimmedRunId || !chunk) {
    return false;
  }
  const key = automationRunLogsKey(trimmedRunId);
  const prev = queryClient.getQueryData<AutomationRunLog[]>(key);
  if (!Array.isArray(prev)) {
    return false;
  }
  const seq = (offset ?? "").trim();
  if (seq && seq !== "0" && prev.some((entry) => entry.seq === seq)) {
    return false;
  }

  const nextEntry: AutomationRunLog = {
    chunk,
    ...(seq ? { seq } : {}),
    ...(timestamp ? { createdAt: timestamp } : {})
  };
  const next = [...prev, nextEntry];

  const seqNum = numericSeq(seq);
  const lastSeqNum = prev.length > 0 ? numericSeq(prev[prev.length - 1]?.seq) : Number.NaN;
  if (Number.isFinite(seqNum) && Number.isFinite(lastSeqNum) && seqNum < lastSeqNum) {
    next.sort((a, b) => {
      const aNum = numericSeq(a.seq);
      const bNum = numericSeq(b.seq);
      if (Number.isFinite(aNum) && Number.isFinite(bNum)) {
        return aNum - bNum;
      }
      return 0;
    });
  }

  queryClient.setQueryData<AutomationRunLog[]>(key, next);
  return true;
}

export class LiveEventsManager {
  private readonly queryClient: QueryClient;
  private api: LiveEventsClient | undefined;
  private readonly scopeDebounceMs: number;
  private readonly invalidationDebounceMs: number;
  private readonly hiddenPauseMs: number;
  private readonly reconnectBaseMs: number;
  private readonly reconnectMaxMs: number;
  private readonly jitterRatio: number;
  private readonly random: () => number;
  private readonly getVisibilityState: () => DocumentVisibilityState;
  private readonly visibilityTarget: EventTarget | undefined;
  private readonly onlineTarget: EventTarget | undefined;

  private readonly scopes = new Map<symbol, NormalizedWatchScope>();
  private readonly statusListeners = new Set<() => void>();
  private readonly runLogListeners = new Map<string, Set<RunLogListener>>();
  private readonly pendingInvalidations = new Map<string, QueryKey>();

  private enabled = false;
  private authSessionKey = "";
  private connected = false;
  private pausedForHidden = false;
  private destroyed = false;
  private lastCursor = "";
  private reconnectAttempt = 0;

  private activeScopeSignature = "";
  private activeController: AbortController | null = null;
  private scopeTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private hiddenTimer: ReturnType<typeof setTimeout> | null = null;
  private invalidationTimer: ReturnType<typeof setTimeout> | null = null;

  private readonly handleVisibilityChange: () => void;
  private readonly handleOnline: () => void;
  private browserListenersAttached = false;
  private readonly shouldAttachBrowserListeners: boolean;

  constructor(options: LiveEventsManagerOptions) {
    this.queryClient = options.queryClient;
    this.api = options.api;
    this.scopeDebounceMs = options.scopeDebounceMs ?? DEFAULT_SCOPE_DEBOUNCE_MS;
    this.invalidationDebounceMs =
      options.invalidationDebounceMs ?? DEFAULT_INVALIDATION_DEBOUNCE_MS;
    this.hiddenPauseMs = options.hiddenPauseMs ?? DEFAULT_HIDDEN_PAUSE_MS;
    this.reconnectBaseMs = options.reconnectBaseMs ?? DEFAULT_RECONNECT_BASE_MS;
    this.reconnectMaxMs = options.reconnectMaxMs ?? DEFAULT_RECONNECT_MAX_MS;
    this.jitterRatio = options.jitterRatio ?? DEFAULT_RECONNECT_JITTER_RATIO;
    this.random = options.random ?? Math.random;
    this.getVisibilityState =
      options.getVisibilityState ??
      (() => (typeof document !== "undefined" ? document.visibilityState : "visible"));
    this.visibilityTarget =
      options.visibilityTarget ?? (typeof document !== "undefined" ? document : undefined);
    this.onlineTarget =
      options.onlineTarget ?? (typeof window !== "undefined" ? window : undefined);

    this.handleVisibilityChange = () => {
      if (this.destroyed) {
        return;
      }
      if (this.getVisibilityState() === "hidden") {
        this.scheduleHiddenPause();
      } else {
        this.resumeFromVisible();
      }
    };

    this.handleOnline = () => {
      if (this.destroyed || !this.enabled || this.pausedForHidden) {
        return;
      }
      if (this.getVisibilityState() === "hidden") {
        return;
      }
      if (!this.activeController && !isWatchScopeEmpty(this.getMergedScope())) {
        this.clearReconnectTimer();
        this.reconnectAttempt = 0;
        this.connectNow();
      }
    };

    this.shouldAttachBrowserListeners =
      options.attachBrowserListeners ??
      Boolean(this.visibilityTarget || this.onlineTarget);
    this.attachListeners();
  }

  public attachListeners(): void {
    if (this.destroyed || this.browserListenersAttached || !this.shouldAttachBrowserListeners) {
      return;
    }
    if (this.visibilityTarget) {
      this.visibilityTarget.addEventListener("visibilitychange", this.handleVisibilityChange);
    }
    if (this.onlineTarget) {
      this.onlineTarget.addEventListener("online", this.handleOnline);
    }
    if (this.visibilityTarget || this.onlineTarget) {
      this.browserListenersAttached = true;
    }
  }

  public detachListeners(): void {
    if (this.browserListenersAttached) {
      if (this.visibilityTarget) {
        this.visibilityTarget.removeEventListener("visibilitychange", this.handleVisibilityChange);
      }
      if (this.onlineTarget) {
        this.onlineTarget.removeEventListener("online", this.handleOnline);
      }
      this.browserListenersAttached = false;
    }
  }

  /**
   * Stops active stream & timers and detaches browser listeners without
   * permanently invalidating the manager (supports React StrictMode remount).
   */
  public suspend(): void {
    this.stopAll(true);
    this.detachListeners();
  }

  /** Resumes after `suspend()` (e.g. React StrictMode remount). */
  public resume(): void {
    if (this.destroyed) {
      return;
    }
    this.attachListeners();
    if (this.enabled) {
      if (this.getVisibilityState() === "hidden") {
        this.scheduleHiddenPause();
      } else {
        this.pausedForHidden = false;
        this.reconcileScope(true);
      }
    }
  }

  public isConnected(): boolean {
    return this.connected;
  }

  public getLastCursor(): string {
    return this.lastCursor;
  }

  public getMergedScope(): NormalizedWatchScope {
    return mergeWatchScopes(this.scopes.values());
  }

  public subscribeStatus(listener: () => void): () => void {
    this.statusListeners.add(listener);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  public subscribeRunLogs(runId: string, listener: RunLogListener): () => void {
    const trimmed = runId.trim();
    if (!trimmed) {
      return () => undefined;
    }
    let set = this.runLogListeners.get(trimmed);
    if (!set) {
      set = new Set();
      this.runLogListeners.set(trimmed, set);
    }
    set.add(listener);
    return () => {
      const current = this.runLogListeners.get(trimmed);
      if (!current) {
        return;
      }
      current.delete(listener);
      if (current.size === 0) {
        this.runLogListeners.delete(trimmed);
      }
    };
  }

  public setScope(id: symbol, scope: WatchScope | null): void {
    if (this.destroyed) {
      return;
    }
    const normalized = normalizeWatchScope(scope);
    if (isWatchScopeEmpty(normalized)) {
      if (!this.scopes.has(id)) {
        return;
      }
      this.scopes.delete(id);
    } else {
      this.scopes.set(id, normalized);
    }
    this.reconcileScope();
  }

  public removeScope(id: symbol): void {
    if (this.destroyed || !this.scopes.has(id)) {
      return;
    }
    this.scopes.delete(id);
    this.reconcileScope();
  }

  public setApi(api: LiveEventsClient | undefined): void {
    if (this.destroyed || this.api === api) {
      return;
    }
    this.api = api;
    if (!this.enabled) {
      return;
    }
    // Restart stream against the new client instance (fresh auth/baseUrl).
    this.abortActiveStream();
    this.clearReconnectTimer();
    this.reconnectAttempt = 0;
    this.reconcileScope(true);
  }

  public setEnabled(enabled: boolean, authSessionKey = ""): void {
    if (this.destroyed) {
      return;
    }
    const sessionChanged = this.authSessionKey !== authSessionKey;
    const enabledChanged = this.enabled !== enabled;
    if (!enabledChanged && !sessionChanged) {
      return;
    }
    this.enabled = enabled;
    this.authSessionKey = authSessionKey;
    if (sessionChanged) {
      this.lastCursor = "";
    }
    if (!enabled) {
      this.stopAll(false);
      return;
    }
    if (sessionChanged) {
      this.abortActiveStream();
      this.clearReconnectTimer();
      this.reconnectAttempt = 0;
    }
    if (this.getVisibilityState() === "hidden") {
      this.scheduleHiddenPause();
      return;
    }
    this.pausedForHidden = false;
    this.reconcileScope(true);
  }

  public destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.stopAll(true);
    this.scopes.clear();
    this.statusListeners.clear();
    this.runLogListeners.clear();
    this.detachListeners();
  }

  public applyEvent(event: WatchEvent): void {
    if (this.destroyed) {
      return;
    }
    if (event.cursor) {
      this.lastCursor = event.cursor;
    }

    switch (event.kind) {
      case "heartbeat":
      case "snapshot":
        return;

      case "resync": {
        this.invalidateWatchedScopes();
        return;
      }

      case "notification.created": {
        if (event.notification) {
          patchNotificationCache(this.queryClient, event.notification);
        } else {
          this.scheduleInvalidation(notificationsKeyPrefix);
        }
        return;
      }

      case "notification.updated": {
        if (event.notification) {
          if (!patchNotificationCache(this.queryClient, event.notification, { updateOnly: true })) {
            this.scheduleInvalidation(notificationsKeyPrefix);
          }
        } else {
          this.scheduleInvalidation(notificationsKeyPrefix);
        }
        return;
      }

      case "check.updated": {
        if (event.checkRun) {
          patchCheckRunCache(this.queryClient, event.checkRun, event.changesetId);
        } else if (event.changesetId) {
          this.scheduleMatchingChangesetScopedInvalidation(
            checkRunsAllKeyPrefix,
            event.changesetId,
            checkRunsKeyPrefix(event.changesetId)
          );
        }
        return;
      }

      case "automation.updated": {
        if (event.automationRun) {
          patchAutomationRunCache(this.queryClient, event.automationRun, event.changesetId);
          if (
            event.automationRun.id &&
            isFinalAutomationStatus(event.automationRun.status) &&
            this.queryClient.getQueryState(automationRunArtifactsKey(event.automationRun.id))
          ) {
            this.scheduleInvalidation(automationRunArtifactsKey(event.automationRun.id));
          }
        } else if (event.changesetId) {
          this.scheduleMatchingChangesetScopedInvalidation(
            automationRunsAllKeyPrefix,
            event.changesetId,
            automationRunsKey(event.changesetId)
          );
        }
        return;
      }

      case "runner.updated": {
        if (event.runner) {
          patchRunnerCache(this.queryClient, event.runner, event.account);
        } else {
          this.scheduleInvalidation(runnersKey);
        }
        return;
      }

      case "run.log": {
        const runId = (event.runId || event.entityId || "").trim();
        const chunk = event.logChunk ?? "";
        const offset = event.logOffset ?? "";
        if (!runId) {
          return;
        }
        if (chunk) {
          patchRunLogCache(this.queryClient, runId, chunk, offset, event.timestamp);
          const listeners = this.runLogListeners.get(runId);
          if (listeners && listeners.size > 0) {
            const payload: RunLogEvent = {
              runId,
              chunk,
              offset,
              timestamp: event.timestamp ?? ""
            };
            for (const listener of listeners) {
              listener(payload);
            }
          }
        }
        return;
      }

      case "changeset.updated": {
        const csId = (event.changesetId || event.changeset?.id || event.entityId || "").trim();
        if (csId) {
          this.scheduleChangesetDetailInvalidation(csId);
        }
        const slice = event.slice ?? event.changeset?.authoringSlice;
        if (slice?.account && slice.slice) {
          this.scheduleInvalidation(changesetsListKeyPrefix(slice));
          this.scheduleInvalidation(accountChangesetsListKeyPrefix(slice.account));
        } else if (event.account) {
          this.scheduleInvalidation(accountChangesetsListKeyPrefix(event.account));
        }
        this.scheduleInvalidation(allChangesetsListKeyPrefix);
        this.scheduleInvalidation(workInboxKeyPrefix);
        return;
      }

      case "review.updated": {
        const csId = (event.changesetId || event.entityId || "").trim();
        if (csId) {
          this.scheduleMatchingChangesetScopedInvalidation(
            reviewThreadsKeyPrefix,
            csId,
            reviewThreadsKey(csId)
          );
          this.scheduleMatchingChangesetScopedInvalidation(
            changesetReviewsKeyPrefix,
            csId,
            changesetReviewsKey(csId)
          );
          this.scheduleChangesetDetailInvalidation(csId);
        }
        return;
      }

      case "issue.updated": {
        const account = (event.slice?.account || event.account || "").trim();
        const slice = (event.slice?.slice || "").trim();
        if (account && slice) {
          this.scheduleInvalidation(issuesSliceKeyPrefix(account, slice));
          this.scheduleInvalidation(issuesAccountKeyPrefix(account));
          const issueNum = /^\d+$/.test((event.entityId ?? "").trim())
            ? Number(event.entityId!.trim())
            : Number.NaN;
          if (Number.isSafeInteger(issueNum) && issueNum > 0) {
            this.scheduleInvalidation(issueKey(account, slice, issueNum));
            this.scheduleInvalidation(issueCommentsKey(account, slice, issueNum));
          } else {
            this.scheduleInvalidation(issueDetailSliceKeyPrefix(account, slice));
            this.scheduleInvalidation(issueCommentsSliceKeyPrefix(account, slice));
          }
        } else if (account) {
          this.scheduleInvalidation(issuesAccountKeyPrefix(account));
        }
        return;
      }

      case "release.updated": {
        const account = (event.slice?.account || event.account || "").trim();
        const slice = (event.slice?.slice || "").trim();
        if (account && slice) {
          this.scheduleInvalidation(releasesSliceKeyPrefix(account, slice));
        }
        return;
      }

      case "mirror.updated": {
        const account = (event.slice?.account || event.account || "").trim();
        const slice = (event.slice?.slice || "").trim();
        if (account && slice) {
          this.scheduleInvalidation(sliceGitMirrorKey({ account, slice }));
        }
        return;
      }

      default:
        return;
    }
  }

  private invalidateWatchedScopes(): void {
    const scope = this.getMergedScope();

    if (scope.includeInbox) {
      this.scheduleInvalidation(notificationsKeyPrefix);
    }

    for (const csId of scope.changesetIds) {
      this.scheduleChangesetDetailInvalidation(csId);
      this.scheduleMatchingChangesetScopedInvalidation(
        checkRunsAllKeyPrefix,
        csId,
        checkRunsKeyPrefix(csId)
      );
      this.scheduleInvalidation(checkRunKeyPrefix);
      this.scheduleMatchingChangesetScopedInvalidation(
        automationRunsAllKeyPrefix,
        csId,
        automationRunsKey(csId)
      );
      this.scheduleMatchingChangesetScopedInvalidation(
        reviewThreadsKeyPrefix,
        csId,
        reviewThreadsKey(csId)
      );
      this.scheduleMatchingChangesetScopedInvalidation(
        changesetReviewsKeyPrefix,
        csId,
        changesetReviewsKey(csId)
      );
    }

    for (const ref of scope.sliceRefs) {
      this.scheduleInvalidation(changesetsListKeyPrefix(ref));
      this.scheduleInvalidation(accountChangesetsListKeyPrefix(ref.account));
      this.scheduleInvalidation(allChangesetsListKeyPrefix);
      this.scheduleInvalidation(issuesSliceKeyPrefix(ref.account, ref.slice));
      this.scheduleInvalidation(issuesAccountKeyPrefix(ref.account));
      this.scheduleInvalidation(issueDetailSliceKeyPrefix(ref.account, ref.slice));
      this.scheduleInvalidation(issueCommentsSliceKeyPrefix(ref.account, ref.slice));
      this.scheduleInvalidation(releasesSliceKeyPrefix(ref.account, ref.slice));
      this.scheduleInvalidation(sliceGitMirrorKey(ref));
      this.scheduleInvalidation(automationRunsOfKeyPrefix);
      this.scheduleInvalidation(workInboxKeyPrefix);
    }

    if (scope.accountRunners.length > 0) {
      this.scheduleInvalidation(runnersKey);
    }

    for (const runId of scope.automationRunIds) {
      this.scheduleInvalidation(automationRunKey(runId));
      this.scheduleInvalidation(automationRunStepsKey(runId));
      this.scheduleInvalidation(automationRunsAllKeyPrefix);
      this.scheduleInvalidation(automationRunsOfKeyPrefix);
      if (this.queryClient.getQueryState(automationRunArtifactsKey(runId))) {
        this.scheduleInvalidation(automationRunArtifactsKey(runId));
      }
    }

    for (const runId of scope.logRunIds) {
      this.scheduleInvalidation(automationRunLogsKey(runId));
    }
  }

  private scheduleChangesetDetailInvalidation(csId: string): void {
    this.scheduleInvalidation(changesetKey(csId));
    const cached = this.queryClient.getQueryCache().findAll({ queryKey: changesetKeyPrefix });
    for (const query of cached) {
      const cachedId = typeof query.queryKey[1] === "string" ? query.queryKey[1] : "";
      if (cachedId && cachedId !== csId && matchesChangesetId(cachedId, csId)) {
        this.scheduleInvalidation(query.queryKey);
      }
    }
  }

  private scheduleMatchingChangesetScopedInvalidation(
    allPrefix: QueryKey,
    csId: string,
    directKey: QueryKey
  ): void {
    this.scheduleInvalidation(directKey);
    const cached = this.queryClient.getQueryCache().findAll({ queryKey: allPrefix });
    for (const query of cached) {
      const cachedId = typeof query.queryKey[1] === "string" ? query.queryKey[1] : "";
      if (cachedId && cachedId !== csId && matchesChangesetId(cachedId, csId)) {
        this.scheduleInvalidation(query.queryKey);
      }
    }
  }

  private scheduleInvalidation(queryKey: QueryKey): void {
    const keyStr = JSON.stringify(queryKey);
    this.pendingInvalidations.set(keyStr, queryKey);
    if (this.invalidationTimer !== null) {
      return;
    }
    this.invalidationTimer = setTimeout(() => {
      this.invalidationTimer = null;
      this.flushInvalidations();
    }, this.invalidationDebounceMs);
  }

  private flushInvalidations(): void {
    if (this.destroyed || this.pendingInvalidations.size === 0) {
      return;
    }
    const keys = Array.from(this.pendingInvalidations.values());
    this.pendingInvalidations.clear();
    for (const queryKey of keys) {
      void this.queryClient.invalidateQueries({ queryKey });
    }
  }

  private setConnected(next: boolean): void {
    if (this.connected === next) {
      return;
    }
    this.connected = next;
    for (const listener of this.statusListeners) {
      listener();
    }
  }

  private reconcileScope(force = false): void {
    if (this.destroyed) {
      return;
    }
    const merged = this.getMergedScope();
    const empty = isWatchScopeEmpty(merged);
    if (!this.enabled || typeof this.api?.watchEvents !== "function") {
      this.clearScopeTimer();
      this.clearReconnectTimer();
      this.abortActiveStream();
      this.activeScopeSignature = "";
      this.setConnected(false);
      return;
    }

    if (this.pausedForHidden) {
      return;
    }

    const nextSig = empty ? "" : serializeWatchScope(merged);
    if (empty && !this.activeController && !this.reconnectTimer) {
      this.clearScopeTimer();
      this.activeScopeSignature = "";
      this.setConnected(false);
      return;
    }
    if (!force && nextSig === this.activeScopeSignature && (this.activeController || this.reconnectTimer)) {
      return;
    }

    this.clearScopeTimer();
    this.scopeTimer = setTimeout(() => {
      this.scopeTimer = null;
      if (this.destroyed || !this.enabled || this.pausedForHidden) {
        return;
      }
      const latest = this.getMergedScope();
      if (isWatchScopeEmpty(latest)) {
        this.clearReconnectTimer();
        this.abortActiveStream();
        this.activeScopeSignature = "";
        this.setConnected(false);
        return;
      }
      const latestSig = serializeWatchScope(latest);
      if (!force && latestSig === this.activeScopeSignature && this.activeController) {
        return;
      }
      this.activeScopeSignature = latestSig;
      this.clearReconnectTimer();
      this.reconnectAttempt = 0;
      this.connectNow();
    }, this.scopeDebounceMs);
  }

  private connectNow(): void {
    if (this.destroyed || !this.enabled || this.pausedForHidden) {
      return;
    }
    const watchEvents = this.api?.watchEvents;
    const scope = this.getMergedScope();
    if (typeof watchEvents !== "function" || isWatchScopeEmpty(scope)) {
      this.abortActiveStream();
      this.setConnected(false);
      return;
    }

    this.activeScopeSignature = serializeWatchScope(scope);
    this.abortActiveStream();

    const controller = new AbortController();
    this.activeController = controller;

    const request: WatchEventsRequest = {
      changesetIds: scope.changesetIds,
      automationRunIds: scope.automationRunIds,
      sliceRefs: scope.sliceRefs,
      accountRunners: scope.accountRunners,
      logRunIds: scope.logRunIds,
      includeInbox: scope.includeInbox,
      includeSnapshot: true,
      ...(this.lastCursor ? { sinceCursor: this.lastCursor } : {})
    };

    void this.consumeStream(watchEvents, request, controller);
  }

  private async consumeStream(
    watchEvents: NonNullable<LiveEventsClient["watchEvents"]>,
    request: WatchEventsRequest,
    controller: AbortController
  ): Promise<void> {
    try {
      const stream = watchEvents(request, controller.signal);
      for await (const event of stream) {
        if (controller.signal.aborted || this.activeController !== controller || this.destroyed) {
          return;
        }
        this.reconnectAttempt = 0;
        this.setConnected(true);
        this.applyEvent(event);
      }
      if (controller.signal.aborted || this.activeController !== controller || this.destroyed) {
        return;
      }
      this.activeController = null;
      this.setConnected(false);
      this.scheduleReconnect();
    } catch {
      if (controller.signal.aborted || this.activeController !== controller || this.destroyed) {
        return;
      }
      this.activeController = null;
      this.setConnected(false);
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect(): void {
    if (this.destroyed || !this.enabled || this.pausedForHidden) {
      return;
    }
    if (isWatchScopeEmpty(this.getMergedScope())) {
      return;
    }
    this.clearReconnectTimer();
    const expDelay = Math.min(
      this.reconnectMaxMs,
      this.reconnectBaseMs * Math.pow(2, this.reconnectAttempt)
    );
    this.reconnectAttempt += 1;
    const jitterFactor = 1 + (this.random() * 2 - 1) * this.jitterRatio;
    const delayMs = Math.max(100, Math.round(expDelay * jitterFactor));

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.destroyed && this.enabled && !this.pausedForHidden) {
        this.connectNow();
      }
    }, delayMs);
  }

  private scheduleHiddenPause(): void {
    this.clearHiddenTimer();
    if (this.pausedForHidden || !this.enabled) {
      return;
    }
    this.hiddenTimer = setTimeout(() => {
      this.hiddenTimer = null;
      if (this.destroyed || this.getVisibilityState() !== "hidden") {
        return;
      }
      this.pausedForHidden = true;
      this.clearScopeTimer();
      this.clearReconnectTimer();
      this.abortActiveStream();
      this.activeScopeSignature = "";
      this.setConnected(false);
    }, this.hiddenPauseMs);
  }

  private resumeFromVisible(): void {
    this.clearHiddenTimer();
    if (!this.enabled || this.destroyed) {
      this.pausedForHidden = false;
      return;
    }
    const wasPaused = this.pausedForHidden;
    this.pausedForHidden = false;
    if (isWatchScopeEmpty(this.getMergedScope())) {
      this.activeScopeSignature = "";
      return;
    }
    if (wasPaused && !this.lastCursor) {
      this.invalidateWatchedScopes();
    }
    if (wasPaused || !this.activeController) {
      this.clearScopeTimer();
      this.clearReconnectTimer();
      this.reconnectAttempt = 0;
      this.connectNow();
    }
  }

  private abortActiveStream(): void {
    if (this.activeController) {
      const controller = this.activeController;
      this.activeController = null;
      controller.abort();
    }
  }

  private clearScopeTimer(): void {
    if (this.scopeTimer !== null) {
      clearTimeout(this.scopeTimer);
      this.scopeTimer = null;
    }
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private clearHiddenTimer(): void {
    if (this.hiddenTimer !== null) {
      clearTimeout(this.hiddenTimer);
      this.hiddenTimer = null;
    }
  }

  private clearInvalidationTimer(): void {
    if (this.invalidationTimer !== null) {
      clearTimeout(this.invalidationTimer);
      this.invalidationTimer = null;
    }
  }

  private stopAll(clearPendingInvalidations: boolean): void {
    this.clearScopeTimer();
    this.clearReconnectTimer();
    this.clearHiddenTimer();
    if (clearPendingInvalidations) {
      this.clearInvalidationTimer();
      this.pendingInvalidations.clear();
    }
    this.abortActiveStream();
    this.activeScopeSignature = "";
    this.pausedForHidden = false;
    this.reconnectAttempt = 0;
    this.setConnected(false);
  }
}
