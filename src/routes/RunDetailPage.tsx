import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { useMemo, useState } from "react";

import { isDefiniteClientError } from "../api/rpcError";
import type { WorkflowRun } from "../api/types";
import { useApi } from "../api/useApi";
import { useAppAuth } from "../auth/AppAuthProvider";
import { Breadcrumb, type Crumb } from "../components/Breadcrumb";
import {
  LIVE_EVENTS_FALLBACK_POLL_MS,
  useLiveEventsStatus,
  useWatchScope
} from "../components/LiveEventsProvider";
import { PageHeader } from "../components/PageHeader";
import { SliceLoadingBlock, SliceNotice } from "../components/slices/SlicePageParts";
import { Timestamp } from "../components/Timestamp";
import { Alert } from "../components/ui/Alert";
import { Button } from "../components/ui/Button";
import { CopyButton } from "../components/ui/CopyButton";
import { toast } from "../components/ui/toast";
import { extractCreatedChangesetIds, RunLogViewer } from "../components/workflows/RunLogViewer";
import { RunStatsBadges } from "../components/workflows/RunStatsBadges";
import {
  EvidenceKindBadge,
  LiveElapsedDuration,
  StatusBadge
} from "../components/workflows/StatusBadge";
import {
  deriveWorkflowRunStatus,
  formatRunReason,
  formatWaitingReason,
  isWorkflowRunActive,
  safeDetailsUrl,
  shouldShowExitCode
} from "../lib/checkStatus";
import { getErrorMessage } from "../lib/errors";
import { shortChangesetId, shortHash } from "../lib/objectId";
import { formatDepotPath } from "../lib/repoPaths";
import { getRunTimingStats } from "../lib/runStats";
import { configFileSliceLink, sliceHandleLink, workflowRouteParams } from "../lib/workflows";
import { changesetRunsAllKeyPrefix, checksQuery } from "../queries/checks";
import {
  workflowRunKey,
  workflowRunQuery,
  workflowRunsFeedKeyPrefix,
  workflowRunsOfKeyPrefix
} from "../queries/workflows";
import { KeyValueSection, LiveStatusPill, RunAccessNotice } from "./run-detail/RunDetailShared";

type PendingConfirm =
  | { kind: "cancel"; token: string; message: string }
  | { kind: "rerun"; stepKey?: string; token: string; message: string };

export function RunDetailPage() {
  const api = useApi();
  const { isLoaded, isSignedIn } = useAppAuth();
  const { connected: liveConnected } = useLiveEventsStatus();
  const params = useParams({ strict: false }) as { runId?: string };
  const runId = (params.runId ?? "").trim();

  const runQuery = useQuery({
    ...workflowRunQuery(api, runId),
    enabled: Boolean(isLoaded && runId),
    retry: (failures, error) => !isDefiniteClientError(error) && failures < 2,
    refetchInterval: (query) => {
      const data = query.state.data;
      if (!data || !isWorkflowRunActive(data)) {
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

  if (runQuery.data) {
    return <UnifiedRunDetail run={runQuery.data} runId={runId} />;
  }

  if (!isLoaded || runQuery.isPending) {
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
        error={runQuery.error}
        isSignedIn={Boolean(isSignedIn)}
        onRetry={() => {
          void runQuery.refetch();
        }}
        runId={runId}
      />
    </section>
  );
}

function UnifiedRunDetail({ run, runId }: { run: WorkflowRun; runId: string }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { connected: liveConnected } = useLiveEventsStatus();
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);

  const status = deriveWorkflowRunStatus(run);
  const phase = (run.phase ?? "").toLowerCase();
  const isActive = isWorkflowRunActive(run);
  const csHandle = shortChangesetId(run.changesetId ?? "");
  const detailsHref = safeDetailsUrl(run.detailsUrl);
  const createdChangesets = useMemo(
    () =>
      extractCreatedChangesetIds(run.outputs).filter((csId) => {
        const handle = shortChangesetId(csId);
        return Boolean(handle) && handle !== csHandle;
      }),
    [csHandle, run.outputs]
  );

  useWatchScope({
    runIds: runId ? [runId] : [],
    changesetIds: run.changesetId ? [run.changesetId] : [],
    enabled: Boolean(runId && isActive)
  });

  const linkedChecksQuery = useQuery({
    ...checksQuery(api, run.changesetId ?? "", run.patchsetId ?? ""),
    enabled: Boolean(run.changesetId && run.patchsetId && typeof api.listChecks === "function"),
    retry: false
  });

  const linkedVerdicts = useMemo(
    () =>
      (linkedChecksQuery.data?.checks ?? []).filter(
        (verdict) =>
          verdict.activeEvidence?.runId === run.id ||
          (run.workflowId && verdict.producerWorkflowId === run.workflowId)
      ),
    [linkedChecksQuery.data?.checks, run.id, run.workflowId]
  );

  const invalidateAfterAction = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: workflowRunKey(runId) }),
      queryClient.invalidateQueries({ queryKey: changesetRunsAllKeyPrefix }),
      queryClient.invalidateQueries({ queryKey: workflowRunsOfKeyPrefix }),
      queryClient.invalidateQueries({ queryKey: workflowRunsFeedKeyPrefix })
    ]);
  };

  const cancelMutation = useMutation({
    mutationFn: (confirmToken?: string) =>
      api.cancelRun({
        runId,
        ...(confirmToken ? { confirmToken } : {})
      }),
    onSuccess: async (resp) => {
      if (resp.confirmationRequired && resp.confirmToken) {
        setPendingConfirm({
          kind: "cancel",
          token: resp.confirmToken,
          message: resp.confirmMessage || "Confirm canceling this run."
        });
        return;
      }
      setPendingConfirm(null);
      toast.info(`Canceled ${run.workflowId || runId}`);
      await invalidateAfterAction();
    }
  });

  const rerunMutation = useMutation({
    mutationFn: ({ stepKey, confirmToken }: { stepKey?: string; confirmToken?: string } = {}) =>
      api.rerunRun({
        runId,
        ...(stepKey ? { stepKey } : {}),
        ...(confirmToken ? { confirmToken } : {})
      }),
    onSuccess: async (resp, variables) => {
      if (resp.confirmationRequired && resp.confirmToken) {
        setPendingConfirm({
          kind: "rerun",
          stepKey: variables?.stepKey,
          token: resp.confirmToken,
          message: resp.confirmMessage || "Confirm rerunning this workflow."
        });
        return;
      }
      setPendingConfirm(null);
      toast.success(
        variables?.stepKey
          ? `Retried step ${variables.stepKey}`
          : `Reran ${run.workflowId || runId}`
      );
      await invalidateAfterAction();
      if (resp.run?.id && resp.run.id !== runId) {
        void navigate({ params: { runId: resp.run.id }, to: "/runs/$runId" });
      }
    }
  });

  const inputs = useMemo(
    () => Object.entries(run.inputs ?? {}).sort(([a], [b]) => a.localeCompare(b)),
    [run.inputs]
  );
  const outputs = useMemo(
    () => Object.entries(run.outputs ?? {}).sort(([a], [b]) => a.localeCompare(b)),
    [run.outputs]
  );

  // Pass `now = null` so RunStatsBadges stays 100% deterministic across SSR and hydration;
  // LiveElapsedDuration handles live client-only ticking duration in the header.
  const deterministicStats = useMemo(() => getRunTimingStats(run, null), [run]);
  const runnerId = (run.assignedRunnerId ?? "").trim();
  const runnerLabel = (run.assignedRunnerName ?? "").trim() || runnerId;
  const configLink = configFileSliceLink(run.account ?? "", run.configFile, run.definitionCommitId);
  const targetSliceLink = sliceHandleLink(run.targetSliceHandle, run.account);
  const previewCsHandle = shortChangesetId(run.previewChangesetId ?? "");

  const canCancel = isActive && (run.allowedActions ? Boolean(run.allowedActions.cancel) : true);
  const canRerun =
    !isActive && !run.parentRunId && (run.allowedActions ? Boolean(run.allowedActions.rerun) : true);
  const canRerunSteps = run.allowedActions ? Boolean(run.allowedActions.rerun) : true;

  const crumbs: Crumb[] = [{ label: "Home", to: "/" }];
  if (run.account) {
    crumbs.push({
      label: `@${run.account}`,
      params: { account: run.account },
      to: "/accounts/$account"
    });
    crumbs.push({
      label: "Workflows",
      params: { account: run.account },
      search: { tab: "workflows" },
      to: "/accounts/$account"
    });
    if (run.workflowId) {
      crumbs.push({
        label: run.workflowId,
        params: workflowRouteParams(run.account, run.workflowId),
        to: "/accounts/$account/workflows/$"
      });
    }
  }
  if (csHandle) {
    crumbs.push({
      label: `cs ${csHandle}`,
      params: { id: csHandle },
      to: "/cs/$id"
    });
  }
  if (run.parentRunId) {
    crumbs.push({
      label: "Parent pipeline",
      params: { runId: run.parentRunId },
      to: "/runs/$runId"
    });
  }
  crumbs.push({ label: run.stepKey ? `${run.workflowId} · ${run.stepKey}` : run.workflowId || runId });

  const actionError = cancelMutation.error ?? rerunMutation.error;
  const headingName = run.stepKey
    ? `${run.workflowId || "Workflow"} / ${run.stepKey}`
    : run.workflowId || runId;
  const reasonLabel = formatRunReason(run.reason);
  const waitingLabel = phase === "waiting" ? formatWaitingReason(run.waitingReason) : "";

  return (
    <section className="mx-auto w-full max-w-5xl pb-12">
      <PageHeader
        breadcrumb={<Breadcrumb items={crumbs} />}
        primaryAction={
          <div className="flex flex-wrap items-center gap-2">
            {detailsHref ? (
              <a
                className="inline-flex min-h-8 items-center rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-sky-700 transition hover:border-slate-300 hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-sky-300 dark:hover:bg-zinc-800"
                href={detailsHref}
                rel="noopener noreferrer"
                target="_blank"
              >
                External details ↗
              </a>
            ) : null}
            {canCancel ? (
              <Button
                disabled={cancelMutation.isPending}
                onClick={() => cancelMutation.mutate(undefined)}
                size="sm"
                variant="danger"
              >
                {cancelMutation.isPending ? "Canceling…" : "Cancel"}
              </Button>
            ) : !isActive && run.parentRunId ? (
              <Link
                className="inline-flex min-h-8 items-center rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                params={{ runId: run.parentRunId }}
                to="/runs/$runId"
              >
                Open parent pipeline ↗
              </Link>
            ) : canRerun ? (
              <Button
                disabled={rerunMutation.isPending}
                onClick={() => rerunMutation.mutate({})}
                size="sm"
                variant="secondary"
              >
                {rerunMutation.isPending ? "Rerunning…" : "Rerun"}
              </Button>
            ) : null}
          </div>
        }
        title={
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="truncate font-mono text-base font-semibold tracking-normal text-zinc-950 sm:text-lg dark:text-zinc-50">
              {headingName}
            </h1>
            <StatusBadge run={run} />
            {shouldShowExitCode(run) ? (
              <span className="rounded border border-rose-200 bg-rose-50 px-1.5 py-0.5 font-mono text-xs font-medium text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                exit {run.exitCode}
              </span>
            ) : null}
            <LiveElapsedDuration
              active={isActive}
              className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs text-slate-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
              end={run.finishedAt}
              start={run.startedAt || run.createdAt}
            />
            {isActive ? <LiveStatusPill connected={liveConnected} /> : null}
            <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-xs text-slate-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
              <span data-testid="run-id-value">{runId}</span>
              <CopyButton
                ariaLabel={`Copy run ID ${runId}`}
                copiedLabel="Copied"
                label="Copy"
                size="xs"
                value={runId}
                variant="ghost"
              />
            </span>
          </div>
        }
      />

      {pendingConfirm ? (
        <div className="mb-4" data-testid="run-action-confirm-banner">
          <Alert title="Confirmation required" tone="warning">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>{pendingConfirm.message}</span>
              <div className="flex shrink-0 items-center gap-2">
                <Button
                  onClick={() => setPendingConfirm(null)}
                  size="xs"
                  variant="ghost"
                >
                  Dismiss
                </Button>
                <Button
                  disabled={cancelMutation.isPending || rerunMutation.isPending}
                  onClick={() => {
                    if (pendingConfirm.kind === "cancel") {
                      cancelMutation.mutate(pendingConfirm.token);
                    } else {
                      rerunMutation.mutate({
                        stepKey: pendingConfirm.stepKey,
                        confirmToken: pendingConfirm.token
                      });
                    }
                  }}
                  size="xs"
                  variant={pendingConfirm.kind === "cancel" ? "danger" : "primary"}
                >
                  {pendingConfirm.kind === "cancel" ? "Confirm cancel" : "Confirm rerun"}
                </Button>
              </div>
            </div>
          </Alert>
        </div>
      ) : null}

      {actionError ? (
        <div className="mb-4">
          <Alert tone="error">{getErrorMessage(actionError, "Action failed.")}</Alert>
        </div>
      ) : null}

      {run.isPreview ? (
        <div className="mb-4" data-testid="run-preview-banner">
          <Alert title="Preview run (unlanded definition)" tone="warning">
            <span>
              This run used an unlanded workflow definition
              {previewCsHandle ? (
                <>
                  {" "}from{" "}
                  <Link
                    className="font-mono font-semibold underline underline-offset-2"
                    params={{ id: previewCsHandle }}
                    to="/cs/$id"
                  >
                    cs/{previewCsHandle}
                  </Link>
                </>
              ) : null}
              {run.previewPatchsetId ? (
                <>
                  {" "}({<code className="font-mono">{run.previewPatchsetId}</code>})
                </>
              ) : null}
              . Preview runs are isolated and never satisfy required CI checks.
            </span>
          </Alert>
        </div>
      ) : null}

      {phase === "queued" && run.queueReason ? (
        <div className="mb-4">
          <Alert title="Queued" tone="warning">
            {run.queueReason}
          </Alert>
        </div>
      ) : null}

      {phase === "waiting" ? (
        <div className="mb-4">
          <Alert title="Waiting" tone="info">
            {waitingLabel || "This run is waiting on a pipeline step or external callback to complete."}
          </Alert>
        </div>
      ) : null}

      {run.error || (reasonLabel && status !== "succeeded") ? (
        <div className="mb-4">
          <Alert
            title={
              status === "canceled"
                ? reasonLabel || "Canceled"
                : reasonLabel || "Run error"
            }
            tone={status === "canceled" ? "neutral" : "error"}
          >
            <span className="font-mono text-xs">{run.error || reasonLabel}</span>
          </Alert>
        </div>
      ) : null}

      {/* Context strip */}
      <section
        aria-label="Run context"
        className="mb-4 space-y-3 rounded-lg border border-slate-200 bg-white p-4 shadow-xs dark:border-zinc-800 dark:bg-zinc-900"
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-zinc-400">
              Trigger
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-zinc-900 dark:text-zinc-100">
              <span className="font-mono font-medium">{run.eventKind || "manual"}</span>
              {run.triggeredBy ? (
                <span className="text-slate-600 dark:text-zinc-300">
                  by <span className="font-mono">{run.triggeredBy}</span>
                </span>
              ) : null}
              {run.triggeredByKind ? (
                <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-px text-[11px] text-slate-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                  {run.triggeredByKind}
                </span>
              ) : null}
            </div>
          </div>

          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-zinc-400">
              Folder &amp; Action
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-zinc-900 dark:text-zinc-100">
              {run.folder ? (
                <code className="break-all font-mono">{formatDepotPath(run.folder)}</code>
              ) : (
                <span className="text-slate-400">—</span>
              )}
              {run.action ? (
                <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-px font-mono text-[11px] text-slate-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                  {run.action}
                </span>
              ) : null}
              {run.executionTarget ? (
                <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-px font-mono text-[11px] text-slate-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                  {run.executionTarget}
                </span>
              ) : null}
              {run.templateId ? (
                <span className="rounded border border-indigo-200 bg-indigo-50 px-1.5 py-px font-mono text-[11px] text-indigo-800 dark:border-indigo-900/60 dark:bg-indigo-950/40 dark:text-indigo-200">
                  uses {run.templateId}
                </span>
              ) : null}
            </div>
          </div>

          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-zinc-400">
              Source &amp; Changeset
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-zinc-900 dark:text-zinc-100">
              {csHandle ? (
                <Link
                  className="font-mono font-medium text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
                  params={{ id: csHandle }}
                  to="/cs/$id"
                >
                  cs/{csHandle}
                </Link>
              ) : null}
              {run.patchsetId ? (
                <span className="font-mono text-[11px] text-slate-500 dark:text-zinc-400">
                  {run.patchsetId}
                </span>
              ) : null}
              {run.commitId ? (
                <span
                  className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-600 dark:text-zinc-300"
                  title={run.commitId}
                >
                  {shortHash(run.commitId, 7)}
                </span>
              ) : null}
              {run.pinnedCommitId ? (
                <span
                  className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-1.5 py-px font-mono text-[11px] text-slate-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
                  data-testid="run-pinned-commit"
                  title={`Pinned commit ${run.pinnedCommitId}`}
                >
                  pinned {shortHash(run.pinnedCommitId, 7)}
                </span>
              ) : null}
              {targetSliceLink ? (
                <Link
                  className="inline-flex items-center gap-1 rounded border border-sky-200 bg-sky-50 px-1.5 py-px font-mono text-[11px] font-medium text-sky-800 hover:bg-sky-100 dark:border-sky-900/60 dark:bg-sky-950/40 dark:text-sky-200 dark:hover:bg-sky-950/70"
                  data-testid="run-target-slice-link"
                  params={targetSliceLink.params}
                  title={
                    run.targetSliceVersion
                      ? `Bound slice ${targetSliceLink.label} (v${run.targetSliceVersion})`
                      : `Bound slice ${targetSliceLink.label}`
                  }
                  to={targetSliceLink.to}
                >
                  slice {targetSliceLink.label}
                </Link>
              ) : run.targetSliceHandle ? (
                <span
                  className="rounded border border-slate-200 bg-slate-50 px-1.5 py-px font-mono text-[11px] text-slate-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
                  data-testid="run-target-slice-label"
                >
                  slice {run.targetSliceHandle}
                </span>
              ) : null}
              {run.targetRef ? (
                <span
                  className="truncate font-mono text-[11px] text-slate-500 dark:text-zinc-400"
                  title={run.targetRef}
                >
                  {run.targetRef}
                </span>
              ) : null}
              {configLink && run.configFile ? (
                <Link
                  className="break-all font-mono text-[11px] font-medium text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
                  params={configLink.params}
                  search={configLink.search}
                  title={
                    run.definitionCommitId
                      ? `${run.configFile} @ ${run.definitionCommitId}`
                      : run.configFile
                  }
                  to={configLink.to}
                >
                  {formatDepotPath(run.configFile)}
                  {run.definitionCommitId ? `@${shortHash(run.definitionCommitId, 7)}` : ""}
                </Link>
              ) : run.definitionCommitId ? (
                <span
                  className="font-mono text-[11px] text-slate-500 dark:text-zinc-400"
                  title={`Definition commit ${run.definitionCommitId}`}
                >
                  def {shortHash(run.definitionCommitId, 7)}
                </span>
              ) : null}
              {!csHandle &&
              !run.commitId &&
              !run.pinnedCommitId &&
              !run.targetSliceHandle &&
              !run.targetRef &&
              !run.configFile &&
              !run.definitionCommitId ? (
                <span className="text-slate-400">—</span>
              ) : null}
            </div>
          </div>

          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-zinc-400">
              Timing &amp; Execution
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 dark:text-zinc-300">
              {run.createdAt ? (
                <span>
                  Created <Timestamp relative value={run.createdAt} />
                </span>
              ) : null}
              {run.attempt && run.attempt > 1 ? (
                <span className="font-mono text-[11px]">
                  attempt {run.attempt}
                  {run.maxAttempts ? `/${run.maxAttempts}` : ""}
                </span>
              ) : null}
              {run.executionEpoch && Number(run.executionEpoch) > 1 ? (
                <span className="font-mono text-[11px]" title="Execution lease epoch">
                  epoch {run.executionEpoch}
                </span>
              ) : null}
              {run.trustClass ? (
                <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-px font-mono text-[11px] text-slate-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                  {run.trustClass}
                </span>
              ) : null}
              <RunStatsBadges compact stats={deterministicStats} />
              {run.metrics?.runtime ? (
                <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-px font-mono text-[11px] text-slate-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                  {run.metrics.runtime}
                </span>
              ) : null}
              {runnerId ? (
                <Link
                  className="font-mono text-[11px] text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
                  params={{ runnerId }}
                  to="/runners/$runnerId"
                >
                  on {runnerLabel}
                </Link>
              ) : runnerLabel ? (
                <span className="font-mono text-[11px]">on {runnerLabel}</span>
              ) : null}
              {run.rerunOf ? (
                <Link
                  className="font-mono text-[11px] text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
                  params={{ runId: run.rerunOf }}
                  to="/runs/$runId"
                >
                  rerun of {run.rerunOf}
                </Link>
              ) : null}
              {run.supersededByRunId ? (
                <Link
                  className="font-mono text-[11px] text-amber-700 underline-offset-2 hover:underline dark:text-amber-300"
                  params={{ runId: run.supersededByRunId }}
                  to="/runs/$runId"
                >
                  superseded by {run.supersededByRunId}
                </Link>
              ) : null}
            </div>
          </div>
        </div>

        {createdChangesets.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2.5 text-xs dark:border-zinc-800">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-zinc-400">
              Created changesets
            </span>
            {createdChangesets.map((csId) => {
              const handle = shortChangesetId(csId);
              return (
                <Link
                  className="inline-flex items-center gap-1 rounded border border-sky-200 bg-sky-50 px-2 py-0.5 font-mono text-xs font-medium text-sky-800 hover:bg-sky-100 dark:border-sky-900/60 dark:bg-sky-950/40 dark:text-sky-200"
                  key={csId}
                  params={{ id: handle }}
                  to="/cs/$id"
                >
                  cs/{handle}
                </Link>
              );
            })}
          </div>
        ) : null}

        {run.parentRunId ? (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs dark:border-zinc-800">
            <span className="text-slate-600 dark:text-zinc-400">
              Pipeline step{" "}
              {run.stepIndex ? <span className="font-mono">#{run.stepIndex}</span> : null} of parent
              run <code className="font-mono text-zinc-900 dark:text-zinc-100">{run.parentRunId}</code>
            </span>
            <Link
              className="font-medium text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
              params={{ runId: run.parentRunId }}
              to="/runs/$runId"
            >
              Open parent run ↗
            </Link>
          </div>
        ) : null}

        {linkedVerdicts.length > 0 ? (
          <div className="border-t border-slate-100 pt-2.5 dark:border-zinc-800">
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-zinc-400">
              Check verdicts ({linkedVerdicts.length})
            </p>
            <ul className="divide-y divide-slate-100 rounded-md border border-slate-200 dark:divide-zinc-800 dark:border-zinc-800">
              {linkedVerdicts.map((verdict) => (
                <li
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                  key={verdict.checkKey}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                      {verdict.checkKey}
                    </span>
                    <StatusBadge status={verdict.status} />
                    {verdict.required ? (
                      <span className="rounded border border-amber-300 bg-amber-50 px-1.5 py-px text-[11px] font-semibold text-amber-900 dark:border-amber-800/80 dark:bg-amber-950/50 dark:text-amber-200">
                        Required
                      </span>
                    ) : null}
                    <EvidenceKindBadge evidenceKind={verdict.activeEvidence?.evidenceKind} />
                    {verdict.activeEvidence?.summary ? (
                      <span className="text-slate-600 dark:text-zinc-300">
                        {verdict.activeEvidence.summary}
                      </span>
                    ) : null}
                  </div>
                  {csHandle ? (
                    <Link
                      className="font-medium text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
                      params={{ id: csHandle }}
                      to="/cs/$id"
                    >
                      Open changeset ↗
                    </Link>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {inputs.length > 0 || outputs.length > 0 ? (
          <div className="grid gap-2 border-t border-slate-100 pt-2.5 dark:border-zinc-800">
            <KeyValueSection entries={inputs} title="Inputs" />
            <KeyValueSection
              defaultOpen={outputs.length <= 6}
              entries={outputs}
              renderChip
              title="Outputs"
            />
          </div>
        ) : null}
      </section>

      {/* Live Log & Pipeline Cockpit */}
      <section
        aria-label="Run output and pipeline"
        className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xs dark:border-zinc-800 dark:bg-zinc-900"
      >
        <RunLogViewer
          hideOutputs={outputs.length > 0}
          maxLogHeightClassName="max-h-[70vh]"
          onRerunStep={
            canRerunSteps ? (stepKey) => rerunMutation.mutate({ stepKey }) : undefined
          }
          priority="foreground"
          rerunningStepKey={
            rerunMutation.isPending ? (rerunMutation.variables?.stepKey ?? "") : ""
          }
          run={run}
        />
      </section>
    </section>
  );
}
