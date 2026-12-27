import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";

import type {
  AutomationDefinition,
  AutomationRun,
  FolderCheckDefinition,
  FolderPolicyProblem,
  SliceRef
} from "../../../api/types";
import type { ApiClient } from "../../../api/useApi";
import { useAppAuth } from "../../../auth/AppAuthProvider";
import { AutomationRunLog, extractCreatedChangesetIds, isFinalAutomationStatus } from "../../../components/automations/AutomationRunLog";
import { LiveElapsedDuration } from "../../../components/automations/RunBadges";
import {
  LIVE_EVENTS_FALLBACK_POLL_MS,
  useLiveEventsStatus,
  useWatchScope
} from "../../../components/LiveEventsProvider";
import { SliceNotice } from "../../../components/slices/SlicePageParts";
import { Timestamp } from "../../../components/Timestamp";
import { Button } from "../../../components/ui/Button";
import { toast } from "../../../components/ui/toast";
import { cn } from "../../../lib/cn";
import { shortChangesetId } from "../../../lib/objectId";
import {
  automationRunsOfKey,
  automationRunsOfQuery,
  folderDefinedAutomationsQuery
} from "../../../queries/automations";
import { mergeWorkflowDefinition, workflowRouteParams } from "../../../lib/workflows";
import { manualAccessLabel, needsRunModal, RunAutomationModal } from "../RunAutomationModal";
import { CheckCard, InheritanceBadge, ProblemNotices } from "./PolicyShared";

export interface PolicyAutomationsTabProps {
  account: string;
  api: ApiClient;
  automations: AutomationDefinition[];
  checks: FolderCheckDefinition[];
  commitId?: string;
  folder: string;
  problems: FolderPolicyProblem[];
  readOnlyReason?: string;
  resolvedRef?: string;
  sliceRef?: SliceRef;
}

export function PolicyAutomationsTab({
  account,
  api,
  automations,
  checks,
  commitId,
  folder,
  problems,
  readOnlyReason,
  resolvedRef,
  sliceRef
}: PolicyAutomationsTabProps) {
  const effectiveSliceRef = sliceRef?.account && sliceRef.slice ? sliceRef : undefined;
  useWatchScope({
    sliceRefs: effectiveSliceRef ? [effectiveSliceRef] : [],
    enabled: Boolean(effectiveSliceRef)
  });
  return (
    <div className="grid min-w-0 gap-5 px-4 py-4">
      <ProblemNotices problems={problems} />

      <section aria-label="Checks" className="min-w-0">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-zinc-400">
            Checks
          </h3>
          <Link
            className="shrink-0 text-xs font-medium text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
            hash="check-actions"
            params={{ section: "automations" } as never}
            to="/doc/$section"
          >
            CI checks docs
          </Link>
        </div>
        {checks.length === 0 ? (
          <SliceNotice title="No checks apply here.">
            Add a <code>checks:</code> section in <code>.gitslice/config.yaml</code> in this folder
            or an ancestor folder (checks default to <code>required: true</code> on changesets).
          </SliceNotice>
        ) : (
          <div className="grid min-w-0 gap-2">
            {checks.map((check) => (
              <CheckCard check={check} folder={folder} key={check.id} />
            ))}
          </div>
        )}
      </section>

      <section aria-label="Automations" className="min-w-0">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-zinc-400">
            Automations
          </h3>
          <Link
            className="text-xs font-medium text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
            hash="automations-yaml"
            params={{ section: "automations" } as never}
            to="/doc/$section"
          >
            config.yaml &amp; automations docs
          </Link>
        </div>
        {automations.length === 0 ? (
          <SliceNotice title="No automations apply here.">
            Add an <code>automations:</code> section in <code>.gitslice/config.yaml</code> (or split
            files under <code>.gitslice/automations/*.yaml</code>) in this folder or one above it.
          </SliceNotice>
        ) : (
          <div className="grid gap-3">
            {automations.map((automation) => (
              <AutomationCard
                account={account}
                api={api}
                automation={automation}
                commitId={commitId}
                folder={folder}
                key={automation.id}
                readOnlyReason={readOnlyReason}
                resolvedRef={resolvedRef}
                sliceRef={effectiveSliceRef}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export function AutomationCard({
  account,
  api,
  automation,
  commitId,
  folder,
  readOnlyReason,
  resolvedRef,
  sliceRef
}: {
  account: string;
  api: ApiClient;
  automation: AutomationDefinition;
  commitId?: string;
  folder: string;
  readOnlyReason?: string;
  resolvedRef?: string;
  sliceRef?: SliceRef;
}) {
  const queryClient = useQueryClient();
  const [openRun, setOpenRun] = useState("");
  const [startedRunId, setStartedRunId] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const { isLoaded, isSignedIn } = useAppAuth();
  const { connected: liveConnected } = useLiveEventsStatus();
  const showHistory = isLoaded && isSignedIn;
  const runsKey = automationRunsOfKey(account, automation.id);
  const runsQuery = useQuery({
    ...automationRunsOfQuery(api, account, automation.id),
    enabled: Boolean(showHistory && account && automation.id),
    refetchInterval: (query) =>
      query.state.data?.some((run) => !isFinalAutomationStatus(run.status))
        ? liveConnected
          ? false
          : LIVE_EVENTS_FALLBACK_POLL_MS
        : false
  });
  const activeRunIds = (runsQuery.data ?? [])
    .filter((item) => Boolean(item.id) && !isFinalAutomationStatus(item.status))
    .map((item) => item.id);
  const effectiveSliceRef = sliceRef?.account && sliceRef.slice ? sliceRef : undefined;
  useWatchScope({
    automationRunIds: activeRunIds,
    sliceRefs: effectiveSliceRef ? [effectiveSliceRef] : [],
    enabled: Boolean(showHistory && (activeRunIds.length > 0 || effectiveSliceRef))
  });
  const modalFolderQuery = useQuery({
    ...folderDefinedAutomationsQuery(api, automation.folder ?? folder, true),
    enabled: Boolean(
      modalOpen &&
      typeof api.listAutomations === "function" &&
      (automation.folder || folder) &&
      (automation.hasInputs || (automation.inputs?.length ?? 0) === 0)
    )
  });
  const modalAutomation =
    mergeWorkflowDefinition(
      (modalFolderQuery.data?.automations ?? []).find((item) => item.id === automation.id),
      automation
    ) ?? automation;
  const run = useMutation({
    mutationFn: (inputs?: Record<string, string>) =>
      api.runAutomation(inputs && Object.keys(inputs).length > 0 ? { account, automationId: automation.id, inputs } : { account, automationId: automation.id }),
    onSuccess: (created) => {
      toast.success(`Started ${automation.id}`);
      if (created?.id) {
        setStartedRunId(created.id);
        setOpenRun(created.id);
      } else {
        setModalOpen(false);
      }
      return queryClient.invalidateQueries({ queryKey: runsKey });
    }
  });
  const cancel = useMutation({
    mutationFn: (runId: string) => api.cancelAutomationRun({ runId }),
    onSuccess: () => {
      toast.info(`Canceled ${automation.id} run`);
      return queryClient.invalidateQueries({ queryKey: runsKey });
    }
  });
  const rerun = useMutation({
    mutationFn: (runId: string) => api.rerunAutomationRun({ runId }),
    onSuccess: (created) => {
      toast.success(`Reran ${automation.id}`);
      if (created?.id) {
        setStartedRunId(created.id);
        setOpenRun(created.id);
      }
      return queryClient.invalidateQueries({ queryKey: runsKey });
    }
  });
  const stepCount = (automation.steps ?? []).length;
  const what =
    automation.action === "http"
      ? automation.httpUrl
      : automation.action === "check"
        ? (automation.checks ?? []).join(", ")
        : automation.action === "uses"
          ? automation.uses?.ref ?? ""
          : automation.action === "steps"
            ? `${stepCount} step${stepCount === 1 ? "" : "s"}`
            : automation.action === "agent"
              ? [
                  automation.agent?.harness || "auto",
                  automation.agent?.role || "contributor",
                  (automation.agent?.runsOn ?? []).join(", ")
                ]
                  .filter(Boolean)
                  .join(" · ")
              : automation.action === "bash"
                ? [automation.bash?.runtime || "base", automation.egress || "offline", automation.bash?.script].filter(Boolean).join(" · ")
                : automation.worker;
  const manual = (automation.on ?? []).includes("manual");
  const runs = runsQuery.data ?? [];

  function handleRunClick() {
    setStartedRunId("");
    if (needsRunModal(automation)) {
      run.reset();
      setModalOpen(true);
      return;
    }
    run.mutate(undefined);
  }

  return (
    <section className="min-w-0 rounded-md border border-slate-200 dark:border-zinc-800">
      <div className="flex items-start justify-between gap-2 px-3 py-2.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            {account && automation.id ? (
              <Link
                className="break-all font-mono text-sm font-semibold text-zinc-950 underline-offset-2 hover:text-sky-700 hover:underline dark:text-zinc-50 dark:hover:text-sky-300"
                params={workflowRouteParams(account, automation.id)}
                to="/accounts/$account/workflows/$"
              >
                {automation.displayName || automation.id}
              </Link>
            ) : (
              <p className="break-all font-mono text-sm font-semibold text-zinc-950 dark:text-zinc-50">{automation.id}</p>
            )}
            <InheritanceBadge currentFolder={folder} sourceFolder={automation.folder ?? ""} />
          </div>
          {automation.description ? (
            <p className="mt-0.5 text-xs text-slate-600 dark:text-zinc-300">{automation.description}</p>
          ) : null}
          <p className="mt-0.5 text-xs text-slate-600 dark:text-zinc-400">
            on {(automation.on ?? []).join(", ")} · {automation.action}{" "}
            <span className="break-all font-mono">{what}</span>
          </p>
          {manual ? (
            <p className="mt-1 text-xs font-medium text-slate-700 dark:text-zinc-300">
              Run requirements · {manualAccessLabel(automation)}
            </p>
          ) : null}
          {(automation.paths ?? []).length > 0 ? (
            <p className="mt-0.5 break-all text-xs text-slate-500 dark:text-zinc-400">
              paths {(automation.paths ?? []).join(" ")}
            </p>
          ) : null}
          {automation.action !== "check" && (automation.checks ?? []).length > 0 ? (
            <p className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400">
              reports {(automation.checks ?? []).join(", ")}
            </p>
          ) : null}
        </div>
        {manual && readOnlyReason ? (
          <span className="text-xs text-slate-600 dark:text-zinc-400">{readOnlyReason}</span>
        ) : manual ? (
          <Button
            className="shrink-0 font-semibold"
            disabled={run.isPending}
            onClick={handleRunClick}
            size="xs"
            variant="secondary"
          >
            {run.isPending ? "Starting…" : "Run"}
          </Button>
        ) : null}
      </div>
      {!modalOpen && run.error ? <p className="px-3 pb-2 text-xs text-rose-700 dark:text-rose-300">{run.error.message}</p> : null}
      {cancel.error ? <p className="px-3 pb-2 text-xs text-rose-700 dark:text-rose-300">{cancel.error.message}</p> : null}
      {rerun.error ? <p className="px-3 pb-2 text-xs text-rose-700 dark:text-rose-300">{rerun.error.message}</p> : null}
      {!modalOpen && startedRunId ? (
        <div
          className="flex flex-wrap items-center justify-between gap-2 border-t border-emerald-200/70 bg-emerald-50/70 px-3 py-1.5 text-xs text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200"
          role="status"
        >
          <span>
            Queued run <code className="font-mono font-semibold">{startedRunId}</code>
          </span>
          <Link
            className="font-semibold text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
            params={{ runId: startedRunId }}
            to="/runs/$runId"
          >
            Open run ↗
          </Link>
        </div>
      ) : null}
      {showHistory ? (
        <div className="border-t border-slate-100 dark:border-zinc-800">
          {runsQuery.isError ? (
            <p className="px-3 py-2 text-xs text-slate-600 dark:text-zinc-400">Run history unavailable.</p>
          ) : runsQuery.isPending ? null : runs.length === 0 ? (
            <p className="px-3 py-2 text-xs text-slate-500 dark:text-zinc-400">No runs yet.</p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-zinc-800">
              {runs.map((r) => (
                <AutomationRunRow
                  canceling={cancel.isPending && cancel.variables === r.id}
                  key={r.id}
                  onCancel={r.id && !readOnlyReason ? () => cancel.mutate(r.id!) : undefined}
                  onRerun={r.id && !readOnlyReason && !r.parentRunId ? () => rerun.mutate(r.id!) : undefined}
                  onToggle={() => setOpenRun(openRun === r.id ? "" : (r.id ?? ""))}
                  open={openRun === r.id}
                  rerunning={rerun.isPending && rerun.variables === r.id}
                  run={r}
                />
              ))}
            </ul>
          )}
        </div>
      ) : null}
      <RunAutomationModal
        automation={modalAutomation}
        busy={run.isPending}
        commitId={modalAutomation.definitionCommit || commitId}
        error={run.error?.message}
        loadingDefinition={
          Boolean(automation.hasInputs) &&
          (modalAutomation.inputs?.length ?? 0) === 0 &&
          modalFolderQuery.isPending
        }
        onClose={() => setModalOpen(false)}
        onSubmit={(inputs) => run.mutate(inputs)}
        open={modalOpen}
        resolvedRef={resolvedRef}
        startedRunId={startedRunId || undefined}
      />
    </section>
  );
}

function AutomationRunRow({
  canceling,
  onCancel,
  onRerun,
  open,
  onToggle,
  rerunning = false,
  run
}: {
  canceling: boolean;
  onCancel?: () => void;
  onRerun?: () => void;
  open: boolean;
  onToggle(): void;
  rerunning?: boolean;
  run: AutomationRun;
}) {
  const runId = run.id ?? "";
  const handle = shortChangesetId(run.changesetId ?? "");
  const createdChangesets = extractCreatedChangesetIds(run.outputs).filter((csId) => {
    const csHandle = shortChangesetId(csId);
    return Boolean(csHandle) && csHandle !== handle;
  });
  const status = (run.status ?? "").toLowerCase();
  const active = !isFinalAutomationStatus(status);
  return (
    <li>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2 text-xs">
        <button aria-expanded={open} className="font-semibold text-zinc-900 dark:text-zinc-100" onClick={onToggle} type="button">
          <span
            className={cn(
              "mr-1.5 inline-block h-1.5 w-1.5 rounded-full",
              status === "succeeded"
                ? "bg-emerald-500"
                : status === "failed" || status === "errored" || status === "timed_out"
                  ? "bg-rose-500"
                  : status === "waiting"
                    ? "animate-pulse bg-sky-500"
                    : isFinalAutomationStatus(status)
                      ? "bg-slate-400"
                      : "animate-pulse bg-amber-500"
            )}
          />
          {status.replace("_", " ")}
        </button>
        <span className="text-slate-500 dark:text-zinc-400">{run.eventKind}</span>
        <LiveElapsedDuration
          active={status === "running" || status === "waiting"}
          className="rounded bg-slate-100 px-1.5 py-px text-[11px] text-slate-600 dark:bg-zinc-800 dark:text-zinc-300"
          end={run.finishedAt}
          start={run.startedAt || run.createdAt}
        />
        {run.templateId ? (
          <span className="rounded border border-indigo-200 bg-indigo-50 px-1.5 py-px font-mono text-[11px] text-indigo-800 dark:border-indigo-900/60 dark:bg-indigo-950/40 dark:text-indigo-200">
            uses {run.templateId}
          </span>
        ) : null}
        {run.triggeredBy ? (
          <span className="text-slate-500 dark:text-zinc-400">
            by <span className="font-mono">{run.triggeredBy}</span>
          </span>
        ) : null}
        {handle ? (
          <Link className="font-mono text-sky-700 underline-offset-2 hover:underline dark:text-sky-300" params={{ id: handle }} to="/cs/$id">
            {handle}
          </Link>
        ) : null}
        {createdChangesets.map((csId) => {
          const csHandle = shortChangesetId(csId);
          return (
            <Link
              key={csId}
              className="inline-flex items-center gap-1 rounded border border-sky-200 bg-sky-50 px-1.5 py-px font-mono text-[11px] font-medium text-sky-800 hover:bg-sky-100 hover:underline dark:border-sky-900/60 dark:bg-sky-950/40 dark:text-sky-200 dark:hover:bg-sky-950/70"
              params={{ id: csHandle }}
              title={`Open changeset ${csId}`}
              to="/cs/$id"
            >
              <span>cs</span>
              <span>{csHandle}</span>
            </Link>
          );
        })}
        <span className="text-slate-500 dark:text-zinc-400">
          <Timestamp relative value={run.createdAt} />
        </span>
        <div className="ml-auto flex items-center gap-2">
          {runId ? (
            <Link
              className="font-medium text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
              params={{ runId }}
              to="/runs/$runId"
            >
              Open run ↗
            </Link>
          ) : null}
          {active && onCancel ? (
            <Button
              disabled={canceling}
              onClick={onCancel}
              size="xs"
              variant="danger"
            >
              Cancel
            </Button>
          ) : !active && onRerun ? (
            <Button
              disabled={rerunning}
              onClick={onRerun}
              size="xs"
              variant="secondary"
            >
              {rerunning ? "Rerunning…" : "Rerun"}
            </Button>
          ) : null}
        </div>
        {status === "queued" && run.queueReason ? (
          <span className="w-full text-amber-800 dark:text-amber-300">
            {run.queueReason}
          </span>
        ) : null}
        {run.error ? (
          <span
            className={
              (run.status ?? "").toLowerCase() === "canceled"
                ? "w-full text-slate-600 dark:text-zinc-400"
                : "w-full text-rose-700 dark:text-rose-300"
            }
          >
            {run.error}
          </span>
        ) : null}
      </div>
      {open ? <AutomationRunLog run={run} /> : null}
    </li>
  );
}
