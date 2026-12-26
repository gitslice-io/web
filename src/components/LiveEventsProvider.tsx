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

import { useApi } from "../api/useApi";
import { useAppAuth } from "../auth/AppAuthProvider";
import {
  LIVE_EVENTS_FALLBACK_POLL_MS,
  LiveEventsManager,
  normalizeWatchScope,
  serializeWatchScope,
  type RunLogListener,
  type WatchScope
} from "../lib/liveEvents";

export { LIVE_EVENTS_FALLBACK_POLL_MS, type WatchScope };

const LiveEventsContext = createContext<LiveEventsManager | null>(null);

const NOOP_UNSUBSCRIBE = () => undefined;
const SERVER_DISCONNECTED = () => false;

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
 * Components use this to disable polling while live push is healthy and fall
 * back to low-frequency degraded polling (`LIVE_EVENTS_FALLBACK_POLL_MS`) when
 * disconnected.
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
 * Subscribes a lightweight callback to live `run.log` chunks for a specific
 * automation or check run ID.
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
