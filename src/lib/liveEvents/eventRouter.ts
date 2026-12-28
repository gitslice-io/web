import type { QueryClient, QueryKey } from "@tanstack/react-query";

import type { WatchEvent } from "../../api/types";
import {
  accountWorkflowsCatalogAccountKeyPrefix,
  automationRunKey,
  automationRunStepsKey,
  automationRunsOfAccountKeyPrefix,
  automationRunsOfKeyPrefix,
  workflowRunsFeedAccountKeyPrefix,
  workflowRunsFeedKeyPrefix,
  workflowsCatalogKeyPrefix
} from "../../queries/automations";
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
  automationRunArtifactsKey,
  automationRunLogsKey,
  automationRunsAllKeyPrefix,
  automationRunsKey,
  checkRunKeyPrefix,
  checkRunsAllKeyPrefix,
  checkRunsKeyPrefix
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
import { isFinalAutomationStatus } from "../checkStatus";
import {
  matchesChangesetId,
  patchAutomationRunCache,
  patchCheckRunCache,
  patchNotificationCache,
  patchRunLogCache,
  patchRunnerCache
} from "./cachePatchers";
import type { NormalizedWatchScope, RunLogEvent } from "./scope";

export interface WatchEventDispatchContext {
  queryClient: QueryClient;
  getMergedScope: () => NormalizedWatchScope;
  scheduleInvalidation: (queryKey: QueryKey) => void;
  notifyRunLogListeners: (event: RunLogEvent) => void;
  handleRunLog?: (event: RunLogEvent) => boolean | void;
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
      checkRunsAllKeyPrefix,
      csId,
      checkRunsKeyPrefix(csId),
      scheduleInvalidation
    );
    scheduleInvalidation(checkRunKeyPrefix);
    scheduleMatchingChangesetScopedInvalidation(
      queryClient,
      automationRunsAllKeyPrefix,
      csId,
      automationRunsKey(csId),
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
    scheduleInvalidation(automationRunsOfKeyPrefix);
    scheduleInvalidation(workInboxKeyPrefix);
  }

  if (scope.accountRunners.length > 0) {
    scheduleInvalidation(runnersKey);
  }

  for (const account of scope.accountAutomations) {
    scheduleInvalidation(workflowRunsFeedAccountKeyPrefix(account));
    scheduleInvalidation(accountWorkflowsCatalogAccountKeyPrefix(account));
    scheduleInvalidation(automationRunsOfAccountKeyPrefix(account));
  }

  for (const runId of scope.automationRunIds) {
    scheduleInvalidation(automationRunKey(runId));
    scheduleInvalidation(automationRunStepsKey(runId));
    scheduleInvalidation(automationRunsAllKeyPrefix);
    scheduleInvalidation(automationRunsOfKeyPrefix);
    if (queryClient.getQueryState(automationRunArtifactsKey(runId))) {
      scheduleInvalidation(automationRunArtifactsKey(runId));
    }
  }

  for (const runId of scope.logRunIds) {
    scheduleInvalidation(automationRunLogsKey(runId));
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
      if (event.checkRun) {
        patchCheckRunCache(queryClient, event.checkRun, event.changesetId);
      } else if (event.changesetId) {
        scheduleMatchingChangesetScopedInvalidation(
          queryClient,
          checkRunsAllKeyPrefix,
          event.changesetId,
          checkRunsKeyPrefix(event.changesetId),
          scheduleInvalidation
        );
      }
      if ((event.checkRun || event.changesetId) && hasActiveWorkInboxQuery(queryClient)) {
        scheduleInvalidation(workInboxKeyPrefix);
      }
      return;
    }

    case "automation.updated": {
      if (event.automationRun) {
        patchAutomationRunCache(queryClient, event.automationRun, event.changesetId);
        if (
          event.automationRun.id &&
          isFinalAutomationStatus(event.automationRun.status) &&
          queryClient.getQueryState(automationRunArtifactsKey(event.automationRun.id))
        ) {
          scheduleInvalidation(automationRunArtifactsKey(event.automationRun.id));
        }
      } else if (event.changesetId) {
        scheduleMatchingChangesetScopedInvalidation(
          queryClient,
          automationRunsAllKeyPrefix,
          event.changesetId,
          automationRunsKey(event.changesetId),
          scheduleInvalidation
        );
      }
      if ((event.changesetId || event.automationRun?.changesetId) && hasActiveWorkInboxQuery(queryClient)) {
        scheduleInvalidation(workInboxKeyPrefix);
      }
      return;
    }

    case "account.automations.updated": {
      // Patch exact-match detail / changeset / card caches in place, but NEVER
      // blindly insert unrelated runs into filtered, cursor-paginated feed
      // caches — schedule debounced invalidations for the account's runs feed
      // and catalog summary (lastRun badges) instead.
      if (event.automationRun) {
        patchAutomationRunCache(queryClient, event.automationRun, event.changesetId);
        if (
          event.automationRun.id &&
          isFinalAutomationStatus(event.automationRun.status) &&
          queryClient.getQueryState(automationRunArtifactsKey(event.automationRun.id))
        ) {
          scheduleInvalidation(automationRunArtifactsKey(event.automationRun.id));
        }
      }
      const account = (event.account || event.automationRun?.account || "").trim();
      if (account) {
        scheduleInvalidation(workflowRunsFeedAccountKeyPrefix(account));
        scheduleInvalidation(accountWorkflowsCatalogAccountKeyPrefix(account));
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
      const offset = event.logOffset ?? "";
      if (!runId) {
        return;
      }
      if (chunk) {
        const stream = (event.logStream ?? "").trim();
        const sourceRunId = (event.logSourceRunId ?? "").trim();
        const sourceKind = (event.logSourceKind ?? "").trim();
        const sourceAttempt =
          typeof event.logSourceAttempt === "number" &&
          Number.isFinite(event.logSourceAttempt) &&
          event.logSourceAttempt > 0
            ? Math.trunc(event.logSourceAttempt)
            : 0;
        const payload: RunLogEvent = {
          runId,
          chunk,
          offset,
          timestamp: event.timestamp ?? "",
          ...(stream ? { stream } : {}),
          ...(sourceRunId ? { sourceRunId } : {}),
          ...(sourceKind ? { sourceKind } : {}),
          ...(sourceAttempt > 0 ? { sourceAttempt } : {})
        };
        let accepted = true;
        if (ctx.handleRunLog) {
          accepted = ctx.handleRunLog(payload) !== false;
        } else {
          patchRunLogCache(queryClient, runId, chunk, offset, event.timestamp, {
            stream,
            sourceRunId,
            sourceKind,
            sourceAttempt
          });
        }
        if (accepted) {
          ctx.notifyRunLogListeners(payload);
        }
      }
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
