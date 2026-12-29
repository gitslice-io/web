import "@testing-library/jest-dom/vitest";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { WatchEvent, WatchEventsRequest } from "../api/types";
import { LIVE_EVENTS_FALLBACK_POLL_MS } from "../lib/liveEvents";
import { WORKFLOW_LOG_PAGE_SIZE } from "../queries/workflows";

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

import { ChangesetChecksPanel } from "../routes/changeset-detail/ChangesetChecksPanel";
import { LiveEventsProvider, useLiveEventsStatus } from "./LiveEventsProvider";
import { NotificationCenter } from "./NotificationCenter";
import { RunLogViewer } from "./workflows/RunLogViewer";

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
  it("disables RunLogViewer polling while live-connected, streams run.log chunks & run.log.gap banners, and falls back to 15s polling when disconnected", async () => {
    const { watchEvents, streams } = createControlledWatchEvents();
    const listRunLogs = vi.fn().mockResolvedValue({
      logs: [{ seq: "1", executionEpoch: 1, stream: "stdout", chunk: "step 1\n" }],
      hasMore: false
    });
    apiMock.current = {
      watchEvents,
      listRunLogs
    };

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } }
    });

    render(
      <QueryClientProvider client={queryClient}>
        <LiveEventsProvider>
          <StatusProbe />
          <RunLogViewer run={{ id: "run_live", phase: "running", action: "bash", executionEpoch: 1 }} />
        </LiveEventsProvider>
      </QueryClientProvider>
    );

    // Initial log fetch happens once; after 100ms debounce, watchEvents opens with runIds + logRunIds.
    await flushTimersAndMicrotasks(120);
    expect(listRunLogs).toHaveBeenCalledTimes(1);
    expect(watchEvents).toHaveBeenCalledTimes(1);
    expect(streams[0].request.runIds).toEqual(["run_live"]);
    expect(streams[0].request.logRunIds).toEqual(["run_live"]);

    // Connect stream and push a live log chunk.
    await act(async () => {
      streams[0].push({ kind: "snapshot", cursor: "c1" });
      streams[0].push({
        kind: "run.log",
        runId: "run_live",
        logChunk: "step 2 live\n",
        logSeq: "2",
        logExecutionEpoch: 1,
        logStream: "stdout",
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
    expect(listRunLogs).toHaveBeenCalledTimes(1);

    // Push run.log.gap -> surfaces gap banner and schedules catch-up refetch.
    await act(async () => {
      streams[0].push({
        kind: "run.log.gap",
        runId: "run_live",
        logGapDroppedThroughSeq: "25",
        logGapReason: "slow_consumer",
        cursor: "c3"
      });
      for (let i = 0; i < 6; i += 1) {
        await Promise.resolve();
      }
    });
    expect(screen.getByTestId("run-log-gap-banner")).toHaveTextContent(/seq #25/i);
    await flushTimersAndMicrotasks(200);
    expect(listRunLogs).toHaveBeenCalledTimes(2);

    // Disconnect stream -> falls back to 15s degraded polling.
    await act(async () => {
      streams[0].fail(new Error("offline"));
      for (let i = 0; i < 6; i += 1) {
        await Promise.resolve();
      }
    });
    expect(screen.getByTestId("live-status")).toHaveTextContent("disconnected");

    await flushTimersAndMicrotasks(LIVE_EVENTS_FALLBACK_POLL_MS + 100);
    expect(listRunLogs).toHaveBeenCalledTimes(3);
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

    await act(async () => {
      streams[0].push({ kind: "resync", cursor: "seq:11" });
      for (let i = 0; i < 6; i += 1) {
        await Promise.resolve();
      }
    });
    await flushTimersAndMicrotasks(160);
    expect(listNotifications).toHaveBeenCalledTimes(2);
  });

  it("disables ChangesetChecksPanel polling while connected, patches check.updated CheckVerdict in place, and falls back to 15s polling when disconnected", async () => {
    const { watchEvents, streams } = createControlledWatchEvents();
    const listChecks = vi.fn().mockResolvedValue({
      requirementSetId: "rs_1",
      checks: [
        {
          checkKey: "web/build",
          changesetId: "cs_demo123",
          patchsetId: "ps_1",
          requirementSetId: "rs_1",
          status: "running",
          required: true,
          activeEvidence: {
            id: "ev_1",
            status: "running",
            evidenceKind: "runner_execution"
          }
        }
      ]
    });
    const listRuns = vi.fn().mockResolvedValue({ runs: [], nextCursor: "" });
    apiMock.current = {
      watchEvents,
      listChecks,
      listRuns
    };

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } }
    });

    render(
      <QueryClientProvider client={queryClient}>
        <LiveEventsProvider>
          <ChangesetChecksPanel changesetId="cs_demo123" patchsetId="ps_1" />
        </LiveEventsProvider>
      </QueryClientProvider>
    );

    await flushTimersAndMicrotasks(120);
    expect(listChecks).toHaveBeenCalledTimes(1);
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
    expect(listChecks).toHaveBeenCalledTimes(1);

    // Disconnect -> falls back to 15s degraded polling while check is still running.
    await act(async () => {
      streams[0].fail(new Error("dropped"));
      for (let i = 0; i < 6; i += 1) {
        await Promise.resolve();
      }
    });
    await flushTimersAndMicrotasks(LIVE_EVENTS_FALLBACK_POLL_MS + 100);
    expect(listChecks).toHaveBeenCalledTimes(2);

    // Reconnect and push live check.updated -> patches to passed in place!
    const activeStream = streams[streams.length - 1];
    await act(async () => {
      activeStream.push({
        kind: "check.updated",
        changesetId: "cs_demo123",
        cursor: "c_chk_2",
        checkVerdict: {
          checkKey: "web/build",
          changesetId: "cs_demo123",
          patchsetId: "ps_1",
          requirementSetId: "rs_1",
          status: "passed",
          required: true,
          activeEvidence: {
            id: "ev_2",
            evidenceKind: "runner_execution"
          }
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
      listRunLogs: vi.fn().mockResolvedValue({ logs: [], hasMore: false })
    };

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } }
    });

    render(
      <QueryClientProvider client={queryClient}>
        <LiveEventsProvider>
          <StatusProbe />
          <RunLogViewer run={{ id: "run_1", phase: "running", action: "bash" }} />
        </LiveEventsProvider>
      </QueryClientProvider>
    );

    await flushTimersAndMicrotasks(500);
    expect(watchEvents).not.toHaveBeenCalled();
    expect(screen.getByTestId("live-status")).toHaveTextContent("disconnected");
  });

  it("enforces 8-log admission control so a 9th active RunLogViewer is NOT silently marked live and keeps fallback polling", async () => {
    const { watchEvents, streams } = createControlledWatchEvents();
    const listRunLogs = vi.fn().mockImplementation(({ runId }: { runId: string }) =>
      Promise.resolve({
        logs: [{ seq: "1", executionEpoch: 1, chunk: `log for ${runId}\n` }],
        hasMore: false
      })
    );
    apiMock.current = {
      watchEvents,
      listRunLogs
    };

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } }
    });

    const runs = Array.from({ length: 9 }, (_, i) => ({
      id: `run_panel_${i + 1}`,
      phase: "running",
      action: "bash"
    }));

    render(
      <QueryClientProvider client={queryClient}>
        <LiveEventsProvider>
          {runs.map((run) => (
            <div data-testid={`wrap-${run.id}`} key={run.id}>
              <RunLogViewer run={run} />
            </div>
          ))}
        </LiveEventsProvider>
      </QueryClientProvider>
    );

    await flushTimersAndMicrotasks(120);
    expect(watchEvents).toHaveBeenCalledTimes(1);
    expect(streams[0].request.logRunIds).toHaveLength(8);
    expect(streams[0].request.logRunIds).not.toContain("run_panel_9");

    await act(async () => {
      streams[0].push({ kind: "snapshot", cursor: "c_admit_1" });
      for (let i = 0; i < 6; i += 1) {
        await Promise.resolve();
      }
    });

    const badges = screen.getAllByTestId("run-log-live-badge");
    expect(badges).toHaveLength(9);
    for (let i = 0; i < 8; i += 1) {
      expect(badges[i]).toHaveTextContent("Live");
      expect(badges[i]).toHaveAttribute("data-log-state", "live");
    }
    expect(badges[8]).toHaveTextContent("Polling (stream limit)");
    expect(badges[8]).toHaveAttribute("data-log-state", "overflow");

    listRunLogs.mockClear();
    await flushTimersAndMicrotasks(LIVE_EVENTS_FALLBACK_POLL_MS + 100);
    expect(listRunLogs).toHaveBeenCalledTimes(1);
    expect(listRunLogs).toHaveBeenCalledWith({
      runId: "run_panel_9",
      afterSeq: "0",
      limit: WORKFLOW_LOG_PAGE_SIZE
    });
  });

  it("handles resync durable catch-up without dropping newer live chunks or stderr stream metadata", async () => {
    const { watchEvents, streams } = createControlledWatchEvents();
    const listRunLogs = vi
      .fn()
      .mockResolvedValueOnce({
        logs: [{ seq: "1", executionEpoch: 1, stream: "stdout", chunk: "line 1\n" }],
        hasMore: false
      })
      .mockResolvedValueOnce({
        logs: [
          { seq: "1", executionEpoch: 1, stream: "stdout", chunk: "line 1\n" },
          { seq: "2", executionEpoch: 1, stream: "stderr", chunk: "missed gap error\n" },
          { seq: "3", executionEpoch: 1, stream: "stdout", chunk: "line 3\n" }
        ],
        hasMore: false
      });
    apiMock.current = {
      watchEvents,
      listRunLogs
    };

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } }
    });

    render(
      <QueryClientProvider client={queryClient}>
        <LiveEventsProvider>
          <RunLogViewer run={{ id: "run_gap", phase: "running", action: "bash", executionEpoch: 1 }} />
        </LiveEventsProvider>
      </QueryClientProvider>
    );

    await flushTimersAndMicrotasks(120);
    expect(listRunLogs).toHaveBeenCalledTimes(1);

    await act(async () => {
      streams[0].push({ kind: "snapshot", cursor: "c1" });
      streams[0].push({
        kind: "run.log",
        runId: "run_gap",
        logChunk: "live line 4\n",
        logSeq: "4",
        logExecutionEpoch: 1,
        logStream: "stdout",
        cursor: "c2"
      });
      streams[0].push({ kind: "resync", cursor: "c3" });
      for (let i = 0; i < 6; i += 1) {
        await Promise.resolve();
      }
    });

    await flushTimersAndMicrotasks(200);
    await flushTimersAndMicrotasks(20);
    expect(listRunLogs).toHaveBeenCalledTimes(2);

    const pre = screen.getByText(/line 1/).closest("pre")!;
    expect(pre.textContent).toBe("line 1\nmissed gap error\nline 3\nlive line 4\n");
    const stderrSpan = pre.querySelector('[data-stream="stderr"]');
    expect(stderrSpan).toHaveTextContent("missed gap error");
  });
});
