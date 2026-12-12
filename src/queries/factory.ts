import { queryOptions } from "@tanstack/react-query";

import type { AgentPauseState, Decision, SliceRef } from "../api/types";
import type { ApiClient } from "../api/useApi";

export const agentPauseStateKeyPrefix = ["agentPauseState"] as const;

export const agentPauseStateKey = (scope: { account?: string; slice?: SliceRef }) =>
  scope.slice
    ? ([...agentPauseStateKeyPrefix, "slice", scope.slice.account ?? "", scope.slice.slice ?? ""] as const)
    : ([...agentPauseStateKeyPrefix, "account", scope.account ?? ""] as const);

export const pendingDecisionsKeyPrefix = ["pendingDecisions"] as const;

export const pendingDecisionsKey = (accounts: readonly string[]) =>
  [...pendingDecisionsKeyPrefix, ...[...accounts].sort()] as const;

export function agentPauseStateQuery(
  api: Pick<ApiClient, "getAgentPauseState">,
  scope: { account?: string; slice?: SliceRef }
) {
  return queryOptions({
    queryKey: agentPauseStateKey(scope),
    queryFn: async (): Promise<AgentPauseState> => {
      if (typeof api.getAgentPauseState !== "function") {
        return {};
      }
      return scope.slice
        ? api.getAgentPauseState({ slice: scope.slice })
        : api.getAgentPauseState({ account: scope.account ?? "" });
    }
  });
}

export function pendingDecisionsForAccountsQuery(
  api: Pick<ApiClient, "listDecisions">,
  accounts: readonly string[]
) {
  const uniqueAccounts = Array.from(new Set(accounts.filter(Boolean))).sort();
  return queryOptions({
    queryKey: pendingDecisionsKey(uniqueAccounts),
    queryFn: async (): Promise<Decision[]> => {
      if (uniqueAccounts.length === 0 || typeof api.listDecisions !== "function") {
        return [];
      }
      const results = await Promise.allSettled(
        uniqueAccounts.map((account) =>
          api.listDecisions({ account, status: "pending", limit: 50 })
        )
      );
      const seen = new Set<string>();
      const out: Decision[] = [];
      for (const result of results) {
        if (result.status !== "fulfilled") {
          continue;
        }
        for (const dec of result.value.decisions ?? []) {
          const id = dec.id ?? "";
          if (!id || seen.has(id)) {
            continue;
          }
          seen.add(id);
          out.push(dec);
        }
      }
      out.sort((a, b) => Date.parse(b.createdAt ?? "") - Date.parse(a.createdAt ?? ""));
      return out;
    }
  });
}
