import { useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode
} from "react";

import type { WorkflowRunLog } from "../api/types";
import { useApi } from "../api/useApi";
import { useAppAuth } from "../auth/AppAuthProvider";
import {
  createEmptyRunLogAccumulator,
  EMPTY_RUN_LOG_SNAPSHOT,
  LIVE_EVENTS_FALLBACK_POLL_MS,
  LiveEventsManager,
  normalizeWatchScope,
  reconcileDurableLogsInAccumulator,
  serializeWatchScope,
  type AccumulatedRunLogEntry,
  type LogSubscriptionState,
  type RunLogGapEvent,
  type RunLogGapInfo,
  type RunLogGapListener,
  type RunLogListener,
  type WatchScope
} from "../lib/liveEvents";

export {
  LIVE_EVENTS_FALLBACK_POLL_MS,
  type LogSubscriptionState,
  type RunLogGapEvent,
  type RunLogGapInfo,
  type WatchScope
};

const LiveEventsContext = createContext<LiveEventsManager | null>(null);

const NOOP_UNSUBSCRIBE = () => undefined;
const SERVER_DISCONNECTED = () => false;
const SERVER_UNSUBSCRIBED = (): LogSubscriptionState => "unsubscribed";
const SERVER_EMPTY_LOGS = (): AccumulatedRunLogEntry[] => EMPTY_RUN_LOG_SNAPSHOT;
const SERVER_NO_GAP = (): RunLogGapInfo | null => null;

/**
 * Mounts a single per-tab multiplexed `NotificationService.watchEvents` stream
 * above routes inside the authenticated app shell and bridges live events into
 * TanStack Query caches.
 */
export function LiveEventsProvider({
  children,
  manager: externalManager
}: {
  children: ReactNode;
  manager?: LiveEventsManager;
}) {
  const api = useApi();
  const queryClient = useQueryClient();
  const { agentAccount, authKind, isLoaded, isSignedIn, userId } = useAppAuth();

  const [internalManager] = useState<LiveEventsManager | null>(() =>
    externalManager
      ? null
      : new LiveEventsManager({
          queryClient,
          api
        })
  );
  const manager = externalManager ?? internalManager!;

  useEffect(() => {
    if (externalManager || !internalManager) {
      return;
    }
    internalManager.resume();
    return () => {
      internalManager.suspend();
    };
  }, [externalManager, internalManager]);

  useEffect(() => {
    if (externalManager) {
      return;
    }
    manager.setApi(api);
  }, [api, externalManager, manager]);

  const enabled = Boolean(isLoaded && isSignedIn && typeof api.watchEvents === "function");
  const authSessionKey = enabled ? `${authKind ?? ""}:${userId ?? agentAccount ?? ""}` : "";

  useEffect(() => {
    if (externalManager) {
      return;
    }
    manager.setEnabled(enabled, authSessionKey);
  }, [authSessionKey, enabled, externalManager, manager]);

  return <LiveEventsContext.Provider value={manager}>{children}</LiveEventsContext.Provider>;
}

/**
 * Registers a component's live-event subscription scope into the tab's shared
 * multiplexed `watchEvents` stream. Safe to call outside `LiveEventsProvider`
 * (no-ops cleanly in isolated tests and signed-out SSR).
 */
export function useWatchScope(scope: WatchScope): void {
  const manager = useContext(LiveEventsContext);
  const slotRef = useRef<symbol | null>(null);
  if (slotRef.current === null) {
    slotRef.current = Symbol("watchScope");
  }

  const normalized = normalizeWatchScope(scope);
  const signature = serializeWatchScope(normalized);
  const stableScope = useMemo(
    () => normalized,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [signature]
  );

  useEffect(() => {
    if (!manager) {
      return;
    }
    manager.setScope(slotRef.current!, stableScope);
  }, [manager, stableScope]);

  useEffect(() => {
    if (!manager) {
      return;
    }
    const slot = slotRef.current!;
    return () => {
      manager.removeScope(slot);
    };
  }, [manager]);
}

/**
 * Returns whether the shared live-events stream is currently connected.
 */
export function useLiveEventsStatus(): { connected: boolean } {
  const manager = useContext(LiveEventsContext);
  const connected = useSyncExternalStore(
    (onStoreChange) => (manager ? manager.subscribeStatus(onStoreChange) : NOOP_UNSUBSCRIBE),
    () => (manager ? manager.isConnected() : false),
    SERVER_DISCONNECTED
  );
  return { connected };
}

/**
 * Returns per-run log admission and live push health against the shared 8-log
 * subscription cap so overflowed panels never falsely assume they are live and
 * automatically retain bounded fallback polling.
 */
export function useLogSubscriptionStatus(runId: string): {
  connected: boolean;
  admitted: boolean;
  overflow: boolean;
  isLive: boolean;
  state: LogSubscriptionState;
} {
  const manager = useContext(LiveEventsContext);
  const trimmed = runId.trim();

  const connected = useSyncExternalStore(
    (onStoreChange) => (manager ? manager.subscribeStatus(onStoreChange) : NOOP_UNSUBSCRIBE),
    () => (manager ? manager.isConnected() : false),
    SERVER_DISCONNECTED
  );

  const state = useSyncExternalStore(
    (onStoreChange) => (manager ? manager.subscribeStatus(onStoreChange) : NOOP_UNSUBSCRIBE),
    () => (manager && trimmed ? manager.getLogSubscriptionState(trimmed) : "unsubscribed"),
    SERVER_UNSUBSCRIBED
  );

  return useMemo(
    () => ({
      connected,
      admitted: state === "live" || state === "connecting",
      overflow: state === "overflow",
      isLive: state === "live",
      state
    }),
    [connected, state]
  );
}

/**
 * Subscribes a component to the single epoch- and sequence-aware log
 * accumulator for `runId`, reconciling durable query snapshots with live push
 * chunks in one place (zero dual buffering).
 */
export function useAccumulatedRunLogs(
  runId: string,
  durableLogs: readonly WorkflowRunLog[] | undefined
): AccumulatedRunLogEntry[] {
  const manager = useContext(LiveEventsContext);
  const trimmed = runId.trim();
  const lastReconciledRef = useRef<readonly WorkflowRunLog[] | undefined>(undefined);

  useEffect(() => {
    if (!manager || !trimmed || !durableLogs || durableLogs.length === 0) {
      return;
    }
    if (durableLogs === manager.getAccumulatedRunLogs(trimmed)) {
      lastReconciledRef.current = durableLogs;
      return;
    }
    lastReconciledRef.current = durableLogs;
    manager.reconcileDurableLogs(trimmed, durableLogs);
  }, [durableLogs, manager, trimmed]);

  const liveSnapshot = useSyncExternalStore(
    (onStoreChange) =>
      manager && trimmed ? manager.subscribeRunLogStore(trimmed, onStoreChange) : NOOP_UNSUBSCRIBE,
    () => (manager && trimmed ? manager.getAccumulatedRunLogs(trimmed) : EMPTY_RUN_LOG_SNAPSHOT),
    SERVER_EMPTY_LOGS
  );

  return useMemo(() => {
    if (!durableLogs || durableLogs.length === 0) {
      return liveSnapshot;
    }
    if (!manager || !trimmed) {
      return reconcileDurableLogsInAccumulator(createEmptyRunLogAccumulator(), durableLogs)
        .snapshot;
    }
    if (liveSnapshot === durableLogs || lastReconciledRef.current === durableLogs) {
      return liveSnapshot.length > 0
        ? liveSnapshot
        : reconcileDurableLogsInAccumulator(createEmptyRunLogAccumulator(), durableLogs).snapshot;
    }
    if (liveSnapshot.length === 0) {
      return reconcileDurableLogsInAccumulator(createEmptyRunLogAccumulator(), durableLogs)
        .snapshot;
    }
    let acc = createEmptyRunLogAccumulator();
    acc = reconcileDurableLogsInAccumulator(acc, liveSnapshot);
    acc = reconcileDurableLogsInAccumulator(acc, durableLogs);
    return acc.snapshot;
  }, [durableLogs, liveSnapshot, manager, trimmed]);
}

/**
 * Returns the latest `run.log.gap` metadata observed for `runId` (when live
 * retention moved past the caller's resume cursor), or `null`.
 */
export function useRunLogGap(runId: string): RunLogGapInfo | null {
  const manager = useContext(LiveEventsContext);
  const trimmed = runId.trim();
  return useSyncExternalStore(
    (onStoreChange) =>
      manager && trimmed ? manager.subscribeRunLogStore(trimmed, onStoreChange) : NOOP_UNSUBSCRIBE,
    () => (manager && trimmed ? manager.getRunLogGap(trimmed) : null),
    SERVER_NO_GAP
  );
}

/**
 * Subscribes a lightweight callback to live `run.log` chunks for a specific
 * workflow run ID.
 */
export function useRunLogListener(
  runId: string,
  listener: RunLogListener,
  enabled = true
): void {
  const manager = useContext(LiveEventsContext);
  const listenerRef = useRef(listener);
  listenerRef.current = listener;

  useEffect(() => {
    if (!manager || !enabled || !runId.trim()) {
      return;
    }
    return manager.subscribeRunLogs(runId, (event) => {
      listenerRef.current(event);
    });
  }, [enabled, manager, runId]);
}

/**
 * Subscribes a callback to `run.log.gap` control frames for a specific workflow run ID.
 */
export function useRunLogGapListener(
  runId: string,
  listener: RunLogGapListener,
  enabled = true
): void {
  const manager = useContext(LiveEventsContext);
  const listenerRef = useRef(listener);
  listenerRef.current = listener;

  useEffect(() => {
    if (!manager || !enabled || !runId.trim()) {
      return;
    }
    return manager.subscribeRunLogGaps(runId, (event) => {
      listenerRef.current(event);
    });
  }, [enabled, manager, runId]);
}
