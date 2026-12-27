import "@testing-library/jest-dom/vitest";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { WatchEvent, WatchEventsRequest } from "../api/types";
import { LIVE_EVENTS_FALLBACK_POLL_MS } from "../lib/liveEvents";

const authState = vi.hoisted(() => ({
  current: {
    agentAccount: null as string | null,
    authKind: "clerk" as "clerk" | "oidc" | "agent" | null,
    initialSignedIn: true,
    isLoaded: true,
    isSignedIn: true,
    userId: "user_1" as string | null
  }
}));

const apiMock = vi.hoisted(() => ({
  current: {} as Record<string, unknown>
}));

const selectionMock = vi.hoisted(() => ({
  current: {
    memberships: [{ account: "alice", kind: "personal" }],
    setActiveAccount: vi.fn()
  }
}));

vi.mock("../auth/AppAuthProvider", () => ({
  useAppAuth: () => authState.current
}));
vi.mock("../api/useApi", () => ({
  useApi: () => apiMock.current
}));
vi.mock("../state/selection", () => ({
  useSelection: () => selectionMock.current
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to }: { children: ReactNode; to?: string }) => <a href={to}>{children}</a>
}));

import { AutomationRunLog } from "./automations/AutomationRunLog";
import { LiveEventsProvider, useLiveEventsStatus } from "./LiveEventsProvider";
import { NotificationCenter } from "./NotificationCenter";
import { AutomationsChecksPanel } from "../routes/changeset-detail/AutomationsChecksPanel";

interface ControlledStream {
  request: WatchEventsRequest;
  signal: AbortSignal;
  push: (event: WatchEvent) => void;
  close: () => void;
  fail: (error: Error) => void;
}

function createControlledWatchEvents() {
  const streams: ControlledStream[] = [];
  const watchEvents = vi.fn(
    (request: WatchEventsRequest, signal: AbortSignal): AsyncGenerator<WatchEvent> => {
      const queue: WatchEvent[] = [];
      let done = false;
      let failure: Error | null = null;
      let wake: (() => void) | null = null;
      const notify = () => {
        if (wake) {
          const fn = wake;
          wake = null;
          fn();
        }
      };
      signal.addEventListener("abort", () => {
        done = true;
        notify();
      });
      streams.push({
        request,
        signal,
        push(event) {
          queue.push(event);
          notify();
        },
        close() {
          done = true;
          notify();
        },
        fail(error) {
          failure = error;
          done = true;
          notify();
        }
      });
      return (async function* () {
        while (true) {
          if (queue.length > 0) {
            yield queue.shift()!;
            continue;
          }
          if (failure) {
            throw failure;
          }
          if (done || signal.aborted) {
            return;
          }
          await new Promise<void>((resolve) => {
            wake = resolve;
          });
        }
      })();
    }
  );
  return { watchEvents, streams };
}

function StatusProbe() {
  const { connected } = useLiveEventsStatus();
  return <span data-testid="live-status">{connected ? "connected" : "disconnected"}</span>;
}

async function flushTimersAndMicrotasks(ms: number) {
  await act(async () => {
    vi.advanceTimersByTime(ms);
    for (let i = 0; i < 6; i += 1) {
      await Promise.resolve();
    }
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  authState.current = {
    agentAccount: null,
    authKind: "clerk",
    initialSignedIn: true,
    isLoaded: true,
    isSignedIn: true,
    userId: "user_1"
  };
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("LiveEventsProvider & UI integration", () => {
  it("disables AutomationRunLog polling while live-connected, streams run.log chunks in real time, and falls back to 15s polling when disconnected", async () => {
    const { watchEvents, streams } = createControlledWatchEvents();
    const listAutomationRunLogs = vi.fn().mockResolvedValue({
      logs: [{ seq: "1", chunk: "step 1\n" }]
    });
    apiMock.current = {
      watchEvents,
      listAutomationRunLogs
    };

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } }
    });

    render(
      <QueryClientProvider client={queryClient}>
        <LiveEventsProvider>
          <StatusProbe />
          <AutomationRunLog run={{ id: "arun_live", status: "running", action: "bash" }} />
        </LiveEventsProvider>
      </QueryClientProvider>
    );

    // Initial log fetch happens once; after 100ms debounce, watchEvents opens with automationRunIds + logRunIds.
    await flushTimersAndMicrotasks(120);
    expect(listAutomationRunLogs).toHaveBeenCalledTimes(1);
    expect(watchEvents).toHaveBeenCalledTimes(1);
    expect(streams[0].request.automationRunIds).toEqual(["arun_live"]);
    expect(streams[0].request.logRunIds).toEqual(["arun_live"]);

    // Connect stream and push a live log chunk.
    await act(async () => {
      streams[0].push({ kind: "snapshot", cursor: "c1" });
      streams[0].push({
        kind: "run.log",
        runId: "arun_live",
        logChunk: "step 2 live\n",
        logOffset: "2",
        cursor: "c2"
      });
      for (let i = 0; i < 6; i += 1) {
        await Promise.resolve();
      }
    });

    expect(screen.getByTestId("live-status")).toHaveTextContent("connected");
    expect(screen.getByText(/step 1/)).toBeInTheDocument();
    expect(screen.getByText(/step 2 live/)).toBeInTheDocument();

    // Advance 30s while connected -> ZERO polling refetches!
    await flushTimersAndMicrotasks(30_000);
    expect(listAutomationRunLogs).toHaveBeenCalledTimes(1);

    // Disconnect stream (and keep subsequent reconnects failing) -> falls back to 15s degraded polling.
    await act(async () => {
      streams[0].fail(new Error("offline"));
      for (let i = 0; i < 6; i += 1) {
        await Promise.resolve();
      }
    });
    expect(screen.getByTestId("live-status")).toHaveTextContent("disconnected");

    await flushTimersAndMicrotasks(LIVE_EVENTS_FALLBACK_POLL_MS + 100);
    expect(listAutomationRunLogs).toHaveBeenCalledTimes(2);
  });

  it("patches NotificationCenter badge immediately on notification.created without refetching", async () => {
    const { watchEvents, streams } = createControlledWatchEvents();
    const listNotifications = vi.fn().mockResolvedValue({
      notifications: [],
      unreadCount: 0,
      pendingClaims: [],
      pendingInvitations: [],
      actionableCount: 0
    });
    apiMock.current = {
      watchEvents,
      listNotifications
    };

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } }
    });

    render(
      <QueryClientProvider client={queryClient}>
        <LiveEventsProvider>
          <NotificationCenter />
        </LiveEventsProvider>
      </QueryClientProvider>
    );

    await flushTimersAndMicrotasks(120);
    expect(listNotifications).toHaveBeenCalledTimes(1);
    expect(watchEvents).toHaveBeenCalledTimes(1);
    expect(streams[0].request.includeInbox).toBe(true);
    expect(screen.queryByTestId("notification-badge")).not.toBeInTheDocument();

    await act(async () => {
      streams[0].push({
        kind: "notification.created",
        cursor: "c_notif_1",
        notification: {
          id: "notif_live_1",
          kind: "changeset.approved",
          title: "alice approved your changeset",
          read: false
        }
      });
      for (let i = 0; i < 6; i += 1) {
        await Promise.resolve();
      }
      vi.advanceTimersByTime(10);
      for (let i = 0; i < 6; i += 1) {
        await Promise.resolve();
      }
    });

    expect(screen.getByTestId("notification-badge")).toHaveTextContent("1");
    // Zero extra HTTP calls to listNotifications!
    expect(listNotifications).toHaveBeenCalledTimes(1);
  });

  it("syncs NotificationCenter badge on notification.updated (in-place read) and refetches on resync", async () => {
    const { watchEvents, streams } = createControlledWatchEvents();
    const listNotifications = vi.fn().mockResolvedValue({
      notifications: [
        {
          id: "notif_live_1",
          kind: "changeset.approved",
          title: "alice approved your changeset",
          read: false
        }
      ],
      unreadCount: 1,
      pendingClaims: [],
      pendingInvitations: [],
      actionableCount: 1
    });
    apiMock.current = {
      watchEvents,
      listNotifications
    };

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } }
    });

    render(
      <QueryClientProvider client={queryClient}>
        <LiveEventsProvider>
          <NotificationCenter />
        </LiveEventsProvider>
      </QueryClientProvider>
    );

    await flushTimersAndMicrotasks(120);
    await flushTimersAndMicrotasks(10);
    expect(listNotifications).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("notification-badge")).toHaveTextContent("1");

    // Marking read in another tab pushes notification.updated -> badge disappears without HTTP refetch.
    await act(async () => {
      streams[0].push({
        kind: "notification.updated",
        cursor: "seq:10",
        notification: {
          id: "notif_live_1",
          kind: "changeset.approved",
          title: "alice approved your changeset",
          read: true
        }
      });
      for (let i = 0; i < 6; i += 1) {
        await Promise.resolve();
      }
      vi.advanceTimersByTime(10);
      for (let i = 0; i < 6; i += 1) {
        await Promise.resolve();
      }
    });

    expect(screen.queryByTestId("notification-badge")).not.toBeInTheDocument();
    expect(listNotifications).toHaveBeenCalledTimes(1);

    // Server resync event invalidates the inbox scope after 150ms debounce.
    await act(async () => {
      streams[0].push({ kind: "resync", cursor: "seq:11" });
      for (let i = 0; i < 6; i += 1) {
        await Promise.resolve();
      }
    });
    await flushTimersAndMicrotasks(160);
    expect(listNotifications).toHaveBeenCalledTimes(2);
  });

  it("disables AutomationsChecksPanel polling while connected, patches check.updated in place, and falls back to 15s polling when disconnected", async () => {
    const { watchEvents, streams } = createControlledWatchEvents();
    const listCheckRuns = vi.fn().mockResolvedValue({
      runs: [
        {
          id: "chk_1",
          changesetId: "cs_demo123",
          patchsetId: "ps_1",
          checkName: "web/build",
          status: "running",
          provenance: "ci"
        }
      ]
    });
    const listAutomationRuns = vi.fn().mockResolvedValue({ runs: [] });
    apiMock.current = {
      watchEvents,
      listCheckRuns,
      listAutomationRuns
    };

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } }
    });

    render(
      <QueryClientProvider client={queryClient}>
        <LiveEventsProvider>
          <AutomationsChecksPanel changesetId="cs_demo123" patchsetId="ps_1" />
        </LiveEventsProvider>
      </QueryClientProvider>
    );

    await flushTimersAndMicrotasks(120);
    expect(listCheckRuns).toHaveBeenCalledTimes(1);
    expect(watchEvents).toHaveBeenCalledTimes(1);
    expect(streams[0].request.changesetIds).toEqual(["cs_demo123"]);

    await act(async () => {
      streams[0].push({ kind: "snapshot", cursor: "c_chk_1" });
      for (let i = 0; i < 6; i += 1) {
        await Promise.resolve();
      }
      vi.advanceTimersByTime(10);
    });

    // While connected, 30s passes with ZERO polling calls.
    await flushTimersAndMicrotasks(30_000);
    expect(listCheckRuns).toHaveBeenCalledTimes(1);

    // Disconnect -> falls back to 15s degraded polling while check is still running.
    await act(async () => {
      streams[0].fail(new Error("dropped"));
      for (let i = 0; i < 6; i += 1) {
        await Promise.resolve();
      }
    });
    await flushTimersAndMicrotasks(LIVE_EVENTS_FALLBACK_POLL_MS + 100);
    expect(listCheckRuns).toHaveBeenCalledTimes(2);

    // Reconnect and push live check.updated -> patches to passed in place!
    const activeStream = streams[streams.length - 1];
    await act(async () => {
      activeStream.push({
        kind: "check.updated",
        changesetId: "cs_demo123",
        cursor: "c_chk_2",
        checkRun: {
          id: "chk_1",
          changesetId: "cs_demo123",
          patchsetId: "ps_1",
          checkName: "web/build",
          status: "passed",
          provenance: "ci"
        }
      });
      for (let i = 0; i < 6; i += 1) {
        await Promise.resolve();
      }
      vi.advanceTimersByTime(10);
    });

    expect(screen.getByText(/Passed/i)).toBeInTheDocument();
  });

  it("never opens watchEvents when signed out", async () => {
    authState.current = {
      agentAccount: null,
      authKind: null,
      initialSignedIn: false,
      isLoaded: true,
      isSignedIn: false,
      userId: null
    };
    const { watchEvents } = createControlledWatchEvents();
    apiMock.current = {
      watchEvents,
      listAutomationRunLogs: vi.fn().mockResolvedValue({ logs: [] })
    };

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } }
    });

    render(
      <QueryClientProvider client={queryClient}>
        <LiveEventsProvider>
          <StatusProbe />
          <AutomationRunLog run={{ id: "arun_1", status: "running", action: "bash" }} />
        </LiveEventsProvider>
      </QueryClientProvider>
    );

    await flushTimersAndMicrotasks(500);
    expect(watchEvents).not.toHaveBeenCalled();
    expect(screen.getByTestId("live-status")).toHaveTextContent("disconnected");
  });

  it("enforces 8-log admission control so a 9th active AutomationRunLog is NOT silently marked live and keeps fallback polling", async () => {
    const { watchEvents, streams } = createControlledWatchEvents();
    const listAutomationRunLogs = vi.fn().mockImplementation(({ runId }: { runId: string }) =>
      Promise.resolve({
        logs: [{ seq: "1", chunk: `log for ${runId}\n` }]
      })
    );
    apiMock.current = {
      watchEvents,
      listAutomationRunLogs
    };

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } }
    });

    const runs = Array.from({ length: 9 }, (_, i) => ({
      id: `arun_panel_${i + 1}`,
      status: "running",
      action: "bash"
    }));

    render(
      <QueryClientProvider client={queryClient}>
        <LiveEventsProvider>
          {runs.map((run) => (
            <div data-testid={`wrap-${run.id}`} key={run.id}>
              <AutomationRunLog run={run} />
            </div>
          ))}
        </LiveEventsProvider>
      </QueryClientProvider>
    );

    await flushTimersAndMicrotasks(120);
    expect(watchEvents).toHaveBeenCalledTimes(1);
    // Only 8 log run IDs admitted to the stream; 9th is NOT admitted!
    expect(streams[0].request.logRunIds).toHaveLength(8);
    expect(streams[0].request.logRunIds).not.toContain("arun_panel_9");

    await act(async () => {
      streams[0].push({ kind: "snapshot", cursor: "c_admit_1" });
      for (let i = 0; i < 6; i += 1) {
        await Promise.resolve();
      }
    });

    const badges = screen.getAllByTestId("automation-log-live-badge");
    expect(badges).toHaveLength(9);
    // Panels 1..8 are live; panel 9 explicitly shows overflow polling state!
    for (let i = 0; i < 8; i += 1) {
      expect(badges[i]).toHaveTextContent("Live");
      expect(badges[i]).toHaveAttribute("data-log-state", "live");
    }
    expect(badges[8]).toHaveTextContent("Polling (stream limit)");
    expect(badges[8]).toHaveAttribute("data-log-state", "overflow");

    // Advance 15s fallback poll interval: ONLY panel 9 refetches; panels 1..8 do ZERO polling!
    listAutomationRunLogs.mockClear();
    await flushTimersAndMicrotasks(LIVE_EVENTS_FALLBACK_POLL_MS + 100);
    expect(listAutomationRunLogs).toHaveBeenCalledTimes(1);
    expect(listAutomationRunLogs).toHaveBeenCalledWith({
      runId: "arun_panel_9",
      afterSeq: "0"
    });
  });

  it("handles resync durable catch-up without dropping newer live chunks or stderr stream metadata", async () => {
    const { watchEvents, streams } = createControlledWatchEvents();
    const listAutomationRunLogs = vi
      .fn()
      .mockResolvedValueOnce({
        logs: [{ seq: "1", stream: "stdout", chunk: "line 1\n" }]
      })
      .mockResolvedValueOnce({
        logs: [
          { seq: "1", stream: "stdout", chunk: "line 1\n" },
          { seq: "2", stream: "stderr", chunk: "missed gap error\n" },
          { seq: "3", stream: "stdout", chunk: "line 3\n" }
        ]
      });
    apiMock.current = {
      watchEvents,
      listAutomationRunLogs
    };

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } }
    });

    render(
      <QueryClientProvider client={queryClient}>
        <LiveEventsProvider>
          <AutomationRunLog run={{ id: "arun_gap", status: "running", action: "bash" }} />
        </LiveEventsProvider>
      </QueryClientProvider>
    );

    await flushTimersAndMicrotasks(120);
    expect(listAutomationRunLogs).toHaveBeenCalledTimes(1);

    // Live stream delivers seq 4 ahead of a resync that fills missing seq 2-3.
    await act(async () => {
      streams[0].push({ kind: "snapshot", cursor: "c1" });
      streams[0].push({
        kind: "run.log",
        runId: "arun_gap",
        logChunk: "live line 4\n",
        logOffset: "4",
        logStream: "stdout",
        cursor: "c2"
      });
      streams[0].push({ kind: "resync", cursor: "c3" });
      for (let i = 0; i < 6; i += 1) {
        await Promise.resolve();
      }
    });

    // Wait for 150ms debounced resync invalidation to refetch durable logs and flush React Query notifyManager.
    await flushTimersAndMicrotasks(200);
    await flushTimersAndMicrotasks(20);
    expect(listAutomationRunLogs).toHaveBeenCalledTimes(2);

    const pre = screen.getByText(/line 1/).closest("pre")!;
    expect(pre.textContent).toBe("line 1\nmissed gap error\nline 3\nlive line 4\n");
    const stderrSpan = pre.querySelector('[data-stream="stderr"]');
    expect(stderrSpan).toHaveTextContent("missed gap error");
  });
});
