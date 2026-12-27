import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { useMemo } from "react";

import {
  isDefiniteClientError,
  isNotFoundError,
  isPermissionDeniedError,
  isUnauthenticatedError
} from "../api/rpcError";
import type { AutomationRun, CheckRun } from "../api/types";
import { useApi } from "../api/useApi";
import { useAppAuth } from "../auth/AppAuthProvider";
import { currentPath, rememberReturnTo } from "../auth/returnTo";
import {
  AutomationRunLog,
  AutomationStatusBadge,
  extractCreatedChangesetIds,
  OutputChip
} from "../components/automations/AutomationRunLog";
import { CheckRunLogTail } from "../components/automations/CheckRunLogTail";
import { RunArtifactsStrip } from "../components/automations/RunArtifactsStrip";
import {
  CheckStatusBadge,
  LiveElapsedDuration,
  ProvenanceTag,
  queuedOfflineDaemonMessage
} from "../components/automations/RunBadges";
import { RunStatsBadges } from "../components/automations/RunStatsBadges";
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
import {
  classifyRunId,
  isFinalAutomationStatus,
  isTerminalCheckStatus,
  isUserUploadedProvenance,
  safeDetailsUrl,
  shouldShowExitCode
} from "../lib/checkStatus";
import { cn } from "../lib/cn";
import { getErrorMessage } from "../lib/errors";
import { shortChangesetId } from "../lib/objectId";
import { formatDepotPath } from "../lib/repoPaths";
import { getRunTimingStats } from "../lib/runStats";
import {
  automationRunKey,
  automationRunQuery,
  automationRunsOfKeyPrefix
} from "../queries/automations";
import {
  automationRunsAllKeyPrefix,
  checkRunKey,
  checkRunQuery,
  checkRunsAllKeyPrefix,
  checkRunsQuery
} from "../queries/checks";

function shortHash(value?: string): string {
  if (!value) return "";
  return value.replace(/^sha256:/, "").slice(0, 7);
}

function RunAccessNotice({
  error,
  isSignedIn,
  onRetry,
  runId
}: {
  error: unknown;
  isSignedIn: boolean;
  onRetry: () => void;
  runId: string;
}) {
  const unauth = isUnauthenticatedError(error);
  const denied = isPermissionDeniedError(error);
  const missing = isNotFoundError(error);

  if (!isSignedIn && (unauth || denied || missing)) {
    return (
      <SliceNotice title="Sign in to view this run">
        <p>
          Run <code className="font-mono text-xs">{runId}</code> may be private or require an
          authenticated session. Sign in to view its details and logs.
        </p>
        <Link
          className="mt-3 inline-flex rounded-md bg-zinc-950 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white"
          onClick={() => rememberReturnTo(currentPath())}
          reloadDocument
          to="/login"
        >
          Sign in
        </Link>
      </SliceNotice>
    );
  }

  if (unauth) {
    return (
      <SliceNotice title="Your session expired">
        <p>Sign in again to view run {runId}.</p>
        <Link
          className="mt-3 inline-flex rounded-md bg-zinc-950 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white"
          onClick={() => rememberReturnTo(currentPath())}
          reloadDocument
          to="/login"
        >
          Sign in
        </Link>
      </SliceNotice>
    );
  }

  if (denied) {
    return (
      <SliceNotice title="No access to this run">
        <p>
          You don&apos;t have permission to view run{" "}
          <code className="font-mono text-xs">{runId}</code>. It may belong to a private folder or
          account you aren&apos;t a member of.
        </p>
        <p className="mt-2">
          If an agent created it with your email, check your{" "}
          <Link className="font-medium underline underline-offset-2" to="/claims">
            claims page
          </Link>
          .
        </p>
      </SliceNotice>
    );
  }

  if (missing) {
    return (
      <SliceNotice title="Run not found">
        <p>
          No automation run or check run matches{" "}
          <code className="font-mono text-xs">{runId}</code>. Check the ID or verify you have
          access to its account.
        </p>
      </SliceNotice>
    );
  }

  return (
    <SliceNotice title="Could not load run" tone="error">
      <p>{getErrorMessage(error, "Unable to fetch run details.")}</p>
      <div className="mt-3">
        <Button onClick={onRetry} size="xs" variant="secondary">
          Retry
        </Button>
      </div>
    </SliceNotice>
  );
}

function LiveStatusPill({ connected }: { connected: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-semibold",
        connected
          ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200"
          : "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200"
      )}
      data-testid="run-live-pill"
      title={
        connected
          ? "Connected to live push updates"
          : "Live stream reconnecting — polling periodically"
      }
    >
      <span
        aria-hidden
        className={cn(
          "h-1.5 w-1.5 animate-pulse rounded-full",
          connected ? "bg-emerald-500" : "bg-amber-500"
        )}
      />
      {connected ? "Live" : "Updating"}
    </span>
  );
}

function KeyValueSection({
  defaultOpen = false,
  entries,
  renderChip = false,
  title
}: {
  defaultOpen?: boolean;
  entries: [string, string][];
  renderChip?: boolean;
  title: string;
}) {
  if (entries.length === 0) {
    return null;
  }
  return (
    <details
      className="rounded-md border border-slate-200 bg-slate-50/70 dark:border-zinc-800 dark:bg-zinc-950/50"
      open={defaultOpen}
    >
      <summary className="cursor-pointer select-none px-3 py-2 text-xs font-semibold uppercase tracking-wide text-slate-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-100">
        {title} ({entries.length})
      </summary>
      <div className="border-t border-slate-200 px-3 py-2.5 dark:border-zinc-800">
        {renderChip ? (
          <div className="flex flex-wrap gap-1.5">
            {entries.map(([k, v]) => (
              <OutputChip key={k} k={k} v={v} />
            ))}
          </div>
        ) : (
          <dl className="grid gap-1.5 sm:grid-cols-[minmax(8rem,auto)_minmax(0,1fr)]">
            {entries.map(([k, v]) => (
              <div className="contents" key={k}>
                <dt className="truncate font-mono text-xs font-medium text-slate-600 dark:text-zinc-400">
                  {k}
                </dt>
                <dd className="break-all font-mono text-xs text-zinc-900 dark:text-zinc-100">
                  {v || <span className="italic text-slate-400">(empty)</span>}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </details>
  );
}

function AutomationRunDetailView({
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

  const crumbs: Crumb[] = [{ label: "Home", to: "/" }];
  if (run.account) {
    crumbs.push({
      label: `@${run.account}`,
      params: { account: run.account },
      to: "/accounts/$account"
    });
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
                  {shortHash(run.commitId)}
                </span>
              ) : null}
              {run.targetRef ? (
                <span className="truncate font-mono text-[11px] text-slate-500 dark:text-zinc-400" title={run.targetRef}>
                  {run.targetRef}
                </span>
              ) : null}
              {!csHandle && !run.commitId && !run.targetRef ? (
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
              {primaryDaemon ? (
                primaryDaemon.daemonId ? (
                  <Link
                    className="font-mono text-[11px] text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
                    params={{ daemonId: primaryDaemon.daemonId }}
                    to="/runners/$daemonId"
                  >
                    on {primaryDaemon.daemonName || primaryDaemon.daemonId}
                  </Link>
                ) : (
                  <span className="font-mono text-[11px]">on {primaryDaemon.daemonName}</span>
                )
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
          run={run}
        />
      </section>
    </section>
  );
}

function CheckRunDetailView({
  run,
  runId
}: {
  run: CheckRun;
  runId: string;
}) {
  const api = useApi();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { connected: liveConnected } = useLiveEventsStatus();

  const isTerminal = isTerminalCheckStatus(run.status);
  const isActive = !isTerminal;
  const csHandle = shortChangesetId(run.changesetId ?? "");
  const detailsHref = safeDetailsUrl(run.detailsUrl);
  const isUserUploaded = isUserUploadedProvenance(run.provenance);
  const offlineDaemonMessage = queuedOfflineDaemonMessage(run);
  const checkUsesAutomationLog = Boolean(
    run.automationRunId && (run.provenance === "automation" || run.provenance === "trigger")
  );

  useWatchScope({
    changesetIds: run.changesetId ? [run.changesetId] : [],
    automationRunIds: run.automationRunId ? [run.automationRunId] : [],
    enabled: Boolean(isActive && (run.changesetId || run.automationRunId))
  });

  // Best-effort lookup of parent automation run for richer bidirectional context.
  const parentAutomationQuery = useQuery({
    ...automationRunQuery(api, run.automationRunId ?? ""),
    enabled: Boolean(run.automationRunId && api.getAutomationRun),
    retry: false
  });
  const parentAutomation = parentAutomationQuery.data;

  const rerunMutation = useMutation({
    mutationFn: () =>
      checkUsesAutomationLog && run.automationRunId
        ? api.rerunAutomationRun({ runId: run.automationRunId })
        : api.rerunCheck({ runId }),
    onSuccess: async (created) => {
      toast.success(`Queued rerun of ${run.checkName || runId}`);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: checkRunKey(runId) }),
        queryClient.invalidateQueries({ queryKey: checkRunsAllKeyPrefix }),
        queryClient.invalidateQueries({ queryKey: automationRunsAllKeyPrefix })
      ]);
      if (created?.id) {
        void navigate({ params: { runId: created.id }, to: "/runs/$runId" });
      }
    }
  });

  const deterministicStats = useMemo(() => getRunTimingStats(run, null), [run]);
  const annotations = run.annotations ?? [];

  const crumbs: Crumb[] = [{ label: "Home", to: "/" }];
  if (csHandle) {
    crumbs.push({
      label: `cs ${csHandle}`,
      params: { id: csHandle },
      to: "/cs/$id"
    });
  }
  if (run.automationRunId) {
    crumbs.push({
      label: parentAutomation?.automationId || "Automation run",
      params: { runId: run.automationRunId },
      to: "/runs/$runId"
    });
  }
  crumbs.push({ label: run.checkName || runId });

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
            {/* Never render a broken Cancel button for standalone check runs (CancelCheckRun RPC does not exist). */}
            {isTerminal ? (
              <Button
                disabled={rerunMutation.isPending}
                onClick={() => rerunMutation.mutate()}
                size="sm"
                variant="secondary"
              >
                {rerunMutation.isPending
                  ? isUserUploaded
                    ? "Queuing…"
                    : "Rerunning…"
                  : isUserUploaded
                    ? "Run on Hosted CI"
                    : "Rerun"}
              </Button>
            ) : null}
          </div>
        }
        title={
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="truncate font-mono text-base font-semibold tracking-normal text-zinc-950 sm:text-lg dark:text-zinc-50">
              {run.checkName || runId}
            </h1>
            <CheckStatusBadge status={run.status} />
            <ProvenanceTag provenance={run.provenance} />
            <LiveElapsedDuration
              active={isActive}
              className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs text-slate-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
              durationMs={run.durationMs}
              end={run.finishedAt}
              start={run.startedAt || run.createdAt}
            />
            {isActive ? <LiveStatusPill connected={liveConnected || !checkUsesAutomationLog} /> : null}
            {shouldShowExitCode(run) ? (
              <span className="rounded bg-rose-50 px-1.5 py-0.5 font-mono text-xs text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
                exit {run.exitCode}
              </span>
            ) : null}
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

      {rerunMutation.error ? (
        <div className="mb-4">
          <Alert tone="error">{getErrorMessage(rerunMutation.error, "Rerun failed.")}</Alert>
        </div>
      ) : null}

      {offlineDaemonMessage ? (
        <div className="mb-4">
          <Alert title="Waiting for runner" tone="warning">
            {offlineDaemonMessage}
          </Alert>
        </div>
      ) : null}

      {run.summary ? (
        <div className="mb-4">
          <Alert
            title="Summary"
            tone={
              run.status === "failed" || run.status === "errored"
                ? "error"
                : run.status === "passed"
                  ? "success"
                  : "neutral"
            }
          >
            {run.summary}
          </Alert>
        </div>
      ) : null}

      {/* Context strip */}
      <section
        aria-label="Check run context"
        className="mb-4 space-y-3 rounded-lg border border-slate-200 bg-white p-4 shadow-xs dark:border-zinc-800 dark:bg-zinc-900"
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-zinc-400">
              Changeset &amp; Patchset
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
              ) : (
                <span className="text-slate-400">—</span>
              )}
              {run.patchsetId ? (
                <span className="font-mono text-[11px] text-slate-500 dark:text-zinc-400">
                  {run.patchsetId}
                </span>
              ) : null}
            </div>
          </div>

          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-zinc-400">
              Runner
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-zinc-900 dark:text-zinc-100">
              {run.daemonId ? (
                <Link
                  className="font-mono font-medium text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
                  params={{ daemonId: run.daemonId }}
                  to="/runners/$daemonId"
                >
                  {run.daemonName || run.daemonId}
                </Link>
              ) : run.daemonName ? (
                <span className="font-mono">{run.daemonName}</span>
              ) : (
                <span className="text-slate-400">—</span>
              )}
              {run.daemonId ? (
                <span
                  className={cn(
                    "inline-flex items-center gap-1 rounded px-1.5 py-px text-[11px] font-medium",
                    run.daemonOnline
                      ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
                      : "bg-slate-100 text-slate-600 dark:bg-zinc-800 dark:text-zinc-400"
                  )}
                >
                  {run.daemonOnline ? "online" : "offline"}
                </span>
              ) : null}
            </div>
          </div>

          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-zinc-400">
              Attempt &amp; Result
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-zinc-900 dark:text-zinc-100">
              <span className="font-mono">Attempt {run.attempt || 1}</span>
              {typeof run.exitCode === "number" && isTerminal ? (
                <span className="font-mono text-[11px] text-slate-500 dark:text-zinc-400">
                  exit {run.exitCode}
                </span>
              ) : null}
            </div>
          </div>

          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-zinc-400">
              Timing &amp; Cache
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 dark:text-zinc-300">
              {run.createdAt ? (
                <span>
                  Created <Timestamp relative value={run.createdAt} />
                </span>
              ) : null}
              <RunStatsBadges compact stats={deterministicStats} />
            </div>
          </div>
        </div>

        {run.automationRunId ? (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs dark:border-zinc-800">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-zinc-400">
                Parent automation run
              </span>
              {parentAutomation?.automationId ? (
                <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                  {parentAutomation.automationId}
                </span>
              ) : null}
              {parentAutomation?.status ? (
                <AutomationStatusBadge status={parentAutomation.status} />
              ) : null}
              <code className="font-mono text-slate-600 dark:text-zinc-400">
                {run.automationRunId}
              </code>
            </div>
            <Link
              className="font-medium text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
              params={{ runId: run.automationRunId }}
              to="/runs/$runId"
            >
              Open automation run ↗
            </Link>
          </div>
        ) : null}
      </section>

      {/* Logs, Artifacts & Annotations */}
      <section
        aria-label="Check run output"
        className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xs dark:border-zinc-800 dark:bg-zinc-900"
      >
        {run.automationRunId ? <RunArtifactsStrip runId={run.automationRunId} /> : null}
        {annotations.length > 0 ? (
          <div className="border-b border-slate-100 dark:border-zinc-800">
            <div className="border-b border-slate-100 bg-slate-50/70 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:border-zinc-800 dark:bg-zinc-950/50 dark:text-zinc-400 md:px-5">
              Annotations ({annotations.length})
            </div>
            <ul aria-label="Annotations" className="divide-y divide-slate-100 px-3 dark:divide-zinc-800 md:px-5">
              {annotations.map((a, i) => (
                <li className="flex gap-2 py-2 text-sm" key={`${a.path}:${a.startLine}:${i}`}>
                  <span
                    className={cn(
                      "mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full",
                      a.level === "notice"
                        ? "bg-sky-500"
                        : a.level === "warning"
                          ? "bg-amber-500"
                          : "bg-rose-500"
                    )}
                  />
                  <span className="min-w-0">
                    <code className="break-all font-mono text-xs text-slate-600 dark:text-zinc-400">
                      {a.path}
                      {a.startLine ? `:${a.startLine}` : ""}
                      {a.endLine && a.endLine !== a.startLine ? `-${a.endLine}` : ""}
                    </code>
                    <span className="block text-slate-800 dark:text-zinc-200">{a.message}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {checkUsesAutomationLog && run.automationRunId ? (
          <AutomationRunLog
            maxLogHeightClassName="max-h-[70vh]"
            run={{
              id: run.automationRunId,
              automationId: parentAutomation?.automationId || run.checkName,
              status: isTerminal ? "succeeded" : "running"
            }}
            showArtifacts={false}
          />
        ) : (
          <CheckRunLogTail api={api} maxLogHeightClassName="max-h-[70vh]" run={run} />
        )}
      </section>
    </section>
  );
}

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
