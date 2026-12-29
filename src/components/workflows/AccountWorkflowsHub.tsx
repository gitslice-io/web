import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";

import type { WorkflowDefinition, WorkflowRun } from "../../api/types";
import { useApi } from "../../api/useApi";
import { useAppAuth } from "../../auth/AppAuthProvider";
import { isWorkflowRunActive } from "../../lib/checkStatus";
import { cn } from "../../lib/cn";
import { getErrorMessage } from "../../lib/errors";
import { shortChangesetId } from "../../lib/objectId";
import { formatDepotPath } from "../../lib/repoPaths";
import {
  describeCronExpression,
  getTriggeredEvents,
  isCheckWorkflow,
  isManualWorkflow,
  isScheduledWorkflow,
  isTriggeredWorkflow,
  isWorkflowDisabled,
  WORKFLOW_RUN_CONCLUSION_OPTIONS,
  WORKFLOW_RUN_EVENT_OPTIONS,
  WORKFLOW_RUN_PHASE_OPTIONS,
  workflowDisplayTitle,
  workflowRouteParams
} from "../../lib/workflows";
import {
  accountWorkflowsCatalogQuery,
  workflowDetailQuery,
  workflowRunsFeedKeyPrefix,
  workflowRunsFeedQuery,
  workflowRunsOfKeyPrefix
} from "../../queries/workflows";
import {
  LIVE_EVENTS_FALLBACK_POLL_MS,
  useLiveEventsStatus,
  useWatchScope
} from "../LiveEventsProvider";
import { SliceLoadingBlock, SliceNotice } from "../slices/SlicePageParts";
import { Timestamp } from "../Timestamp";
import { Alert } from "../ui/Alert";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { Select } from "../ui/Select";
import { toast } from "../ui/toast";
import { RunWorkflowModal } from "./RunWorkflowModal";
import { LiveElapsedDuration, StatusBadge } from "./StatusBadge";
import {
  LastRunPill,
  NextRunCountdown,
  WorkflowCapabilityBadges,
  WorkflowProblemsBanner
} from "./WorkflowBadges";

export type WorkflowHubView = "scheduled" | "manual" | "triggered" | "checks" | "runs";

export interface AccountWorkflowsHubProps {
  account: string;
  canRunManual?: boolean;
  isAccountAdmin?: boolean;
  initialView?: WorkflowHubView;
  onViewChange?: (view: WorkflowHubView) => void;
}

export function AccountWorkflowsHub({
  account,
  canRunManual = true,
  isAccountAdmin = false,
  initialView,
  onViewChange
}: AccountWorkflowsHubProps) {
  const api = useApi();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { isLoaded, isSignedIn } = useAppAuth();
  const { connected: liveConnected } = useLiveEventsStatus();

  useWatchScope({
    accountWorkflows: account ? [account] : [],
    enabled: Boolean(isLoaded && isSignedIn && account)
  });

  const [view, setView] = useState<WorkflowHubView>(initialView ?? "manual");
  const [prevInitialView, setPrevInitialView] = useState<WorkflowHubView | undefined>(initialView);
  if (initialView !== prevInitialView) {
    setPrevInitialView(initialView);
    if (initialView) {
      setView(initialView);
    }
  }
  const [searchText, setSearchText] = useState("");
  const [triggerFilter, setTriggerFilter] = useState("");
  const [showDisabled, setShowDisabled] = useState(false);

  // Recent Runs filters
  const [runsFolder, setRunsFolder] = useState("");
  const [runsEventKind, setRunsEventKind] = useState("");
  const [runsPhase, setRunsPhase] = useState("");
  const [runsConclusion, setRunsConclusion] = useState("");

  // Active workflow in RunWorkflowModal
  const [modalTarget, setModalTarget] = useState<WorkflowDefinition | null>(null);
  const [confirmChallenge, setConfirmChallenge] = useState<{ token: string; message: string } | null>(null);

  const catalogQuery = useQuery({
    ...accountWorkflowsCatalogQuery(api, account, true),
    enabled: Boolean(isLoaded && account)
  });

  // Resolve full workflow definition via single-RPC GetWorkflow when modal is open.
  const modalDetailQuery = useQuery({
    ...workflowDetailQuery(api, account, modalTarget?.id ?? ""),
    enabled: Boolean(modalTarget?.id && typeof api.getWorkflow === "function")
  });

  const modalDefinition = modalDetailQuery.data ?? modalTarget;

  const runsQuery = useInfiniteQuery({
    ...workflowRunsFeedQuery(api, {
      account,
      folder: runsFolder || undefined,
      eventKind: runsEventKind || undefined,
      phase: runsPhase || undefined,
      conclusion: runsConclusion || undefined,
      limit: 25
    }),
    enabled: Boolean(isLoaded && account && view === "runs" && isSignedIn),
    refetchInterval: (query) => {
      if (liveConnected) {
        return false;
      }
      const pages = query.state.data?.pages ?? [];
      const hasActive = pages.some((page) =>
        (page.runs ?? []).some((r) => isWorkflowRunActive(r))
      );
      return hasActive ? LIVE_EVENTS_FALLBACK_POLL_MS : false;
    }
  });

  const runMutation = useMutation({
    mutationFn: ({
      workflowId,
      inputs,
      confirmToken
    }: {
      workflowId: string;
      inputs?: Record<string, string>;
      confirmToken?: string;
    }) =>
      api.triggerWorkflow({
        account,
        workflowId,
        ...(inputs && Object.keys(inputs).length > 0 ? { inputs } : {}),
        ...(confirmToken ? { confirmToken } : {})
      }),
    onSuccess: async (resp, vars) => {
      if (resp.confirmationRequired && resp.confirmToken) {
        setConfirmChallenge({
          token: resp.confirmToken,
          message: resp.confirmMessage || "Confirm running this workflow?"
        });
        return;
      }
      setConfirmChallenge(null);
      toast.success(`Started ${vars.workflowId}`);
      setModalTarget(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: workflowRunsFeedKeyPrefix }),
        queryClient.invalidateQueries({ queryKey: workflowRunsOfKeyPrefix })
      ]);
      if (resp.run?.id) {
        void navigate({ params: { runId: resp.run.id }, to: "/runs/$runId" });
      }
    }
  });

  const allDefinitions = catalogQuery.data?.workflows ?? [];
  const problems = catalogQuery.data?.problems ?? [];
  const disabledCount = useMemo(
    () => allDefinitions.filter((def) => isWorkflowDisabled(def)).length,
    [allDefinitions]
  );

  const visibleDefinitions = useMemo(
    () => (showDisabled ? allDefinitions : allDefinitions.filter((def) => !isWorkflowDisabled(def))),
    [allDefinitions, showDisabled]
  );

  const scheduledList = useMemo(
    () => visibleDefinitions.filter(isScheduledWorkflow),
    [visibleDefinitions]
  );
  const manualList = useMemo(
    () => visibleDefinitions.filter(isManualWorkflow),
    [visibleDefinitions]
  );
  const triggeredList = useMemo(
    () => visibleDefinitions.filter(isTriggeredWorkflow),
    [visibleDefinitions]
  );
  const checksList = useMemo(
    () => visibleDefinitions.filter(isCheckWorkflow),
    [visibleDefinitions]
  );

  const queryLower = searchText.trim().toLowerCase();
  const matchesQuery = (def: WorkflowDefinition) => {
    if (!queryLower) return true;
    const haystack = [
      def.id,
      def.displayName,
      def.description,
      def.folder,
      def.targetSlice,
      def.action,
      ...(def.on ?? []),
      ...(def.checks ?? []).map((c) => c.checkKey || c.name),
      ...(def.runsOn ?? [])
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return haystack.includes(queryLower);
  };

  const filteredScheduled = useMemo(
    () => scheduledList.filter(matchesQuery),
    [scheduledList, queryLower]
  );
  const filteredManual = useMemo(
    () => manualList.filter(matchesQuery),
    [manualList, queryLower]
  );
  const availableTriggerEvents = useMemo(
    () => Array.from(new Set(triggeredList.flatMap(getTriggeredEvents))).sort(),
    [triggeredList]
  );
  const filteredTriggered = useMemo(
    () =>
      triggeredList.filter(
        (def) =>
          matchesQuery(def) && (!triggerFilter || getTriggeredEvents(def).includes(triggerFilter))
      ),
    [triggeredList, queryLower, triggerFilter]
  );
  const filteredChecksByFolder = useMemo(() => {
    const grouped = new Map<string, WorkflowDefinition[]>();
    for (const def of checksList.filter(matchesQuery)) {
      const folder = def.folder || `/${account}`;
      const existing = grouped.get(folder) ?? [];
      existing.push(def);
      grouped.set(folder, existing);
    }
    return Array.from(grouped.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [account, checksList, queryLower]);

  const knownFolders = useMemo(
    () =>
      Array.from(
        new Set(allDefinitions.map((def) => def.folder).filter((f): f is string => Boolean(f)))
      ).sort(),
    [allDefinitions]
  );

  const allRuns: WorkflowRun[] = useMemo(
    () => (runsQuery.data?.pages ?? []).flatMap((page) => page.runs ?? []),
    [runsQuery.data?.pages]
  );

  function selectView(next: WorkflowHubView) {
    setView(next);
    onViewChange?.(next);
  }

  function openRunModal(def: WorkflowDefinition) {
    runMutation.reset();
    setConfirmChallenge(null);
    setModalTarget(def);
  }

  function runDisabledReason(def: WorkflowDefinition): string | undefined {
    if (!isSignedIn) return "Sign in to run";
    if (isWorkflowDisabled(def)) return "Disabled";
    if (def.allowedActions && def.allowedActions.trigger === false) {
      return "Not permitted to run";
    }
    if (!canRunManual) return "Requires write access";
    if (
      def.manual?.roles?.length &&
      !def.manual.roles.includes("writer") &&
      !isAccountAdmin
    ) {
      return "Admin only";
    }
    return undefined;
  }

  const subViews: Array<{ id: WorkflowHubView; label: string; count?: number }> = [
    { id: "scheduled", label: "Scheduled", count: scheduledList.length },
    { id: "manual", label: "Manual", count: manualList.length },
    { id: "triggered", label: "Triggered", count: triggeredList.length },
    { id: "checks", label: "Checks", count: checksList.length },
    { id: "runs", label: "Recent Runs" }
  ];

  const projectionStatus = catalogQuery.data?.projectionStatus ?? "";

  return (
    <section aria-label="Account workflows" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-zinc-950 dark:text-zinc-50">Workflows</h2>
          <p className="text-xs text-slate-500 dark:text-zinc-400">
            Account-wide catalog of scheduled jobs, manual runbooks, event-triggered workflows, CI
            checks, and run history.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {projectionStatus === "backfilling" || projectionStatus === "stale" ? (
            <span className="rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
              Catalog {projectionStatus}
            </span>
          ) : null}
          {disabledCount > 0 && view !== "runs" ? (
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-600 dark:text-zinc-300">
              <input
                checked={showDisabled}
                className="h-3.5 w-3.5 rounded border-slate-300 dark:border-zinc-700"
                onChange={(e) => setShowDisabled(e.target.checked)}
                type="checkbox"
              />
              <span>Show disabled ({disabledCount})</span>
            </label>
          ) : null}
          <Link
            className="text-xs font-medium text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
            params={{ section: "workflows" }}
            to="/doc/$section"
          >
            Workflow docs
          </Link>
        </div>
      </div>

      {/* Capability view switcher */}
      <div
        aria-label="Workflow views"
        className="flex flex-wrap items-center gap-1.5"
        role="tablist"
      >
        {subViews.map((item) => {
          const selected = view === item.id;
          return (
            <button
              aria-selected={selected}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition",
                selected
                  ? "border-zinc-950 bg-zinc-950 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-950"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
              )}
              key={item.id}
              onClick={() => selectView(item.id)}
              role="tab"
              type="button"
            >
              <span>{item.label}</span>
              {typeof item.count === "number" && !catalogQuery.isPending ? (
                <span
                  className={cn(
                    "rounded-full px-1.5 py-px text-[11px] tabular-nums",
                    selected
                      ? "bg-white/20 text-white dark:bg-zinc-950/15 dark:text-zinc-950"
                      : "bg-slate-100 text-slate-600 dark:bg-zinc-800 dark:text-zinc-400"
                  )}
                >
                  {item.count}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {problems.length > 0 ? <WorkflowProblemsBanner problems={problems} /> : null}

      {view !== "runs" ? (
        <div className="flex flex-wrap items-center gap-2">
          <Input
            aria-label="Search workflows"
            className="min-w-[14rem] flex-1"
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Search workflows by name, description, folder, or runner label…"
            value={searchText}
          />
          {view === "triggered" && availableTriggerEvents.length > 0 ? (
            <Select
              aria-label="Filter by trigger event"
              onChange={(e) => setTriggerFilter(e.target.value)}
              size="sm"
              value={triggerFilter}
            >
              <option value="">All trigger events</option>
              {availableTriggerEvents.map((ev) => (
                <option key={ev} value={ev}>
                  {ev}
                </option>
              ))}
            </Select>
          ) : null}
        </div>
      ) : null}

      {view !== "runs" && catalogQuery.isPending ? (
        <SliceLoadingBlock />
      ) : view !== "runs" && catalogQuery.isError ? (
        <SliceNotice title="Could not load account workflows" tone="error">
          {getErrorMessage(catalogQuery.error)}
        </SliceNotice>
      ) : null}

      {/* SCHEDULED VIEW */}
      {view === "scheduled" && !catalogQuery.isPending && !catalogQuery.isError ? (
        filteredScheduled.length === 0 ? (
          <SliceNotice
            title={scheduledList.length ? "No matching scheduled workflows" : "No scheduled workflows"}
          >
            {scheduledList.length
              ? "Try a different search filter."
              : "Add a schedule cron trigger to any workflow in .gitslice/workflows/<name>.yaml."}
          </SliceNotice>
        ) : (
          <ul className="divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200 bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900">
            {filteredScheduled.map((def) => {
              const wfId = def.id ?? "";
              const cron = def.schedule?.cron ?? "";
              const summary = describeCronExpression(cron);
              const tz = def.schedule?.timezone || "UTC";
              const manual = isManualWorkflow(def);
              const blocked = runDisabledReason(def);
              return (
                <li
                  className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                  key={wfId}
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        className="truncate font-mono text-sm font-semibold text-zinc-950 underline-offset-2 hover:text-sky-700 hover:underline dark:text-zinc-50 dark:hover:text-sky-300"
                        params={workflowRouteParams(account, wfId)}
                        to="/accounts/$account/workflows/$"
                      >
                        {workflowDisplayTitle(def)}
                      </Link>
                      {def.displayName && def.id && def.displayName !== def.id ? (
                        <span className="font-mono text-xs text-slate-500 dark:text-zinc-400">
                          {def.id}
                        </span>
                      ) : null}
                      <WorkflowCapabilityBadges definition={def} />
                    </div>
                    {def.description ? (
                      <p className="text-xs text-slate-600 dark:text-zinc-300">{def.description}</p>
                    ) : null}
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-zinc-400">
                      {cron ? (
                        <code className="rounded bg-slate-100 px-1.5 py-px font-mono text-[11px] text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100">
                          {cron}
                        </code>
                      ) : null}
                      {summary && summary !== cron ? <span>{summary}</span> : null}
                      <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-px font-mono text-[11px] dark:border-zinc-700 dark:bg-zinc-950">
                        {tz}
                      </span>
                      <NextRunCountdown nextFireAt={def.schedule?.nextFireAt} />
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <LastRunPill run={def.lastRun} />
                    {manual ? (
                      <Button
                        disabled={Boolean(blocked)}
                        onClick={() => openRunModal(def)}
                        size="xs"
                        title={blocked}
                        variant="secondary"
                      >
                        Run now
                      </Button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )
      ) : null}

      {/* MANUAL RUNBOOKS VIEW */}
      {view === "manual" && !catalogQuery.isPending && !catalogQuery.isError ? (
        filteredManual.length === 0 ? (
          <SliceNotice
            title={manualList.length ? "No matching manual workflows" : "No manual workflows"}
          >
            {manualList.length
              ? "Try a different search filter."
              : "Add manual to on: in any workflow definition to make it runnable on demand."}
          </SliceNotice>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {filteredManual.map((def) => {
              const wfId = def.id ?? "";
              const hasInputs = Boolean(def.hasInputs || (def.inputs?.length ?? 0) > 0);
              const blocked = runDisabledReason(def);
              return (
                <article
                  className="flex flex-col justify-between gap-3 rounded-lg border border-slate-200 bg-white p-4 shadow-xs dark:border-zinc-800 dark:bg-zinc-900"
                  key={wfId}
                >
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <Link
                          className="block truncate font-mono text-sm font-semibold text-zinc-950 underline-offset-2 hover:text-sky-700 hover:underline dark:text-zinc-50 dark:hover:text-sky-300"
                          params={workflowRouteParams(account, wfId)}
                          to="/accounts/$account/workflows/$"
                        >
                          {workflowDisplayTitle(def)}
                        </Link>
                        {def.displayName && def.id && def.displayName !== def.id ? (
                          <span className="block truncate font-mono text-[11px] text-slate-500 dark:text-zinc-400">
                            {def.id}
                          </span>
                        ) : null}
                      </div>
                      <Button
                        className="shrink-0"
                        disabled={Boolean(blocked)}
                        onClick={() => openRunModal(def)}
                        size="xs"
                        title={blocked}
                        variant="primary"
                      >
                        Run now
                      </Button>
                    </div>
                    {def.description ? (
                      <p className="line-clamp-2 text-xs leading-5 text-slate-600 dark:text-zinc-300">
                        {def.description}
                      </p>
                    ) : null}
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[11px]">
                      <WorkflowCapabilityBadges definition={def} />
                      {hasInputs ? (
                        <span className="rounded border border-indigo-200 bg-indigo-50 px-1.5 py-px font-medium text-indigo-800 dark:border-indigo-900/60 dark:bg-indigo-950/40 dark:text-indigo-200">
                          Inputs
                        </span>
                      ) : null}
                      {(def.runsOn ?? []).map((label) => (
                        <span
                          className="rounded border border-slate-200 bg-slate-50 px-1.5 py-px font-mono text-slate-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
                          key={label}
                        >
                          {label}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs dark:border-zinc-800">
                    <span className="truncate font-mono text-[11px] text-slate-500 dark:text-zinc-400">
                      {formatDepotPath(def.folder ?? `/${account}`)}
                    </span>
                    <LastRunPill run={def.lastRun} />
                  </div>
                </article>
              );
            })}
          </div>
        )
      ) : null}

      {/* TRIGGERED VIEW */}
      {view === "triggered" && !catalogQuery.isPending && !catalogQuery.isError ? (
        filteredTriggered.length === 0 ? (
          <SliceNotice
            title={triggeredList.length ? "No matching triggered workflows" : "No triggered workflows"}
          >
            {triggeredList.length
              ? "Change the search text or trigger event filter."
              : "Event-triggered workflows (push, tag, issue, webhook) appear here."}
          </SliceNotice>
        ) : (
          <ul className="divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200 bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900">
            {filteredTriggered.map((def) => {
              const wfId = def.id ?? "";
              const events = getTriggeredEvents(def);
              const manual = isManualWorkflow(def);
              const blocked = runDisabledReason(def);
              return (
                <li
                  className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                  key={wfId}
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        className="truncate font-mono text-sm font-semibold text-zinc-950 underline-offset-2 hover:text-sky-700 hover:underline dark:text-zinc-50 dark:hover:text-sky-300"
                        params={workflowRouteParams(account, wfId)}
                        to="/accounts/$account/workflows/$"
                      >
                        {workflowDisplayTitle(def)}
                      </Link>
                      <WorkflowCapabilityBadges definition={def} />
                    </div>
                    {def.description ? (
                      <p className="text-xs text-slate-600 dark:text-zinc-300">{def.description}</p>
                    ) : null}
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-zinc-400">
                      {events.map((ev) => (
                        <span
                          className="rounded border border-amber-200/80 bg-amber-50/70 px-1.5 py-px font-mono text-[11px] text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200"
                          key={ev}
                        >
                          {ev}
                        </span>
                      ))}
                      <span className="font-mono text-[11px]">
                        {formatDepotPath(def.folder ?? `/${account}`)}
                      </span>
                      {def.targetSlice ? (
                        <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-px font-mono text-[11px] text-slate-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                          slice {def.targetSlice}
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <LastRunPill run={def.lastRun} />
                    {manual ? (
                      <Button
                        disabled={Boolean(blocked)}
                        onClick={() => openRunModal(def)}
                        size="xs"
                        title={blocked}
                        variant="secondary"
                      >
                        Run now
                      </Button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )
      ) : null}

      {/* CHECKS VIEW (grouped by folder) */}
      {view === "checks" && !catalogQuery.isPending && !catalogQuery.isError ? (
        filteredChecksByFolder.length === 0 ? (
          <SliceNotice
            title={checksList.length ? "No matching check producers" : "No CI checks configured"}
          >
            {checksList.length
              ? "Try a different search filter."
              : "Checks defined in .gitslice/config.yaml appear here grouped by folder."}
          </SliceNotice>
        ) : (
          <div className="space-y-4">
            {filteredChecksByFolder.map(([folder, items]) => (
              <div
                className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-zinc-800 dark:bg-zinc-900"
                key={folder}
              >
                <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50/80 px-4 py-2 dark:border-zinc-800 dark:bg-zinc-950/60">
                  <code className="font-mono text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    {formatDepotPath(folder)}
                  </code>
                  <span className="text-[11px] text-slate-500 dark:text-zinc-400">
                    {items.length} check producer{items.length === 1 ? "" : "s"}
                  </span>
                </div>
                <ul className="divide-y divide-slate-100 dark:divide-zinc-800">
                  {items.map((def) => {
                    const wfId = def.id ?? "";
                    const producedChecks = def.checks ?? [];
                    return (
                      <li
                        className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                        key={wfId}
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Link
                              className="truncate font-mono text-sm font-semibold text-zinc-950 underline-offset-2 hover:text-sky-700 hover:underline dark:text-zinc-50 dark:hover:text-sky-300"
                              params={workflowRouteParams(account, wfId)}
                              to="/accounts/$account/workflows/$"
                            >
                              {workflowDisplayTitle(def)}
                            </Link>
                            {def.required ? (
                              <span className="rounded border border-amber-300 bg-amber-50 px-1.5 py-px text-[11px] font-semibold text-amber-900 dark:border-amber-800/80 dark:bg-amber-950/50 dark:text-amber-200">
                                Required
                              </span>
                            ) : (
                              <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-px text-[11px] font-medium text-slate-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-400">
                                Optional
                              </span>
                            )}
                            {isWorkflowDisabled(def) ? (
                              <span className="rounded border border-slate-300 bg-slate-100 px-1.5 py-px text-[11px] text-slate-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-400">
                                Disabled
                              </span>
                            ) : null}
                          </div>
                          {def.description ? (
                            <p className="text-xs text-slate-600 dark:text-zinc-300">
                              {def.description}
                            </p>
                          ) : null}
                          {producedChecks.length > 0 ? (
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-zinc-400">
                              <span>Produces:</span>
                              {producedChecks.map((decl) => {
                                const checkName = decl.checkKey || decl.name || "";
                                if (!checkName) return null;
                                return (
                                  <code
                                    className="rounded bg-slate-100 px-1.5 py-px font-mono text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200"
                                    key={checkName}
                                  >
                                    {checkName}
                                  </code>
                                );
                              })}
                            </div>
                          ) : null}
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <LastRunPill run={def.lastRun} />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        )
      ) : null}

      {/* RECENT RUNS VIEW */}
      {view === "runs" ? (
        <div className="space-y-3">
          {!isSignedIn ? (
            <SliceNotice title="Sign in to view account run history">
              Recent workflow runs across @{account} are available when signed in.
            </SliceNotice>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <Select
                  aria-label="Filter runs by folder"
                  onChange={(e) => setRunsFolder(e.target.value)}
                  size="sm"
                  value={runsFolder}
                >
                  <option value="">All folders</option>
                  {knownFolders.map((folder) => (
                    <option key={folder} value={folder}>
                      {formatDepotPath(folder)}
                    </option>
                  ))}
                </Select>
                <Select
                  aria-label="Filter runs by trigger"
                  onChange={(e) => setRunsEventKind(e.target.value)}
                  size="sm"
                  value={runsEventKind}
                >
                  <option value="">All triggers</option>
                  {WORKFLOW_RUN_EVENT_OPTIONS.map((ev) => (
                    <option key={ev} value={ev}>
                      {ev}
                    </option>
                  ))}
                </Select>
                <Select
                  aria-label="Filter runs by phase"
                  onChange={(e) => setRunsPhase(e.target.value)}
                  size="sm"
                  value={runsPhase}
                >
                  <option value="">All phases</option>
                  {WORKFLOW_RUN_PHASE_OPTIONS.map((phase) => (
                    <option key={phase} value={phase}>
                      {phase}
                    </option>
                  ))}
                </Select>
                <Select
                  aria-label="Filter runs by conclusion"
                  onChange={(e) => setRunsConclusion(e.target.value)}
                  size="sm"
                  value={runsConclusion}
                >
                  <option value="">All outcomes</option>
                  {WORKFLOW_RUN_CONCLUSION_OPTIONS.map((conclusion) => (
                    <option key={conclusion} value={conclusion}>
                      {conclusion.replace("_", " ")}
                    </option>
                  ))}
                </Select>
                {runsFolder || runsEventKind || runsPhase || runsConclusion ? (
                  <Button
                    onClick={() => {
                      setRunsFolder("");
                      setRunsEventKind("");
                      setRunsPhase("");
                      setRunsConclusion("");
                    }}
                    size="xs"
                    variant="ghost"
                  >
                    Clear filters
                  </Button>
                ) : null}
                {liveConnected ? (
                  <span
                    className="ml-auto inline-flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200"
                    data-testid="account-runs-live-pill"
                  >
                    <span aria-hidden="true" className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                    Live
                  </span>
                ) : null}
              </div>

              {runsQuery.isPending ? (
                <SliceLoadingBlock />
              ) : runsQuery.isError ? (
                <Alert title="Could not load recent runs" tone="error">
                  {getErrorMessage(runsQuery.error)}
                </Alert>
              ) : allRuns.length === 0 ? (
                <SliceNotice title="No matching runs">
                  {runsFolder || runsEventKind || runsPhase || runsConclusion
                    ? "Try clearing one of the run filters."
                    : `No workflow runs have been recorded for @${account} yet.`}
                </SliceNotice>
              ) : (
                <>
                  <ul className="divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200 bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900">
                    {allRuns.map((run) => {
                      const runId = run.id ?? "";
                      const wfId = run.workflowId ?? "";
                      const csHandle = shortChangesetId(run.changesetId ?? "");
                      const active = isWorkflowRunActive(run);
                      return (
                        <li
                          className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs"
                          key={runId}
                        >
                          <div className="flex min-w-0 flex-wrap items-center gap-2">
                            <StatusBadge run={run} />
                            {wfId ? (
                              <Link
                                className="truncate font-mono font-semibold text-zinc-950 underline-offset-2 hover:text-sky-700 hover:underline dark:text-zinc-50 dark:hover:text-sky-300"
                                params={workflowRouteParams(account, wfId)}
                                to="/accounts/$account/workflows/$"
                              >
                                {wfId}
                              </Link>
                            ) : null}
                            {run.eventKind ? (
                              <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-px font-mono text-[11px] text-slate-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                                {run.eventKind}
                              </span>
                            ) : null}
                            {run.isPreview ? (
                              <span className="rounded border border-amber-200 bg-amber-50 px-1.5 py-px text-[10px] font-semibold uppercase text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
                                Preview
                              </span>
                            ) : null}
                            {run.triggeredBy ? (
                              <span className="text-slate-500 dark:text-zinc-400">
                                by <span className="font-mono">{run.triggeredBy}</span>
                              </span>
                            ) : null}
                            {csHandle ? (
                              <Link
                                className="font-mono text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
                                params={{ id: csHandle }}
                                to="/cs/$id"
                              >
                                cs/{csHandle}
                              </Link>
                            ) : null}
                          </div>
                          <div className="flex shrink-0 items-center gap-3 text-slate-500 dark:text-zinc-400">
                            <LiveElapsedDuration
                              active={active}
                              className="rounded bg-slate-100 px-1.5 py-px text-[11px] text-slate-600 dark:bg-zinc-800 dark:text-zinc-300"
                              end={run.finishedAt}
                              start={run.startedAt || run.createdAt}
                            />
                            {run.createdAt ? <Timestamp relative value={run.createdAt} /> : null}
                            {runId ? (
                              <Link
                                className="font-semibold text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
                                params={{ runId }}
                                to="/runs/$runId"
                              >
                                Open run ↗
                              </Link>
                            ) : null}
                          </div>
                        </li>
                      );
                    })}
                  </ul>

                  {runsQuery.hasNextPage ? (
                    <div className="flex justify-center pt-1">
                      <Button
                        disabled={runsQuery.isFetchingNextPage}
                        onClick={() => void runsQuery.fetchNextPage()}
                        size="sm"
                        variant="secondary"
                      >
                        {runsQuery.isFetchingNextPage ? "Loading…" : "Load more runs"}
                      </Button>
                    </div>
                  ) : null}
                </>
              )}
            </>
          )}
        </div>
      ) : null}

      {modalDefinition ? (
        <RunWorkflowModal
          busy={runMutation.isPending}
          commitId={modalDefinition.definitionCommit || catalogQuery.data?.commitId}
          confirmChallenge={confirmChallenge}
          error={runMutation.error ? getErrorMessage(runMutation.error) : undefined}
          loadingDefinition={
            Boolean(modalTarget?.hasInputs) &&
            (modalDefinition.inputs?.length ?? 0) === 0 &&
            modalDetailQuery.isPending
          }
          onClose={() => {
            setModalTarget(null);
            setConfirmChallenge(null);
          }}
          onSubmit={(inputs, confirmToken) => {
            if (!modalDefinition.id) return;
            runMutation.mutate({ workflowId: modalDefinition.id, inputs, confirmToken });
          }}
          open={Boolean(modalTarget)}
          resolvedRef={catalogQuery.data?.sourceRef}
          workflow={modalDefinition}
        />
      ) : null}
    </section>
  );
}
