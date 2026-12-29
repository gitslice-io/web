import { queryOptions, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

import type {
  CheckAnnotation,
  CheckVerdict,
  GetCheckEvidenceLogResponse,
  ListChecksResponse,
  WorkflowRun
} from "../api/types";
import type { ApiClient } from "../api/useApi";
import { isTerminalCheckStatus, isWorkflowRunActive, sortCheckVerdicts } from "../lib/checkStatus";

// Patchset check verdicts, evidence logs, and patchset-filtered workflow runs.
// Both ChangesetChecksPanel and DiffViewer annotations read through the same
// shared hook and query keys so verdicts, runs, and annotations never diverge.

export const checksAllKeyPrefix = ["checks"] as const;
export const checksKeyPrefix = (changesetId: string) => ["checks", changesetId] as const;
export const checksKey = (changesetId: string, patchsetId = "") =>
  [...checksKeyPrefix(changesetId), patchsetId] as const;

export const checkEvidenceLogKey = (evidenceId: string) =>
  ["checkEvidenceLog", evidenceId] as const;

export const changesetRunsAllKeyPrefix = ["changesetRuns"] as const;
export const changesetRunsKeyPrefix = (changesetId: string) =>
  ["changesetRuns", changesetId] as const;
export const changesetRunsKey = (changesetId: string, patchsetId = "") =>
  [...changesetRunsKeyPrefix(changesetId), patchsetId] as const;

const CHANGESET_RUNS_PAGE_SIZE = 100;
const MAX_CHANGESET_RUN_PAGES = 5;

export interface ChangesetAnnotationEntry extends CheckAnnotation {
  checkKey: string;
  runId?: string;
}

export function checksQuery(
  api: Pick<ApiClient, "listChecks">,
  changesetId: string,
  patchsetId = ""
) {
  return queryOptions({
    queryKey: checksKey(changesetId, patchsetId),
    queryFn: async (): Promise<ListChecksResponse> =>
      api.listChecks({
        changesetId,
        ...(patchsetId ? { patchsetId } : {})
      })
  });
}

export function checkEvidenceLogQuery(
  api: Pick<ApiClient, "getCheckEvidenceLog">,
  evidenceId: string
) {
  return queryOptions({
    queryKey: checkEvidenceLogKey(evidenceId),
    queryFn: async (): Promise<GetCheckEvidenceLogResponse> =>
      api.getCheckEvidenceLog({ evidenceId })
  });
}

/**
 * Fetches patchset-filtered WorkflowRuns via `WorkflowService.ListRuns(patchset_id)`
 * (server-side patchset filtering BEFORE cursor pagination), paging up to 500
 * runs so busy changesets are never truncated at 50 runs.
 */
export function changesetRunsQuery(
  api: Pick<ApiClient, "listRuns">,
  changesetId: string,
  patchsetId = ""
) {
  return queryOptions({
    queryKey: changesetRunsKey(changesetId, patchsetId),
    queryFn: async (): Promise<WorkflowRun[]> => {
      const runs: WorkflowRun[] = [];
      const seen = new Set<string>();
      let cursor = "";
      for (let page = 0; page < MAX_CHANGESET_RUN_PAGES; page += 1) {
        const resp = await api.listRuns({
          changesetId,
          ...(patchsetId ? { patchsetId } : {}),
          limit: CHANGESET_RUNS_PAGE_SIZE,
          ...(cursor ? { cursor } : {})
        });
        for (const run of resp.runs ?? []) {
          const id = (run.id ?? "").trim();
          if (id && seen.has(id)) {
            continue;
          }
          if (id) {
            seen.add(id);
          }
          runs.push(run);
        }
        const next = (resp.nextCursor ?? "").trim();
        if (!next || next === cursor) {
          break;
        }
        cursor = next;
      }
      return runs;
    }
  });
}

export function extractCheckAnnotations(
  verdicts: readonly CheckVerdict[]
): ChangesetAnnotationEntry[] {
  const out: ChangesetAnnotationEntry[] = [];
  for (const verdict of verdicts) {
    const checkKey = verdict.checkKey ?? "";
    const evidence = verdict.activeEvidence;
    if (!evidence?.annotations?.length) {
      continue;
    }
    for (const annotation of evidence.annotations) {
      out.push({
        ...annotation,
        checkKey,
        ...(evidence.runId ? { runId: evidence.runId } : {})
      });
    }
  }
  return out;
}

export interface UsePatchsetChecksAndRunsOptions {
  api: Pick<ApiClient, "listChecks" | "listRuns">;
  changesetId: string;
  patchsetId?: string;
  enabled?: boolean;
  /** Degraded fallback polling interval when live push is disconnected (`false` when live). */
  fallbackPollMs?: number | false;
}

/**
 * Shared React Query hook for patchset-scoped `CheckService.ListChecks` and
 * `WorkflowService.ListRuns(patchset_id)` so ChangesetChecksPanel,
 * ReadinessStrip, and DiffViewer annotations stay in lockstep.
 */
export function usePatchsetChecksAndRuns({
  api,
  changesetId,
  patchsetId = "",
  enabled = true,
  fallbackPollMs = false
}: UsePatchsetChecksAndRunsOptions) {
  const activeEnabled = Boolean(enabled && changesetId.trim());

  const checksResult = useQuery({
    ...checksQuery(api, changesetId, patchsetId),
    enabled: activeEnabled,
    refetchInterval: (query) => {
      if (!fallbackPollMs) {
        return false;
      }
      const list = query.state.data?.checks ?? [];
      const hasPending = list.some((v) => !isTerminalCheckStatus(v.status));
      return hasPending ? fallbackPollMs : false;
    }
  });

  const runsResult = useQuery({
    ...changesetRunsQuery(api, changesetId, patchsetId),
    enabled: activeEnabled,
    refetchInterval: (query) => {
      if (!fallbackPollMs) {
        return false;
      }
      const list = query.state.data ?? [];
      const hasPending = list.some((r) => isWorkflowRunActive(r));
      return hasPending ? fallbackPollMs : false;
    }
  });

  const verdicts = useMemo(
    () => sortCheckVerdicts(checksResult.data?.checks ?? []),
    [checksResult.data?.checks]
  );

  const runs = useMemo(() => runsResult.data ?? [], [runsResult.data]);

  const annotations = useMemo(() => extractCheckAnnotations(verdicts), [verdicts]);

  const hasPending = useMemo(
    () =>
      verdicts.some((v) => !isTerminalCheckStatus(v.status)) ||
      runs.some((r) => isWorkflowRunActive(r)),
    [runs, verdicts]
  );

  return {
    checksQuery: checksResult,
    runsQuery: runsResult,
    checksResponse: checksResult.data,
    verdicts,
    runs,
    annotations,
    hasPending,
    isLoading: checksResult.isLoading || runsResult.isLoading,
    isError: checksResult.isError || runsResult.isError
  };
}
