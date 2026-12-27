import type { QueryClient } from "@tanstack/react-query";

import type {
  AgentDaemon,
  AutomationRun,
  AutomationRunLog,
  CheckRun,
  GetDaemonStatsResponse,
  ListNotificationsResponse,
  Notification
} from "../../api/types";
import {
  automationRunKey,
  automationRunStepsKey,
  automationRunsOfKeyPrefix
} from "../../queries/automations";
import {
  automationRunLogsKey,
  automationRunsAllKeyPrefix,
  checkRunKey,
  checkRunsAllKeyPrefix
} from "../../queries/checks";
import { notificationsKeyPrefix } from "../../queries/notifications";
import { runnersKey } from "../../queries/runners";
import { shortChangesetId } from "../objectId";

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
