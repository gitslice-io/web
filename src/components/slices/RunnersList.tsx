import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { useApi } from "../../api/useApi";
import { useAppAuth } from "../../auth/AppAuthProvider";
import { isInAnyPool, sortRunnersOnlineFirst } from "../../lib/runners";
import { accountRunnersQuery, runnersQuery } from "../../queries/runners";
import { useWatchScope } from "../LiveEventsProvider";
import { InfoPopover } from "../ui/InfoPopover";
import { RunnerRow } from "./RunnerRow";
import { SliceNotice, getErrorMessage } from "./SlicePageParts";
import {
  collectRunnerFilterTags,
  filterRunners,
  RunnersFilterBar,
  type RunnerFilter
} from "./RunnersFilterBar";

// RunnersList lists the registered runners started with
// `gs runner start --name <name>` (and those of agents/accounts you
// administer, plus runners shared with forAccount when specified), sorted
// online-first with pool & label filters, server-managed label editing, and
// offline runners tucked in a native <details> disclosure.
export function RunnersList({
  forAccount,
  scopeNote,
  watchAccounts
}: {
  forAccount?: string;
  scopeNote?: string;
  watchAccounts?: readonly string[];
} = {}) {
  const api = useApi();
  const { isLoaded, isSignedIn } = useAppAuth();
  const [filter, setFilter] = useState<RunnerFilter>({ kind: "all" });
  const enabled = Boolean(isLoaded && isSignedIn);
  const allQuery = useQuery({
    ...runnersQuery(api),
    enabled: enabled && !forAccount,
    retry: false
  });
  const accountQuery = useQuery({
    ...accountRunnersQuery(api, forAccount ?? ""),
    enabled: enabled && Boolean(forAccount),
    retry: false
  });
  const query = forAccount ? accountQuery : allQuery;
  const runnerAccounts = Array.from(
    new Set([
      ...(forAccount ? [forAccount] : []),
      ...(watchAccounts ?? []),
      ...(query.data ?? [])
        .filter((r) => Boolean(r.mine || r.manageable))
        .map((r) => r.account ?? "")
        .filter(Boolean)
    ])
  );
  useWatchScope({
    accountRunners: runnerAccounts,
    enabled: Boolean(enabled && runnerAccounts.length > 0)
  });
  if (!enabled || query.isPending) {
    return null;
  }
  if (query.isError) {
    return (
      <section aria-labelledby="runners-heading">
        <h2
          className="text-sm font-semibold text-zinc-950 dark:text-zinc-50"
          id="runners-heading"
        >
          Registered runners
        </h2>
        <div className="mt-3">
          <SliceNotice title="Could not load registered runners" tone="error">
            {getErrorMessage(query.error)}
          </SliceNotice>
        </div>
      </section>
    );
  }

  const sorted = sortRunnersOnlineFirst(query.data ?? []);
  const hasPoolRunners = sorted.some((r) => isInAnyPool(r));
  const filterTags = collectRunnerFilterTags(sorted);
  const filtered = filterRunners(sorted, filter);
  const onlineRunners = filtered.filter((r) => r.status === "online");
  const offlineRunners = filtered.filter((r) => r.status !== "online");
  const showFilterBar = sorted.length > 1 && (hasPoolRunners || filterTags.length > 0);

  return (
    <section aria-labelledby="runners-heading">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <div className="flex items-center gap-1.5">
            <h2
              className="text-sm font-semibold text-zinc-950 dark:text-zinc-50"
              id="runners-heading"
            >
              Registered runners
            </h2>
            <InfoPopover docHash="install-runner" docSection="runners" label="About registered runners">
              Machines running{" "}
              <code className="font-mono text-[11px]">
                gs runner start --name &lt;name&gt;
              </code>{" "}
              — yours and those of agents and accounts you administer. Assign labels inside Manage
              to route CI checks or deploy workflows to specific machines.
            </InfoPopover>
          </div>
          {scopeNote ? (
            <span className="text-xs text-slate-500 dark:text-zinc-400">
              {scopeNote}
            </span>
          ) : null}
        </div>
        {sorted.length > 0 ? (
          <span className="text-xs text-slate-500 dark:text-zinc-400">
            {onlineRunners.length} online
            {offlineRunners.length > 0 ? ` · ${offlineRunners.length} offline` : ""}
          </span>
        ) : null}
      </div>

      {showFilterBar ? (
        <RunnersFilterBar
          filter={filter}
          filterTags={filterTags}
          hasPoolRunners={hasPoolRunners}
          onFilterChange={setFilter}
          totalCount={sorted.length}
        />
      ) : null}

      <div className="mt-3 grid gap-3">
        {sorted.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-300 p-4 text-sm leading-6 text-slate-600 dark:border-zinc-700 dark:text-zinc-400">
            No runners registered yet. On a machine that should run checks and folder workflows,
            run{" "}
            <code className="font-mono text-xs">
              gs runner start --name &lt;name&gt;
            </code>{" "}
            and it appears here.
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-200 p-4 text-xs text-slate-500 dark:border-zinc-800 dark:text-zinc-400">
            No runners match this filter.{" "}
            <button
              className="font-medium text-sky-700 underline underline-offset-2 dark:text-sky-300"
              onClick={() => setFilter({ kind: "all" })}
              type="button"
            >
              Show all runners
            </button>
          </div>
        ) : (
          <>
            {onlineRunners.length > 0 ? (
              <ul className="divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm shadow-slate-200/50 dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900 dark:shadow-black/50">
                {onlineRunners.map((runner) => (
                  <RunnerRow key={runner.id ?? runner.name} runner={runner} />
                ))}
              </ul>
            ) : null}

            {offlineRunners.length > 0 ? (
              <details
                className="group overflow-hidden rounded-lg border border-slate-200 bg-white/70 dark:border-zinc-800 dark:bg-zinc-900/60"
                open={onlineRunners.length === 0}
              >
                <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-2.5 text-xs font-medium text-slate-600 transition hover:bg-slate-50 dark:text-zinc-400 dark:hover:bg-zinc-800/50 [&::-webkit-details-marker]:hidden">
                  <span>Offline runners ({offlineRunners.length})</span>
                  <span
                    aria-hidden="true"
                    className="text-[11px] text-slate-400 transition group-open:rotate-180 dark:text-zinc-500"
                  >
                    ▾
                  </span>
                </summary>
                <ul className="divide-y divide-slate-200 border-t border-slate-200 dark:divide-zinc-800 dark:border-zinc-800">
                  {offlineRunners.map((runner) => (
                    <RunnerRow key={runner.id ?? runner.name} runner={runner} />
                  ))}
                </ul>
              </details>
            ) : null}
          </>
        )}
      </div>
    </section>
  );
}
