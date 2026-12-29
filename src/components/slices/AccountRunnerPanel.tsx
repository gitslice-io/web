import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { useApi } from "../../api/useApi";
import { isPoolEligibleRunner, runnerName, sortRunnersOnlineFirst } from "../../lib/runners";
import {
  accountRunnerPoolKey,
  accountRunnerPoolQuery,
  accountRunnersQuery,
  runnersKey
} from "../../queries/runners";
import { useWatchScope } from "../LiveEventsProvider";
import { InfoPopover } from "../ui/InfoPopover";
import { RunnerPoolManager } from "./RunnerUI";
import { getErrorMessage } from "./SlicePageParts";

type AccountPoolAction =
  | { kind: "add"; runnerId: string }
  | { kind: "remove"; runnerId: string }
  | { kind: "promote"; runnerId: string };

export function AccountRunnerPanel({
  account,
  canEdit,
  className = "mt-10"
}: {
  account: string;
  canEdit: boolean;
  className?: string;
}) {
  const api = useApi();
  const queryClient = useQueryClient();
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  useWatchScope({
    accountRunners: account ? [account] : [],
    enabled: Boolean(account)
  });

  const poolQuery = useQuery({
    ...accountRunnerPoolQuery(api, account),
    enabled: Boolean(account)
  });

  const allRunnersQuery = useQuery({
    ...accountRunnersQuery(api, account),
    enabled: Boolean(account && canEdit && typeof api.listRunners === "function")
  });

  const poolIds = poolQuery.data?.runnerIds ?? [];
  const poolNames = poolQuery.data?.runnerNames ?? [];

  const mutation = useMutation({
    mutationFn: async (action: AccountPoolAction) => {
      if (action.kind === "add") {
        return api.setAccountRunnerPool({ account, runnerId: action.runnerId, add: true });
      }
      if (action.kind === "remove") {
        return api.setAccountRunnerPool({ account, runnerId: action.runnerId, remove: true });
      }
      // Promote to primary while preserving the remaining runners in order.
      let updated = await api.setAccountRunnerPool({ account, runnerId: action.runnerId });
      for (const otherId of poolIds) {
        if (otherId && otherId !== action.runnerId) {
          updated = await api.setAccountRunnerPool({ account, runnerId: otherId, add: true });
        }
      }
      return updated;
    },
    onError: () => setSaveMessage(null),
    onMutate: () => setSaveMessage(null),
    onSuccess: async (updated) => {
      setSaveMessage("Runner pool updated.");
      queryClient.setQueryData(accountRunnerPoolKey(account), updated);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: accountRunnerPoolKey(account) }),
        queryClient.invalidateQueries({ queryKey: runnersKey })
      ]);
    }
  });

  const runners = sortRunnersOnlineFirst(allRunnersQuery.data ?? []);
  const availableOnline = runners.filter(
    (r) =>
      r.status === "online" &&
      isPoolEligibleRunner(r) &&
      Boolean(r.id) &&
      !poolIds.includes(r.id ?? "")
  );

  const pool = poolIds.map((id, index) => {
    const runner = runners.find((r) => r.id === id);
    return {
      id,
      runner,
      name: poolNames[index] || runnerName(runner, id)
    };
  });
  const disabled = poolQuery.isPending || mutation.isPending || !canEdit;

  const error = poolQuery.error
    ? getErrorMessage(poolQuery.error)
    : allRunnersQuery.error
      ? getErrorMessage(allRunnersQuery.error)
      : mutation.error
        ? getErrorMessage(mutation.error)
        : "";

  if (!canEdit && pool.length === 0) {
    return null;
  }

  return (
    <section aria-label="Default runner pool" className={className || undefined}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
            Default runner pool
          </h2>
          <InfoPopover docHash="pools-and-exposure" docSection="runners" label="About default runner pool">
            Checks and <span className="font-mono">runs_on: pool</span> workflows under{" "}
            <span className="font-mono">/{account}</span> dispatch to online runners in this pool
            (unless a slice overrides it). Adding a runner you own automatically shares it with{" "}
            <span className="font-mono">@{account}</span> in one step.
          </InfoPopover>
        </div>
        {pool.length > 0 ? (
          <span className="text-xs text-slate-500 dark:text-zinc-400">
            Runs dispatch to the first online runner in order
          </span>
        ) : null}
      </div>

      <RunnerPoolManager
        availableOnline={availableOnline}
        canEdit={canEdit}
        disabled={disabled}
        emptyState={
          <p className="rounded-lg border border-dashed border-slate-300 bg-white px-4 py-3 text-sm text-slate-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-400">
            No default runners configured for @{account}. Add an online runner below to run checks
            and pool-routed workflows.
          </p>
        }
        error={error}
        loadingRunners={allRunnersQuery.isPending}
        onAdd={(runnerId) => mutation.mutate({ kind: "add", runnerId })}
        onMakePrimary={(runnerId) => mutation.mutate({ kind: "promote", runnerId })}
        onRemove={(runnerId) => mutation.mutate({ kind: "remove", runnerId })}
        pool={pool}
        saveMessage={saveMessage}
      />
    </section>
  );
}
