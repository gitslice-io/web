import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useMemo } from "react";

import type { AutomationRun } from "../../api/types";
import { useApi } from "../../api/useApi";
import {
  AutomationRunLog,
  AutomationStatusBadge,
  extractCreatedChangesetIds
} from "../../components/automations/AutomationRunLog";
import { CheckStatusBadge, LiveElapsedDuration } from "../../components/automations/RunBadges";
import { RunStatsBadges } from "../../components/automations/RunStatsBadges";
import { Breadcrumb, type Crumb } from "../../components/Breadcrumb";
import { useLiveEventsStatus, useWatchScope } from "../../components/LiveEventsProvider";
import { PageHeader } from "../../components/PageHeader";
import { Timestamp } from "../../components/Timestamp";
import { Alert } from "../../components/ui/Alert";
import { Button } from "../../components/ui/Button";
import { CopyButton } from "../../components/ui/CopyButton";
import { toast } from "../../components/ui/toast";
import { isFinalAutomationStatus, safeDetailsUrl } from "../../lib/checkStatus";
import { getErrorMessage } from "../../lib/errors";
import { shortChangesetId, shortHash } from "../../lib/objectId";
import { formatDepotPath } from "../../lib/repoPaths";
import { getRunTimingStats } from "../../lib/runStats";
import { configFileSliceLink, sliceHandleLink, workflowRouteParams } from "../../lib/workflows";
import { automationRunKey, automationRunsOfKeyPrefix } from "../../queries/automations";
import { automationRunsAllKeyPrefix, checkRunsQuery } from "../../queries/checks";
import { KeyValueSection, LiveStatusPill } from "./RunDetailShared";

export function AutomationRunDetailView({
  run,
  runId
}: {
  run: AutomationRun;
  runId: string;
}) {
  const api = useApi();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { connected: liveConnected } = useLiveEventsStatus();

  const status = (run.status ?? "queued").toLowerCase();
  const isFinal = isFinalAutomationStatus(status);
  const isActive = !isFinal;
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
    automationRunIds: runId ? [runId] : [],
    changesetIds: run.changesetId ? [run.changesetId] : [],
    enabled: Boolean(runId && isActive)
  });

  const linkedChecksQuery = useQuery({
    ...checkRunsQuery(api, run.changesetId ?? "", run.patchsetId ?? ""),
    enabled: Boolean(run.changesetId && run.patchsetId && api.listCheckRuns),
    retry: false
  });
  const linkedChecks = useMemo(
    () => (linkedChecksQuery.data ?? []).filter((check) => check.automationRunId === run.id),
    [linkedChecksQuery.data, run.id]
  );

  const cancelMutation = useMutation({
    mutationFn: () => api.cancelAutomationRun({ runId }),
    onSuccess: async () => {
      toast.info(`Canceled ${run.automationId || runId}`);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: automationRunKey(runId) }),
        queryClient.invalidateQueries({ queryKey: automationRunsAllKeyPrefix }),
        queryClient.invalidateQueries({ queryKey: automationRunsOfKeyPrefix })
      ]);
    }
  });

  const rerunMutation = useMutation({
    mutationFn: () => api.rerunAutomationRun({ runId }),
    onSuccess: async (created) => {
      toast.success(`Reran ${run.automationId || runId}`);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: automationRunsAllKeyPrefix }),
        queryClient.invalidateQueries({ queryKey: automationRunsOfKeyPrefix })
      ]);
      if (created?.id) {
        void navigate({ params: { runId: created.id }, to: "/runs/$runId" });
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
  const primaryDaemon = linkedChecks.find((check) => check.daemonId || check.daemonName);
  const runnerDaemonId = (run.runnerDaemonId ?? "").trim() || primaryDaemon?.daemonId || "";
  const runnerDaemonLabel =
    (run.runnerDaemonId && primaryDaemon?.daemonId === run.runnerDaemonId
      ? primaryDaemon.daemonName
      : "") ||
    (run.runnerDaemonId ? run.runnerDaemonId : primaryDaemon?.daemonName || "");
  const configLink = configFileSliceLink(run.account ?? "", run.configFile, run.definitionCommitId);
  const targetSliceLink = sliceHandleLink(run.targetSliceHandle, run.account);
  const previewCsHandle = shortChangesetId(run.previewChangesetId ?? "");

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
    if (run.automationId) {
      crumbs.push({
        label: run.automationId,
        params: workflowRouteParams(run.account, run.automationId),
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
  crumbs.push({ label: run.stepId ? `${run.automationId} · ${run.stepId}` : run.automationId || runId });

  const actionError = cancelMutation.error ?? rerunMutation.error;
  const headingName = run.stepId
    ? `${run.automationId || "Automation"} / ${run.stepId}`
    : run.automationId || runId;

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
            {isActive ? (
              <Button
                disabled={cancelMutation.isPending}
                onClick={() => cancelMutation.mutate()}
                size="sm"
                variant="danger"
              >
                {cancelMutation.isPending ? "Canceling…" : "Cancel"}
              </Button>
            ) : run.parentRunId ? (
              <Link
                className="inline-flex min-h-8 items-center rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                params={{ runId: run.parentRunId }}
                to="/runs/$runId"
              >
                Open parent pipeline ↗
              </Link>
            ) : (
              <Button
                disabled={rerunMutation.isPending}
                onClick={() => rerunMutation.mutate()}
                size="sm"
                variant="secondary"
              >
                {rerunMutation.isPending ? "Rerunning…" : "Rerun"}
              </Button>
            )}
          </div>
        }
        title={
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="truncate font-mono text-base font-semibold tracking-normal text-zinc-950 sm:text-lg dark:text-zinc-50">
              {headingName}
            </h1>
            <AutomationStatusBadge status={run.status} />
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

      {status === "queued" && run.queueReason ? (
        <div className="mb-4">
          <Alert tone="warning" title="Queued">
            {run.queueReason}
          </Alert>
        </div>
      ) : null}

      {status === "waiting" ? (
        <div className="mb-4">
          <Alert tone="info" title="Waiting">
            This run is waiting on a pipeline step or external callback to complete.
          </Alert>
        </div>
      ) : null}

      {run.error ? (
        <div className="mb-4">
          <Alert
            title={status === "canceled" ? "Canceled" : "Run error"}
            tone={status === "canceled" ? "neutral" : "error"}
          >
            <span className="font-mono text-xs">{run.error}</span>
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
                <span className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-600 dark:text-zinc-300" title={run.commitId}>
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
                <span className="truncate font-mono text-[11px] text-slate-500 dark:text-zinc-400" title={run.targetRef}>
                  {run.targetRef}
                </span>
              ) : null}
              {configLink && run.configFile ? (
                <Link
                  className="break-all font-mono text-[11px] font-medium text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
                  params={configLink.params}
                  search={configLink.search}
                  title={run.definitionCommitId ? `${run.configFile} @ ${run.definitionCommitId}` : run.configFile}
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
              <RunStatsBadges compact stats={deterministicStats} />
              {run.metrics?.runtime ? (
                <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-px font-mono text-[11px] text-slate-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                  {run.metrics.runtime}
                </span>
              ) : null}
              {runnerDaemonId ? (
                <Link
                  className="font-mono text-[11px] text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
                  params={{ daemonId: runnerDaemonId }}
                  to="/runners/$daemonId"
                >
                  on {runnerDaemonLabel || runnerDaemonId}
                </Link>
              ) : runnerDaemonLabel ? (
                <span className="font-mono text-[11px]">on {runnerDaemonLabel}</span>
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

        {linkedChecks.length > 0 ? (
          <div className="border-t border-slate-100 pt-2.5 dark:border-zinc-800">
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-zinc-400">
              Linked check runs ({linkedChecks.length})
            </p>
            <ul className="divide-y divide-slate-100 rounded-md border border-slate-200 dark:divide-zinc-800 dark:border-zinc-800">
              {linkedChecks.map((check) => (
                <li
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                  key={check.id || check.checkName}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                      {check.checkName}
                    </span>
                    <CheckStatusBadge status={check.status} />
                    {check.daemonName ? (
                      <span className="text-slate-500 dark:text-zinc-400">on {check.daemonName}</span>
                    ) : null}
                  </div>
                  {check.id ? (
                    <Link
                      className="font-medium text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
                      params={{ runId: check.id }}
                      to="/runs/$runId"
                    >
                      Open check run ↗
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
        <AutomationRunLog
          hideOutputs={outputs.length > 0}
          maxLogHeightClassName="max-h-[70vh]"
          priority="foreground"
          run={run}
        />
      </section>
    </section>
  );
}
