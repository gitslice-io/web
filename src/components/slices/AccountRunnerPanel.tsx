import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { useApi } from "../../api/useApi";
import { daemonName, isPoolEligibleDaemon, sortDaemonsOnlineFirst } from "../../lib/runners";
import { accountCIDaemonsKey, accountCIDaemonsQuery } from "../../queries/accounts";
import { accountRunnersQuery, runnersKey } from "../../queries/runners";
import { useWatchScope } from "../LiveEventsProvider";
import { InfoPopover } from "../ui/InfoPopover";
import { RunnerPoolManager } from "./RunnerUI";
import { getErrorMessage } from "./SlicePageParts";

type AccountPoolAction =
  | { kind: "add"; daemonId: string }
  | { kind: "remove"; daemonId: string }
  | { kind: "promote"; daemonId: string };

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
    ...accountCIDaemonsQuery(api, account),
    enabled: Boolean(account)
  });

  const allDaemonsQuery = useQuery({
    ...accountRunnersQuery(api, account),
    enabled: Boolean(account && canEdit && typeof api.listRunners === "function")
  });

  const poolIds = poolQuery.data?.daemonIds ?? [];
  const poolNames = poolQuery.data?.daemonNames ?? [];

  const mutation = useMutation({
    mutationFn: async (action: AccountPoolAction) => {
      if (action.kind === "add") {
        return api.setAccountCIDaemon({ account, daemonId: action.daemonId, add: true });
      }
      if (action.kind === "remove") {
        return api.setAccountCIDaemon({ account, daemonId: action.daemonId, remove: true });
      }
      // Promote to primary while preserving the remaining runners in order.
      let updated = await api.setAccountCIDaemon({ account, daemonId: action.daemonId });
      for (const otherId of poolIds) {
        if (otherId && otherId !== action.daemonId) {
          updated = await api.setAccountCIDaemon({ account, daemonId: otherId, add: true });
        }
      }
      return updated;
    },
    onError: () => setSaveMessage(null),
    onMutate: () => setSaveMessage(null),
    onSuccess: async (updated) => {
      setSaveMessage("Runner pool updated.");
      queryClient.setQueryData(accountCIDaemonsKey(account), updated);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: accountCIDaemonsKey(account) }),
        queryClient.invalidateQueries({ queryKey: runnersKey })
      ]);
    }
  });

  const daemons = sortDaemonsOnlineFirst(allDaemonsQuery.data ?? []);
  const availableOnline = daemons.filter(
    (d) =>
      d.status === "online" &&
      isPoolEligibleDaemon(d) &&
      Boolean(d.id) &&
      !poolIds.includes(d.id ?? "")
  );

  const pool = poolIds.map((id, index) => {
    const daemon = daemons.find((d) => d.id === id);
    return {
      id,
      daemon,
      name: poolNames[index] || daemonName(daemon, id)
    };
  });
  const disabled = poolQuery.isPending || mutation.isPending || !canEdit;

  const error = poolQuery.error
    ? getErrorMessage(poolQuery.error)
    : allDaemonsQuery.error
      ? getErrorMessage(allDaemonsQuery.error)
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
            Checks and <span className="font-mono">runs_on</span> automations under{" "}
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
            and label-routed automations.
          </p>
        }
        error={error}
        loadingDaemons={allDaemonsQuery.isPending}
        onAdd={(daemonId) => mutation.mutate({ kind: "add", daemonId })}
        onMakePrimary={(daemonId) => mutation.mutate({ kind: "promote", daemonId })}
        onRemove={(daemonId) => mutation.mutate({ kind: "remove", daemonId })}
        pool={pool}
        saveMessage={saveMessage}
      />
    </section>
  );
}
