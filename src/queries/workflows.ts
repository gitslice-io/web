import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";

import type {
  ListRunsRequest,
  ListWorkflowsRequest,
  WorkflowDefinition,
  WorkflowDefinitionProblem,
  WorkflowRunArtifact,
  WorkflowRunLog,
  WorkflowSliceGrant
} from "../api/types";
import type { ApiClient } from "../api/useApi";

export const folderPolicyKeyPrefix = ["folderPolicy"] as const;
export const folderPolicyKey = (folder: string) => [...folderPolicyKeyPrefix, folder] as const;

export const workflowDetailKeyPrefix = ["workflowDetail"] as const;
export const workflowDetailAccountKeyPrefix = (account: string) =>
  [...workflowDetailKeyPrefix, account] as const;
export const workflowDetailKey = (account: string, workflowId: string, ref = "") =>
  [...workflowDetailKeyPrefix, account, workflowId, ref] as const;

export const workflowRunKeyPrefix = ["workflowRun"] as const;
export const workflowRunKey = (runId: string) => [...workflowRunKeyPrefix, runId] as const;

export const workflowRunStepsKey = (runId: string) => ["workflowRunSteps", runId] as const;
export const workflowRunLogsKey = (runId: string) => ["workflowRunLogs", runId] as const;
export const workflowRunArtifactsKey = (runId: string) => ["workflowRunArtifacts", runId] as const;

export const workflowRunsOfKeyPrefix = ["workflowRunsOf"] as const;
export const workflowRunsOfAccountKeyPrefix = (account: string) =>
  [...workflowRunsOfKeyPrefix, account] as const;
export const workflowRunsOfKey = (account: string, workflowId?: string) =>
  [...workflowRunsOfKeyPrefix, account, workflowId] as const;

export const workflowsCatalogKeyPrefix = ["workflowsCatalog"] as const;
export const accountWorkflowsCatalogAccountKeyPrefix = (account: string) =>
  [...workflowsCatalogKeyPrefix, "account", account] as const;
export const accountWorkflowsCatalogKey = (account: string, includeDisabled = true) =>
  [...workflowsCatalogKeyPrefix, "account", account, includeDisabled] as const;
export const sliceRelatedWorkflowsKey = (account: string, slice: string, includeDisabled = false) =>
  [...workflowsCatalogKeyPrefix, "slice", account, slice, includeDisabled] as const;
export const folderEffectiveChecksKey = (folder: string) =>
  [...workflowsCatalogKeyPrefix, "effectiveChecks", folder] as const;
export const folderDefinedWorkflowsKey = (folder: string, includeDisabled = true) =>
  [...workflowsCatalogKeyPrefix, "folderDefined", folder, includeDisabled] as const;

export const workflowSliceBindingsKeyPrefix = ["workflowSliceBindings"] as const;
export const workflowSliceBindingsKey = (
  account: string,
  workflowId = "",
  targetSlice = "",
  includeRevoked = true
) => [...workflowSliceBindingsKeyPrefix, account, workflowId, targetSlice, includeRevoked] as const;

export const templateInspectKey = (ref: string, callerAccount = "") =>
  ["templateInspect", ref, callerAccount] as const;

export interface WorkflowRunsFeedFilters {
  account: string;
  workflowId?: string;
  folder?: string;
  eventKind?: string;
  phase?: string;
  conclusion?: string;
  limit?: number;
}

export const workflowRunsFeedKeyPrefix = ["workflowRunsFeed"] as const;
export const workflowRunsFeedAccountKeyPrefix = (account: string) =>
  [...workflowRunsFeedKeyPrefix, account] as const;
export const workflowRunsFeedKey = (filters: WorkflowRunsFeedFilters) =>
  [
    ...workflowRunsFeedKeyPrefix,
    filters.account,
    filters.workflowId ?? "",
    filters.folder ?? "",
    filters.eventKind ?? "",
    filters.phase ?? "",
    filters.conclusion ?? "",
    filters.limit ?? 25
  ] as const;

export const WORKFLOW_LOG_PAGE_SIZE = 1000;
const MAX_WORKFLOW_LOG_PAGES = 50;

function parsePositiveBigIntSeq(raw: string | undefined): bigint | null {
  const trimmed = (raw ?? "").trim();
  if (!trimmed || !/^\d+$/.test(trimmed)) {
    return null;
  }
  const value = BigInt(trimmed);
  return value > 0n ? value : null;
}

/**
 * Pages through durable `WorkflowService.ListRunLogs` until exhausted (up to
 * `MAX_WORKFLOW_LOG_PAGES` pages of 1,000 entries), deduplicating positive
 * sequence numbers and advancing `afterSeq` monotonically.
 */
export async function fetchWorkflowRunLogs(
  api: Pick<ApiClient, "listRunLogs">,
  runId: string,
  initialAfterSeq = "0"
): Promise<WorkflowRunLog[]> {
  const all: WorkflowRunLog[] = [];
  const seenSeqs = new Set<string>();
  let afterSeq = (initialAfterSeq ?? "0").trim() || "0";
  let currentHigh = parsePositiveBigIntSeq(afterSeq) ?? 0n;

  for (let pageIndex = 0; pageIndex < MAX_WORKFLOW_LOG_PAGES; pageIndex += 1) {
    const resp = await api.listRunLogs({ runId, afterSeq, limit: WORKFLOW_LOG_PAGE_SIZE });
    const page = resp.logs ?? [];
    if (page.length === 0) {
      break;
    }

    let pageMax = currentHigh;
    for (const entry of page) {
      const parsed = parsePositiveBigIntSeq(entry.seq);
      if (parsed !== null) {
        const key = parsed.toString();
        if (seenSeqs.has(key)) {
          continue;
        }
        seenSeqs.add(key);
        if (parsed > pageMax) {
          pageMax = parsed;
        }
      }
      all.push(entry);
    }

    const nextSeq = parsePositiveBigIntSeq(resp.nextAfterSeq);
    if (resp.hasMore === false) {
      break;
    }
    if (resp.hasMore === undefined && page.length < WORKFLOW_LOG_PAGE_SIZE) {
      break;
    }
    const candidate = nextSeq !== null && nextSeq > pageMax ? nextSeq : pageMax;
    if (candidate <= currentHigh) {
      break;
    }
    currentHigh = candidate;
    afterSeq = candidate.toString();
  }

  return all;
}

export function folderPolicyQuery(api: Pick<ApiClient, "getFolderPolicy">, folder: string) {
  return queryOptions({
    queryKey: folderPolicyKey(folder),
    queryFn: () => api.getFolderPolicy({ path: folder })
  });
}

export function workflowDetailQuery(
  api: Pick<ApiClient, "getWorkflow">,
  account: string,
  workflowId: string,
  options?: { ref?: string; includeLastRun?: boolean }
) {
  const ref = options?.ref ?? "";
  return queryOptions({
    queryKey: workflowDetailKey(account, workflowId, ref),
    queryFn: () =>
      api.getWorkflow({
        account,
        workflowId,
        ...(ref ? { ref } : {}),
        includeLastRun: options?.includeLastRun ?? true
      })
  });
}

export function workflowRunQuery(api: Pick<ApiClient, "getRun">, runId: string) {
  return queryOptions({
    queryKey: workflowRunKey(runId),
    queryFn: () => api.getRun({ runId })
  });
}

export function workflowRunStepsQuery(api: Pick<ApiClient, "listRuns">, runId: string) {
  return queryOptions({
    queryKey: workflowRunStepsKey(runId),
    queryFn: async () =>
      (await api.listRuns({ parentRunId: runId, includeSteps: true, limit: 200 })).runs ?? []
  });
}

export function workflowRunLogsQuery(api: Pick<ApiClient, "listRunLogs">, runId: string) {
  return queryOptions({
    queryKey: workflowRunLogsKey(runId),
    queryFn: () => fetchWorkflowRunLogs(api, runId, "0")
  });
}

export function workflowRunArtifactsQuery(api: Pick<ApiClient, "listRunArtifacts">, runId: string) {
  return queryOptions({
    queryKey: workflowRunArtifactsKey(runId),
    queryFn: async (): Promise<WorkflowRunArtifact[]> =>
      (await api.listRunArtifacts({ runId })).artifacts ?? []
  });
}

export function workflowRunsOfQuery(
  api: Pick<ApiClient, "listRuns">,
  account: string,
  workflowId?: string
) {
  return queryOptions({
    queryKey: workflowRunsOfKey(account, workflowId),
    queryFn: async () => (await api.listRuns({ account, workflowId, limit: 5 })).runs ?? []
  });
}

/**
 * Fetches all pages (bounded to maxPages) of a catalog ListWorkflows request
 * so capability views (Scheduled / Manual / Triggered / Checks) have complete
 * counts and client-side cross-filtering without dropping items past page 1.
 */
async function fetchAllCatalogPages(
  api: Pick<ApiClient, "listWorkflows">,
  baseRequest: Omit<ListWorkflowsRequest, "cursor" | "pageSize">,
  maxPages = 10
) {
  const workflows: WorkflowDefinition[] = [];
  let problems: WorkflowDefinitionProblem[] = [];
  let commitId = "";
  let sourceRef = "";
  let projectionCommitId = "";
  let projectionStatus = "";
  let projectionUpdatedAt = "";
  let cursor = "";

  for (let page = 0; page < maxPages; page += 1) {
    const res = await api.listWorkflows({
      ...baseRequest,
      pageSize: 200,
      ...(cursor ? { cursor } : {})
    });
    if (res.workflows?.length) {
      workflows.push(...res.workflows);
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
    workflows,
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
  api: Pick<ApiClient, "listWorkflows">,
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
  api: Pick<ApiClient, "listWorkflows">,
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
  api: Pick<ApiClient, "listWorkflows">,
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

export function folderDefinedWorkflowsQuery(
  api: Pick<ApiClient, "listWorkflows">,
  folder: string,
  includeDisabled = true
) {
  return queryOptions({
    queryKey: folderDefinedWorkflowsKey(folder, includeDisabled),
    queryFn: () =>
      api.listWorkflows({
        scope: "folder_defined",
        path: folder,
        includeDisabled,
        pageSize: 200
      }),
    staleTime: 30_000
  });
}

export function workflowRunsFeedQuery(
  api: Pick<ApiClient, "listRuns">,
  filters: WorkflowRunsFeedFilters
) {
  const limit = filters.limit ?? 25;
  return infiniteQueryOptions({
    queryKey: workflowRunsFeedKey({ ...filters, limit }),
    initialPageParam: "",
    queryFn: ({ pageParam }) => {
      const req: ListRunsRequest = {
        account: filters.account,
        limit,
        ...(filters.workflowId ? { workflowId: filters.workflowId } : {}),
        ...(filters.folder ? { folder: filters.folder } : {}),
        ...(filters.eventKind ? { eventKind: filters.eventKind } : {}),
        ...(filters.phase ? { phase: filters.phase } : {}),
        ...(filters.conclusion ? { conclusion: filters.conclusion } : {}),
        ...(pageParam ? { cursor: pageParam } : {})
      };
      return api.listRuns(req);
    },
    getNextPageParam: (lastPage) => {
      const next = (lastPage.nextCursor ?? "").trim();
      return next || undefined;
    }
  });
}

export function workflowSliceBindingsQuery(
  api: Pick<ApiClient, "listSliceBindings">,
  account: string,
  workflowId = "",
  targetSlice = "",
  includeRevoked = true
) {
  return queryOptions({
    queryKey: workflowSliceBindingsKey(account, workflowId, targetSlice, includeRevoked),
    queryFn: async (): Promise<WorkflowSliceGrant[]> =>
      (
        await api.listSliceBindings({
          account,
          ...(workflowId ? { workflowId } : {}),
          ...(targetSlice ? { targetSlice } : {}),
          includeRevoked
        })
      ).grants ?? []
  });
}

export function inspectTemplateQuery(
  api: Pick<ApiClient, "inspectTemplate">,
  ref: string,
  callerAccount = ""
) {
  return queryOptions({
    queryKey: templateInspectKey(ref, callerAccount),
    queryFn: () =>
      api.inspectTemplate({
        ref,
        ...(callerAccount ? { callerAccount } : {})
      }),
    staleTime: 60_000
  });
}
