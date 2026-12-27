import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useMemo } from "react";

import type { CheckRun } from "../../api/types";
import { useApi } from "../../api/useApi";
import {
  AutomationRunLog,
  AutomationStatusBadge
} from "../../components/automations/AutomationRunLog";
import { CheckRunLogTail } from "../../components/automations/CheckRunLogTail";
import { RunArtifactsStrip } from "../../components/automations/RunArtifactsStrip";
import {
  CheckStatusBadge,
  LiveElapsedDuration,
  ProvenanceTag,
  queuedOfflineDaemonMessage
} from "../../components/automations/RunBadges";
import { RunStatsBadges } from "../../components/automations/RunStatsBadges";
import { Breadcrumb, type Crumb } from "../../components/Breadcrumb";
import { useLiveEventsStatus, useWatchScope } from "../../components/LiveEventsProvider";
import { PageHeader } from "../../components/PageHeader";
import { Timestamp } from "../../components/Timestamp";
import { Alert } from "../../components/ui/Alert";
import { Button } from "../../components/ui/Button";
import { CopyButton } from "../../components/ui/CopyButton";
import { toast } from "../../components/ui/toast";
import {
  isTerminalCheckStatus,
  isUserUploadedProvenance,
  safeDetailsUrl,
  shouldShowExitCode
} from "../../lib/checkStatus";
import { cn } from "../../lib/cn";
import { getErrorMessage } from "../../lib/errors";
import { shortChangesetId } from "../../lib/objectId";
import { getRunTimingStats } from "../../lib/runStats";
import { automationRunQuery } from "../../queries/automations";
import {
  automationRunsAllKeyPrefix,
  checkRunKey,
  checkRunsAllKeyPrefix
} from "../../queries/checks";
import { LiveStatusPill } from "./RunDetailShared";

export function CheckRunDetailView({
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

      {run.isPreview ? (
        <div className="mb-4" data-testid="check-preview-banner">
          <Alert title="Preview check run (non-authoritative)" tone="warning">
            This check was produced by an unlanded preview automation run and does not satisfy required merge checks.
          </Alert>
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
