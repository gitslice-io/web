import { queryOptions } from "@tanstack/react-query";

import type {
  AgentPauseState,
  AutomationRun,
  ListDecisionsResponse
} from "../api/types";
import type { ApiClient } from "../api/useApi";

export type DecisionStatusFilter = "pending" | "resolved" | "all";

export const factoryKey = (account: string) => ["factory", account] as const;

export const agentPauseStateKey = (account: string) =>
  [...factoryKey(account), "pauseState"] as const;

export const decisionsKey = (account: string, status?: DecisionStatusFilter) =>
  status
    ? ([...factoryKey(account), "decisions", status] as const)
    : ([...factoryKey(account), "decisions"] as const);

export const factoryRunsKey = (account: string) =>
  [...factoryKey(account), "runs"] as const;

export function agentPauseStateQuery(
  api: Pick<ApiClient, "getAgentPauseState">,
  account: string
) {
  return queryOptions({
    queryKey: agentPauseStateKey(account),
    queryFn: async (): Promise<AgentPauseState> =>
      api.getAgentPauseState({ account })
  });
}

export function decisionsQuery(
  api: Pick<ApiClient, "listDecisions">,
  account: string,
  status: DecisionStatusFilter
) {
  return queryOptions({
    queryKey: decisionsKey(account, status),
    queryFn: async (): Promise<ListDecisionsResponse> =>
      api.listDecisions({ account, status, limit: 50 })
  });
}

export function accountAutomationRunsQuery(
  api: Pick<ApiClient, "listAutomationRuns">,
  account: string
) {
  return queryOptions({
    queryKey: factoryRunsKey(account),
    queryFn: async (): Promise<AutomationRun[]> =>
      (await api.listAutomationRuns({ account, limit: 50 })).runs ?? []
  });
}
