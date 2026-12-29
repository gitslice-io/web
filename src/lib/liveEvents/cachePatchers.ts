import type { QueryClient } from "@tanstack/react-query";

import type {
  CheckVerdict,
  GetRunnerStatsResponse,
  ListChecksResponse,
  ListNotificationsResponse,
  Notification,
  Runner,
  WorkflowRun,
  WorkflowRunLog
} from "../../api/types";
import { changesetRunsAllKeyPrefix, checksAllKeyPrefix } from "../../queries/checks";
import { notificationsKeyPrefix } from "../../queries/notifications";
import { runnersKey } from "../../queries/runners";
import {
  workflowRunKey,
  workflowRunLogsKey,
  workflowRunStepsKey,
  workflowRunsOfKeyPrefix
} from "../../queries/workflows";
import { shortChangesetId } from "../objectId";
import {
  appendLiveChunkToAccumulator,
  createEmptyRunLogAccumulator,
  normalizeExecutionEpoch,
  reconcileDurableLogsInAccumulator,
  type AccumulatedRunLogEntry
} from "./logAccumulator";

export function matchesChangesetId(a: string | undefined, b: string | undefined): boolean {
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
 * Patches matching `CheckService.ListChecks` caches in place when a
 * `check.updated` WatchEvent carries a `CheckVerdict`.
 */
export function patchCheckVerdictCache(
  queryClient: QueryClient,
  verdict: CheckVerdict,
  fallbackChangesetId?: string
): boolean {
  const csId = (verdict.changesetId || fallbackChangesetId || "").trim();
  const checkKey = (verdict.checkKey ?? "").trim();
  if (!csId || !checkKey) {
    return false;
  }
  let patched = false;
  const queries = queryClient.getQueryCache().findAll({ queryKey: checksAllKeyPrefix });
  for (const query of queries) {
    const key = query.queryKey;
    const cachedCsId = typeof key[1] === "string" ? key[1] : "";
    const cachedPsId = typeof key[2] === "string" ? key[2] : "";
    if (!matchesChangesetId(cachedCsId, csId)) {
      continue;
    }
    if (cachedPsId && verdict.patchsetId && cachedPsId !== verdict.patchsetId) {
      continue;
    }
    const prev = queryClient.getQueryData<ListChecksResponse>(key);
    if (!prev) {
      continue;
    }
    if (
      prev.requirementSetId &&
      verdict.requirementSetId &&
      prev.requirementSetId !== verdict.requirementSetId
    ) {
      continue;
    }
    const list = prev.checks ?? [];
    const existingIndex = list.findIndex((item) => item.checkKey === checkKey);
    let nextList: CheckVerdict[];
    if (existingIndex >= 0) {
      nextList = list.slice();
      nextList[existingIndex] = verdict;
    } else {
      nextList = [...list, verdict];
    }
    queryClient.setQueryData<ListChecksResponse>(key, {
      ...prev,
      checks: nextList
    });
    patched = true;
  }
  return patched;
}

/**
 * Patches matching workflowRun, changesetRuns, workflowRunSteps, and
 * workflowRunsOf caches in place.
 */
export function patchWorkflowRunCache(
  queryClient: QueryClient,
  run: WorkflowRun,
  fallbackChangesetId?: string
): boolean {
  const csId = (run.changesetId || fallbackChangesetId || "").trim();
  const runId = (run.id ?? "").trim();
  const parentRunId = (run.parentRunId ?? "").trim();
  let patched = false;

  // 0. Single workflow run detail cache: ["workflowRun", runId]
  if (runId) {
    const detailKey = workflowRunKey(runId);
    const prevDetail = queryClient.getQueryData<WorkflowRun>(detailKey);
    if (prevDetail) {
      let mergedRun: WorkflowRun =
        (run.phase ?? "").toLowerCase() === "queued" && !run.queueReason && prevDetail.queueReason
          ? { ...run, queueReason: prevDetail.queueReason }
          : run;
      if (
        (!mergedRun.pipelineSteps || mergedRun.pipelineSteps.length === 0) &&
        prevDetail.pipelineSteps &&
        prevDetail.pipelineSteps.length > 0
      ) {
        mergedRun = { ...mergedRun, pipelineSteps: prevDetail.pipelineSteps };
      }
      if (!mergedRun.allowedActions && prevDetail.allowedActions) {
        mergedRun = { ...mergedRun, allowedActions: prevDetail.allowedActions };
      }
      queryClient.setQueryData<WorkflowRun>(detailKey, mergedRun);
      patched = true;
    }
  }

  // 1. Changeset/patchset workflow runs cache: ["changesetRuns", changesetId, patchsetId]
  if (csId) {
    const csQueries = queryClient.getQueryCache().findAll({ queryKey: changesetRunsAllKeyPrefix });
    for (const query of csQueries) {
      const cachedCsId = typeof query.queryKey[1] === "string" ? query.queryKey[1] : "";
      const cachedPsId = typeof query.queryKey[2] === "string" ? query.queryKey[2] : "";
      if (!matchesChangesetId(cachedCsId, csId)) {
        continue;
      }
      if (cachedPsId && run.patchsetId && cachedPsId !== run.patchsetId) {
        continue;
      }
      const prev = queryClient.getQueryData<WorkflowRun[]>(query.queryKey);
      if (!Array.isArray(prev)) {
        continue;
      }
      const existingIndex = runId ? prev.findIndex((item) => item.id === runId) : -1;
      if (existingIndex >= 0) {
        const next = prev.slice();
        next[existingIndex] = run;
        queryClient.setQueryData<WorkflowRun[]>(query.queryKey, next);
        patched = true;
      } else if (!parentRunId) {
        queryClient.setQueryData<WorkflowRun[]>(query.queryKey, [run, ...prev]);
        patched = true;
      }
    }
  }

  // 2. Pipeline child steps cache: ["workflowRunSteps", parentRunId]
  if (parentRunId) {
    const stepsKey = workflowRunStepsKey(parentRunId);
    const prevSteps = queryClient.getQueryData<WorkflowRun[]>(stepsKey);
    if (Array.isArray(prevSteps)) {
      const existingIndex = runId ? prevSteps.findIndex((item) => item.id === runId) : -1;
      let nextSteps: WorkflowRun[];
      if (existingIndex >= 0) {
        nextSteps = prevSteps.slice();
        nextSteps[existingIndex] = run;
      } else {
        nextSteps = [...prevSteps, run].sort((a, b) => (a.stepIndex ?? 0) - (b.stepIndex ?? 0));
      }
      queryClient.setQueryData<WorkflowRun[]>(stepsKey, nextSteps);
      patched = true;
    }
  }

  // 3. Workflow card history cache: ["workflowRunsOf", account, workflowId]
  const runsOfQueries = queryClient.getQueryCache().findAll({ queryKey: workflowRunsOfKeyPrefix });
  for (const query of runsOfQueries) {
    const cachedAccount = typeof query.queryKey[1] === "string" ? query.queryKey[1] : "";
    const cachedWorkflowId = typeof query.queryKey[2] === "string" ? query.queryKey[2] : "";
    if (run.account && cachedAccount && run.account !== cachedAccount) {
      continue;
    }
    if (cachedWorkflowId && run.workflowId && run.workflowId !== cachedWorkflowId) {
      continue;
    }
    const prev = queryClient.getQueryData<WorkflowRun[]>(query.queryKey);
    if (!Array.isArray(prev)) {
      continue;
    }
    const existingIndex = runId ? prev.findIndex((item) => item.id === runId) : -1;
    if (existingIndex >= 0) {
      const next = prev.slice();
      next[existingIndex] = run;
      queryClient.setQueryData<WorkflowRun[]>(query.queryKey, next);
      patched = true;
    } else if (
      !parentRunId &&
      run.workflowId &&
      (!cachedWorkflowId || cachedWorkflowId === run.workflowId)
    ) {
      const maxLen = Math.max(prev.length, 5);
      queryClient.setQueryData<WorkflowRun[]>(query.queryKey, [run, ...prev].slice(0, maxLen));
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
  runner: Runner,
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

    // Runner stats detail cache: ["runners", "stats", runnerId, window]
    if (key[1] === "stats") {
      if (key[2] !== runnerId) {
        continue;
      }
      const prev = queryClient.getQueryData<GetRunnerStatsResponse>(key);
      if (!prev) {
        continue;
      }
      queryClient.setQueryData<GetRunnerStatsResponse>(key, {
        ...prev,
        runner
      });
      patched = true;
      continue;
    }

    const prev = queryClient.getQueryData<Runner[]>(key);
    if (!Array.isArray(prev)) {
      continue;
    }
    const existingIndex = prev.findIndex((item) => item.id === runnerId);
    if (existingIndex >= 0) {
      const next = prev.slice();
      next[existingIndex] = runner;
      queryClient.setQueryData<Runner[]>(key, next);
      patched = true;
      continue;
    }

    // Add newly connected runner to global list or matching account list.
    if (key.length === 1) {
      queryClient.setQueryData<Runner[]>(key, [...prev, runner]);
      patched = true;
    } else if (key[1] === "forAccount") {
      const targetAccount = typeof key[2] === "string" ? key[2] : "";
      const exposedToTarget = (runner.exposedTo ?? []).some((ref) => ref.account === targetAccount);
      if (targetAccount && (account === targetAccount || exposedToTarget)) {
        queryClient.setQueryData<Runner[]>(key, [...prev, runner]);
        patched = true;
      }
    }
  }

  return patched;
}

export interface PatchRunLogMeta {
  stream?: string;
  executionEpoch?: number;
}

/**
 * Appends a live log chunk into the cached `WorkflowRunLog[]` entry using the
 * unified epoch- and sequence-aware log accumulator.
 */
export function patchRunLogCache(
  queryClient: QueryClient,
  runId: string,
  chunk: string,
  seq?: string,
  timestamp?: string,
  meta?: PatchRunLogMeta
): boolean {
  const trimmedRunId = runId.trim();
  if (!trimmedRunId || !chunk) {
    return false;
  }
  const key = workflowRunLogsKey(trimmedRunId);
  const prev = queryClient.getQueryData<AccumulatedRunLogEntry[]>(key);
  if (!Array.isArray(prev)) {
    return false;
  }

  let acc = createEmptyRunLogAccumulator();
  if (prev.length > 0) {
    const lastEpoch = [...prev]
      .reverse()
      .map((entry) => normalizeExecutionEpoch(entry.executionEpoch))
      .find((ep) => ep > 0);
    if (lastEpoch) {
      acc = {
        ...acc,
        hasBoundEpoch: true,
        executionEpoch: lastEpoch
      };
    }
    acc = reconcileDurableLogsInAccumulator(acc, prev);
  }

  const result = appendLiveChunkToAccumulator(acc, {
    chunk,
    seq: (seq ?? "").trim(),
    timestamp: timestamp ?? "",
    stream: meta?.stream,
    executionEpoch: meta?.executionEpoch
  });
  if (!result.changed) {
    return false;
  }

  queryClient.setQueryData<WorkflowRunLog[]>(key, result.state.snapshot);
  return true;
}
