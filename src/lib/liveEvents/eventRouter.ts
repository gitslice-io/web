import type { QueryClient, QueryKey } from "@tanstack/react-query";

import type { WatchEvent } from "../../api/types";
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
} from "../../queries/changesets";
import {
  changesetRunsAllKeyPrefix,
  changesetRunsKeyPrefix,
  checksAllKeyPrefix,
  checksKeyPrefix
} from "../../queries/checks";
import { workInboxKeyPrefix } from "../../queries/inbox";
import {
  issueCommentsKey,
  issueCommentsSliceKeyPrefix,
  issueDetailSliceKeyPrefix,
  issueKey,
  issuesAccountKeyPrefix,
  issuesSliceKeyPrefix
} from "../../queries/issues";
import { notificationsKeyPrefix } from "../../queries/notifications";
import { releasesSliceKeyPrefix } from "../../queries/releases";
import { runnersKey } from "../../queries/runners";
import { sliceGitMirrorKey } from "../../queries/slices";
import {
  accountWorkflowsCatalogAccountKeyPrefix,
  workflowDetailAccountKeyPrefix,
  workflowRunArtifactsKey,
  workflowRunKey,
  workflowRunLogsKey,
  workflowRunStepsKey,
  workflowRunsFeedAccountKeyPrefix,
  workflowRunsFeedKeyPrefix,
  workflowRunsOfAccountKeyPrefix,
  workflowRunsOfKeyPrefix,
  workflowsCatalogKeyPrefix
} from "../../queries/workflows";
import { isWorkflowRunTerminal } from "../checkStatus";
import {
  matchesChangesetId,
  patchCheckVerdictCache,
  patchNotificationCache,
  patchRunLogCache,
  patchRunnerCache,
  patchWorkflowRunCache
} from "./cachePatchers";
import type { NormalizedWatchScope, RunLogEvent, RunLogGapEvent } from "./scope";

export interface WatchEventDispatchContext {
  queryClient: QueryClient;
  getMergedScope: () => NormalizedWatchScope;
  scheduleInvalidation: (queryKey: QueryKey) => void;
  notifyRunLogListeners: (event: RunLogEvent) => void;
  notifyRunLogGapListeners?: (event: RunLogGapEvent) => void;
  handleRunLog?: (event: RunLogEvent) => boolean | void;
  handleRunLogGap?: (event: RunLogGapEvent) => void;
}

function hasActiveWorkInboxQuery(queryClient: QueryClient): boolean {
  return queryClient.getQueryCache().findAll({ queryKey: workInboxKeyPrefix, type: "active" }).length > 0;
}

function scheduleChangesetDetailInvalidation(
  queryClient: QueryClient,
  csId: string,
  scheduleInvalidation: (queryKey: QueryKey) => void
): void {
  scheduleInvalidation(changesetKey(csId));
  const cached = queryClient.getQueryCache().findAll({ queryKey: changesetKeyPrefix });
  for (const query of cached) {
    const cachedId = typeof query.queryKey[1] === "string" ? query.queryKey[1] : "";
    if (cachedId && cachedId !== csId && matchesChangesetId(cachedId, csId)) {
      scheduleInvalidation(query.queryKey);
    }
  }
}

function scheduleMatchingChangesetScopedInvalidation(
  queryClient: QueryClient,
  allPrefix: QueryKey,
  csId: string,
  directKey: QueryKey,
  scheduleInvalidation: (queryKey: QueryKey) => void
): void {
  scheduleInvalidation(directKey);
  const cached = queryClient.getQueryCache().findAll({ queryKey: allPrefix });
  for (const query of cached) {
    const cachedId = typeof query.queryKey[1] === "string" ? query.queryKey[1] : "";
    if (cachedId && cachedId !== csId && matchesChangesetId(cachedId, csId)) {
      scheduleInvalidation(query.queryKey);
    }
  }
}

export function invalidateWatchedScopes(
  queryClient: QueryClient,
  scope: NormalizedWatchScope,
  scheduleInvalidation: (queryKey: QueryKey) => void
): void {
  if (scope.includeInbox) {
    scheduleInvalidation(notificationsKeyPrefix);
  }

  for (const csId of scope.changesetIds) {
    scheduleChangesetDetailInvalidation(queryClient, csId, scheduleInvalidation);
    scheduleMatchingChangesetScopedInvalidation(
      queryClient,
      checksAllKeyPrefix,
      csId,
      checksKeyPrefix(csId),
      scheduleInvalidation
    );
    scheduleMatchingChangesetScopedInvalidation(
      queryClient,
      changesetRunsAllKeyPrefix,
      csId,
      changesetRunsKeyPrefix(csId),
      scheduleInvalidation
    );
    scheduleMatchingChangesetScopedInvalidation(
      queryClient,
      reviewThreadsKeyPrefix,
      csId,
      reviewThreadsKey(csId),
      scheduleInvalidation
    );
    scheduleMatchingChangesetScopedInvalidation(
      queryClient,
      changesetReviewsKeyPrefix,
      csId,
      changesetReviewsKey(csId),
      scheduleInvalidation
    );
  }

  for (const ref of scope.sliceRefs) {
    scheduleInvalidation(changesetsListKeyPrefix(ref));
    scheduleInvalidation(accountChangesetsListKeyPrefix(ref.account));
    scheduleInvalidation(allChangesetsListKeyPrefix);
    scheduleInvalidation(issuesSliceKeyPrefix(ref.account, ref.slice));
    scheduleInvalidation(issuesAccountKeyPrefix(ref.account));
    scheduleInvalidation(issueDetailSliceKeyPrefix(ref.account, ref.slice));
    scheduleInvalidation(issueCommentsSliceKeyPrefix(ref.account, ref.slice));
    scheduleInvalidation(releasesSliceKeyPrefix(ref.account, ref.slice));
    scheduleInvalidation(sliceGitMirrorKey(ref));
    scheduleInvalidation(workflowRunsOfKeyPrefix);
    scheduleInvalidation(workInboxKeyPrefix);
  }

  if (scope.accountRunners.length > 0) {
    scheduleInvalidation(runnersKey);
  }

  for (const account of scope.accountWorkflows) {
    scheduleInvalidation(workflowRunsFeedAccountKeyPrefix(account));
    scheduleInvalidation(accountWorkflowsCatalogAccountKeyPrefix(account));
    scheduleInvalidation(workflowRunsOfAccountKeyPrefix(account));
    scheduleInvalidation(workflowDetailAccountKeyPrefix(account));
  }

  for (const runId of scope.runIds) {
    scheduleInvalidation(workflowRunKey(runId));
    scheduleInvalidation(workflowRunStepsKey(runId));
    scheduleInvalidation(changesetRunsAllKeyPrefix);
    scheduleInvalidation(workflowRunsOfKeyPrefix);
    if (queryClient.getQueryState(workflowRunArtifactsKey(runId))) {
      scheduleInvalidation(workflowRunArtifactsKey(runId));
    }
  }

  for (const runId of scope.logRunIds) {
    scheduleInvalidation(workflowRunLogsKey(runId));
  }
}

export function dispatchWatchEvent(event: WatchEvent, ctx: WatchEventDispatchContext): void {
  const { queryClient, scheduleInvalidation } = ctx;

  switch (event.kind) {
    case "heartbeat":
    case "snapshot":
      return;

    case "resync": {
      invalidateWatchedScopes(queryClient, ctx.getMergedScope(), scheduleInvalidation);
      return;
    }

    case "notification.created": {
      if (event.notification) {
        patchNotificationCache(queryClient, event.notification);
      } else {
        scheduleInvalidation(notificationsKeyPrefix);
      }
      const notifKind = (event.notification?.kind ?? "").trim().toLowerCase();
      const notifCsId = (event.notification?.changesetId || event.changesetId || "").trim();
      if (notifKind.startsWith("changeset.") || notifCsId) {
        if (notifCsId) {
          scheduleChangesetDetailInvalidation(queryClient, notifCsId, scheduleInvalidation);
        }
        scheduleInvalidation(allChangesetsListKeyPrefix);
        scheduleInvalidation(workInboxKeyPrefix);
      }
      return;
    }

    case "notification.updated": {
      if (event.notification) {
        if (!patchNotificationCache(queryClient, event.notification, { updateOnly: true })) {
          scheduleInvalidation(notificationsKeyPrefix);
        }
      } else {
        scheduleInvalidation(notificationsKeyPrefix);
      }
      return;
    }

    case "check.updated": {
      if (event.checkVerdict) {
        patchCheckVerdictCache(queryClient, event.checkVerdict, event.changesetId);
      } else if (event.changesetId) {
        scheduleMatchingChangesetScopedInvalidation(
          queryClient,
          checksAllKeyPrefix,
          event.changesetId,
          checksKeyPrefix(event.changesetId),
          scheduleInvalidation
        );
      }
      if ((event.checkVerdict || event.changesetId) && hasActiveWorkInboxQuery(queryClient)) {
        scheduleInvalidation(workInboxKeyPrefix);
      }
      return;
    }

    case "run.updated": {
      if (event.workflowRun) {
        patchWorkflowRunCache(queryClient, event.workflowRun, event.changesetId);
        if (
          event.workflowRun.id &&
          isWorkflowRunTerminal(event.workflowRun) &&
          queryClient.getQueryState(workflowRunArtifactsKey(event.workflowRun.id))
        ) {
          scheduleInvalidation(workflowRunArtifactsKey(event.workflowRun.id));
        }
      } else if (event.changesetId) {
        scheduleMatchingChangesetScopedInvalidation(
          queryClient,
          changesetRunsAllKeyPrefix,
          event.changesetId,
          changesetRunsKeyPrefix(event.changesetId),
          scheduleInvalidation
        );
      }
      if ((event.changesetId || event.workflowRun?.changesetId) && hasActiveWorkInboxQuery(queryClient)) {
        scheduleInvalidation(workInboxKeyPrefix);
      }
      return;
    }

    case "account.workflows.updated": {
      // Patch exact-match detail / changeset / card caches in place, but NEVER
      // blindly insert unrelated runs into filtered, cursor-paginated feed
      // caches — schedule debounced invalidations for the account's runs feed
      // and catalog summary instead.
      if (event.workflowRun) {
        patchWorkflowRunCache(queryClient, event.workflowRun, event.changesetId);
        if (
          event.workflowRun.id &&
          isWorkflowRunTerminal(event.workflowRun) &&
          queryClient.getQueryState(workflowRunArtifactsKey(event.workflowRun.id))
        ) {
          scheduleInvalidation(workflowRunArtifactsKey(event.workflowRun.id));
        }
      }
      const account = (event.account || event.workflowRun?.account || "").trim();
      if (account) {
        scheduleInvalidation(workflowRunsFeedAccountKeyPrefix(account));
        scheduleInvalidation(accountWorkflowsCatalogAccountKeyPrefix(account));
        scheduleInvalidation(workflowDetailAccountKeyPrefix(account));
      } else {
        scheduleInvalidation(workflowRunsFeedKeyPrefix);
        scheduleInvalidation(workflowsCatalogKeyPrefix);
      }
      return;
    }

    case "runner.updated": {
      if (event.runner) {
        patchRunnerCache(queryClient, event.runner, event.account);
      } else {
        scheduleInvalidation(runnersKey);
      }
      return;
    }

    case "run.log": {
      const runId = (event.runId || event.entityId || "").trim();
      const chunk = event.logChunk ?? "";
      const seq = event.logSeq ?? "";
      if (!runId || !chunk) {
        return;
      }
      const stream = (event.logStream ?? "").trim();
      const executionEpoch =
        typeof event.logExecutionEpoch === "number" &&
        Number.isFinite(event.logExecutionEpoch) &&
        event.logExecutionEpoch > 0
          ? Math.trunc(event.logExecutionEpoch)
          : 0;
      const payload: RunLogEvent = {
        runId,
        chunk,
        seq,
        timestamp: event.timestamp ?? "",
        ...(stream ? { stream } : {}),
        ...(executionEpoch > 0 ? { executionEpoch } : {})
      };
      let accepted = true;
      if (ctx.handleRunLog) {
        accepted = ctx.handleRunLog(payload) !== false;
      } else {
        patchRunLogCache(queryClient, runId, chunk, seq, event.timestamp, {
          stream,
          executionEpoch
        });
      }
      if (accepted) {
        ctx.notifyRunLogListeners(payload);
      }
      return;
    }

    case "run.log.gap": {
      const runId = (event.runId || event.entityId || "").trim();
      if (!runId) {
        return;
      }
      const payload: RunLogGapEvent = {
        runId,
        droppedThroughSeq: event.logGapDroppedThroughSeq ?? "0",
        reason: (event.logGapReason ?? "").trim() || "retention_window_trimmed",
        timestamp: event.timestamp ?? ""
      };
      ctx.handleRunLogGap?.(payload);
      ctx.notifyRunLogGapListeners?.(payload);
      scheduleInvalidation(workflowRunLogsKey(runId));
      return;
    }

    case "changeset.updated": {
      const csId = (event.changesetId || event.changeset?.id || event.entityId || "").trim();
      if (csId) {
        scheduleChangesetDetailInvalidation(queryClient, csId, scheduleInvalidation);
      }
      const slice = event.slice ?? event.changeset?.authoringSlice;
      if (slice?.account && slice.slice) {
        scheduleInvalidation(changesetsListKeyPrefix(slice));
        scheduleInvalidation(accountChangesetsListKeyPrefix(slice.account));
      } else if (event.account) {
        scheduleInvalidation(accountChangesetsListKeyPrefix(event.account));
      }
      scheduleInvalidation(allChangesetsListKeyPrefix);
      scheduleInvalidation(workInboxKeyPrefix);
      return;
    }

    case "review.updated": {
      const csId = (event.changesetId || event.entityId || "").trim();
      if (csId) {
        scheduleMatchingChangesetScopedInvalidation(
          queryClient,
          reviewThreadsKeyPrefix,
          csId,
          reviewThreadsKey(csId),
          scheduleInvalidation
        );
        scheduleMatchingChangesetScopedInvalidation(
          queryClient,
          changesetReviewsKeyPrefix,
          csId,
          changesetReviewsKey(csId),
          scheduleInvalidation
        );
        scheduleChangesetDetailInvalidation(queryClient, csId, scheduleInvalidation);
      }
      if (hasActiveWorkInboxQuery(queryClient)) {
        scheduleInvalidation(workInboxKeyPrefix);
      }
      return;
    }

    case "issue.updated": {
      const account = (event.slice?.account || event.account || "").trim();
      const slice = (event.slice?.slice || "").trim();
      if (account && slice) {
        scheduleInvalidation(issuesSliceKeyPrefix(account, slice));
        scheduleInvalidation(issuesAccountKeyPrefix(account));
        const issueNum = /^\d+$/.test((event.entityId ?? "").trim())
          ? Number(event.entityId!.trim())
          : Number.NaN;
        if (Number.isSafeInteger(issueNum) && issueNum > 0) {
          scheduleInvalidation(issueKey(account, slice, issueNum));
          scheduleInvalidation(issueCommentsKey(account, slice, issueNum));
        } else {
          scheduleInvalidation(issueDetailSliceKeyPrefix(account, slice));
          scheduleInvalidation(issueCommentsSliceKeyPrefix(account, slice));
        }
      } else if (account) {
        scheduleInvalidation(issuesAccountKeyPrefix(account));
      }
      return;
    }

    case "release.updated": {
      const account = (event.slice?.account || event.account || "").trim();
      const slice = (event.slice?.slice || "").trim();
      if (account && slice) {
        scheduleInvalidation(releasesSliceKeyPrefix(account, slice));
      }
      return;
    }

    case "mirror.updated": {
      const account = (event.slice?.account || event.account || "").trim();
      const slice = (event.slice?.slice || "").trim();
      if (account && slice) {
        scheduleInvalidation(sliceGitMirrorKey({ account, slice }));
      }
      return;
    }

    default:
      return;
  }
}
