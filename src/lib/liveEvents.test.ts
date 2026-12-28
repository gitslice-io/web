import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  AgentDaemon,
  AutomationRun,
  AutomationRunLog,
  CheckRun,
  GetDaemonStatsResponse,
  ListNotificationsResponse,
  Notification,
  WatchEvent,
  WatchEventsRequest
} from "../api/types";
import {
  accountWorkflowsCatalogAccountKeyPrefix,
  automationRunKey,
  automationRunStepsKey,
  automationRunsOfAccountKeyPrefix,
  automationRunsOfKey,
  automationRunsOfKeyPrefix,
  workflowRunsFeedAccountKeyPrefix,
  workflowRunsFeedKey
} from "../queries/automations";
import {
  accountChangesetsListKeyPrefix,
  allChangesetsListKeyPrefix,
  changesetKey,
  changesetReviewsKey,
  changesetsListKeyPrefix,
  reviewThreadsKey
} from "../queries/changesets";
import {
  automationRunArtifactsKey,
  automationRunLogsKey,
  automationRunsAllKeyPrefix,
  automationRunsKey,
  checkRunKey,
  checkRunsKeyPrefix
} from "../queries/checks";
import { workInboxKeyPrefix } from "../queries/inbox";
import {
  issueCommentsKey,
  issueCommentsSliceKeyPrefix,
  issueDetailSliceKeyPrefix,
  issueKey,
  issuesAccountKeyPrefix,
  issuesSliceKeyPrefix
} from "../queries/issues";
import { notificationsKey, notificationsKeyPrefix } from "../queries/notifications";
import { releasesSliceKeyPrefix } from "../queries/releases";
import { runnersKey } from "../queries/runners";
import { sliceGitMirrorKey } from "../queries/slices";
import {
  LiveEventsManager,
  mergeWatchScopes,
  mergeWatchScopesWithAdmission,
  normalizeWatchScope,
  patchAutomationRunCache,
  patchCheckRunCache,
  patchNotificationCache,
  patchRunLogCache,
  patchRunnerCache
} from "./liveEvents";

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

      const handle: ControlledStream = {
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
      };
      streams.push(handle);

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

async function flushMicrotasks(rounds = 4) {
  for (let i = 0; i < rounds; i += 1) {
    await Promise.resolve();
  }
}

describe("liveEvents scope normalization & merging", () => {
  it("deduplicates, sorts, and merges scopes while honoring enabled=false", () => {
    const a = normalizeWatchScope({
      changesetIds: [" cs_2 ", "cs_1", "cs_2", ""],
      sliceRefs: [
        { account: "acme", slice: "web" },
        { account: "acme", slice: "api" },
        { account: "acme", slice: "web" }
      ],
      includeInbox: false
    });
    const b = normalizeWatchScope({
      changesetIds: ["cs_1", "cs_3"],
      accountRunners: ["acme", "beta", "acme"],
      logRunIds: ["arun_9"],
      includeInbox: true
    });
    const disabled = normalizeWatchScope({
      changesetIds: ["cs_ignored"],
      includeInbox: true,
      enabled: false
    });

    expect(disabled.changesetIds).toEqual([]);
    expect(disabled.includeInbox).toBe(false);

    const merged = mergeWatchScopes([a, b, disabled]);
    expect(merged).toEqual({
      changesetIds: ["cs_1", "cs_2", "cs_3"],
      automationRunIds: [],
      sliceRefs: [
        { account: "acme", slice: "api" },
        { account: "acme", slice: "web" }
      ],
      accountRunners: ["acme", "beta"],
      accountAutomations: [],
      logRunIds: ["arun_9"],
      includeInbox: true
    });
  });

  it("caps merged subscription counts to backend WatchEvents limits", () => {
    const merged = mergeWatchScopes([
      normalizeWatchScope({
        changesetIds: Array.from({ length: 50 }, (_, i) => `cs_${String(i).padStart(2, "0")}`),
        automationRunIds: Array.from({ length: 30 }, (_, i) => `arun_${String(i).padStart(2, "0")}`),
        sliceRefs: Array.from({ length: 25 }, (_, i) => ({
          account: "acme",
          slice: `s_${String(i).padStart(2, "0")}`
        })),
        accountRunners: Array.from({ length: 12 }, (_, i) => `org_${String(i).padStart(2, "0")}`),
        accountAutomations: Array.from({ length: 12 }, (_, i) => `acct_${String(i).padStart(2, "0")}`),
        logRunIds: Array.from({ length: 12 }, (_, i) => `run_${String(i).padStart(2, "0")}`)
      })
    ]);

    expect(merged.changesetIds).toHaveLength(50);
    expect(merged.automationRunIds).toHaveLength(14);
    expect(merged.changesetIds.length + merged.automationRunIds.length).toBe(64);
    expect(merged.sliceRefs).toHaveLength(16);
    expect(merged.accountRunners).toHaveLength(8);
    expect(merged.accountAutomations).toHaveLength(8);
    expect(merged.logRunIds).toHaveLength(8);
  });

  it("enforces explicit 8-log admission accounting, prioritizes foreground targets, and preserves existing slots on 9th normal subscriber", () => {
    const normalSlots = Array.from({ length: 8 }, (_, i) =>
      normalizeWatchScope({ logRunIds: [`arun_n${i + 1}`] })
    );
    const ninthNormal = normalizeWatchScope({ logRunIds: ["arun_0_ninth"] });

    // Adding a 9th normal scope must NOT silently evict an existing slot even if alphabetically earlier.
    const withNinth = mergeWatchScopesWithAdmission([...normalSlots, ninthNormal]);
    expect(withNinth.admittedLogRunIds).toHaveLength(8);
    expect(withNinth.admittedLogRunIds).not.toContain("arun_0_ninth");
    expect(withNinth.droppedLogRunIds).toEqual(["arun_0_ninth"]);

    // Adding a foreground scope prioritizes foreground ahead of normal slots.
    const fgSlot = normalizeWatchScope({
      logRunIds: ["arun_fg_primary"],
      logPriority: "foreground"
    });
    const withFg = mergeWatchScopesWithAdmission([...normalSlots, ninthNormal, fgSlot]);
    expect(withFg.admittedLogRunIds).toHaveLength(8);
    expect(withFg.admittedLogRunIds).toContain("arun_fg_primary");
    expect(withFg.droppedLogRunIds).toEqual(["arun_0_ninth", "arun_n8"]);
  });
});

describe("LiveEventsManager stream lifecycle", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("debounces rapid scope changes by 100ms and ref-counts overlapping scopes without churning", async () => {
    const queryClient = new QueryClient();
    const { watchEvents, streams } = createControlledWatchEvents();
    const manager = new LiveEventsManager({
      queryClient,
      api: { watchEvents },
      attachBrowserListeners: false
    });
    manager.setEnabled(true, "clerk:user_1");

    const slotBell = Symbol("bell");
    const slotPage = Symbol("page");
    const slotPanel = Symbol("panel");

    // Three components register in the same navigation burst.
    manager.setScope(slotBell, { includeInbox: true });
    manager.setScope(slotPage, {
      changesetIds: ["cs_abc"],
      sliceRefs: [{ account: "gitslice", slice: "web" }]
    });
    manager.setScope(slotPanel, { changesetIds: ["cs_abc"] });

    // Nothing opened before 100ms debounce fires.
    vi.advanceTimersByTime(99);
    expect(watchEvents).not.toHaveBeenCalled();

    // At 100ms, ONE multiplexed stream opens with the merged scope.
    vi.advanceTimersByTime(1);
    expect(watchEvents).toHaveBeenCalledTimes(1);
    expect(streams[0].request).toEqual({
      changesetIds: ["cs_abc"],
      automationRunIds: [],
      sliceRefs: [{ account: "gitslice", slice: "web" }],
      accountRunners: [],
      accountAutomations: [],
      logRunIds: [],
      includeInbox: true,
      includeSnapshot: true
    });

    streams[0].push({ kind: "snapshot", cursor: "cur_1" });
    await flushMicrotasks();
    expect(manager.isConnected()).toBe(true);

    // Removing slotPanel keeps cs_abc alive via slotPage -> zero reconnect!
    manager.removeScope(slotPanel);
    vi.advanceTimersByTime(500);
    expect(watchEvents).toHaveBeenCalledTimes(1);
    expect(streams[0].signal.aborted).toBe(false);

    // Removing slotPage changes the scope -> single reconnect after 100ms with sinceCursor!
    manager.removeScope(slotPage);
    vi.advanceTimersByTime(99);
    expect(watchEvents).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(streams[0].signal.aborted).toBe(true);
    expect(watchEvents).toHaveBeenCalledTimes(2);
    expect(streams[1].request).toEqual({
      changesetIds: [],
      automationRunIds: [],
      sliceRefs: [],
      accountRunners: [],
      accountAutomations: [],
      logRunIds: [],
      includeInbox: true,
      includeSnapshot: true,
      sinceCursor: "cur_1"
    });

    manager.destroy();
  });

  it("reconnects with exponential backoff, passes sinceCursor + includeSnapshot, and resets cursor on sign-out", async () => {
    const queryClient = new QueryClient();
    const { watchEvents, streams } = createControlledWatchEvents();
    const manager = new LiveEventsManager({
      queryClient,
      api: { watchEvents },
      attachBrowserListeners: false,
      reconnectBaseMs: 1_000,
      reconnectMaxMs: 8_000,
      jitterRatio: 0
    });
    manager.setEnabled(true, "clerk:user_1");
    manager.setScope(Symbol("inbox"), { includeInbox: true });

    vi.advanceTimersByTime(100);
    expect(watchEvents).toHaveBeenCalledTimes(1);

    streams[0].push({ kind: "heartbeat", cursor: "cur_42" });
    await flushMicrotasks();
    expect(manager.isConnected()).toBe(true);
    expect(manager.getLastCursor()).toBe("cur_42");

    // First disconnect -> 1s backoff.
    streams[0].fail(new Error("network drop"));
    await flushMicrotasks();
    expect(manager.isConnected()).toBe(false);

    vi.advanceTimersByTime(999);
    expect(watchEvents).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(watchEvents).toHaveBeenCalledTimes(2);
    expect(streams[1].request.sinceCursor).toBe("cur_42");
    expect(streams[1].request.includeSnapshot).toBe(true);

    // Second consecutive disconnect without receiving a frame -> 2s backoff.
    streams[1].fail(new Error("still unavailable"));
    await flushMicrotasks();
    vi.advanceTimersByTime(1_999);
    expect(watchEvents).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(1);
    expect(watchEvents).toHaveBeenCalledTimes(3);

    // Receiving a frame resets backoff to 1s.
    streams[2].push({ kind: "heartbeat", cursor: "cur_99" });
    await flushMicrotasks();
    expect(manager.isConnected()).toBe(true);

    // Sign-out immediately aborts stream and clears cursor.
    manager.setEnabled(false, "");
    expect(streams[2].signal.aborted).toBe(true);
    expect(manager.isConnected()).toBe(false);
    expect(manager.getLastCursor()).toBe("");

    // Sign-in as a new user connects without leaking prior user's cursor.
    manager.setEnabled(true, "clerk:user_2");
    vi.advanceTimersByTime(100);
    expect(watchEvents).toHaveBeenCalledTimes(4);
    expect(streams[3].request.sinceCursor).toBeUndefined();

    manager.destroy();
  });

  it("pauses stream when tab is hidden for >15s and reconnects immediately with sinceCursor when visible", async () => {
    let visibility: DocumentVisibilityState = "visible";
    const visibilityTarget = new EventTarget();
    const queryClient = new QueryClient();
    const { watchEvents, streams } = createControlledWatchEvents();
    const manager = new LiveEventsManager({
      queryClient,
      api: { watchEvents },
      hiddenPauseMs: 15_000,
      getVisibilityState: () => visibility,
      visibilityTarget,
      attachBrowserListeners: true
    });
    manager.setEnabled(true, "clerk:user_1");
    manager.setScope(Symbol("inbox"), { includeInbox: true });

    vi.advanceTimersByTime(100);
    streams[0].push({ kind: "snapshot", cursor: "cur_vis_1" });
    await flushMicrotasks();
    expect(manager.isConnected()).toBe(true);

    // Hide briefly (10s) then return -> stream is NOT paused or torn down.
    visibility = "hidden";
    visibilityTarget.dispatchEvent(new Event("visibilitychange"));
    vi.advanceTimersByTime(10_000);
    expect(streams[0].signal.aborted).toBe(false);
    visibility = "visible";
    visibilityTarget.dispatchEvent(new Event("visibilitychange"));
    vi.advanceTimersByTime(10_000);
    expect(streams[0].signal.aborted).toBe(false);
    expect(watchEvents).toHaveBeenCalledTimes(1);

    // Hide for >15s -> stream aborts cleanly and status turns disconnected.
    visibility = "hidden";
    visibilityTarget.dispatchEvent(new Event("visibilitychange"));
    vi.advanceTimersByTime(14_999);
    expect(streams[0].signal.aborted).toBe(false);
    vi.advanceTimersByTime(1);
    expect(streams[0].signal.aborted).toBe(true);
    expect(manager.isConnected()).toBe(false);

    // Tab becomes visible again -> reconnects immediately with sinceCursor + includeSnapshot.
    visibility = "visible";
    visibilityTarget.dispatchEvent(new Event("visibilitychange"));
    expect(watchEvents).toHaveBeenCalledTimes(2);
    expect(streams[1].request.sinceCursor).toBe("cur_vis_1");
    expect(streams[1].request.includeSnapshot).toBe(true);

    manager.destroy();
  });

  it("preserves opaque monotonic seq:<N> cursors across reconnects and hidden-tab resumes", async () => {
    let visibility: DocumentVisibilityState = "visible";
    const visibilityTarget = new EventTarget();
    const queryClient = new QueryClient();
    const { watchEvents, streams } = createControlledWatchEvents();
    const manager = new LiveEventsManager({
      queryClient,
      api: { watchEvents },
      reconnectBaseMs: 1_000,
      reconnectMaxMs: 8_000,
      jitterRatio: 0,
      hiddenPauseMs: 15_000,
      getVisibilityState: () => visibility,
      visibilityTarget,
      attachBrowserListeners: true
    });
    manager.setEnabled(true, "clerk:user_1");
    manager.setScope(Symbol("inbox"), { includeInbox: true });

    vi.advanceTimersByTime(100);
    expect(watchEvents).toHaveBeenCalledTimes(1);
    expect(streams[0].request.sinceCursor).toBeUndefined();

    streams[0].push({ kind: "heartbeat", cursor: "seq:42" });
    await flushMicrotasks();
    expect(manager.getLastCursor()).toBe("seq:42");

    // Network drop -> reconnects with exact opaque cursor "seq:42".
    streams[0].fail(new Error("transient disconnect"));
    await flushMicrotasks();
    vi.advanceTimersByTime(1_000);
    expect(watchEvents).toHaveBeenCalledTimes(2);
    expect(streams[1].request.sinceCursor).toBe("seq:42");
    expect(streams[1].request.includeSnapshot).toBe(true);

    // Advance cursor on second stream, pause via hidden tab, then resume.
    streams[1].push({ kind: "heartbeat", cursor: "seq:123" });
    await flushMicrotasks();
    expect(manager.getLastCursor()).toBe("seq:123");

    visibility = "hidden";
    visibilityTarget.dispatchEvent(new Event("visibilitychange"));
    vi.advanceTimersByTime(15_000);
    expect(streams[1].signal.aborted).toBe(true);

    visibility = "visible";
    visibilityTarget.dispatchEvent(new Event("visibilitychange"));
    expect(watchEvents).toHaveBeenCalledTimes(3);
    expect(streams[2].request.sinceCursor).toBe("seq:123");

    manager.destroy();
  });

  it("reconciles watched scopes when resuming from pausedForHidden with an empty cursor", async () => {
    let visibility: DocumentVisibilityState = "visible";
    const visibilityTarget = new EventTarget();
    const queryClient = new QueryClient();
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries").mockResolvedValue();
    const { watchEvents, streams } = createControlledWatchEvents();
    const manager = new LiveEventsManager({
      queryClient,
      api: { watchEvents },
      invalidationDebounceMs: 150,
      hiddenPauseMs: 15_000,
      getVisibilityState: () => visibility,
      visibilityTarget,
      attachBrowserListeners: true
    });
    manager.setEnabled(true, "clerk:user_1");
    manager.setScope(Symbol("cs"), {
      includeInbox: true,
      changesetIds: ["cs_empty_cursor"]
    });

    vi.advanceTimersByTime(100);
    expect(watchEvents).toHaveBeenCalledTimes(1);
    // No event/cursor received before the tab is hidden and paused.
    expect(manager.getLastCursor()).toBe("");

    visibility = "hidden";
    visibilityTarget.dispatchEvent(new Event("visibilitychange"));
    vi.advanceTimersByTime(15_000);
    expect(streams[0].signal.aborted).toBe(true);

    // Resuming with empty cursor reconnects without sinceCursor AND schedules resync invalidation.
    visibility = "visible";
    visibilityTarget.dispatchEvent(new Event("visibilitychange"));
    expect(watchEvents).toHaveBeenCalledTimes(2);
    expect(streams[1].request.sinceCursor).toBeUndefined();
    expect(streams[1].request.includeSnapshot).toBe(true);

    vi.advanceTimersByTime(150);
    const invalidatedKeys = invalidateSpy.mock.calls.map((call) => call[0]?.queryKey);
    expect(invalidatedKeys).toContainEqual(notificationsKeyPrefix);
    expect(invalidatedKeys).toContainEqual(changesetKey("cs_empty_cursor"));

    manager.destroy();
  });
});

describe("LiveEvents direct QueryClient patching", () => {
  it("patches notifications caches in place without duplicate counting", () => {
    const queryClient = new QueryClient();
    const inboxKey = notificationsKey(false, true, 25);
    const unreadKey = notificationsKey(true, false, 100);

    const initialInbox: ListNotificationsResponse = {
      notifications: [{ id: "n1", title: "Older", read: false }],
      unreadCount: 1,
      pendingClaims: [{ agentSubjectId: "a1" }],
      pendingInvitations: [],
      actionableCount: 2
    };
    const initialUnread: ListNotificationsResponse = {
      notifications: [{ id: "n1", title: "Older", read: false }],
      unreadCount: 1,
      pendingClaims: [],
      pendingInvitations: [],
      actionableCount: 1
    };
    queryClient.setQueryData(inboxKey, initialInbox);
    queryClient.setQueryData(unreadKey, initialUnread);

    const created: Notification = {
      id: "n2",
      kind: "changeset.approved",
      title: "Approved",
      read: false
    };
    expect(patchNotificationCache(queryClient, created)).toBe(true);

    const updatedInbox = queryClient.getQueryData<ListNotificationsResponse>(inboxKey);
    expect(updatedInbox?.notifications?.map((n) => n.id)).toEqual(["n2", "n1"]);
    expect(updatedInbox?.unreadCount).toBe(2);
    expect(updatedInbox?.actionableCount).toBe(3);

    // Replaying the same notification id is idempotent (no duplicate or double increment).
    patchNotificationCache(queryClient, created);
    const afterReplay = queryClient.getQueryData<ListNotificationsResponse>(inboxKey);
    expect(afterReplay?.notifications?.map((n) => n.id)).toEqual(["n2", "n1"]);
    expect(afterReplay?.unreadCount).toBe(2);
    expect(afterReplay?.actionableCount).toBe(3);

    // Already-read notification does not enter unreadOnly list or bump unreadCount.
    patchNotificationCache(queryClient, { id: "n3", title: "Already read", read: true });
    const afterRead = queryClient.getQueryData<ListNotificationsResponse>(unreadKey);
    expect(afterRead?.notifications?.map((n) => n.id)).toEqual(["n2", "n1"]);
    expect(afterRead?.unreadCount).toBe(2);
  });

  it("patches checkRuns, automationRuns, automationRunSteps, automationRunsOf, runners, and run logs in place", () => {
    const queryClient = new QueryClient();

    // Check runs cache (short handle matches canonical cs_ id)
    const checksKey = [...checkRunsKeyPrefix("abcdef123456"), "ps_1"] as const;
    queryClient.setQueryData<CheckRun[]>(checksKey, [
      { id: "chk_1", checkName: "build", status: "running", patchsetId: "ps_1" }
    ]);
    patchCheckRunCache(
      queryClient,
      { id: "chk_1", changesetId: "cs_abcdef123456", checkName: "build", status: "passed", patchsetId: "ps_1" },
      "cs_abcdef123456"
    );
    expect(queryClient.getQueryData<CheckRun[]>(checksKey)?.[0]?.status).toBe("passed");
    // New check run appended for matching patchset
    patchCheckRunCache(
      queryClient,
      { id: "chk_2", changesetId: "cs_abcdef123456", checkName: "lint", status: "running", patchsetId: "ps_1" }
    );
    expect(queryClient.getQueryData<CheckRun[]>(checksKey)?.map((c) => c.id)).toEqual(["chk_1", "chk_2"]);

    // Automation runs + child pipeline steps + automationRunsOf
    const autoKey = automationRunsKey("cs_abcdef123456");
    const stepsKey = automationRunStepsKey("arun_parent");
    const cardKey = automationRunsOfKey("gitslice", "web/build");
    queryClient.setQueryData<AutomationRun[]>(autoKey, [
      { id: "arun_parent", account: "gitslice", automationId: "web/build", status: "running", changesetId: "cs_abcdef123456" }
    ]);
    queryClient.setQueryData<AutomationRun[]>(stepsKey, []);
    queryClient.setQueryData<AutomationRun[]>(cardKey, [
      { id: "arun_parent", account: "gitslice", automationId: "web/build", status: "running" }
    ]);

    patchAutomationRunCache(queryClient, {
      id: "arun_parent",
      account: "gitslice",
      automationId: "web/build",
      status: "succeeded",
      changesetId: "cs_abcdef123456"
    });
    expect(queryClient.getQueryData<AutomationRun[]>(autoKey)?.[0]?.status).toBe("succeeded");
    expect(queryClient.getQueryData<AutomationRun[]>(cardKey)?.[0]?.status).toBe("succeeded");

    patchAutomationRunCache(queryClient, {
      id: "arun_step_1",
      parentRunId: "arun_parent",
      stepIndex: 1,
      status: "running"
    });
    expect(queryClient.getQueryData<AutomationRun[]>(stepsKey)?.map((s) => s.id)).toEqual(["arun_step_1"]);

    // Runners list, forAccount, and runnerStats detail
    const forAccountKey = [...runnersKey, "forAccount", "gitslice"] as const;
    const statsKey = [...runnersKey, "stats", "daemon_1", "24h"] as const;
    queryClient.setQueryData<AgentDaemon[]>(runnersKey, [
      { id: "daemon_1", account: "gitslice", name: "t420", status: "offline" }
    ]);
    queryClient.setQueryData<AgentDaemon[]>(forAccountKey, [
      { id: "daemon_1", account: "gitslice", name: "t420", status: "offline" }
    ]);
    queryClient.setQueryData<GetDaemonStatsResponse>(statsKey, {
      window: "24h",
      daemon: { id: "daemon_1", account: "gitslice", name: "t420", status: "offline" }
    });

    const onlineRunner: AgentDaemon = {
      id: "daemon_1",
      account: "gitslice",
      name: "t420",
      status: "online",
      version: "0.9.5"
    };
    patchRunnerCache(queryClient, onlineRunner, "gitslice");
    expect(queryClient.getQueryData<AgentDaemon[]>(runnersKey)?.[0]?.status).toBe("online");
    expect(queryClient.getQueryData<AgentDaemon[]>(forAccountKey)?.[0]?.version).toBe("0.9.5");
    expect(queryClient.getQueryData<GetDaemonStatsResponse>(statsKey)?.daemon?.status).toBe("online");

    // Run log patching with seq deduplication
    const logKey = automationRunLogsKey("arun_parent");
    queryClient.setQueryData<AutomationRunLog[]>(logKey, [{ seq: "1", chunk: "line 1\n" }]);
    expect(patchRunLogCache(queryClient, "arun_parent", "line 1\n", "1")).toBe(false);
    expect(patchRunLogCache(queryClient, "arun_parent", "line 2\n", "2")).toBe(true);
    expect(queryClient.getQueryData<AutomationRunLog[]>(logKey)?.map((l) => l.chunk)).toEqual([
      "line 1\n",
      "line 2\n"
    ]);
  });

  it("coalesces bursts of relational events into debounced 150ms invalidateQueries calls", () => {
    vi.useFakeTimers();
    const queryClient = new QueryClient();
    // Seed short-handle changeset + review cache entries so alias invalidation is verified too.
    queryClient.setQueryData(changesetKey("abcdef123456"), { id: "cs_abcdef123456" });
    queryClient.setQueryData(reviewThreadsKey("abcdef123456"), []);
    queryClient.setQueryData(changesetReviewsKey("abcdef123456"), []);

    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries").mockResolvedValue();
    const manager = new LiveEventsManager({
      queryClient,
      invalidationDebounceMs: 150,
      attachBrowserListeners: false
    });

    // Burst of 10 identical changeset.updated events + review, issue, release, mirror events
    for (let i = 0; i < 10; i += 1) {
      manager.applyEvent({
        kind: "changeset.updated",
        changesetId: "cs_abcdef123456",
        slice: { account: "gitslice", slice: "web" }
      });
    }
    manager.applyEvent({ kind: "review.updated", changesetId: "cs_abcdef123456" });
    manager.applyEvent({
      kind: "issue.updated",
      slice: { account: "gitslice", slice: "web" },
      entityId: "42"
    });
    manager.applyEvent({
      kind: "release.updated",
      slice: { account: "gitslice", slice: "web" }
    });
    manager.applyEvent({
      kind: "mirror.updated",
      slice: { account: "gitslice", slice: "web" }
    });

    // Direct patch events should NOT trigger invalidateQueries.
    const logListener = vi.fn();
    manager.subscribeRunLogs("arun_1", logListener);
    manager.applyEvent({
      kind: "run.log",
      runId: "arun_1",
      logChunk: "hello\n",
      logOffset: "1"
    });
    expect(logListener).toHaveBeenCalledWith({
      runId: "arun_1",
      chunk: "hello\n",
      offset: "1",
      timestamp: ""
    });

    vi.advanceTimersByTime(149);
    expect(invalidateSpy).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    const invalidatedKeys = invalidateSpy.mock.calls.map((call) => call[0]?.queryKey);

    expect(invalidatedKeys).toContainEqual(changesetKey("cs_abcdef123456"));
    expect(invalidatedKeys).toContainEqual(changesetKey("abcdef123456"));
    expect(invalidatedKeys).toContainEqual(changesetsListKeyPrefix({ account: "gitslice", slice: "web" }));
    expect(invalidatedKeys).toContainEqual(accountChangesetsListKeyPrefix("gitslice"));
    expect(invalidatedKeys).toContainEqual(allChangesetsListKeyPrefix);
    expect(invalidatedKeys).toContainEqual(workInboxKeyPrefix);
    expect(invalidatedKeys).toContainEqual(reviewThreadsKey("cs_abcdef123456"));
    expect(invalidatedKeys).toContainEqual(reviewThreadsKey("abcdef123456"));
    expect(invalidatedKeys).toContainEqual(changesetReviewsKey("cs_abcdef123456"));
    expect(invalidatedKeys).toContainEqual(changesetReviewsKey("abcdef123456"));
    expect(invalidatedKeys).toContainEqual(issuesSliceKeyPrefix("gitslice", "web"));
    expect(invalidatedKeys).toContainEqual(issuesAccountKeyPrefix("gitslice"));
    expect(invalidatedKeys).toContainEqual(issueKey("gitslice", "web", 42));
    expect(invalidatedKeys).toContainEqual(issueCommentsKey("gitslice", "web", 42));
    expect(invalidatedKeys).toContainEqual(releasesSliceKeyPrefix("gitslice", "web"));
    expect(invalidatedKeys).toContainEqual(sliceGitMirrorKey({ account: "gitslice", slice: "web" }));

    // Each unique key was invalidated ONCE despite 10 duplicate burst events.
    const uniqueCount = new Set(invalidatedKeys.map((k) => JSON.stringify(k))).size;
    expect(invalidatedKeys.length).toBe(uniqueCount);

    manager.destroy();
    vi.useRealTimers();
  });

  it("handles resync events by scheduling debounced invalidations for all active watched scopes", () => {
    vi.useFakeTimers();
    const queryClient = new QueryClient();
    // Seed short-handle aliases and cached artifacts so alias & artifact invalidation are covered.
    queryClient.setQueryData(changesetKey("abcdef123456"), { id: "cs_abcdef123456" });
    queryClient.setQueryData([...checkRunsKeyPrefix("abcdef123456"), "ps_1"], []);
    queryClient.setQueryData(automationRunsKey("abcdef123456"), []);
    queryClient.setQueryData(reviewThreadsKey("abcdef123456"), []);
    queryClient.setQueryData(changesetReviewsKey("abcdef123456"), []);
    queryClient.setQueryData(automationRunArtifactsKey("arun_parent"), []);

    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries").mockResolvedValue();
    const manager = new LiveEventsManager({
      queryClient,
      invalidationDebounceMs: 150,
      attachBrowserListeners: false
    });

    const slotAll = Symbol("all");
    manager.setScope(slotAll, {
      includeInbox: true,
      changesetIds: ["cs_abcdef123456"],
      sliceRefs: [{ account: "gitslice", slice: "web" }],
      accountRunners: ["gitslice"],
      automationRunIds: ["arun_parent"],
      logRunIds: ["arun_live"]
    });

    manager.applyEvent({ kind: "resync", cursor: "seq:500" });
    expect(manager.getLastCursor()).toBe("seq:500");

    vi.advanceTimersByTime(149);
    expect(invalidateSpy).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    const invalidatedKeys = invalidateSpy.mock.calls.map((call) => call[0]?.queryKey);

    // Inbox
    expect(invalidatedKeys).toContainEqual(notificationsKeyPrefix);
    // Changeset + checks + automation runs + reviews (canonical + short-handle aliases)
    expect(invalidatedKeys).toContainEqual(changesetKey("cs_abcdef123456"));
    expect(invalidatedKeys).toContainEqual(changesetKey("abcdef123456"));
    expect(invalidatedKeys).toContainEqual(checkRunsKeyPrefix("cs_abcdef123456"));
    expect(invalidatedKeys).toContainEqual([...checkRunsKeyPrefix("abcdef123456"), "ps_1"]);
    expect(invalidatedKeys).toContainEqual(automationRunsKey("cs_abcdef123456"));
    expect(invalidatedKeys).toContainEqual(automationRunsKey("abcdef123456"));
    expect(invalidatedKeys).toContainEqual(reviewThreadsKey("cs_abcdef123456"));
    expect(invalidatedKeys).toContainEqual(reviewThreadsKey("abcdef123456"));
    expect(invalidatedKeys).toContainEqual(changesetReviewsKey("cs_abcdef123456"));
    expect(invalidatedKeys).toContainEqual(changesetReviewsKey("abcdef123456"));
    // Slice-scoped lists, issues, releases, git mirror, automation runs, work inbox
    expect(invalidatedKeys).toContainEqual(changesetsListKeyPrefix({ account: "gitslice", slice: "web" }));
    expect(invalidatedKeys).toContainEqual(accountChangesetsListKeyPrefix("gitslice"));
    expect(invalidatedKeys).toContainEqual(allChangesetsListKeyPrefix);
    expect(invalidatedKeys).toContainEqual(issuesSliceKeyPrefix("gitslice", "web"));
    expect(invalidatedKeys).toContainEqual(issuesAccountKeyPrefix("gitslice"));
    expect(invalidatedKeys).toContainEqual(issueDetailSliceKeyPrefix("gitslice", "web"));
    expect(invalidatedKeys).toContainEqual(issueCommentsSliceKeyPrefix("gitslice", "web"));
    expect(invalidatedKeys).toContainEqual(releasesSliceKeyPrefix("gitslice", "web"));
    expect(invalidatedKeys).toContainEqual(sliceGitMirrorKey({ account: "gitslice", slice: "web" }));
    expect(invalidatedKeys).toContainEqual(automationRunsOfKeyPrefix);
    expect(invalidatedKeys).toContainEqual(workInboxKeyPrefix);
    // Runners, automation runs/steps/artifacts, and logs
    expect(invalidatedKeys).toContainEqual(runnersKey);
    expect(invalidatedKeys).toContainEqual(automationRunKey("arun_parent"));
    expect(invalidatedKeys).toContainEqual(automationRunStepsKey("arun_parent"));
    expect(invalidatedKeys).toContainEqual(automationRunsAllKeyPrefix);
    expect(invalidatedKeys).toContainEqual(automationRunArtifactsKey("arun_parent"));
    expect(invalidatedKeys).toContainEqual(automationRunLogsKey("arun_live"));

    // Every unique key invalidated exactly once.
    const uniqueCount = new Set(invalidatedKeys.map((k) => JSON.stringify(k))).size;
    expect(invalidatedKeys.length).toBe(uniqueCount);

    // Narrowing scope to inbox-only ensures resync only invalidates active scopes.
    invalidateSpy.mockClear();
    manager.setScope(slotAll, { includeInbox: true });
    manager.applyEvent({ kind: "resync", cursor: "seq:501" });
    vi.advanceTimersByTime(150);
    expect(invalidateSpy.mock.calls.map((call) => call[0]?.queryKey)).toEqual([
      notificationsKeyPrefix
    ]);

    manager.destroy();
    vi.useRealTimers();
  });

  it("handles notification.updated by patching unread/read status in place or invalidating notificationsKeyPrefix", () => {
    vi.useFakeTimers();
    const queryClient = new QueryClient();
    const inboxKey = notificationsKey(false, true, 25);
    const unreadKey = notificationsKey(true, false, 100);

    queryClient.setQueryData<ListNotificationsResponse>(inboxKey, {
      notifications: [
        { id: "n1", title: "First", read: false },
        { id: "n2", title: "Second", read: false }
      ],
      unreadCount: 2,
      pendingClaims: [{ agentSubjectId: "a1" }],
      pendingInvitations: [],
      actionableCount: 3
    });
    queryClient.setQueryData<ListNotificationsResponse>(unreadKey, {
      notifications: [
        { id: "n1", title: "First", read: false },
        { id: "n2", title: "Second", read: false }
      ],
      unreadCount: 2,
      pendingClaims: [],
      pendingInvitations: [],
      actionableCount: 2
    });

    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries").mockResolvedValue();
    const manager = new LiveEventsManager({
      queryClient,
      invalidationDebounceMs: 150,
      attachBrowserListeners: false
    });

    // 1. Single mark-read with notification payload patches both caches in place without refetching.
    manager.applyEvent({
      kind: "notification.updated",
      cursor: "seq:10",
      notification: { id: "n1", title: "First", read: true }
    });
    expect(manager.getLastCursor()).toBe("seq:10");

    const updatedInbox = queryClient.getQueryData<ListNotificationsResponse>(inboxKey);
    expect(updatedInbox?.notifications).toEqual([
      { id: "n1", title: "First", read: true },
      { id: "n2", title: "Second", read: false }
    ]);
    expect(updatedInbox?.unreadCount).toBe(1);
    expect(updatedInbox?.actionableCount).toBe(2);

    const updatedUnread = queryClient.getQueryData<ListNotificationsResponse>(unreadKey);
    expect(updatedUnread?.notifications?.map((n) => n.id)).toEqual(["n2"]);
    expect(updatedUnread?.unreadCount).toBe(1);
    expect(updatedUnread?.actionableCount).toBe(1);

    // Replaying the same mark-read event is idempotent and does not decrement again.
    manager.applyEvent({
      kind: "notification.updated",
      cursor: "seq:10",
      notification: { id: "n1", title: "First", read: true }
    });
    expect(queryClient.getQueryData<ListNotificationsResponse>(inboxKey)?.unreadCount).toBe(1);
    expect(queryClient.getQueryData<ListNotificationsResponse>(inboxKey)?.actionableCount).toBe(2);

    vi.advanceTimersByTime(200);
    expect(invalidateSpy).not.toHaveBeenCalled();

    // 2. Notification update for an off-page notification does not prepend to inbox and falls back to invalidation.
    manager.applyEvent({
      kind: "notification.updated",
      cursor: "seq:11",
      notification: { id: "n_offpage", title: "Older off-page", read: true }
    });
    expect(queryClient.getQueryData<ListNotificationsResponse>(inboxKey)?.notifications?.map((n) => n.id)).toEqual([
      "n1",
      "n2"
    ]);
    vi.advanceTimersByTime(150);
    expect(invalidateSpy.mock.calls.map((call) => call[0]?.queryKey)).toEqual([
      notificationsKeyPrefix
    ]);

    // 3. Mark-all-read (no event.notification payload) schedules invalidation of notificationsKeyPrefix.
    invalidateSpy.mockClear();
    manager.applyEvent({
      kind: "notification.updated",
      cursor: "seq:12"
    });
    vi.advanceTimersByTime(149);
    expect(invalidateSpy).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(invalidateSpy.mock.calls.map((call) => call[0]?.queryKey)).toEqual([
      notificationsKeyPrefix
    ]);

    manager.destroy();
    vi.useRealTimers();
  });

  it("patches single automationRun and checkRun detail caches in place and preserves queueReason when still queued", () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(automationRunKey("arun_detail_1"), {
      id: "arun_detail_1",
      status: "queued",
      queueReason: "Waiting for online runner matching linux-amd64"
    });
    queryClient.setQueryData(checkRunKey("run_detail_1"), {
      id: "run_detail_1",
      checkName: "web/build",
      status: "queued"
    });

    // Live watch event omits queueReason while run stays queued -> preserved.
    expect(
      patchAutomationRunCache(queryClient, {
        id: "arun_detail_1",
        status: "queued"
      })
    ).toBe(true);
    expect(queryClient.getQueryData(automationRunKey("arun_detail_1"))).toEqual({
      id: "arun_detail_1",
      status: "queued",
      queueReason: "Waiting for online runner matching linux-amd64"
    });

    // Transitioning to running updates detail cache directly.
    expect(
      patchAutomationRunCache(queryClient, {
        id: "arun_detail_1",
        status: "running"
      })
    ).toBe(true);
    expect(queryClient.getQueryData(automationRunKey("arun_detail_1"))).toEqual({
      id: "arun_detail_1",
      status: "running"
    });

    // Check detail cache patches directly.
    expect(
      patchCheckRunCache(queryClient, {
        id: "run_detail_1",
        checkName: "web/build",
        status: "passed"
      })
    ).toBe(true);
    expect(queryClient.getQueryData(checkRunKey("run_detail_1"))).toEqual({
      id: "run_detail_1",
      checkName: "web/build",
      status: "passed"
    });
  });

  it("tracks per-run (source, attempt, seq) high-water marks, sends logAfterSeq on reconnect, and resets cursor cleanly on source attempt change", async () => {
    vi.useFakeTimers();
    const queryClient = new QueryClient();
    const { watchEvents, streams } = createControlledWatchEvents();
    const manager = new LiveEventsManager({
      queryClient,
      api: { watchEvents },
      reconnectBaseMs: 1_000,
      reconnectMaxMs: 4_000,
      jitterRatio: 0,
      attachBrowserListeners: false
    });
    manager.setEnabled(true, "clerk:user_1");
    manager.setScope(Symbol("run"), {
      automationRunIds: ["arun_retry"],
      logRunIds: ["arun_retry"],
      logPriority: "foreground"
    });

    vi.advanceTimersByTime(100);
    expect(watchEvents).toHaveBeenCalledTimes(1);
    expect(streams[0].request.logAfterSeq).toBeUndefined();
    expect(manager.isLogRunAdmitted("arun_retry")).toBe(true);

    // Attempt 1 delivers stdout + stderr chunks up to seq 12.
    streams[0].push({
      kind: "run.log",
      runId: "arun_retry",
      logChunk: "attempt 1 out\n",
      logOffset: "10",
      logStream: "stdout",
      logSourceRunId: "run_chk_attempt1",
      logSourceKind: "check",
      logSourceAttempt: 1,
      cursor: "seq:10"
    });
    streams[0].push({
      kind: "run.log",
      runId: "arun_retry",
      logChunk: "attempt 1 err\n",
      logOffset: "12",
      logStream: "stderr",
      logSourceRunId: "run_chk_attempt1",
      logSourceKind: "check",
      logSourceAttempt: 1,
      cursor: "seq:12"
    });
    await flushMicrotasks();

    expect(manager.getLogCursor("arun_retry")).toEqual({
      sourceRunId: "run_chk_attempt1",
      sourceKind: "check",
      sourceAttempt: 1,
      seq: 12
    });
    expect(manager.getAccumulatedRunLogs("arun_retry")).toEqual([
      {
        chunk: "attempt 1 out\n",
        seq: "10",
        stream: "stdout",
        sourceRunId: "run_chk_attempt1",
        sourceKind: "check",
        sourceAttempt: 1
      },
      {
        chunk: "attempt 1 err\n",
        seq: "12",
        stream: "stderr",
        sourceRunId: "run_chk_attempt1",
        sourceKind: "check",
        sourceAttempt: 1
      }
    ]);

    // Disconnect -> reconnect sends logAfterSeq: { arun_retry: "12" }!
    streams[0].fail(new Error("transient drop"));
    await flushMicrotasks();
    vi.advanceTimersByTime(1_000);
    expect(watchEvents).toHaveBeenCalledTimes(2);
    expect(streams[1].request.logAfterSeq).toEqual({ arun_retry: "12" });

    // Linked check retries on attempt 2 with a fresh sequence space starting at seq 1.
    streams[1].push({
      kind: "run.log",
      runId: "arun_retry",
      logChunk: "attempt 2 fresh\n",
      logOffset: "1",
      logStream: "stdout",
      logSourceRunId: "run_chk_attempt2",
      logSourceKind: "check",
      logSourceAttempt: 2,
      cursor: "seq:13"
    });
    // Late stale chunk from attempt 1 must be ignored and never rewind cursor!
    streams[1].push({
      kind: "run.log",
      runId: "arun_retry",
      logChunk: "stale attempt 1\n",
      logOffset: "99",
      logStream: "stdout",
      logSourceRunId: "run_chk_attempt1",
      logSourceKind: "check",
      logSourceAttempt: 1,
      cursor: "seq:14"
    });
    await flushMicrotasks();

    expect(manager.getLogCursor("arun_retry")).toEqual({
      sourceRunId: "run_chk_attempt2",
      sourceKind: "check",
      sourceAttempt: 2,
      seq: 1
    });
    expect(manager.getAccumulatedRunLogs("arun_retry").map((e) => e.chunk)).toEqual([
      "attempt 2 fresh\n"
    ]);

    // Next reconnect sends logAfterSeq: { arun_retry: "1" }, NOT old attempt 1's "12" or stale "99"!
    streams[1].fail(new Error("drop 2"));
    await flushMicrotasks();
    vi.advanceTimersByTime(1_000);
    expect(watchEvents).toHaveBeenCalledTimes(3);
    expect(streams[2].request.logAfterSeq).toEqual({ arun_retry: "1" });

    manager.destroy();
    vi.useRealTimers();
  });

  it("handles account.automations.updated and resync via debounced account invalidation without blindly mutating filtered feed caches", async () => {
    vi.useFakeTimers();
    const queryClient = new QueryClient();
    const filteredFeedKey = workflowRunsFeedKey({
      account: "gitslice",
      status: "failed",
      limit: 25
    });
    const initialPages = {
      pages: [{ runs: [{ id: "arun_existing_failed", status: "failed" }], nextCursor: "" }],
      pageParams: [""]
    };
    queryClient.setQueryData(filteredFeedKey, initialPages);

    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries").mockResolvedValue();
    const { watchEvents, streams } = createControlledWatchEvents();
    const manager = new LiveEventsManager({
      queryClient,
      api: { watchEvents },
      invalidationDebounceMs: 150,
      attachBrowserListeners: false
    });
    manager.setEnabled(true, "clerk:user_1");
    manager.setScope(Symbol("hub"), { accountAutomations: ["gitslice"] });

    vi.advanceTimersByTime(100);
    expect(watchEvents).toHaveBeenCalledTimes(1);
    expect(streams[0].request.accountAutomations).toEqual(["gitslice"]);

    // Incoming succeeded run must NOT be inserted into a `status: "failed"` filtered feed cache.
    streams[0].push({
      kind: "account.automations.updated",
      account: "gitslice",
      runId: "arun_succeeded_unrelated",
      cursor: "seq:200",
      automationRun: {
        id: "arun_succeeded_unrelated",
        account: "gitslice",
        automationId: "web/build",
        status: "succeeded"
      }
    });
    await flushMicrotasks();

    expect(queryClient.getQueryData(filteredFeedKey)).toEqual(initialPages);

    // Debounced invalidations fire for the account's runs feed & catalog summaries.
    vi.advanceTimersByTime(150);
    const invalidatedKeys = invalidateSpy.mock.calls.map((call) => call[0]?.queryKey);
    expect(invalidatedKeys).toContainEqual(workflowRunsFeedAccountKeyPrefix("gitslice"));
    expect(invalidatedKeys).toContainEqual(accountWorkflowsCatalogAccountKeyPrefix("gitslice"));

    // Resync invalidates accountAutomations scopes too.
    invalidateSpy.mockClear();
    manager.applyEvent({ kind: "resync", cursor: "seq:201" });
    vi.advanceTimersByTime(150);
    const resyncKeys = invalidateSpy.mock.calls.map((call) => call[0]?.queryKey);
    expect(resyncKeys).toContainEqual(workflowRunsFeedAccountKeyPrefix("gitslice"));
    expect(resyncKeys).toContainEqual(accountWorkflowsCatalogAccountKeyPrefix("gitslice"));
    expect(resyncKeys).toContainEqual(automationRunsOfAccountKeyPrefix("gitslice"));

    manager.destroy();
    vi.useRealTimers();
  });

  it("invalidates workInbox on changeset.* notifications and active-inbox check/review updates", () => {
    vi.useFakeTimers();
    const queryClient = new QueryClient();
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries").mockResolvedValue();
    const manager = new LiveEventsManager({
      queryClient,
      invalidationDebounceMs: 150,
      attachBrowserListeners: false
    });

    // Non-changeset notification does not needlessly invalidate workInbox.
    manager.applyEvent({
      kind: "notification.created",
      notification: {
        id: "n_auto_1",
        kind: "automation.run.succeeded",
        title: "deploy succeeded",
        read: false
      }
    });
    vi.advanceTimersByTime(150);
    expect(invalidateSpy).not.toHaveBeenCalled();

    // Changeset submitted notification immediately schedules workInbox + changeset detail invalidation.
    manager.applyEvent({
      kind: "notification.created",
      notification: {
        id: "n_land_161",
        kind: "changeset.submitted",
        changesetId: "cs_161",
        title: "slices landed #161",
        href: "/cs/161",
        read: false
      }
    });
    vi.advanceTimersByTime(150);
    const notifKeys = invalidateSpy.mock.calls.map((call) => call[0]?.queryKey);
    expect(notifKeys).toContainEqual(workInboxKeyPrefix);
    expect(notifKeys).toContainEqual(allChangesetsListKeyPrefix);
    expect(notifKeys).toContainEqual(changesetKey("cs_161"));

    // check.updated without an active workInbox observer does NOT trigger extra workInbox refetches.
    invalidateSpy.mockClear();
    manager.applyEvent({
      kind: "check.updated",
      changesetId: "cs_161",
      checkRun: { id: "chk_1", changesetId: "cs_161", status: "passed" }
    });
    vi.advanceTimersByTime(150);
    expect(invalidateSpy.mock.calls.map((call) => call[0]?.queryKey)).not.toContainEqual(workInboxKeyPrefix);

    // When a workInbox query is actively observed (Home page mounted), check.updated and review.updated refresh it.
    const observer = new QueryObserver(queryClient, {
      queryKey: [...workInboxKeyPrefix, "changesets", "nic"],
      queryFn: async () => ({ changesets: [] }),
      enabled: true
    });
    const unsubscribe = observer.subscribe(() => undefined);

    invalidateSpy.mockClear();
    manager.applyEvent({
      kind: "check.updated",
      changesetId: "cs_161",
      checkRun: { id: "chk_1", changesetId: "cs_161", status: "passed" }
    });
    vi.advanceTimersByTime(150);
    expect(invalidateSpy.mock.calls.map((call) => call[0]?.queryKey)).toContainEqual(workInboxKeyPrefix);

    invalidateSpy.mockClear();
    manager.applyEvent({ kind: "review.updated", changesetId: "cs_161" });
    vi.advanceTimersByTime(150);
    expect(invalidateSpy.mock.calls.map((call) => call[0]?.queryKey)).toContainEqual(workInboxKeyPrefix);

    unsubscribe();
    observer.destroy();
    manager.destroy();
    vi.useRealTimers();
  });
});
