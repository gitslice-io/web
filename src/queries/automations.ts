import { queryOptions } from "@tanstack/react-query";

import type { ApiClient } from "../api/useApi";

export const folderPolicyKeyPrefix = ["folderPolicy"] as const;
export const folderPolicyKey = (folder: string) => [...folderPolicyKeyPrefix, folder] as const;
export const automationRunKeyPrefix = ["automationRun"] as const;
export const automationRunKey = (runId: string) => [...automationRunKeyPrefix, runId] as const;
export const automationRunStepsKey = (runId: string) => ["automationRunSteps", runId] as const;
export const automationRunsOfKeyPrefix = ["automationRunsOf"] as const;
export const automationRunsOfKey = (account: string, automationId?: string) =>
  [...automationRunsOfKeyPrefix, account, automationId] as const;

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
