import { useQuery } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";

import { isDefiniteClientError, isNotFoundError } from "../api/rpcError";
import { useApi } from "../api/useApi";
import { useAppAuth } from "../auth/AppAuthProvider";
import { Breadcrumb } from "../components/Breadcrumb";
import {
  LIVE_EVENTS_FALLBACK_POLL_MS,
  useLiveEventsStatus
} from "../components/LiveEventsProvider";
import { PageHeader } from "../components/PageHeader";
import { SliceLoadingBlock, SliceNotice } from "../components/slices/SlicePageParts";
import {
  classifyRunId,
  isFinalAutomationStatus,
  isTerminalCheckStatus
} from "../lib/checkStatus";
import { automationRunQuery } from "../queries/automations";
import { checkRunQuery } from "../queries/checks";
import { AutomationRunDetailView } from "./run-detail/AutomationRunDetailView";
import { CheckRunDetailView } from "./run-detail/CheckRunDetailView";
import { RunAccessNotice } from "./run-detail/RunDetailShared";

export function RunDetailPage() {
  const api = useApi();
  const { isLoaded, isSignedIn } = useAppAuth();
  const { connected: liveConnected } = useLiveEventsStatus();
  const params = useParams({ strict: false }) as { runId?: string };
  const runId = (params.runId ?? "").trim();
  const kind = classifyRunId(runId);

  const tryAutomationFirst = kind === "automation" || kind === "unknown";
  const automationQuery = useQuery({
    ...automationRunQuery(api, runId),
    enabled: Boolean(isLoaded && runId && tryAutomationFirst),
    retry: (failures, error) => !isDefiniteClientError(error) && failures < 2,
    refetchInterval: (query) => {
      const data = query.state.data;
      if (!data || isFinalAutomationStatus(data.status)) {
        return false;
      }
      return liveConnected ? false : LIVE_EVENTS_FALLBACK_POLL_MS;
    }
  });

  const shouldTryCheckFallback =
    kind === "unknown" &&
    automationQuery.isError &&
    isNotFoundError(automationQuery.error);

  const checkQuery = useQuery({
    ...checkRunQuery(api, runId),
    enabled: Boolean(isLoaded && runId && (kind === "check" || shouldTryCheckFallback)),
    retry: (failures, error) => !isDefiniteClientError(error) && failures < 2,
    refetchInterval: (query) => {
      const data = query.state.data;
      if (!data || isTerminalCheckStatus(data.status)) {
        return false;
      }
      return liveConnected ? false : LIVE_EVENTS_FALLBACK_POLL_MS;
    }
  });

  if (!runId) {
    return (
      <section className="mx-auto w-full max-w-5xl pb-12">
        <SliceNotice title="Run not found">No run ID was specified.</SliceNotice>
      </section>
    );
  }

  if (automationQuery.data) {
    return <AutomationRunDetailView run={automationQuery.data} runId={runId} />;
  }

  if (checkQuery.data) {
    return <CheckRunDetailView run={checkQuery.data} runId={runId} />;
  }

  const isLoading =
    !isLoaded ||
    (kind === "check"
      ? checkQuery.isPending
      : automationQuery.isPending || (shouldTryCheckFallback && checkQuery.isPending));

  if (isLoading) {
    return (
      <section className="mx-auto w-full max-w-5xl pb-12">
        <PageHeader
          breadcrumb={<Breadcrumb items={[{ label: "Home", to: "/" }, { label: runId }]} />}
          title={
            <h1 className="truncate font-mono text-base font-semibold text-zinc-950 sm:text-lg dark:text-zinc-50">
              {runId}
            </h1>
          }
        />
        <SliceLoadingBlock />
      </section>
    );
  }

  const activeError =
    kind === "check" || shouldTryCheckFallback ? checkQuery.error : automationQuery.error;

  return (
    <section className="mx-auto w-full max-w-5xl pb-12">
      <PageHeader
        breadcrumb={<Breadcrumb items={[{ label: "Home", to: "/" }, { label: runId }]} />}
        title={
          <h1 className="truncate font-mono text-base font-semibold text-zinc-950 sm:text-lg dark:text-zinc-50">
            {runId}
          </h1>
        }
      />
      <RunAccessNotice
        error={activeError}
        isSignedIn={Boolean(isSignedIn)}
        onRetry={() => {
          if (kind === "check" || shouldTryCheckFallback) {
            void checkQuery.refetch();
          } else {
            void automationQuery.refetch();
          }
        }}
        runId={runId}
      />
    </section>
  );
}
