import type { QueryClient, QueryKey } from "@tanstack/react-query";

import type { WatchEvent, WatchEventsRequest, WorkflowRunLog } from "../../api/types";
import { workflowRunLogsKey } from "../../queries/workflows";
import { dispatchWatchEvent, invalidateWatchedScopes } from "./eventRouter";
import {
  appendLiveChunkToAccumulator,
  createEmptyRunLogAccumulator,
  EMPTY_RUN_LOG_SNAPSHOT,
  reconcileDurableLogsInAccumulator,
  recordLogGapInAccumulator,
  type AccumulatedRunLogEntry,
  type RunLogAccumulatorState,
  type RunLogGapInfo
} from "./logAccumulator";
import {
  DEFAULT_HIDDEN_PAUSE_MS,
  DEFAULT_INVALIDATION_DEBOUNCE_MS,
  DEFAULT_RECONNECT_BASE_MS,
  DEFAULT_RECONNECT_JITTER_RATIO,
  DEFAULT_RECONNECT_MAX_MS,
  DEFAULT_SCOPE_DEBOUNCE_MS,
  isWatchScopeEmpty,
  mergeWatchScopesWithAdmission,
  normalizeWatchScope,
  serializeWatchScope,
  type LiveEventsClient,
  type LogRunCursor,
  type LogSubscriptionState,
  type MergedWatchScopeAdmission,
  type NormalizedWatchScope,
  type RunLogEvent,
  type RunLogGapEvent,
  type RunLogGapListener,
  type RunLogListener,
  type WatchScope
} from "./scope";

const MAX_RETAINED_LOG_ACCUMULATORS = 64;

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

function setsEqual(a: ReadonlySet<string>, b: readonly string[]): boolean {
  if (a.size !== b.length) {
    return false;
  }
  for (const item of b) {
    if (!a.has(item)) {
      return false;
    }
  }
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
  private readonly runLogGapListeners = new Map<string, Set<RunLogGapListener>>();
  private readonly runLogStoreListeners = new Map<string, Set<() => void>>();
  private readonly runLogAccumulators = new Map<string, RunLogAccumulatorState>();
  private readonly pendingInvalidations = new Map<string, QueryKey>();

  private admittedLogRunIds = new Set<string>();
  private droppedLogRunIds = new Set<string>();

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

  public getMergedScopeWithAdmission(): MergedWatchScopeAdmission {
    return mergeWatchScopesWithAdmission(this.scopes.values());
  }

  public getMergedScope(): NormalizedWatchScope {
    return this.getMergedScopeWithAdmission().scope;
  }

  /** Returns true iff `runId` is currently admitted within the 8-log stream cap. */
  public isLogRunAdmitted(runId: string): boolean {
    const trimmed = runId.trim();
    return Boolean(trimmed && this.admittedLogRunIds.has(trimmed));
  }

  /** Returns true iff `runId` is requested for logs but overflowed past the 8-log cap. */
  public isLogRunOverflowed(runId: string): boolean {
    const trimmed = runId.trim();
    return Boolean(trimmed && this.droppedLogRunIds.has(trimmed));
  }

  public getAdmittedLogRunIds(): string[] {
    return Array.from(this.admittedLogRunIds);
  }

  public getDroppedLogRunIds(): string[] {
    return Array.from(this.droppedLogRunIds);
  }

  /** Per-target live log subscription health used by log panels to decide live vs fallback polling. */
  public getLogSubscriptionState(runId: string): LogSubscriptionState {
    const trimmed = runId.trim();
    if (!trimmed) {
      return "unsubscribed";
    }
    if (this.admittedLogRunIds.has(trimmed)) {
      return this.connected ? "live" : "connecting";
    }
    if (this.droppedLogRunIds.has(trimmed)) {
      return "overflow";
    }
    return "unsubscribed";
  }

  /** Returns the tracked `(executionEpoch, seq)` high-water cursor for a run. */
  public getLogCursor(runId: string): LogRunCursor | undefined {
    const trimmed = runId.trim();
    if (!trimmed) {
      return undefined;
    }
    const acc = this.runLogAccumulators.get(trimmed);
    if (!acc || (!acc.hasBoundEpoch && acc.highWaterSeq <= 0)) {
      return undefined;
    }
    return {
      executionEpoch: acc.executionEpoch,
      seq: acc.highWaterSeq
    };
  }

  /** Returns any server-signaled `run.log.gap` info for a run. */
  public getRunLogGap(runId: string): RunLogGapInfo | null {
    const trimmed = runId.trim();
    if (!trimmed) {
      return null;
    }
    return this.runLogAccumulators.get(trimmed)?.gap ?? null;
  }

  /** Builds the `log_after_seq` request map for reconnect resume across admitted log targets. */
  public getLogAfterSeqMap(runIds?: readonly string[]): Record<string, string> {
    const ids = runIds ?? this.getAdmittedLogRunIds();
    const out: Record<string, string> = {};
    for (const rawId of ids) {
      const id = rawId.trim();
      if (!id) {
        continue;
      }
      const acc = this.runLogAccumulators.get(id);
      if (acc && acc.highWaterSeq > 0) {
        out[id] = String(acc.highWaterSeq);
      }
    }
    return out;
  }

  public resetLogCursor(runId: string): void {
    const trimmed = runId.trim();
    if (!trimmed || !this.runLogAccumulators.has(trimmed)) {
      return;
    }
    this.runLogAccumulators.delete(trimmed);
    this.notifyRunLogStoreListeners(trimmed);
  }

  public getAccumulatedRunLogs(runId: string): AccumulatedRunLogEntry[] {
    const trimmed = runId.trim();
    if (!trimmed) {
      return EMPTY_RUN_LOG_SNAPSHOT;
    }
    return this.runLogAccumulators.get(trimmed)?.snapshot ?? EMPTY_RUN_LOG_SNAPSHOT;
  }

  /**
   * Reconciles durable `WorkflowService.ListRunLogs` rows into the per-run
   * accumulator so durable catch-up, live push chunks, and `log_after_seq`
   * high-water marks share one authoritative epoch & sequence model.
   */
  public reconcileDurableLogs(
    runId: string,
    durable: readonly WorkflowRunLog[] | undefined
  ): AccumulatedRunLogEntry[] {
    const trimmed = runId.trim();
    if (!trimmed) {
      return EMPTY_RUN_LOG_SNAPSHOT;
    }
    if (!durable || durable.length === 0) {
      return this.getAccumulatedRunLogs(trimmed);
    }
    const prev = this.runLogAccumulators.get(trimmed) ?? createEmptyRunLogAccumulator();
    const next = reconcileDurableLogsInAccumulator(prev, durable);
    if (next !== prev) {
      this.runLogAccumulators.set(trimmed, next);
      this.pruneIdleAccumulators();
      this.notifyRunLogStoreListeners(trimmed);
    }
    return next.snapshot;
  }

  public subscribeRunLogStore(runId: string, listener: () => void): () => void {
    const trimmed = runId.trim();
    if (!trimmed) {
      return () => undefined;
    }
    let set = this.runLogStoreListeners.get(trimmed);
    if (!set) {
      set = new Set();
      this.runLogStoreListeners.set(trimmed, set);
    }
    set.add(listener);
    return () => {
      const current = this.runLogStoreListeners.get(trimmed);
      if (!current) {
        return;
      }
      current.delete(listener);
      if (current.size === 0) {
        this.runLogStoreListeners.delete(trimmed);
        this.pruneIdleAccumulators();
      }
    };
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

  public subscribeRunLogGaps(runId: string, listener: RunLogGapListener): () => void {
    const trimmed = runId.trim();
    if (!trimmed) {
      return () => undefined;
    }
    let set = this.runLogGapListeners.get(trimmed);
    if (!set) {
      set = new Set();
      this.runLogGapListeners.set(trimmed, set);
    }
    set.add(listener);
    return () => {
      const current = this.runLogGapListeners.get(trimmed);
      if (!current) {
        return;
      }
      current.delete(listener);
      if (current.size === 0) {
        this.runLogGapListeners.delete(trimmed);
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
    this.refreshAdmissionState();
    this.reconcileScope();
  }

  public removeScope(id: symbol): void {
    if (this.destroyed || !this.scopes.has(id)) {
      return;
    }
    this.scopes.delete(id);
    this.refreshAdmissionState();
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
      const hadAccumulators = this.runLogAccumulators.size > 0;
      const affectedRunIds = Array.from(this.runLogAccumulators.keys());
      this.runLogAccumulators.clear();
      if (hadAccumulators) {
        for (const runId of affectedRunIds) {
          this.notifyRunLogStoreListeners(runId);
        }
      }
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
    this.admittedLogRunIds.clear();
    this.droppedLogRunIds.clear();
    this.runLogAccumulators.clear();
    this.statusListeners.clear();
    this.runLogListeners.clear();
    this.runLogGapListeners.clear();
    this.runLogStoreListeners.clear();
    this.detachListeners();
  }

  public applyEvent(event: WatchEvent): void {
    if (this.destroyed) {
      return;
    }
    if (event.cursor) {
      this.lastCursor = event.cursor;
    }
    dispatchWatchEvent(event, {
      queryClient: this.queryClient,
      getMergedScope: () => this.getMergedScope(),
      scheduleInvalidation: (queryKey) => this.scheduleInvalidation(queryKey),
      handleRunLog: (payload) => this.handleRunLog(payload),
      handleRunLogGap: (payload) => this.handleRunLogGap(payload),
      notifyRunLogListeners: (payload) => this.notifyRunLogListeners(payload),
      notifyRunLogGapListeners: (payload) => this.notifyRunLogGapListeners(payload)
    });
  }

  private handleRunLog(payload: RunLogEvent): boolean {
    const trimmed = payload.runId.trim();
    if (!trimmed || !payload.chunk) {
      return false;
    }
    let acc = this.runLogAccumulators.get(trimmed);
    const key = workflowRunLogsKey(trimmed);
    const cached = this.queryClient.getQueryData<WorkflowRunLog[]>(key);
    if (!acc) {
      acc = createEmptyRunLogAccumulator();
      if (Array.isArray(cached) && cached.length > 0) {
        acc = reconcileDurableLogsInAccumulator(acc, cached);
      }
    }

    const result = appendLiveChunkToAccumulator(acc, payload);
    if (result.ignoredStale) {
      return false;
    }
    if (!result.changed) {
      return true;
    }

    this.runLogAccumulators.set(trimmed, result.state);
    this.pruneIdleAccumulators();
    if (Array.isArray(cached)) {
      this.queryClient.setQueryData<WorkflowRunLog[]>(key, result.state.snapshot);
    }
    this.notifyRunLogStoreListeners(trimmed);
    return true;
  }

  private handleRunLogGap(payload: RunLogGapEvent): void {
    const trimmed = payload.runId.trim();
    if (!trimmed) {
      return;
    }
    const prev = this.runLogAccumulators.get(trimmed) ?? createEmptyRunLogAccumulator();
    const next = recordLogGapInAccumulator(prev, {
      droppedThroughSeq: payload.droppedThroughSeq,
      reason: payload.reason
    });
    if (next !== prev) {
      this.runLogAccumulators.set(trimmed, next);
      this.pruneIdleAccumulators();
      this.notifyRunLogStoreListeners(trimmed);
    }
  }

  private pruneIdleAccumulators(): void {
    if (this.runLogAccumulators.size <= MAX_RETAINED_LOG_ACCUMULATORS) {
      return;
    }
    for (const runId of this.runLogAccumulators.keys()) {
      if (this.runLogAccumulators.size <= MAX_RETAINED_LOG_ACCUMULATORS) {
        break;
      }
      if (
        this.admittedLogRunIds.has(runId) ||
        this.droppedLogRunIds.has(runId) ||
        this.runLogStoreListeners.has(runId)
      ) {
        continue;
      }
      this.runLogAccumulators.delete(runId);
    }
  }

  private refreshAdmissionState(): void {
    const { admittedLogRunIds, droppedLogRunIds } = this.getMergedScopeWithAdmission();
    const admittedChanged = !setsEqual(this.admittedLogRunIds, admittedLogRunIds);
    const droppedChanged = !setsEqual(this.droppedLogRunIds, droppedLogRunIds);
    if (!admittedChanged && !droppedChanged) {
      return;
    }
    this.admittedLogRunIds = new Set(admittedLogRunIds);
    this.droppedLogRunIds = new Set(droppedLogRunIds);
    this.notifyStatusListeners();
  }

  private notifyStatusListeners(): void {
    for (const listener of this.statusListeners) {
      listener();
    }
  }

  private notifyRunLogStoreListeners(runId: string): void {
    const listeners = this.runLogStoreListeners.get(runId);
    if (!listeners || listeners.size === 0) {
      return;
    }
    for (const listener of listeners) {
      listener();
    }
  }

  private notifyRunLogListeners(payload: RunLogEvent): void {
    const listeners = this.runLogListeners.get(payload.runId);
    if (!listeners || listeners.size === 0) {
      return;
    }
    for (const listener of listeners) {
      listener(payload);
    }
  }

  private notifyRunLogGapListeners(payload: RunLogGapEvent): void {
    const listeners = this.runLogGapListeners.get(payload.runId);
    if (!listeners || listeners.size === 0) {
      return;
    }
    for (const listener of listeners) {
      listener(payload);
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
    this.notifyStatusListeners();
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
    if (
      !force &&
      nextSig === this.activeScopeSignature &&
      (this.activeController || this.reconnectTimer)
    ) {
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

    const logAfterSeq = this.getLogAfterSeqMap(scope.logRunIds);
    const request: WatchEventsRequest = {
      changesetIds: scope.changesetIds,
      runIds: scope.runIds,
      sliceRefs: scope.sliceRefs,
      accountRunners: scope.accountRunners,
      accountWorkflows: scope.accountWorkflows,
      logRunIds: scope.logRunIds,
      includeInbox: scope.includeInbox,
      includeSnapshot: true,
      ...(this.lastCursor ? { sinceCursor: this.lastCursor } : {}),
      ...(Object.keys(logAfterSeq).length > 0 ? { logAfterSeq } : {})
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
    const merged = this.getMergedScope();
    if (isWatchScopeEmpty(merged)) {
      this.activeScopeSignature = "";
      return;
    }
    if (wasPaused && !this.lastCursor) {
      invalidateWatchedScopes(this.queryClient, merged, (queryKey) =>
        this.scheduleInvalidation(queryKey)
      );
    }
    if (wasPaused || !this.activeController) {
      this.clearScopeTimer();
      this.clearReconnectTimer();
      this.reconnectAttempt = 0;
      this.connectNow();
    }
  }

  private abortActiveStream(): void {
    const controller = this.activeController;
    this.activeController = null;
    controller?.abort();
  }

  private clearTimer(
    slot: "scopeTimer" | "reconnectTimer" | "hiddenTimer" | "invalidationTimer"
  ): void {
    const handle = this[slot];
    if (handle !== null) {
      clearTimeout(handle);
      this[slot] = null;
    }
  }

  private clearScopeTimer(): void {
    this.clearTimer("scopeTimer");
  }

  private clearReconnectTimer(): void {
    this.clearTimer("reconnectTimer");
  }

  private clearHiddenTimer(): void {
    this.clearTimer("hiddenTimer");
  }

  private clearInvalidationTimer(): void {
    this.clearTimer("invalidationTimer");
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
