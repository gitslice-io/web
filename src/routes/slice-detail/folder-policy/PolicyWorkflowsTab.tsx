import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";

import type {
  FolderCheckDefinition,
  FolderPolicyProblem,
  SliceRef,
  WorkflowDefinition,
  WorkflowRun
} from "../../../api/types";
import type { ApiClient } from "../../../api/useApi";
import { useAppAuth } from "../../../auth/AppAuthProvider";
import {
  LIVE_EVENTS_FALLBACK_POLL_MS,
  useLiveEventsStatus,
  useWatchScope
} from "../../../components/LiveEventsProvider";
import { SliceNotice } from "../../../components/slices/SlicePageParts";
import { Timestamp } from "../../../components/Timestamp";
import { Alert } from "../../../components/ui/Alert";
import { Button } from "../../../components/ui/Button";
import { toast } from "../../../components/ui/toast";
import { extractCreatedChangesetIds, RunLogViewer } from "../../../components/workflows/RunLogViewer";
import {
  manualAccessLabel,
  needsRunModal,
  RunWorkflowModal
} from "../../../components/workflows/RunWorkflowModal";
import { LiveElapsedDuration, StatusDot } from "../../../components/workflows/StatusBadge";
import { deriveWorkflowRunStatus, isWorkflowRunActive } from "../../../lib/checkStatus";
import { shortChangesetId } from "../../../lib/objectId";
import { workflowRouteParams } from "../../../lib/workflows";
import {
  workflowDetailQuery,
  workflowRunsOfKey,
  workflowRunsOfQuery
} from "../../../queries/workflows";
import { CheckCard, InheritanceBadge, ProblemNotices } from "./PolicyShared";

export interface PolicyWorkflowsTabProps {
  account: string;
  api: ApiClient;
  workflows: WorkflowDefinition[];
  checks: FolderCheckDefinition[];
  commitId?: string;
  folder: string;
  problems: FolderPolicyProblem[];
  readOnlyReason?: string;
  resolvedRef?: string;
  sliceRef?: SliceRef;
}

export function PolicyWorkflowsTab({
  account,
  api,
  workflows,
  checks,
  commitId,
  folder,
  problems,
  readOnlyReason,
  resolvedRef,
  sliceRef
}: PolicyWorkflowsTabProps) {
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
            params={{ section: "workflows" } as never}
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
              <CheckCard check={check} folder={folder} key={check.checkKey || check.name} />
            ))}
          </div>
        )}
      </section>

      <section aria-label="Workflows" className="min-w-0">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-zinc-400">
            Workflows
          </h3>
          <Link
            className="text-xs font-medium text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
            hash="workflows-yaml"
            params={{ section: "workflows" } as never}
            to="/doc/$section"
          >
            config.yaml &amp; workflows docs
          </Link>
        </div>
        {workflows.length === 0 ? (
          <SliceNotice title="No workflows apply here.">
            Add a <code>workflows:</code> section in <code>.gitslice/config.yaml</code> (or split
            files under <code>.gitslice/workflows/*.yaml</code>) in this folder or one above it.
          </SliceNotice>
        ) : (
          <div className="grid gap-3">
            {workflows.map((workflow) => (
              <WorkflowCard
                account={account}
                api={api}
                commitId={commitId}
                folder={folder}
                key={workflow.id}
                readOnlyReason={readOnlyReason}
                resolvedRef={resolvedRef}
                sliceRef={effectiveSliceRef}
                workflow={workflow}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export function WorkflowCard({
  account,
  api,
  workflow,
  commitId,
  folder,
  readOnlyReason,
  resolvedRef,
  sliceRef
}: {
  account: string;
  api: ApiClient;
  workflow: WorkflowDefinition;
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
  const [confirmChallenge, setConfirmChallenge] = useState<{ token: string; message: string } | null>(
    null
  );
  const [rowConfirm, setRowConfirm] = useState<
    | { kind: "cancel" | "rerun"; runId: string; token: string; message: string }
    | null
  >(null);
  const { isLoaded, isSignedIn } = useAppAuth();
  const { connected: liveConnected } = useLiveEventsStatus();
  const showHistory = isLoaded && isSignedIn;
  const runsKey = workflowRunsOfKey(account, workflow.id);

  const runsQuery = useQuery({
    ...workflowRunsOfQuery(api, account, workflow.id),
    enabled: Boolean(showHistory && account && workflow.id && typeof api.listRuns === "function"),
    refetchInterval: (query) =>
      query.state.data?.some((run) => isWorkflowRunActive(run))
        ? liveConnected
          ? false
          : LIVE_EVENTS_FALLBACK_POLL_MS
        : false
  });

  const activeRunIds = (runsQuery.data ?? [])
    .filter((item) => Boolean(item.id) && isWorkflowRunActive(item))
    .map((item) => item.id);
  const effectiveSliceRef = sliceRef?.account && sliceRef.slice ? sliceRef : undefined;
  useWatchScope({
    runIds: activeRunIds,
    sliceRefs: effectiveSliceRef ? [effectiveSliceRef] : [],
    enabled: Boolean(showHistory && (activeRunIds.length > 0 || effectiveSliceRef))
  });

  // Single-RPC GetWorkflow when opening the modal to hydrate full inputs & manual policy.
  const modalDetailQuery = useQuery({
    ...workflowDetailQuery(api, account, workflow.id ?? ""),
    enabled: Boolean(
      modalOpen &&
        account &&
        workflow.id &&
        typeof api.getWorkflow === "function" &&
        (workflow.hasInputs || (workflow.inputs?.length ?? 0) === 0)
    )
  });
  const modalWorkflow = modalDetailQuery.data ?? workflow;

  const trigger = useMutation({
    mutationFn: ({
      inputs,
      confirmToken
    }: {
      inputs?: Record<string, string>;
      confirmToken?: string;
    }) =>
      api.triggerWorkflow({
        account,
        workflowId: workflow.id,
        ...(inputs && Object.keys(inputs).length > 0 ? { inputs } : {}),
        ...(confirmToken ? { confirmToken } : {})
      }),
    onSuccess: (resp) => {
      if (resp.confirmationRequired && resp.confirmToken) {
        setConfirmChallenge({
          token: resp.confirmToken,
          message: resp.confirmMessage || "Confirm starting this workflow."
        });
        setModalOpen(true);
        return;
      }
      setConfirmChallenge(null);
      toast.success(`Started ${workflow.id}`);
      if (resp.run?.id) {
        setStartedRunId(resp.run.id);
        setOpenRun(resp.run.id);
      } else {
        setModalOpen(false);
      }
      return queryClient.invalidateQueries({ queryKey: runsKey });
    }
  });

  const cancel = useMutation({
    mutationFn: ({ runId, confirmToken }: { runId: string; confirmToken?: string }) =>
      api.cancelRun({ runId, ...(confirmToken ? { confirmToken } : {}) }),
    onSuccess: (resp, vars) => {
      if (resp.confirmationRequired && resp.confirmToken) {
        setRowConfirm({
          kind: "cancel",
          runId: vars.runId,
          token: resp.confirmToken,
          message: resp.confirmMessage || "Confirm canceling this run."
        });
        return;
      }
      setRowConfirm(null);
      toast.info(`Canceled ${workflow.id} run`);
      return queryClient.invalidateQueries({ queryKey: runsKey });
    }
  });

  const rerun = useMutation({
    mutationFn: ({ runId, confirmToken }: { runId: string; confirmToken?: string }) =>
      api.rerunRun({ runId, ...(confirmToken ? { confirmToken } : {}) }),
    onSuccess: (resp, vars) => {
      if (resp.confirmationRequired && resp.confirmToken) {
        setRowConfirm({
          kind: "rerun",
          runId: vars.runId,
          token: resp.confirmToken,
          message: resp.confirmMessage || "Confirm rerunning this workflow."
        });
        return;
      }
      setRowConfirm(null);
      toast.success(`Reran ${workflow.id}`);
      if (resp.run?.id) {
        setStartedRunId(resp.run.id);
        setOpenRun(resp.run.id);
      }
      return queryClient.invalidateQueries({ queryKey: runsKey });
    }
  });

  const stepCount = (workflow.steps ?? []).length;
  const checkNames = (workflow.checks ?? [])
    .map((c) => c.checkKey || c.name)
    .filter(Boolean);
  const what =
    workflow.action === "http"
      ? workflow.httpUrl
      : workflow.action === "uses"
        ? workflow.uses?.ref ?? ""
        : workflow.action === "steps"
          ? `${stepCount} step${stepCount === 1 ? "" : "s"}`
          : workflow.action === "agent"
            ? [
                workflow.agent?.harness || "auto",
                workflow.agent?.role || "contributor",
                (workflow.agent?.runsOn ?? []).join(", ")
              ]
                .filter(Boolean)
                .join(" · ")
            : workflow.action === "bash"
              ? [
                  workflow.bash?.runtime || workflow.executionTarget || "container",
                  workflow.egress || "offline",
                  workflow.bash?.script
                ]
                  .filter(Boolean)
                  .join(" · ")
              : workflow.worker;
  const manual = (workflow.on ?? []).includes("manual");
  const canTrigger = workflow.allowedActions ? Boolean(workflow.allowedActions.trigger) : true;
  const effectiveReadOnlyReason =
    readOnlyReason ?? (!canTrigger ? "Not permitted to trigger" : undefined);
  const runs = runsQuery.data ?? [];

  function handleRunClick() {
    setStartedRunId("");
    setConfirmChallenge(null);
    if (needsRunModal(workflow)) {
      trigger.reset();
      setModalOpen(true);
      return;
    }
    trigger.mutate({});
  }

  return (
    <section className="min-w-0 rounded-md border border-slate-200 dark:border-zinc-800">
      <div className="flex items-start justify-between gap-2 px-3 py-2.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            {account && workflow.id ? (
              <Link
                className="break-all font-mono text-sm font-semibold text-zinc-950 underline-offset-2 hover:text-sky-700 hover:underline dark:text-zinc-50 dark:hover:text-sky-300"
                params={workflowRouteParams(account, workflow.id)}
                to="/accounts/$account/workflows/$"
              >
                {workflow.displayName || workflow.id}
              </Link>
            ) : (
              <p className="break-all font-mono text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                {workflow.id}
              </p>
            )}
            <InheritanceBadge currentFolder={folder} sourceFolder={workflow.folder ?? ""} />
          </div>
          {workflow.description ? (
            <p className="mt-0.5 text-xs text-slate-600 dark:text-zinc-300">
              {workflow.description}
            </p>
          ) : null}
          <p className="mt-0.5 text-xs text-slate-600 dark:text-zinc-400">
            on {(workflow.on ?? []).join(", ")} · {workflow.action}{" "}
            <span className="break-all font-mono">{what}</span>
          </p>
          {manual ? (
            <p className="mt-1 text-xs font-medium text-slate-700 dark:text-zinc-300">
              Run requirements · {manualAccessLabel(workflow)}
            </p>
          ) : null}
          {(workflow.paths ?? []).length > 0 ? (
            <p className="mt-0.5 break-all text-xs text-slate-500 dark:text-zinc-400">
              paths {(workflow.paths ?? []).join(" ")}
            </p>
          ) : null}
          {checkNames.length > 0 ? (
            <p className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400">
              reports {checkNames.join(", ")}
            </p>
          ) : null}
        </div>
        {manual && effectiveReadOnlyReason ? (
          <span className="text-xs text-slate-600 dark:text-zinc-400">
            {effectiveReadOnlyReason}
          </span>
        ) : manual ? (
          <Button
            className="shrink-0 font-semibold"
            disabled={trigger.isPending}
            onClick={handleRunClick}
            size="xs"
            variant="secondary"
          >
            {trigger.isPending ? "Starting…" : "Run"}
          </Button>
        ) : null}
      </div>

      {rowConfirm ? (
        <div className="border-t border-amber-200 px-3 py-2 dark:border-amber-900/60">
          <Alert title="Confirmation required" tone="warning">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>{rowConfirm.message}</span>
              <div className="flex items-center gap-2">
                <Button onClick={() => setRowConfirm(null)} size="xs" variant="ghost">
                  Dismiss
                </Button>
                <Button
                  disabled={cancel.isPending || rerun.isPending}
                  onClick={() => {
                    if (rowConfirm.kind === "cancel") {
                      cancel.mutate({ runId: rowConfirm.runId, confirmToken: rowConfirm.token });
                    } else {
                      rerun.mutate({ runId: rowConfirm.runId, confirmToken: rowConfirm.token });
                    }
                  }}
                  size="xs"
                  variant={rowConfirm.kind === "cancel" ? "danger" : "primary"}
                >
                  {rowConfirm.kind === "cancel" ? "Confirm cancel" : "Confirm rerun"}
                </Button>
              </div>
            </div>
          </Alert>
        </div>
      ) : null}

      {!modalOpen && trigger.error ? (
        <p className="px-3 pb-2 text-xs text-rose-700 dark:text-rose-300">
          {trigger.error.message}
        </p>
      ) : null}
      {cancel.error ? (
        <p className="px-3 pb-2 text-xs text-rose-700 dark:text-rose-300">{cancel.error.message}</p>
      ) : null}
      {rerun.error ? (
        <p className="px-3 pb-2 text-xs text-rose-700 dark:text-rose-300">{rerun.error.message}</p>
      ) : null}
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
            <p className="px-3 py-2 text-xs text-slate-600 dark:text-zinc-400">
              Run history unavailable.
            </p>
          ) : runsQuery.isPending ? null : runs.length === 0 ? (
            <p className="px-3 py-2 text-xs text-slate-500 dark:text-zinc-400">No runs yet.</p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-zinc-800">
              {runs.map((r) => {
                const canCancelRun =
                  Boolean(r.id && !readOnlyReason) &&
                  (r.allowedActions ? Boolean(r.allowedActions.cancel) : true);
                const canRerunRun =
                  Boolean(r.id && !readOnlyReason && !r.parentRunId) &&
                  (r.allowedActions ? Boolean(r.allowedActions.rerun) : true);
                return (
                  <WorkflowRunRow
                    canceling={cancel.isPending && cancel.variables?.runId === r.id}
                    key={r.id}
                    onCancel={canCancelRun ? () => cancel.mutate({ runId: r.id! }) : undefined}
                    onRerun={canRerunRun ? () => rerun.mutate({ runId: r.id! }) : undefined}
                    onToggle={() => setOpenRun(openRun === r.id ? "" : (r.id ?? ""))}
                    open={openRun === r.id}
                    rerunning={rerun.isPending && rerun.variables?.runId === r.id}
                    run={r}
                  />
                );
              })}
            </ul>
          )}
        </div>
      ) : null}
      <RunWorkflowModal
        busy={trigger.isPending}
        commitId={modalWorkflow.definitionCommit || commitId}
        confirmChallenge={confirmChallenge}
        error={trigger.error?.message}
        loadingDefinition={
          Boolean(workflow.hasInputs) &&
          (modalWorkflow.inputs?.length ?? 0) === 0 &&
          modalDetailQuery.isPending
        }
        onClose={() => {
          setModalOpen(false);
          setConfirmChallenge(null);
        }}
        onSubmit={(inputs, confirmToken) => trigger.mutate({ inputs, confirmToken })}
        open={modalOpen}
        resolvedRef={resolvedRef}
        startedRunId={startedRunId || undefined}
        workflow={modalWorkflow}
      />
    </section>
  );
}

function WorkflowRunRow({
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
  run: WorkflowRun;
}) {
  const runId = run.id ?? "";
  const handle = shortChangesetId(run.changesetId ?? "");
  const createdChangesets = extractCreatedChangesetIds(run.outputs).filter((csId) => {
    const csHandle = shortChangesetId(csId);
    return Boolean(csHandle) && csHandle !== handle;
  });
  const status = deriveWorkflowRunStatus(run);
  const phase = (run.phase ?? "").toLowerCase();
  const active = isWorkflowRunActive(run);

  return (
    <li>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2 text-xs">
        <button
          aria-expanded={open}
          className="inline-flex items-center gap-1.5 font-semibold text-zinc-900 dark:text-zinc-100"
          onClick={onToggle}
          type="button"
        >
          <StatusDot status={status} />
          {status.replace("_", " ")}
        </button>
        <span className="text-slate-500 dark:text-zinc-400">{run.eventKind}</span>
        <LiveElapsedDuration
          active={phase === "running" || phase === "waiting"}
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
          <Link
            className="font-mono text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
            params={{ id: handle }}
            to="/cs/$id"
          >
            {handle}
          </Link>
        ) : null}
        {createdChangesets.map((csId) => {
          const csHandle = shortChangesetId(csId);
          return (
            <Link
              className="inline-flex items-center gap-1 rounded border border-sky-200 bg-sky-50 px-1.5 py-px font-mono text-[11px] font-medium text-sky-800 hover:bg-sky-100 hover:underline dark:border-sky-900/60 dark:bg-sky-950/40 dark:text-sky-200 dark:hover:bg-sky-950/70"
              key={csId}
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
            <Button disabled={canceling} onClick={onCancel} size="xs" variant="danger">
              Cancel
            </Button>
          ) : !active && onRerun ? (
            <Button disabled={rerunning} onClick={onRerun} size="xs" variant="secondary">
              {rerunning ? "Rerunning…" : "Rerun"}
            </Button>
          ) : null}
        </div>
        {phase === "queued" && run.queueReason ? (
          <span className="w-full text-amber-800 dark:text-amber-300">{run.queueReason}</span>
        ) : null}
        {run.error ? (
          <span
            className={
              status === "canceled"
                ? "w-full text-slate-600 dark:text-zinc-400"
                : "w-full text-rose-700 dark:text-rose-300"
            }
          >
            {run.error}
          </span>
        ) : null}
      </div>
      {open ? <RunLogViewer run={run} /> : null}
    </li>
  );
}
