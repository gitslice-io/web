import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useNavigate, useParams, useSearch } from "@tanstack/react-router";

import { useApi } from "../api/useApi";
import { useAppAuth } from "../auth/AppAuthProvider";
import { Breadcrumb, type Crumb } from "../components/Breadcrumb";
import { useWatchScope } from "../components/LiveEventsProvider";
import { PageHeader } from "../components/PageHeader";
import { RunnerStatsView, RunnerWindowSwitcher } from "../components/slices/RunnerStatsPanel";
import { RunnerIdChip, RunnerStatusPill } from "../components/slices/RunnerUI";
import { getErrorMessage, SliceLoadingBlock, SliceNotice } from "../components/slices/SlicePageParts";
import { runnerName } from "../lib/runners";
import { runnerStatsQuery, type RunnerStatsWindow } from "../queries/runners";
import type { RunnerStatsSearch } from "./searchSchemas";

export function RunnerStatsPage() {
  const api = useApi();
  const { isLoaded, isSignedIn } = useAppAuth();
  const navigate = useNavigate();
  const params = useParams({ strict: false }) as { runnerId?: string };
  const search = useSearch({ strict: false }) as RunnerStatsSearch;
  const runnerId = params.runnerId ?? "";
  const window: RunnerStatsWindow =
    search.window === "7d" || search.window === "30d" ? search.window : "24h";

  const enabled = Boolean(isLoaded && isSignedIn && runnerId);
  const query = useQuery({
    ...runnerStatsQuery(api, runnerId, window),
    enabled,
    placeholderData: keepPreviousData,
    retry: false
  });

  const runner = query.data?.runner;
  const titleText = runner ? runnerName(runner) : runnerId || "Runner";
  const account = runner?.account ?? "";

  useWatchScope({
    accountRunners: account ? [account] : [],
    enabled: Boolean(enabled && account)
  });

  const crumbs: Crumb[] = [{ label: "Home", to: "/" }];
  if (account) {
    crumbs.push({
      label: `@${account}`,
      params: { account },
      search: { tab: "runners" },
      to: "/accounts/$account"
    });
  }
  crumbs.push({ label: titleText });

  function selectWindow(next: RunnerStatsWindow) {
    void navigate({
      params: { runnerId },
      replace: true,
      search: next === "24h" ? {} : { window: next },
      to: "/runners/$runnerId"
    });
  }

  return (
    <section className="mx-auto w-full max-w-5xl">
      <PageHeader
        breadcrumb={<Breadcrumb items={crumbs} />}
        primaryAction={<RunnerWindowSwitcher onChange={selectWindow} window={window} />}
        title={
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="truncate text-base font-semibold tracking-normal text-zinc-950 sm:text-lg dark:text-zinc-50">
              {titleText}
            </h1>
            {runner ? <RunnerStatusPill online={runner.status === "online"} /> : null}
            {runnerId ? <RunnerIdChip id={runnerId} /> : null}
          </div>
        }
      />

      <div className="mt-4">
        {!isLoaded || query.isPending ? (
          <SliceLoadingBlock />
        ) : query.isError ? (
          <SliceNotice title="Could not load runner stats" tone="error">
            {getErrorMessage(query.error)}
          </SliceNotice>
        ) : (
          <div className={query.isPlaceholderData ? "opacity-60 transition-opacity" : "transition-opacity"}>
            <RunnerStatsView data={query.data} window={window} />
          </div>
        )}
      </div>
    </section>
  );
}
