import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  GetRunnerStatsResponse,
  ListChecksResponse,
  ListNotificationsResponse,
  Notification,
  Runner,
  WatchEvent,
  WatchEventsRequest,
  WorkflowRun,
  WorkflowRunLog
} from "../api/types";
import {
  accountChangesetsListKeyPrefix,
  allChangesetsListKeyPrefix,
  changesetKey,
  changesetReviewsKey,
  changesetsListKeyPrefix,
  reviewThreadsKey
} from "../queries/changesets";
import {
  changesetRunsAllKeyPrefix,
  changesetRunsKey,
  changesetRunsKeyPrefix,
  checksKey,
  checksKeyPrefix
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
  accountWorkflowsCatalogAccountKeyPrefix,
  workflowRunArtifactsKey,
  workflowRunKey,
  workflowRunLogsKey,
  workflowRunStepsKey,
  workflowRunsFeedAccountKeyPrefix,
  workflowRunsFeedKey,
  workflowRunsOfAccountKeyPrefix,
  workflowRunsOfKey,
  workflowRunsOfKeyPrefix
} from "../queries/workflows";
import {
  LiveEventsManager,
  mergeWatchScopes,
  mergeWatchScopesWithAdmission,
  normalizeWatchScope,
  patchCheckVerdictCache,
  patchNotificationCache,
  patchRunLogCache,
  patchRunnerCache,
  patchWorkflowRunCache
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
  it("deduplicates, sorts, and merges v2 scopes while honoring enabled=false", () => {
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
      logRunIds: ["run_9"],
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
      runIds: [],
      sliceRefs: [
        { account: "acme", slice: "api" },
        { account: "acme", slice: "web" }
      ],
      accountRunners: ["acme", "beta"],
      accountWorkflows: [],
      logRunIds: ["run_9"],
      includeInbox: true
    });
  });

  it("caps merged subscription counts to backend WatchEvents limits", () => {
    const merged = mergeWatchScopes([
      normalizeWatchScope({
        changesetIds: Array.from({ length: 50 }, (_, i) => `cs_${String(i).padStart(2, "0")}`),
        runIds: Array.from({ length: 30 }, (_, i) => `run_${String(i).padStart(2, "0")}`),
        sliceRefs: Array.from({ length: 25 }, (_, i) => ({
          account: "acme",
          slice: `s_${String(i).padStart(2, "0")}`
        })),
        accountRunners: Array.from({ length: 12 }, (_, i) => `org_${String(i).padStart(2, "0")}`),
        accountWorkflows: Array.from({ length: 12 }, (_, i) => `acct_${String(i).padStart(2, "0")}`),
        logRunIds: Array.from({ length: 12 }, (_, i) => `run_${String(i).padStart(2, "0")}`)
      })
    ]);

    expect(merged.changesetIds).toHaveLength(50);
    expect(merged.runIds).toHaveLength(14);
    expect(merged.changesetIds.length + merged.runIds.length).toBe(64);
    expect(merged.sliceRefs).toHaveLength(16);
    expect(merged.accountRunners).toHaveLength(8);
    expect(merged.accountWorkflows).toHaveLength(8);
    expect(merged.logRunIds).toHaveLength(8);
  });

  it("enforces explicit 8-log admission accounting, prioritizes foreground targets, and preserves existing slots on 9th normal subscriber", () => {
    const normalSlots = Array.from({ length: 8 }, (_, i) =>
      normalizeWatchScope({ logRunIds: [`run_n${i + 1}`] })
    );
    const ninthNormal = normalizeWatchScope({ logRunIds: ["run_0_ninth"] });

    const withNinth = mergeWatchScopesWithAdmission([...normalSlots, ninthNormal]);
    expect(withNinth.admittedLogRunIds).toHaveLength(8);
    expect(withNinth.admittedLogRunIds).not.toContain("run_0_ninth");
    expect(withNinth.droppedLogRunIds).toEqual(["run_0_ninth"]);

    const fgSlot = normalizeWatchScope({
      logRunIds: ["run_fg_primary"],
      logPriority: "foreground"
    });
    const withFg = mergeWatchScopesWithAdmission([...normalSlots, ninthNormal, fgSlot]);
    expect(withFg.admittedLogRunIds).toHaveLength(8);
    expect(withFg.admittedLogRunIds).toContain("run_fg_primary");
    expect(withFg.droppedLogRunIds).toEqual(["run_0_ninth", "run_n8"]);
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

    manager.setScope(slotBell, { includeInbox: true });
    manager.setScope(slotPage, {
      changesetIds: ["cs_abc"],
      sliceRefs: [{ account: "gitslice", slice: "web" }]
    });
    manager.setScope(slotPanel, { changesetIds: ["cs_abc"] });

    vi.advanceTimersByTime(99);
    expect(watchEvents).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(watchEvents).toHaveBeenCalledTimes(1);
    expect(streams[0].request).toEqual({
      changesetIds: ["cs_abc"],
      runIds: [],
      sliceRefs: [{ account: "gitslice", slice: "web" }],
      accountRunners: [],
      accountWorkflows: [],
      logRunIds: [],
      includeInbox: true,
      includeSnapshot: true
    });

    streams[0].push({ kind: "snapshot", cursor: "cur_1" });
    await flushMicrotasks();
    expect(manager.isConnected()).toBe(true);

    manager.removeScope(slotPanel);
    vi.advanceTimersByTime(500);
    expect(watchEvents).toHaveBeenCalledTimes(1);
    expect(streams[0].signal.aborted).toBe(false);

    manager.removeScope(slotPage);
    vi.advanceTimersByTime(99);
    expect(watchEvents).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(streams[0].signal.aborted).toBe(true);
    expect(watchEvents).toHaveBeenCalledTimes(2);
    expect(streams[1].request).toEqual({
      changesetIds: [],
      runIds: [],
      sliceRefs: [],
      accountRunners: [],
      accountWorkflows: [],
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

    streams[0].fail(new Error("network drop"));
    await flushMicrotasks();
    expect(manager.isConnected()).toBe(false);

    vi.advanceTimersByTime(999);
    expect(watchEvents).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(watchEvents).toHaveBeenCalledTimes(2);
    expect(streams[1].request.sinceCursor).toBe("cur_42");
    expect(streams[1].request.includeSnapshot).toBe(true);

    streams[1].fail(new Error("still unavailable"));
    await flushMicrotasks();
    vi.advanceTimersByTime(1_999);
    expect(watchEvents).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(1);
    expect(watchEvents).toHaveBeenCalledTimes(3);

    streams[2].push({ kind: "heartbeat", cursor: "cur_99" });
    await flushMicrotasks();
    expect(manager.isConnected()).toBe(true);

    manager.setEnabled(false, "");
    expect(streams[2].signal.aborted).toBe(true);
    expect(manager.isConnected()).toBe(false);
    expect(manager.getLastCursor()).toBe("");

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

    visibility = "hidden";
    visibilityTarget.dispatchEvent(new Event("visibilitychange"));
    vi.advanceTimersByTime(10_000);
    expect(streams[0].signal.aborted).toBe(false);
    visibility = "visible";
    visibilityTarget.dispatchEvent(new Event("visibilitychange"));
    vi.advanceTimersByTime(10_000);
    expect(streams[0].signal.aborted).toBe(false);
    expect(watchEvents).toHaveBeenCalledTimes(1);

    visibility = "hidden";
    visibilityTarget.dispatchEvent(new Event("visibilitychange"));
    vi.advanceTimersByTime(14_999);
    expect(streams[0].signal.aborted).toBe(false);
    vi.advanceTimersByTime(1);
    expect(streams[0].signal.aborted).toBe(true);
    expect(manager.isConnected()).toBe(false);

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

    streams[0].fail(new Error("transient disconnect"));
    await flushMicrotasks();
    vi.advanceTimersByTime(1_000);
    expect(watchEvents).toHaveBeenCalledTimes(2);
    expect(streams[1].request.sinceCursor).toBe("seq:42");
    expect(streams[1].request.includeSnapshot).toBe(true);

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
    expect(manager.getLastCursor()).toBe("");

    visibility = "hidden";
    visibilityTarget.dispatchEvent(new Event("visibilitychange"));
    vi.advanceTimersByTime(15_000);
    expect(streams[0].signal.aborted).toBe(true);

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

    patchNotificationCache(queryClient, created);
    const afterReplay = queryClient.getQueryData<ListNotificationsResponse>(inboxKey);
    expect(afterReplay?.notifications?.map((n) => n.id)).toEqual(["n2", "n1"]);
    expect(afterReplay?.unreadCount).toBe(2);
    expect(afterReplay?.actionableCount).toBe(3);

    patchNotificationCache(queryClient, { id: "n3", title: "Already read", read: true });
    const afterRead = queryClient.getQueryData<ListNotificationsResponse>(unreadKey);
    expect(afterRead?.notifications?.map((n) => n.id)).toEqual(["n2", "n1"]);
    expect(afterRead?.unreadCount).toBe(2);
  });

  it("patches checkVerdicts, workflowRuns, workflowRunSteps, workflowRunsOf, runners, and run logs in place", () => {
    const queryClient = new QueryClient();

    // CheckVerdicts cache (short handle matches canonical cs_ id)
    const verdictKey = checksKey("abcdef123456", "ps_1");
    queryClient.setQueryData<ListChecksResponse>(verdictKey, {
      requirementSetId: "rs_1",
      checks: [{ checkKey: "build", status: "running", patchsetId: "ps_1" }]
    });
    patchCheckVerdictCache(
      queryClient,
      {
        checkKey: "build",
        changesetId: "cs_abcdef123456",
        patchsetId: "ps_1",
        requirementSetId: "rs_1",
        status: "passed"
      },
      "cs_abcdef123456"
    );
    expect(queryClient.getQueryData<ListChecksResponse>(verdictKey)?.checks?.[0]?.status).toBe("passed");
    patchCheckVerdictCache(queryClient, {
      checkKey: "lint",
      changesetId: "cs_abcdef123456",
      patchsetId: "ps_1",
      requirementSetId: "rs_1",
      status: "running"
    });
    expect(
      queryClient.getQueryData<ListChecksResponse>(verdictKey)?.checks?.map((v) => v.checkKey)
    ).toEqual(["build", "lint"]);

    // Workflow runs + child pipeline steps + workflowRunsOf
    const csRunsKey = changesetRunsKey("cs_abcdef123456", "ps_1");
    const stepsKey = workflowRunStepsKey("run_parent");
    const cardKey = workflowRunsOfKey("gitslice", "web/build");
    queryClient.setQueryData<WorkflowRun[]>(csRunsKey, [
      {
        id: "run_parent",
        account: "gitslice",
        workflowId: "web/build",
        phase: "running",
        changesetId: "cs_abcdef123456",
        patchsetId: "ps_1"
      }
    ]);
    queryClient.setQueryData<WorkflowRun[]>(stepsKey, []);
    queryClient.setQueryData<WorkflowRun[]>(cardKey, [
      { id: "run_parent", account: "gitslice", workflowId: "web/build", phase: "running" }
    ]);

    patchWorkflowRunCache(queryClient, {
      id: "run_parent",
      account: "gitslice",
      workflowId: "web/build",
      phase: "completed",
      conclusion: "success",
      changesetId: "cs_abcdef123456",
      patchsetId: "ps_1"
    });
    expect(queryClient.getQueryData<WorkflowRun[]>(csRunsKey)?.[0]?.conclusion).toBe("success");
    expect(queryClient.getQueryData<WorkflowRun[]>(cardKey)?.[0]?.conclusion).toBe("success");

    patchWorkflowRunCache(queryClient, {
      id: "run_step_1",
      parentRunId: "run_parent",
      stepIndex: 1,
      phase: "running"
    });
    expect(queryClient.getQueryData<WorkflowRun[]>(stepsKey)?.map((s) => s.id)).toEqual(["run_step_1"]);

    // Runners list, forAccount, and runnerStats detail
    const forAccountKey = [...runnersKey, "forAccount", "gitslice"] as const;
    const statsKey = [...runnersKey, "stats", "runner_1", "24h"] as const;
    queryClient.setQueryData<Runner[]>(runnersKey, [
      { id: "runner_1", account: "gitslice", name: "t420", status: "offline" }
    ]);
    queryClient.setQueryData<Runner[]>(forAccountKey, [
      { id: "runner_1", account: "gitslice", name: "t420", status: "offline" }
    ]);
    queryClient.setQueryData<GetRunnerStatsResponse>(statsKey, {
      window: "24h",
      runner: { id: "runner_1", account: "gitslice", name: "t420", status: "offline" }
    });

    const onlineRunner: Runner = {
      id: "runner_1",
      account: "gitslice",
      name: "t420",
      status: "online",
      version: "0.9.5"
    };
    patchRunnerCache(queryClient, onlineRunner, "gitslice");
    expect(queryClient.getQueryData<Runner[]>(runnersKey)?.[0]?.status).toBe("online");
    expect(queryClient.getQueryData<Runner[]>(forAccountKey)?.[0]?.version).toBe("0.9.5");
    expect(queryClient.getQueryData<GetRunnerStatsResponse>(statsKey)?.runner?.status).toBe("online");

    // Run log patching with (executionEpoch, seq) deduplication
    const logKey = workflowRunLogsKey("run_parent");
    queryClient.setQueryData<WorkflowRunLog[]>(logKey, [
      { seq: "1", executionEpoch: 1, chunk: "line 1\n" }
    ]);
    expect(
      patchRunLogCache(queryClient, "run_parent", "line 1\n", "1", "", { executionEpoch: 1 })
    ).toBe(false);
    expect(
      patchRunLogCache(queryClient, "run_parent", "line 2\n", "2", "", { executionEpoch: 1 })
    ).toBe(true);
    expect(queryClient.getQueryData<WorkflowRunLog[]>(logKey)?.map((l) => l.chunk)).toEqual([
      "line 1\n",
      "line 2\n"
    ]);
  });

  it("coalesces bursts of relational events into debounced 150ms invalidateQueries calls", () => {
    vi.useFakeTimers();
    const queryClient = new QueryClient();
    queryClient.setQueryData(changesetKey("abcdef123456"), { id: "cs_abcdef123456" });
    queryClient.setQueryData(reviewThreadsKey("abcdef123456"), []);
    queryClient.setQueryData(changesetReviewsKey("abcdef123456"), []);

    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries").mockResolvedValue();
    const manager = new LiveEventsManager({
      queryClient,
      invalidationDebounceMs: 150,
      attachBrowserListeners: false
    });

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

    const logListener = vi.fn();
    manager.subscribeRunLogs("run_1", logListener);
    manager.applyEvent({
      kind: "run.log",
      runId: "run_1",
      logChunk: "hello\n",
      logSeq: "1",
      logExecutionEpoch: 1,
      logStream: "stdout"
    });
    expect(logListener).toHaveBeenCalledWith({
      runId: "run_1",
      chunk: "hello\n",
      seq: "1",
      timestamp: "",
      stream: "stdout",
      executionEpoch: 1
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

    const uniqueCount = new Set(invalidatedKeys.map((k) => JSON.stringify(k))).size;
    expect(invalidatedKeys.length).toBe(uniqueCount);

    manager.destroy();
    vi.useRealTimers();
  });

  it("handles resync events by scheduling debounced invalidations for all active watched scopes", () => {
    vi.useFakeTimers();
    const queryClient = new QueryClient();
    queryClient.setQueryData(changesetKey("abcdef123456"), { id: "cs_abcdef123456" });
    queryClient.setQueryData(checksKey("abcdef123456", "ps_1"), { checks: [] });
    queryClient.setQueryData(changesetRunsKey("abcdef123456", "ps_1"), []);
    queryClient.setQueryData(reviewThreadsKey("abcdef123456"), []);
    queryClient.setQueryData(changesetReviewsKey("abcdef123456"), []);
    queryClient.setQueryData(workflowRunArtifactsKey("run_parent"), []);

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
      runIds: ["run_parent"],
      logRunIds: ["run_live"]
    });

    manager.applyEvent({ kind: "resync", cursor: "seq:500" });
    expect(manager.getLastCursor()).toBe("seq:500");

    vi.advanceTimersByTime(149);
    expect(invalidateSpy).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    const invalidatedKeys = invalidateSpy.mock.calls.map((call) => call[0]?.queryKey);

    expect(invalidatedKeys).toContainEqual(notificationsKeyPrefix);
    expect(invalidatedKeys).toContainEqual(changesetKey("cs_abcdef123456"));
    expect(invalidatedKeys).toContainEqual(changesetKey("abcdef123456"));
    expect(invalidatedKeys).toContainEqual(checksKeyPrefix("cs_abcdef123456"));
    expect(invalidatedKeys).toContainEqual(checksKey("abcdef123456", "ps_1"));
    expect(invalidatedKeys).toContainEqual(changesetRunsKeyPrefix("cs_abcdef123456"));
    expect(invalidatedKeys).toContainEqual(changesetRunsKey("abcdef123456", "ps_1"));
    expect(invalidatedKeys).toContainEqual(reviewThreadsKey("cs_abcdef123456"));
    expect(invalidatedKeys).toContainEqual(reviewThreadsKey("abcdef123456"));
    expect(invalidatedKeys).toContainEqual(changesetReviewsKey("cs_abcdef123456"));
    expect(invalidatedKeys).toContainEqual(changesetReviewsKey("abcdef123456"));
    expect(invalidatedKeys).toContainEqual(changesetsListKeyPrefix({ account: "gitslice", slice: "web" }));
    expect(invalidatedKeys).toContainEqual(accountChangesetsListKeyPrefix("gitslice"));
    expect(invalidatedKeys).toContainEqual(allChangesetsListKeyPrefix);
    expect(invalidatedKeys).toContainEqual(issuesSliceKeyPrefix("gitslice", "web"));
    expect(invalidatedKeys).toContainEqual(issuesAccountKeyPrefix("gitslice"));
    expect(invalidatedKeys).toContainEqual(issueDetailSliceKeyPrefix("gitslice", "web"));
    expect(invalidatedKeys).toContainEqual(issueCommentsSliceKeyPrefix("gitslice", "web"));
    expect(invalidatedKeys).toContainEqual(releasesSliceKeyPrefix("gitslice", "web"));
    expect(invalidatedKeys).toContainEqual(sliceGitMirrorKey({ account: "gitslice", slice: "web" }));
    expect(invalidatedKeys).toContainEqual(workflowRunsOfKeyPrefix);
    expect(invalidatedKeys).toContainEqual(workInboxKeyPrefix);
    expect(invalidatedKeys).toContainEqual(runnersKey);
    expect(invalidatedKeys).toContainEqual(workflowRunKey("run_parent"));
    expect(invalidatedKeys).toContainEqual(workflowRunStepsKey("run_parent"));
    expect(invalidatedKeys).toContainEqual(changesetRunsAllKeyPrefix);
    expect(invalidatedKeys).toContainEqual(workflowRunArtifactsKey("run_parent"));
    expect(invalidatedKeys).toContainEqual(workflowRunLogsKey("run_live"));

    const uniqueCount = new Set(invalidatedKeys.map((k) => JSON.stringify(k))).size;
    expect(invalidatedKeys.length).toBe(uniqueCount);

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

    manager.applyEvent({
      kind: "notification.updated",
      cursor: "seq:10",
      notification: { id: "n1", title: "First", read: true }
    });
    expect(queryClient.getQueryData<ListNotificationsResponse>(inboxKey)?.unreadCount).toBe(1);
    expect(queryClient.getQueryData<ListNotificationsResponse>(inboxKey)?.actionableCount).toBe(2);

    vi.advanceTimersByTime(200);
    expect(invalidateSpy).not.toHaveBeenCalled();

    manager.applyEvent({
      kind: "notification.updated",
      cursor: "seq:11",
      notification: { id: "n_offpage", title: "Older off-page", read: true }
    });
    expect(
      queryClient.getQueryData<ListNotificationsResponse>(inboxKey)?.notifications?.map((n) => n.id)
    ).toEqual(["n1", "n2"]);
    vi.advanceTimersByTime(150);
    expect(invalidateSpy.mock.calls.map((call) => call[0]?.queryKey)).toEqual([
      notificationsKeyPrefix
    ]);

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

  it("patches single workflowRun detail cache in place and preserves queueReason when still queued", () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(workflowRunKey("run_detail_1"), {
      id: "run_detail_1",
      phase: "queued",
      queueReason: "Waiting for online runner matching linux-amd64"
    });

    expect(
      patchWorkflowRunCache(queryClient, {
        id: "run_detail_1",
        phase: "queued"
      })
    ).toBe(true);
    expect(queryClient.getQueryData(workflowRunKey("run_detail_1"))).toEqual({
      id: "run_detail_1",
      phase: "queued",
      queueReason: "Waiting for online runner matching linux-amd64"
    });

    expect(
      patchWorkflowRunCache(queryClient, {
        id: "run_detail_1",
        phase: "running"
      })
    ).toBe(true);
    expect(queryClient.getQueryData(workflowRunKey("run_detail_1"))).toEqual({
      id: "run_detail_1",
      phase: "running"
    });
  });

  it("tracks per-run (executionEpoch, seq) high-water marks, handles run.log.gap, sends logAfterSeq on reconnect, and fences stale epochs", async () => {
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
      runIds: ["run_retry"],
      logRunIds: ["run_retry"],
      logPriority: "foreground"
    });

    vi.advanceTimersByTime(100);
    expect(watchEvents).toHaveBeenCalledTimes(1);
    expect(streams[0].request.logAfterSeq).toBeUndefined();
    expect(manager.isLogRunAdmitted("run_retry")).toBe(true);

    const gapListener = vi.fn();
    manager.subscribeRunLogGaps("run_retry", gapListener);

    // Epoch 1 delivers stdout + stderr chunks up to seq 12.
    streams[0].push({
      kind: "run.log",
      runId: "run_retry",
      logChunk: "epoch 1 out\n",
      logSeq: "10",
      logStream: "stdout",
      logExecutionEpoch: 1,
      cursor: "seq:10"
    });
    streams[0].push({
      kind: "run.log",
      runId: "run_retry",
      logChunk: "epoch 1 err\n",
      logSeq: "12",
      logStream: "stderr",
      logExecutionEpoch: 1,
      cursor: "seq:12"
    });
    streams[0].push({
      kind: "run.log.gap",
      runId: "run_retry",
      logGapDroppedThroughSeq: "20",
      logGapReason: "buffer_overflow",
      cursor: "seq:13"
    });
    await flushMicrotasks(12);

    expect(manager.getLogCursor("run_retry")).toEqual({
      executionEpoch: 1,
      seq: 20
    });
    expect(manager.getRunLogGap("run_retry")).toEqual({
      droppedThroughSeq: 20,
      reason: "buffer_overflow"
    });
    expect(gapListener).toHaveBeenCalledWith({
      runId: "run_retry",
      droppedThroughSeq: "20",
      reason: "buffer_overflow",
      timestamp: ""
    });
    expect(manager.getAccumulatedRunLogs("run_retry")).toEqual([
      {
        chunk: "epoch 1 out\n",
        seq: "10",
        stream: "stdout",
        executionEpoch: 1
      },
      {
        chunk: "epoch 1 err\n",
        seq: "12",
        stream: "stderr",
        executionEpoch: 1
      }
    ]);

    // Disconnect -> reconnect sends logAfterSeq: { run_retry: "20" } (advanced through gap)!
    streams[0].fail(new Error("transient drop"));
    await flushMicrotasks(12);
    vi.advanceTimersByTime(1_000);
    expect(watchEvents).toHaveBeenCalledTimes(2);
    expect(streams[1].request.logAfterSeq).toEqual({ run_retry: "20" });

    // Lease retry starts epoch 2 with a fresh sequence space starting at seq 1 (clears old gap too).
    streams[1].push({
      kind: "run.log",
      runId: "run_retry",
      logChunk: "epoch 2 fresh\n",
      logSeq: "1",
      logStream: "stdout",
      logExecutionEpoch: 2,
      cursor: "seq:14"
    });
    // Late stale chunk from epoch 1 must be ignored and never rewind cursor!
    streams[1].push({
      kind: "run.log",
      runId: "run_retry",
      logChunk: "stale epoch 1\n",
      logSeq: "99",
      logStream: "stdout",
      logExecutionEpoch: 1,
      cursor: "seq:15"
    });
    await flushMicrotasks();

    expect(manager.getLogCursor("run_retry")).toEqual({
      executionEpoch: 2,
      seq: 1
    });
    expect(manager.getRunLogGap("run_retry")).toBeNull();
    expect(manager.getAccumulatedRunLogs("run_retry").map((e) => e.chunk)).toEqual([
      "epoch 2 fresh\n"
    ]);

    // Next reconnect sends logAfterSeq: { run_retry: "1" }, NOT old epoch 1's "12" or stale "99"!
    streams[1].fail(new Error("drop 2"));
    await flushMicrotasks();
    vi.advanceTimersByTime(1_000);
    expect(watchEvents).toHaveBeenCalledTimes(3);
    expect(streams[2].request.logAfterSeq).toEqual({ run_retry: "1" });

    manager.destroy();
    vi.useRealTimers();
  });

  it("handles account.workflows.updated and resync via debounced account invalidation without blindly mutating filtered feed caches", async () => {
    vi.useFakeTimers();
    const queryClient = new QueryClient();
    const filteredFeedKey = workflowRunsFeedKey({
      account: "gitslice",
      conclusion: "failure",
      limit: 25
    });
    const initialPages = {
      pages: [
        { runs: [{ id: "run_existing_failed", phase: "completed", conclusion: "failure" }], nextCursor: "" }
      ],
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
    manager.setScope(Symbol("hub"), { accountWorkflows: ["gitslice"] });

    vi.advanceTimersByTime(100);
    expect(watchEvents).toHaveBeenCalledTimes(1);
    expect(streams[0].request.accountWorkflows).toEqual(["gitslice"]);

    // Incoming succeeded run must NOT be inserted into a `conclusion: "failure"` filtered feed cache.
    streams[0].push({
      kind: "account.workflows.updated",
      account: "gitslice",
      runId: "run_succeeded_unrelated",
      cursor: "seq:200",
      workflowRun: {
        id: "run_succeeded_unrelated",
        account: "gitslice",
        workflowId: "web/build",
        phase: "completed",
        conclusion: "success"
      }
    });
    await flushMicrotasks();

    expect(queryClient.getQueryData(filteredFeedKey)).toEqual(initialPages);

    vi.advanceTimersByTime(150);
    const invalidatedKeys = invalidateSpy.mock.calls.map((call) => call[0]?.queryKey);
    expect(invalidatedKeys).toContainEqual(workflowRunsFeedAccountKeyPrefix("gitslice"));
    expect(invalidatedKeys).toContainEqual(accountWorkflowsCatalogAccountKeyPrefix("gitslice"));

    invalidateSpy.mockClear();
    manager.applyEvent({ kind: "resync", cursor: "seq:201" });
    vi.advanceTimersByTime(150);
    const resyncKeys = invalidateSpy.mock.calls.map((call) => call[0]?.queryKey);
    expect(resyncKeys).toContainEqual(workflowRunsFeedAccountKeyPrefix("gitslice"));
    expect(resyncKeys).toContainEqual(accountWorkflowsCatalogAccountKeyPrefix("gitslice"));
    expect(resyncKeys).toContainEqual(workflowRunsOfAccountKeyPrefix("gitslice"));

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

    manager.applyEvent({
      kind: "notification.created",
      notification: {
        id: "n_wf_1",
        kind: "workflow.run.succeeded",
        title: "deploy succeeded",
        read: false
      }
    });
    vi.advanceTimersByTime(150);
    expect(invalidateSpy).not.toHaveBeenCalled();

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

    invalidateSpy.mockClear();
    manager.applyEvent({
      kind: "check.updated",
      changesetId: "cs_161",
      checkVerdict: { checkKey: "web/build", changesetId: "cs_161", status: "passed" }
    });
    vi.advanceTimersByTime(150);
    expect(invalidateSpy.mock.calls.map((call) => call[0]?.queryKey)).not.toContainEqual(
      workInboxKeyPrefix
    );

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
      checkVerdict: { checkKey: "web/build", changesetId: "cs_161", status: "passed" }
    });
    vi.advanceTimersByTime(150);
    expect(invalidateSpy.mock.calls.map((call) => call[0]?.queryKey)).toContainEqual(
      workInboxKeyPrefix
    );

    invalidateSpy.mockClear();
    manager.applyEvent({ kind: "review.updated", changesetId: "cs_161" });
    vi.advanceTimersByTime(150);
    expect(invalidateSpy.mock.calls.map((call) => call[0]?.queryKey)).toContainEqual(
      workInboxKeyPrefix
    );

    unsubscribe();
    observer.destroy();
    manager.destroy();
    vi.useRealTimers();
  });
});
