import { queryOptions } from "@tanstack/react-query";

import type { AutomationArtifact, CheckRun, AutomationRun, AutomationRunLog } from "../api/types";
import type { ApiClient } from "../api/useApi";

// Check runs and automation runs of a changeset, plus automation run logs. Written by
// the SSR loader and polled by their panels; reruns invalidate by the prefixes.

export const checkRunKeyPrefix = ["checkRun"] as const;
export const checkRunKey = (runId: string) => [...checkRunKeyPrefix, runId] as const;
export const checkRunsAllKeyPrefix = ["checkRuns"] as const;
export const checkRunsKeyPrefix = (changesetId: string) => ["checkRuns", changesetId] as const;
export const automationRunsAllKeyPrefix = ["automationRuns"] as const;
export const automationRunsKey = (changesetId: string) => ["automationRuns", changesetId] as const;
export const automationRunLogsKey = (runId: string) => ["automationRunLogs", runId] as const;
export const automationRunArtifactsKey = (runId: string) => ["automationRunArtifacts", runId] as const;

const AUTOMATION_LOG_PAGE_SIZE = 1000;
const MAX_AUTOMATION_LOG_PAGES = 50;

export function checkRunQuery(api: Pick<ApiClient, "getCheckRun">, runId: string) {
  return queryOptions({
    queryKey: checkRunKey(runId),
    queryFn: () => api.getCheckRun({ runId })
  });
}

export function checkRunsQuery(api: Pick<ApiClient, "listCheckRuns">, changesetId: string, patchsetId: string) {
  return queryOptions({
    queryKey: [...checkRunsKeyPrefix(changesetId), patchsetId] as const,
    queryFn: async (): Promise<CheckRun[]> => (await api.listCheckRuns({ changesetId, patchsetId })).runs ?? []
  });
}

export function automationRunsQuery(api: Pick<ApiClient, "listAutomationRuns">, changesetId: string) {
  return queryOptions({
    queryKey: automationRunsKey(changesetId),
    queryFn: async (): Promise<AutomationRun[]> => (await api.listAutomationRuns({ changesetId, limit: 50 })).runs ?? []
  });
}

export function automationRunLogsQuery(api: Pick<ApiClient, "listAutomationRunLogs">, runId: string) {
  return queryOptions({
    queryKey: automationRunLogsKey(runId),
    queryFn: async (): Promise<AutomationRunLog[]> => {
      const all: AutomationRunLog[] = [];
      let afterSeq = "0";
      for (let pageIndex = 0; pageIndex < MAX_AUTOMATION_LOG_PAGES; pageIndex += 1) {
        const resp = await api.listAutomationRunLogs({ runId, afterSeq });
        const page = resp.logs ?? [];
        if (page.length === 0) {
          break;
        }
        all.push(...page);
        if (page.length < AUTOMATION_LOG_PAGE_SIZE) {
          break;
        }
        const lastSeq = page[page.length - 1]?.seq ?? "";
        if (!lastSeq || lastSeq === afterSeq) {
          break;
        }
        afterSeq = lastSeq;
      }
      return all;
    }
  });
}

export function automationRunArtifactsQuery(api: Pick<ApiClient, "listAutomationRunArtifacts">, runId: string) {
  return queryOptions({
    queryKey: automationRunArtifactsKey(runId),
    queryFn: async (): Promise<AutomationArtifact[]> =>
      (await api.listAutomationRunArtifacts({ runId })).artifacts ?? []
  });
}
