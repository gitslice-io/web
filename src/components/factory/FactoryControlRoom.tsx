import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useId, useState } from "react";

import type { AgentDaemon, AutomationRun, Decision } from "../../api/types";
import { useApi } from "../../api/useApi";
import { safeDetailsUrl } from "../../lib/checkStatus";
import { daemonName, runnerLabels, sortDaemonsOnlineFirst } from "../../lib/runners";
import { formatDuration, formatRelativeTime } from "../../lib/time";
import {
  accountAutomationRunsQuery,
  agentPauseStateKey,
  agentPauseStateQuery,
  decisionsKey,
  decisionsQuery,
  factoryRunsKey,
  type DecisionStatusFilter
} from "../../queries/factory";
import { runnersQuery } from "../../queries/runners";
import { RunnerStatusPill } from "../slices/RunnerUI";
import { SliceLoadingBlock, SliceNotice, SlicePanel, getErrorMessage } from "../slices/SlicePageParts";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { ModalDialog } from "../ui/ModalDialog";

const ACTIVE_RUN_STATUSES = new Set(["queued", "running", "waiting"]);

function isActiveRun(run: AutomationRun): boolean {
  return ACTIVE_RUN_STATUSES.has((run.status ?? "").toLowerCase());
}

function runStatusClasses(status: string): string {
  switch (status.toLowerCase()) {
    case "running":
      return "bg-sky-50 text-sky-800 dark:bg-sky-950/40 dark:text-sky-300";
    case "queued":
    case "waiting":
      return "bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300";
    case "succeeded":
      return "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300";
    case "failed":
    case "errored":
    case "timed_out":
      return "bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-300";
    default:
      return "bg-slate-100 text-slate-600 dark:bg-zinc-800 dark:text-zinc-400";
  }
}

function riskBadgeClasses(risk: string): string {
  switch (risk.trim().toLowerCase()) {
    case "high":
    case "critical":
      return "bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-300";
    case "medium":
      return "bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300";
    default:
      return "bg-slate-100 text-slate-700 dark:bg-zinc-800 dark:text-zinc-300";
  }
}

function isAgentRunner(daemon: AgentDaemon): boolean {
  return (daemon.metadata?.agentHarnesses?.length ?? 0) > 0;
}

function belongsToAccount(daemon: AgentDaemon, account: string): boolean {
  const target = account.trim().toLowerCase();
  if (!target) {
    return true;
  }
  if ((daemon.account ?? "").trim().toLowerCase() === target) {
    return true;
  }
  return (daemon.ciAccounts ?? []).some((a) => a.trim().toLowerCase() === target);
}

export interface FactoryControlRoomProps {
  account: string;
  canAdmin: boolean;
  canWrite: boolean;
}

export function FactoryControlRoom({
  account,
  canAdmin,
  canWrite
}: FactoryControlRoomProps) {
  const api = useApi();
  const queryClient = useQueryClient();
  const reasonInputId = useId();
  const pauseAutoCheckId = useId();
  const pauseSubmitCheckId = useId();

  const [decisionFilter, setDecisionFilter] = useState<DecisionStatusFilter>("pending");
  const [showAllRuns, setShowAllRuns] = useState(false);
  const [commentByDecision, setCommentByDecision] = useState<Record<string, string>>({});
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Native <dialog> kill-switch confirmation state.
  const [killSwitchDialog, setKillSwitchDialog] = useState<"pause" | "resume" | null>(null);
  const [pauseAutomationsFlag, setPauseAutomationsFlag] = useState(true);
  const [pauseSubmitsFlag, setPauseSubmitsFlag] = useState(true);
  const [pauseReason, setPauseReason] = useState("");

  const pauseQuery = useQuery({
    ...agentPauseStateQuery(api, account),
    enabled: Boolean(account),
    retry: false
  });
  const decisionsListQuery = useQuery({
    ...decisionsQuery(api, account, decisionFilter),
    enabled: Boolean(account),
    retry: false
  });
  const runsQuery = useQuery({
    ...accountAutomationRunsQuery(api, account),
    enabled: Boolean(account),
    retry: false
  });
  const daemonsQuery = useQuery({
    ...runnersQuery(api),
    enabled: Boolean(account),
    retry: false
  });

  const pauseMutation = useMutation({
    mutationFn: (vars: {
      automationsPaused: boolean;
      agentSubmitsPaused: boolean;
      reason: string;
    }) =>
      api.setAgentPauseState({
        account,
        automationsPaused: vars.automationsPaused,
        agentSubmitsPaused: vars.agentSubmitsPaused,
        reason: vars.reason
      }),
    onMutate: () => {
      setActionError(null);
      setStatusMessage(null);
    },
    onError: (err) => {
      setActionError(getErrorMessage(err));
    },
    onSuccess: async (updated) => {
      setKillSwitchDialog(null);
      setPauseReason("");
      const paused = Boolean(updated.automationsPaused || updated.agentSubmitsPaused);
      setStatusMessage(
        paused
          ? `Autonomous agents paused for @${account}.`
          : `Autonomous agents resumed for @${account}.`
      );
      await queryClient.invalidateQueries({ queryKey: agentPauseStateKey(account) });
    }
  });

  const resolveMutation = useMutation({
    mutationFn: (vars: {
      id: string;
      chosenOption?: string;
      comment?: string;
      cancel?: boolean;
    }) =>
      api.resolveDecision({
        id: vars.id,
        chosenOption: vars.chosenOption ?? "",
        comment: vars.comment ?? "",
        cancel: Boolean(vars.cancel)
      }),
    onMutate: () => {
      setActionError(null);
      setStatusMessage(null);
    },
    onError: (err) => {
      setActionError(getErrorMessage(err));
    },
    onSuccess: async (resolved) => {
      setCommentByDecision((prev) => {
        const next = { ...prev };
        if (resolved.id) {
          delete next[resolved.id];
        }
        return next;
      });
      setStatusMessage(
        resolved.status === "canceled"
          ? `Dismissed decision "${resolved.title ?? resolved.id}".`
          : `Resolved "${resolved.title ?? resolved.id}" with "${resolved.chosenOption}".`
      );
      await queryClient.invalidateQueries({ queryKey: decisionsKey(account) });
    }
  });

  const cancelRunMutation = useMutation({
    mutationFn: (runId: string) => api.cancelAutomationRun({ runId }),
    onMutate: () => {
      setActionError(null);
      setStatusMessage(null);
    },
    onError: (err) => {
      setActionError(getErrorMessage(err));
    },
    onSuccess: async (run) => {
      setStatusMessage(`Canceled automation run ${run.id ?? ""}.`);
      await queryClient.invalidateQueries({ queryKey: factoryRunsKey(account) });
    }
  });

  const pauseState = pauseQuery.data;
  const isPaused = Boolean(pauseState?.automationsPaused || pauseState?.agentSubmitsPaused);
  const decisions = decisionsListQuery.data?.decisions ?? [];
  const pendingDecisionsCount = decisionsListQuery.data?.pendingCount ?? 0;
  const allRuns = runsQuery.data ?? [];
  const agentRuns = allRuns.filter((r) => (r.action ?? "").toLowerCase() === "agent");
  const visibleRuns = showAllRuns ? allRuns : agentRuns;
  const activeAgentRuns = agentRuns.filter(isActiveRun);

  const accountDaemons = sortDaemonsOnlineFirst(
    (daemonsQuery.data ?? []).filter((d) => belongsToAccount(d, account))
  );
  const agentRunners = accountDaemons.filter(isAgentRunner);
  const onlineAgentRunners = agentRunners.filter((d) => d.status === "online");

  function openPauseDialog() {
    setPauseAutomationsFlag(true);
    setPauseSubmitsFlag(true);
    setPauseReason("");
    setKillSwitchDialog("pause");
  }

  function openResumeDialog() {
    setPauseReason("");
    setKillSwitchDialog("resume");
  }

  return (
    <div className="grid gap-6">
      <div aria-live="polite" className="sr-only">
        {statusMessage ?? ""}
      </div>

      {statusMessage ? (
        <SliceNotice title="Updated" tone="success">
          {statusMessage}
        </SliceNotice>
      ) : null}

      {actionError ? (
        <SliceNotice title="Action failed" tone="error">
          {actionError}
        </SliceNotice>
      ) : null}

      {/* Emergency Kill-Switch Banner / Control */}
      <section aria-labelledby="factory-killswitch-heading">
        {isPaused ? (
          <div
            className="flex flex-wrap items-start justify-between gap-4 rounded-lg border border-rose-300 bg-rose-50 p-4 dark:border-rose-900/70 dark:bg-rose-950/35"
            role="alert"
          >
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  className="text-sm font-semibold text-rose-950 dark:text-rose-100"
                  id="factory-killswitch-heading"
                >
                  Autonomous agents paused
                </h2>
                {pauseState?.automationsPaused ? (
                  <span className="rounded-full bg-rose-200/80 px-2 py-0.5 text-[11px] font-medium text-rose-900 dark:bg-rose-900/60 dark:text-rose-200">
                    Dispatch halted
                  </span>
                ) : null}
                {pauseState?.agentSubmitsPaused ? (
                  <span className="rounded-full bg-rose-200/80 px-2 py-0.5 text-[11px] font-medium text-rose-900 dark:bg-rose-900/60 dark:text-rose-200">
                    Agent submits blocked
                  </span>
                ) : null}
              </div>
              <p className="mt-1 text-sm text-rose-900 dark:text-rose-200">
                {pauseState?.reason
                  ? `Reason: ${pauseState.reason}`
                  : "Human emergency submits remain unblocked while autonomous agent dispatch and agent submits are halted."}
              </p>
              {pauseState?.pausedByUsername || pauseState?.pausedAt ? (
                <p className="mt-1 text-xs text-rose-800/80 dark:text-rose-300/80">
                  {pauseState.pausedByUsername ? `Paused by @${pauseState.pausedByUsername}` : "Paused"}
                  {pauseState.pausedAt ? ` · ${formatRelativeTime(pauseState.pausedAt)}` : ""}
                </p>
              ) : null}
            </div>
            {canAdmin ? (
              <Button
                disabled={pauseMutation.isPending}
                onClick={openResumeDialog}
                size="sm"
                variant="primary"
              >
                Resume agents
              </Button>
            ) : null}
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3 dark:border-zinc-800 dark:bg-zinc-900">
            <div className="flex min-w-0 items-center gap-2.5">
              <span
                aria-hidden="true"
                className="h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-500"
              />
              <div className="min-w-0">
                <h2
                  className="text-sm font-semibold text-zinc-950 dark:text-zinc-50"
                  id="factory-killswitch-heading"
                >
                  Autonomous agents active
                </h2>
                <p className="text-xs text-slate-600 dark:text-zinc-400">
                  Emergency kill-switch halts agent automation dispatch and agent-authored submits while keeping humans unblocked.
                </p>
              </div>
            </div>
            {canAdmin ? (
              <Button
                disabled={pauseMutation.isPending || pauseQuery.isPending}
                onClick={openPauseDialog}
                size="sm"
                variant="danger"
              >
                Pause agents
              </Button>
            ) : null}
          </div>
        )}
      </section>

      {/* Summary Metrics */}
      <section aria-label="Control center summary" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-3 dark:border-zinc-800 dark:bg-zinc-900">
          <p className="text-xs font-medium text-slate-500 dark:text-zinc-400">Pending decisions</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-zinc-950 dark:text-zinc-50">
            {decisionsListQuery.isPending ? "—" : pendingDecisionsCount}
          </p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-3 dark:border-zinc-800 dark:bg-zinc-900">
          <p className="text-xs font-medium text-slate-500 dark:text-zinc-400">Active agent runs</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-zinc-950 dark:text-zinc-50">
            {runsQuery.isPending ? "—" : activeAgentRuns.length}
          </p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-3 dark:border-zinc-800 dark:bg-zinc-900">
          <p className="text-xs font-medium text-slate-500 dark:text-zinc-400">Online agent runners</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-zinc-950 dark:text-zinc-50">
            {daemonsQuery.isPending ? "—" : onlineAgentRunners.length}
          </p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-3 dark:border-zinc-800 dark:bg-zinc-900">
          <p className="text-xs font-medium text-slate-500 dark:text-zinc-400">Kill-switch</p>
          <p
            className={
              isPaused
                ? "mt-1 text-2xl font-semibold text-rose-700 dark:text-rose-300"
                : "mt-1 text-2xl font-semibold text-emerald-700 dark:text-emerald-300"
            }
          >
            {pauseQuery.isPending ? "—" : isPaused ? "Paused" : "Active"}
          </p>
        </div>
      </section>

      {/* HITL Decisions Inbox */}
      <SlicePanel>
        <section aria-labelledby="factory-decisions-heading">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2
                className="text-sm font-semibold text-zinc-950 dark:text-zinc-50"
                id="factory-decisions-heading"
              >
                Human-in-the-Loop Decisions
              </h2>
              <p className="mt-0.5 text-xs text-slate-600 dark:text-zinc-400">
                Escalations submitted by agents via <code className="font-mono">gs decision create</code>; resolving wakes waiting agents immediately.
              </p>
            </div>
            <div className="flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 p-0.5 dark:border-zinc-800 dark:bg-zinc-950">
              {(["pending", "resolved", "all"] as const).map((statusOption) => {
                const selected = decisionFilter === statusOption;
                return (
                  <button
                    aria-pressed={selected}
                    className={
                      selected
                        ? "rounded px-2.5 py-1 text-xs font-medium bg-white text-zinc-950 shadow-xs dark:bg-zinc-800 dark:text-zinc-50"
                        : "rounded px-2.5 py-1 text-xs font-medium text-slate-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-50"
                    }
                    key={statusOption}
                    onClick={() => setDecisionFilter(statusOption)}
                    type="button"
                  >
                    {statusOption.charAt(0).toUpperCase() + statusOption.slice(1)}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-4">
            {decisionsListQuery.isPending ? (
              <SliceLoadingBlock />
            ) : decisionsListQuery.isError ? (
              <SliceNotice title="Could not load decisions" tone="error">
                {getErrorMessage(decisionsListQuery.error)}
              </SliceNotice>
            ) : decisions.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-300 p-4 text-sm text-slate-600 dark:border-zinc-700 dark:text-zinc-400">
                {decisionFilter === "pending"
                  ? "No pending decisions right now. Agents can request approval with `gs decision create --title ... --question ...`."
                  : "No matching decisions found."}
              </p>
            ) : (
              <ul className="grid gap-3">
                {decisions.map((dec) => (
                  <DecisionCard
                    busy={resolveMutation.isPending}
                    canResolve={canWrite || canAdmin}
                    comment={commentByDecision[dec.id ?? ""] ?? ""}
                    decision={dec}
                    key={dec.id}
                    onCommentChange={(val) =>
                      setCommentByDecision((prev) => ({ ...prev, [dec.id ?? ""]: val }))
                    }
                    onDismiss={() =>
                      resolveMutation.mutate({
                        id: dec.id ?? "",
                        comment: commentByDecision[dec.id ?? ""] ?? "",
                        cancel: true
                      })
                    }
                    onResolve={(option) =>
                      resolveMutation.mutate({
                        id: dec.id ?? "",
                        chosenOption: option,
                        comment: commentByDecision[dec.id ?? ""] ?? ""
                      })
                    }
                  />
                ))}
              </ul>
            )}
          </div>
        </section>
      </SlicePanel>

      {/* Active & Recent Agent Runs */}
      <SlicePanel>
        <section aria-labelledby="factory-runs-heading">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2
                className="text-sm font-semibold text-zinc-950 dark:text-zinc-50"
                id="factory-runs-heading"
              >
                Agent Automation Runs
              </h2>
              <p className="mt-0.5 text-xs text-slate-600 dark:text-zinc-400">
                Autonomous <code className="font-mono">action.agent</code> runs triggered by repository events.
              </p>
            </div>
            {allRuns.length > agentRuns.length ? (
              <Button
                onClick={() => setShowAllRuns((prev) => !prev)}
                size="xs"
                variant="secondary"
              >
                {showAllRuns ? `Show agent runs only (${agentRuns.length})` : `Show all runs (${allRuns.length})`}
              </Button>
            ) : null}
          </div>

          <div className="mt-4">
            {runsQuery.isPending ? (
              <SliceLoadingBlock />
            ) : runsQuery.isError ? (
              <SliceNotice title="Could not load automation runs" tone="error">
                {getErrorMessage(runsQuery.error)}
              </SliceNotice>
            ) : visibleRuns.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-300 p-4 text-sm text-slate-600 dark:border-zinc-700 dark:text-zinc-400">
                No agent runs yet. Define an <code className="font-mono text-xs">action.agent</code> automation in{" "}
                <code className="font-mono text-xs">.gitslice/automations.yaml</code> and start a local runner with{" "}
                <code className="font-mono text-xs">
                  gs runner start --account {account} --agent-harness claude,codex --label coding-agent
                </code>
                .
              </p>
            ) : (
              <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 dark:divide-zinc-800 dark:border-zinc-800">
                {visibleRuns.slice(0, 20).map((run) => {
                  const active = isActiveRun(run);
                  const elapsed = formatDuration(run.startedAt || run.createdAt, run.finishedAt, active);
                  return (
                    <li className="flex flex-wrap items-center justify-between gap-3 px-4 py-3" key={run.id}>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate font-mono text-xs font-semibold text-zinc-950 dark:text-zinc-50">
                            {run.automationId || run.id}
                          </span>
                          <span
                            className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ${runStatusClasses(run.status ?? "")}`}
                          >
                            {run.status || "unknown"}
                          </span>
                          {run.action ? (
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600 dark:bg-zinc-800 dark:text-zinc-400">
                              {run.action}
                            </span>
                          ) : null}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-zinc-400">
                          {run.eventKind ? <span>{run.eventKind}</span> : null}
                          {run.folder ? <span className="font-mono">{run.folder}</span> : null}
                          {elapsed ? <span>{elapsed}</span> : null}
                          {run.createdAt ? <span>{formatRelativeTime(run.createdAt)}</span> : null}
                          {run.changesetId ? (
                            <Link
                              className="font-mono text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
                              params={{ id: run.changesetId }}
                              to="/cs/$id"
                            >
                              cs/{run.changesetId}
                            </Link>
                          ) : null}
                        </div>
                        {run.error ? (
                          <p className="mt-1 truncate text-xs text-rose-700 dark:text-rose-300" title={run.error}>
                            {run.error}
                          </p>
                        ) : null}
                      </div>
                      {active && (canWrite || canAdmin) && run.id ? (
                        <Button
                          disabled={cancelRunMutation.isPending}
                          onClick={() => cancelRunMutation.mutate(run.id!)}
                          size="xs"
                          variant="danger"
                        >
                          Cancel run
                        </Button>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>
      </SlicePanel>

      {/* BYOA Agent Runners */}
      <SlicePanel>
        <section aria-labelledby="factory-runners-heading">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2
                className="text-sm font-semibold text-zinc-950 dark:text-zinc-50"
                id="factory-runners-heading"
              >
                BYOA Agent Runners
              </h2>
              <p className="mt-0.5 text-xs text-slate-600 dark:text-zinc-400">
                Opted-in local runners advertising coding/business agent harnesses (<code className="font-mono">--agent-harness</code>).
              </p>
            </div>
            <span className="text-xs text-slate-500 dark:text-zinc-400">
              {onlineAgentRunners.length} online · {agentRunners.length} total
            </span>
          </div>

          <div className="mt-4">
            {daemonsQuery.isPending ? (
              <SliceLoadingBlock />
            ) : daemonsQuery.isError ? (
              <SliceNotice title="Could not load runners" tone="error">
                {getErrorMessage(daemonsQuery.error)}
              </SliceNotice>
            ) : agentRunners.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-300 p-4 text-sm text-slate-600 dark:border-zinc-700 dark:text-zinc-400">
                No BYOA agent runners registered for @{account}. Start one on your workstation with{" "}
                <code className="font-mono text-xs">
                  gs runner start --account {account} --agent-harness claude,codex,opencode,agy --label coding-agent
                </code>
                .
              </p>
            ) : (
              <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 dark:divide-zinc-800 dark:border-zinc-800">
                {agentRunners.map((daemon) => {
                  const harnesses = daemon.metadata?.agentHarnesses ?? [];
                  const sandbox = daemon.metadata?.agentSandbox || "host";
                  const labels = runnerLabels(daemon);
                  return (
                    <li className="px-4 py-3" key={daemon.id}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-medium text-zinc-950 dark:text-zinc-50">
                            {daemonName(daemon)}
                          </span>
                          <RunnerStatusPill online={daemon.status === "online"} />
                          <span className="rounded bg-violet-50 px-1.5 py-0.5 font-mono text-[11px] text-violet-800 dark:bg-violet-950/40 dark:text-violet-300">
                            sandbox:{sandbox}
                          </span>
                        </div>
                        {daemon.lastSeenAt ? (
                          <span className="text-xs text-slate-500 dark:text-zinc-400">
                            {daemon.status === "online"
                              ? "connected"
                              : `last seen ${formatRelativeTime(daemon.lastSeenAt)}`}
                          </span>
                        ) : null}
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        {harnesses.map((harness) => (
                          <span
                            className="inline-flex items-center rounded bg-emerald-50 px-1.5 py-0.5 font-mono text-[11px] font-medium text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                            key={harness}
                          >
                            harness:{harness}
                          </span>
                        ))}
                        {labels.map((label) => (
                          <span
                            className="inline-flex items-center rounded bg-sky-50 px-1.5 py-0.5 font-mono text-[11px] text-sky-800 dark:bg-sky-950/40 dark:text-sky-300"
                            key={label}
                          >
                            {label}
                          </span>
                        ))}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>
      </SlicePanel>

      {/* Native <dialog> Kill-Switch Confirmation Modal */}
      <ModalDialog
        onClose={() => {
          if (!pauseMutation.isPending) {
            setKillSwitchDialog(null);
          }
        }}
        open={killSwitchDialog !== null}
        subtitle={
          <p className="mt-1 text-xs text-slate-500 dark:text-zinc-400">
            {killSwitchDialog === "pause"
              ? `Halts autonomous agent activity across @${account}. Humans remain unblocked for emergency fixes.`
              : `Restores autonomous agent automation dispatch and agent-authored submits for @${account}.`}
          </p>
        }
        title={killSwitchDialog === "pause" ? `Pause autonomous agents for @${account}?` : `Resume autonomous agents for @${account}?`}
      >
        <form
          className="grid gap-4 p-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (killSwitchDialog === "pause") {
              pauseMutation.mutate({
                automationsPaused: pauseAutomationsFlag,
                agentSubmitsPaused: pauseSubmitsFlag,
                reason: pauseReason.trim()
              });
            } else {
              pauseMutation.mutate({
                automationsPaused: false,
                agentSubmitsPaused: false,
                reason: ""
              });
            }
          }}
        >
          {killSwitchDialog === "pause" ? (
            <>
              <fieldset className="grid gap-2">
                <legend className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  Controls to engage
                </legend>
                <label className="flex items-center gap-2 text-sm text-zinc-800 dark:text-zinc-200" htmlFor={pauseAutoCheckId}>
                  <input
                    checked={pauseAutomationsFlag}
                    id={pauseAutoCheckId}
                    onChange={(e) => setPauseAutomationsFlag(e.target.checked)}
                    type="checkbox"
                  />
                  Pause autonomous agent automation dispatch
                </label>
                <label className="flex items-center gap-2 text-sm text-zinc-800 dark:text-zinc-200" htmlFor={pauseSubmitCheckId}>
                  <input
                    checked={pauseSubmitsFlag}
                    id={pauseSubmitCheckId}
                    onChange={(e) => setPauseSubmitsFlag(e.target.checked)}
                    type="checkbox"
                  />
                  Block agent-authored changeset submits &amp; CAS writes
                </label>
              </fieldset>
              <div className="grid gap-1.5">
                <label className="text-xs font-medium text-zinc-800 dark:text-zinc-200" htmlFor={reasonInputId}>
                  Reason (optional)
                </label>
                <Input
                  id={reasonInputId}
                  onChange={(e) => setPauseReason(e.target.value)}
                  placeholder="e.g. Incident #412 — investigating runaway retry loop"
                  value={pauseReason}
                />
              </div>
            </>
          ) : (
            <p className="text-sm text-slate-600 dark:text-zinc-300">
              Autonomous agent automations and agent-authored submits will be re-enabled immediately for{" "}
              <span className="font-mono font-medium">@{account}</span>.
            </p>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button
              autoFocus={killSwitchDialog === "pause"}
              disabled={pauseMutation.isPending}
              onClick={() => setKillSwitchDialog(null)}
              size="md"
              variant="secondary"
            >
              Cancel
            </Button>
            <Button
              disabled={
                pauseMutation.isPending ||
                (killSwitchDialog === "pause" && !pauseAutomationsFlag && !pauseSubmitsFlag)
              }
              size="md"
              type="submit"
              variant={killSwitchDialog === "pause" ? "danger-solid" : "primary"}
            >
              {pauseMutation.isPending
                ? "Applying..."
                : killSwitchDialog === "pause"
                  ? "Confirm pause"
                  : "Confirm resume"}
            </Button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}

function DecisionCard({
  decision,
  comment,
  canResolve,
  busy,
  onCommentChange,
  onResolve,
  onDismiss
}: {
  decision: Decision;
  comment: string;
  canResolve: boolean;
  busy: boolean;
  onCommentChange(value: string): void;
  onResolve(option: string): void;
  onDismiss(): void;
}) {
  const commentId = useId();
  const isPending = (decision.status ?? "pending").toLowerCase() === "pending";
  const options = decision.options && decision.options.length > 0 ? decision.options : ["approve", "reject"];
  const safeLinks = (decision.contextLinks ?? [])
    .map((raw) => ({ raw, safe: safeDetailsUrl(raw) }))
    .filter((item): item is { raw: string; safe: string } => Boolean(item.safe));

  return (
    <li className="rounded-lg border border-slate-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
              {decision.title || decision.id}
            </h3>
            <span
              className={
                isPending
                  ? "rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
                  : decision.status === "resolved"
                    ? "rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                    : "rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-zinc-800 dark:text-zinc-400"
              }
            >
              {decision.status || "pending"}
            </span>
            {decision.riskLevel ? (
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${riskBadgeClasses(decision.riskLevel)}`}>
                risk: {decision.riskLevel}
              </span>
            ) : null}
            {decision.estimatedCost ? (
              <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-700 dark:bg-zinc-800 dark:text-zinc-300">
                {decision.estimatedCost}
              </span>
            ) : null}
          </div>
          <p className="mt-1.5 whitespace-pre-line text-sm leading-6 text-slate-700 dark:text-zinc-300">
            {decision.question}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-zinc-400">
            {decision.createdByUsername ? <span>Requested by @{decision.createdByUsername}</span> : null}
            {decision.createdAt ? <span>{formatRelativeTime(decision.createdAt)}</span> : null}
            {decision.changesetId ? (
              <Link
                className="font-mono text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
                params={{ id: decision.changesetId }}
                to="/cs/$id"
              >
                cs/{decision.changesetId}
              </Link>
            ) : null}
            {decision.commitToPath ? (
              <span className="font-mono" title="Signed decision record path">
                → {decision.commitToPath}
              </span>
            ) : null}
            {safeLinks.map((item) => (
              <a
                className="text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
                href={item.safe}
                key={item.raw}
                rel="noopener noreferrer nofollow ugc"
                target="_blank"
              >
                {item.raw.replace(/^https?:\/\//, "")}
              </a>
            ))}
          </div>
        </div>
      </div>

      {isPending && canResolve ? (
        <div className="mt-3 grid gap-2.5 border-t border-slate-100 pt-3 dark:border-zinc-800">
          <div className="grid gap-1">
            <label className="text-xs font-medium text-slate-600 dark:text-zinc-400" htmlFor={commentId}>
              Resolution note (optional)
            </label>
            <Input
              id={commentId}
              onChange={(e) => onCommentChange(e.target.value)}
              placeholder="Add rationale or guardrails for the waiting agent..."
              size="sm"
              value={comment}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {options.map((option, idx) => (
              <Button
                disabled={busy}
                key={option}
                onClick={() => onResolve(option)}
                size="sm"
                variant={
                  option.toLowerCase() === "reject"
                    ? "danger"
                    : idx === 0
                      ? "primary"
                      : "secondary"
                }
              >
                {option}
              </Button>
            ))}
            <Button
              disabled={busy}
              onClick={onDismiss}
              size="sm"
              variant="ghost"
            >
              Dismiss
            </Button>
          </div>
        </div>
      ) : !isPending ? (
        <div className="mt-3 border-t border-slate-100 pt-2.5 text-xs text-slate-600 dark:border-zinc-800 dark:text-zinc-400">
          {decision.chosenOption ? (
            <span className="font-medium text-zinc-900 dark:text-zinc-100">
              Chosen: {decision.chosenOption}
            </span>
          ) : (
            <span className="font-medium text-zinc-700 dark:text-zinc-300">Canceled</span>
          )}
          {decision.resolvedByUsername ? ` · by @${decision.resolvedByUsername}` : ""}
          {decision.resolvedAt ? ` · ${formatRelativeTime(decision.resolvedAt)}` : ""}
          {decision.resolutionComment ? (
            <p className="mt-1 text-slate-700 dark:text-zinc-300">{decision.resolutionComment}</p>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}
