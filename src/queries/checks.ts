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

export const AUTOMATION_LOG_PAGE_SIZE = 1000;
const MAX_AUTOMATION_LOG_PAGES = 50;

function parsePositiveBigIntSeq(raw: string | undefined): bigint | null {
  const trimmed = (raw ?? "").trim();
  if (!trimmed || !/^\d+$/.test(trimmed)) {
    return null;
  }
  const value = BigInt(trimmed);
  return value > 0n ? value : null;
}

/**
 * Pages through durable `ListAutomationRunLogs` until exhausted (up to
 * `MAX_AUTOMATION_LOG_PAGES` pages of 1,000 entries), deduplicating positive
 * sequence numbers and advancing `afterSeq` strictly monotonically so large
 * completed automation or linked check logs are never truncated at page 1.
 */
export async function fetchAutomationRunLogs(
  api: Pick<ApiClient, "listAutomationRunLogs">,
  runId: string,
  initialAfterSeq = "0"
): Promise<AutomationRunLog[]> {
  const all: AutomationRunLog[] = [];
  const seenSeqs = new Set<string>();
  let afterSeq = (initialAfterSeq ?? "0").trim() || "0";
  let currentHigh = parsePositiveBigIntSeq(afterSeq) ?? 0n;

  for (let pageIndex = 0; pageIndex < MAX_AUTOMATION_LOG_PAGES; pageIndex += 1) {
    const resp = await api.listAutomationRunLogs({ runId, afterSeq });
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

    if (page.length < AUTOMATION_LOG_PAGE_SIZE) {
      break;
    }
    if (pageMax <= currentHigh) {
      break;
    }
    currentHigh = pageMax;
    afterSeq = pageMax.toString();
  }

  return all;
}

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
    queryFn: () => fetchAutomationRunLogs(api, runId, "0")
  });
}

export function automationRunArtifactsQuery(api: Pick<ApiClient, "listAutomationRunArtifacts">, runId: string) {
  return queryOptions({
    queryKey: automationRunArtifactsKey(runId),
    queryFn: async (): Promise<AutomationArtifact[]> =>
      (await api.listAutomationRunArtifacts({ runId })).artifacts ?? []
  });
}
