import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";

import type {
  AutomationDefinition,
  AutomationFileProblem,
  ListAutomationsRequest,
  ListAutomationRunsRequest
} from "../api/types";
import type { ApiClient } from "../api/useApi";

export const folderPolicyKeyPrefix = ["folderPolicy"] as const;
export const folderPolicyKey = (folder: string) => [...folderPolicyKeyPrefix, folder] as const;

export const automationRunKeyPrefix = ["automationRun"] as const;
export const automationRunKey = (runId: string) => [...automationRunKeyPrefix, runId] as const;

export const automationRunStepsKey = (runId: string) => ["automationRunSteps", runId] as const;

export const automationRunsOfKeyPrefix = ["automationRunsOf"] as const;
export const automationRunsOfAccountKeyPrefix = (account: string) =>
  [...automationRunsOfKeyPrefix, account] as const;
export const automationRunsOfKey = (account: string, automationId?: string) =>
  [...automationRunsOfKeyPrefix, account, automationId] as const;

export const workflowsCatalogKeyPrefix = ["workflowsCatalog"] as const;
export const accountWorkflowsCatalogAccountKeyPrefix = (account: string) =>
  [...workflowsCatalogKeyPrefix, "account", account] as const;
export const accountWorkflowsCatalogKey = (account: string, includeDisabled = true) =>
  [...workflowsCatalogKeyPrefix, "account", account, includeDisabled] as const;
export const sliceRelatedWorkflowsKey = (account: string, slice: string, includeDisabled = false) =>
  [...workflowsCatalogKeyPrefix, "slice", account, slice, includeDisabled] as const;
export const folderEffectiveChecksKey = (folder: string) =>
  [...workflowsCatalogKeyPrefix, "effectiveChecks", folder] as const;
export const folderDefinedAutomationsKey = (folder: string, includeDisabled = true) =>
  [...workflowsCatalogKeyPrefix, "folderDefined", folder, includeDisabled] as const;

export interface WorkflowRunsFeedFilters {
  account: string;
  automationId?: string;
  folder?: string;
  eventKind?: string;
  status?: string;
  limit?: number;
}

export const workflowRunsFeedKeyPrefix = ["workflowRunsFeed"] as const;
export const workflowRunsFeedAccountKeyPrefix = (account: string) =>
  [...workflowRunsFeedKeyPrefix, account] as const;
export const workflowRunsFeedKey = (filters: WorkflowRunsFeedFilters) =>
  [
    ...workflowRunsFeedKeyPrefix,
    filters.account,
    filters.automationId ?? "",
    filters.folder ?? "",
    filters.eventKind ?? "",
    filters.status ?? "",
    filters.limit ?? 25
  ] as const;

export function folderPolicyQuery(api: Pick<ApiClient, "getFolderPolicy">, folder: string) {
  return queryOptions({
    queryKey: folderPolicyKey(folder),
    queryFn: () => api.getFolderPolicy({ path: folder })
  });
}

export function automationRunQuery(api: Pick<ApiClient, "getAutomationRun">, runId: string) {
  return queryOptions({
    queryKey: automationRunKey(runId),
    queryFn: () => api.getAutomationRun({ runId })
  });
}

export function automationRunStepsQuery(api: Pick<ApiClient, "listAutomationRuns">, runId: string) {
  return queryOptions({
    queryKey: automationRunStepsKey(runId),
    queryFn: async () => (await api.listAutomationRuns({ parentRunId: runId, limit: 200 })).runs ?? []
  });
}

export function automationRunsOfQuery(
  api: Pick<ApiClient, "listAutomationRuns">,
  account: string,
  automationId?: string
) {
  return queryOptions({
    queryKey: automationRunsOfKey(account, automationId),
    queryFn: async () => (await api.listAutomationRuns({ account, automationId, limit: 5 })).runs ?? []
  });
}

/**
 * Fetches all pages (bounded to maxPages) of a catalog ListAutomations request
 * so capability views (Scheduled / Manual / Triggered / Checks) have complete
 * counts and client-side cross-filtering without dropping items past page 1.
 */
async function fetchAllCatalogPages(
  api: Pick<ApiClient, "listAutomations">,
  baseRequest: Omit<ListAutomationsRequest, "cursor" | "pageSize">,
  maxPages = 10
) {
  const automations: AutomationDefinition[] = [];
  let problems: AutomationFileProblem[] = [];
  let commitId = "";
  let sourceRef = "";
  let projectionCommitId = "";
  let projectionStatus = "";
  let projectionUpdatedAt = "";
  let cursor = "";

  for (let page = 0; page < maxPages; page += 1) {
    const res = await api.listAutomations({
      ...baseRequest,
      pageSize: 200,
      ...(cursor ? { cursor } : {})
    });
    if (res.automations?.length) {
      automations.push(...res.automations);
    }
    if (page === 0) {
      problems = res.problems ?? [];
      commitId = res.commitId ?? "";
      sourceRef = res.sourceRef ?? "";
      projectionCommitId = res.projectionCommitId ?? "";
      projectionStatus = res.projectionStatus ?? "";
      projectionUpdatedAt = res.projectionUpdatedAt ?? "";
    }
    const next = (res.nextCursor ?? "").trim();
    if (!next || next === cursor) {
      cursor = "";
      break;
    }
    cursor = next;
  }

  return {
    automations,
    problems,
    commitId,
    sourceRef,
    projectionCommitId,
    projectionStatus,
    projectionUpdatedAt,
    nextCursor: cursor
  };
}

export function accountWorkflowsCatalogQuery(
  api: Pick<ApiClient, "listAutomations">,
  account: string,
  includeDisabled = true
) {
  return queryOptions({
    queryKey: accountWorkflowsCatalogKey(account, includeDisabled),
    queryFn: () =>
      fetchAllCatalogPages(api, {
        scope: "account_catalog",
        account,
        includeDisabled
      }),
    staleTime: 30_000
  });
}

export function sliceRelatedWorkflowsQuery(
  api: Pick<ApiClient, "listAutomations">,
  account: string,
  slice: string,
  includeDisabled = false
) {
  return queryOptions({
    queryKey: sliceRelatedWorkflowsKey(account, slice, includeDisabled),
    queryFn: () =>
      fetchAllCatalogPages(api, {
        scope: "slice_related",
        account,
        slice: `${account}/${slice}`,
        includeDisabled
      }),
    staleTime: 30_000
  });
}

export function folderEffectiveChecksQuery(
  api: Pick<ApiClient, "listAutomations">,
  folder: string
) {
  return queryOptions({
    queryKey: folderEffectiveChecksKey(folder),
    queryFn: () =>
      fetchAllCatalogPages(api, {
        scope: "folder_effective_checks",
        path: folder
      }),
    staleTime: 30_000
  });
}

export function folderDefinedAutomationsQuery(
  api: Pick<ApiClient, "listAutomations">,
  folder: string,
  includeDisabled = true
) {
  return queryOptions({
    queryKey: folderDefinedAutomationsKey(folder, includeDisabled),
    queryFn: () =>
      api.listAutomations({
        scope: "folder_defined",
        path: folder,
        includeDisabled,
        pageSize: 200
      }),
    staleTime: 30_000
  });
}

export function workflowRunsFeedQuery(
  api: Pick<ApiClient, "listAutomationRuns">,
  filters: WorkflowRunsFeedFilters
) {
  const limit = filters.limit ?? 25;
  return infiniteQueryOptions({
    queryKey: workflowRunsFeedKey({ ...filters, limit }),
    initialPageParam: "",
    queryFn: ({ pageParam }) => {
      const req: ListAutomationRunsRequest = {
        account: filters.account,
        limit,
        ...(filters.automationId ? { automationId: filters.automationId } : {}),
        ...(filters.folder ? { folder: filters.folder } : {}),
        ...(filters.eventKind ? { eventKind: filters.eventKind } : {}),
        ...(filters.status ? { status: filters.status } : {}),
        ...(pageParam ? { cursor: pageParam } : {})
      };
      return api.listAutomationRuns(req);
    },
    getNextPageParam: (lastPage) => {
      const next = (lastPage.nextCursor ?? "").trim();
      return next || undefined;
    }
  });
}
