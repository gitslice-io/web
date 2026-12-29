import { queryOptions } from "@tanstack/react-query";

import type { GetRunnerStatsResponse, Runner, RunnerPoolResponse, SliceRef } from "../api/types";
import type { ApiClient } from "../api/useApi";

// Self-hosted workflow runners and runner pools. The cache holds the arrays for
// list queries so every setQueryData / live-event patch reads and writes the
// same shape.
export const runnersKey = ["runners"] as const;

export const accountRunnerPoolKey = (account: string) => ["accountRunnerPool", account] as const;

export function runnersQuery(api: Pick<ApiClient, "listRunners">) {
  return queryOptions({
    queryKey: runnersKey,
    queryFn: async (): Promise<Runner[]> => (await api.listRunners({})).runners ?? []
  });
}

// Runners eligible for an account (owned + exposed to the account), under the
// runners prefix so runner mutations refresh it automatically.
export function accountRunnersQuery(api: Pick<ApiClient, "listRunners">, account: string) {
  return queryOptions({
    queryKey: [...runnersKey, "forAccount", account] as const,
    queryFn: async (): Promise<Runner[]> =>
      (await api.listRunners({ forAccount: account })).runners ?? []
  });
}

// Runners that can run a slice's workflows, under the runners prefix so runner
// mutations refresh it too.
export function sliceRunnersQuery(api: Pick<ApiClient, "listRunners">, slice: SliceRef) {
  return queryOptions({
    queryKey: [...runnersKey, "forSlice", slice.account ?? "", slice.slice ?? ""] as const,
    queryFn: async (): Promise<Runner[]> => (await api.listRunners({ forSlice: slice })).runners ?? []
  });
}

export function accountRunnerPoolQuery(
  api: Pick<ApiClient, "getAccountRunnerPool">,
  account: string
) {
  return queryOptions({
    queryKey: accountRunnerPoolKey(account),
    queryFn: async (): Promise<RunnerPoolResponse> =>
      typeof api.getAccountRunnerPool === "function"
        ? api.getAccountRunnerPool({ account })
        : { account, runnerIds: [], runnerNames: [] }
  });
}

export type RunnerStatsWindow = "24h" | "7d" | "30d";

export function runnerStatsQuery(
  api: Pick<ApiClient, "getRunnerStats">,
  runnerId: string,
  window: RunnerStatsWindow
) {
  return queryOptions({
    queryKey: [...runnersKey, "stats", runnerId, window] as const,
    queryFn: async (): Promise<GetRunnerStatsResponse> =>
      api.getRunnerStats({ runnerId, window })
  });
}
