import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { useMemo, useState } from "react";

import type { AutomationRun } from "../api/types";
import { isDefiniteClientError, isNotFoundError } from "../api/rpcError";
import { useApi } from "../api/useApi";
import { useAppAuth } from "../auth/AppAuthProvider";
import { AutomationStatusBadge } from "../components/automations/AutomationRunLog";
import { LiveElapsedDuration } from "../components/automations/RunBadges";
import { manualAccessLabel, RunAutomationModal } from "../components/automations/RunAutomationModal";
import {
  NextRunCountdown,
  WorkflowCapabilityBadges,
  WorkflowProblemsBanner
} from "../components/automations/WorkflowBadges";
import { Breadcrumb, type Crumb } from "../components/Breadcrumb";
import { useWatchScope } from "../components/LiveEventsProvider";
import { PageHeader } from "../components/PageHeader";
import { SliceLoadingBlock, SliceNotice } from "../components/slices/SlicePageParts";
import { Timestamp } from "../components/Timestamp";
import { Alert } from "../components/ui/Alert";
import { Button } from "../components/ui/Button";
import { CopyButton } from "../components/ui/CopyButton";
import { Select } from "../components/ui/Select";
import { toast } from "../components/ui/toast";
import { canAdmin, membershipFor } from "../lib/accounts";
import { getErrorMessage } from "../lib/errors";
import { shortChangesetId, shortHash } from "../lib/objectId";
import { formatDepotPath } from "../lib/repoPaths";
import { formatDurationMs } from "../lib/runStats";
import {
  configFileSliceLink,
  describeCronExpression,
  isManualWorkflow,
  isScheduledWorkflow,
  isWorkflowDisabled,
  mergeWorkflowDefinition,
  normalizeWorkflowId,
  WORKFLOW_RUN_EVENT_OPTIONS,
  WORKFLOW_RUN_STATUS_OPTIONS,
  workflowDefiningFolder,
  workflowDisplayTitle
} from "../lib/workflows";
import {
  accountWorkflowsCatalogQuery,
  automationRunsOfKeyPrefix,
  folderDefinedAutomationsQuery,
  workflowRunsFeedKeyPrefix,
  workflowRunsFeedQuery
} from "../queries/automations";
import { useSelection } from "../state/selection";

function useOptionalMemberships() {
  try {
    return useSelection()?.memberships ?? [];
  } catch {
    return [];
  }
}

export function WorkflowDetailPage() {
  const api = useApi();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { isLoaded, isSignedIn } = useAppAuth();
  const memberships = useOptionalMemberships();

  const params = useParams({ strict: false }) as { account?: string; _splat?: string };
  const account = (params.account ?? "").trim();
  const workflowId = normalizeWorkflowId(params._splat ?? "");
  const definingFolder = workflowDefiningFolder(account, workflowId);
  const membership = membershipFor(memberships, account);
  const isAccountAdmin = canAdmin(membership);
  const canWrite = Boolean(membership) && membership?.role !== "reader";

  const [modalOpen, setModalOpen] = useState(false);
  const [runsStatus, setRunsStatus] = useState("");
  const [runsEventKind, setRunsEventKind] = useState("");

  useWatchScope({
    accountAutomations: account ? [account] : [],
    enabled: Boolean(isLoaded && isSignedIn && account)
  });

  const folderQuery = useQuery({
    ...folderDefinedAutomationsQuery(api, definingFolder, true),
    enabled: Boolean(isLoaded && account && workflowId && definingFolder),
    retry: (failures, error) => !isDefiniteClientError(error) && failures < 2
  });

  const catalogQuery = useQuery({
    ...accountWorkflowsCatalogQuery(api, account, true),
    enabled: Boolean(isLoaded && account && workflowId),
    retry: (failures, error) => !isDefiniteClientError(error) && failures < 2
  });

  const runsQuery = useInfiniteQuery({
    ...workflowRunsFeedQuery(api, {
      account,
      automationId: workflowId,
      status: runsStatus || undefined,
      eventKind: runsEventKind || undefined,
      limit: 25
    }),
    enabled: Boolean(isLoaded && isSignedIn && account && workflowId)
  });

  const folderDef = useMemo(
    () => (folderQuery.data?.automations ?? []).find((item) => item.id === workflowId),
    [folderQuery.data?.automations, workflowId]
  );
  const catalogDef = useMemo(
    () => (catalogQuery.data?.automations ?? []).find((item) => item.id === workflowId),
    [catalogQuery.data?.automations, workflowId]
  );
  const definition = useMemo(
    () => mergeWorkflowDefinition(folderDef, catalogDef),
    [folderDef, catalogDef]
  );

  const relevantProblems = useMemo(() => {
    const allProblems = [
      ...(folderQuery.data?.problems ?? []),
      ...(catalogQuery.data?.problems ?? [])
    ];
    const seen = new Set<string>();
    return allProblems.filter((p) => {
      if (definingFolder && p.folder && p.folder !== definingFolder) {
        return false;
      }
      const key = `${p.folder ?? ""}:${p.file ?? ""}:${p.name ?? ""}:${p.message ?? ""}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [catalogQuery.data?.problems, definingFolder, folderQuery.data?.problems]);

  const runMutation = useMutation({
    mutationFn: (inputs?: Record<string, string>) =>
      api.runAutomation(
        inputs && Object.keys(inputs).length > 0
          ? { account, automationId: workflowId, inputs }
          : { account, automationId: workflowId }
      ),
    onSuccess: async (created) => {
      toast.success(`Started ${workflowId}`);
      setModalOpen(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: workflowRunsFeedKeyPrefix }),
        queryClient.invalidateQueries({ queryKey: automationRunsOfKeyPrefix })
      ]);
      if (created?.id) {
        void navigate({ params: { runId: created.id }, to: "/runs/$runId" });
      }
    }
  });

  const allRuns: AutomationRun[] = useMemo(
    () => (runsQuery.data?.pages ?? []).flatMap((page) => page.runs ?? []),
    [runsQuery.data?.pages]
  );

  const crumbs: Crumb[] = [{ label: "Home", to: "/" }];
  if (account) {
    crumbs.push({
      label: `@${account}`,
      params: { account },
      to: "/accounts/$account"
    });
    crumbs.push({
      label: "Workflows",
      params: { account },
      search: { tab: "workflows" },
      to: "/accounts/$account"
    });
  }
  crumbs.push({ label: workflowId || "Workflow" });

  if (!account || !workflowId) {
    return (
      <section className="mx-auto w-full max-w-5xl pb-12">
        <SliceNotice title="Workflow not found">No workflow ID was specified.</SliceNotice>
      </section>
    );
  }

  const isLoading = !isLoaded || (!definition && folderQuery.isPending && catalogQuery.isPending);
  const resolvedCommit =
    definition?.definitionCommit || folderQuery.data?.commitId || catalogQuery.data?.commitId || "";
  const resolvedRef = folderQuery.data?.sourceRef || catalogQuery.data?.sourceRef || "";
  const configLink = configFileSliceLink(account, definition?.configFile, resolvedCommit);

  const manual = Boolean(definition && isManualWorkflow(definition));
  const blockedReason = !isSignedIn
    ? "Sign in to run"
    : !canWrite
      ? "Requires write access"
      : definition && isWorkflowDisabled(definition)
        ? "Workflow is disabled"
        : definition?.manual?.roles?.length &&
            !definition.manual.roles.includes("writer") &&
            !isAccountAdmin
          ? "Requires account admin"
          : undefined;

  const cron = definition?.schedule?.cron ?? "";
  const cronSummary = describeCronExpression(cron);
  const timeoutMs = definition?.timeoutMs ? Number(definition.timeoutMs) : 0;

  return (
    <section className="mx-auto w-full max-w-5xl space-y-5 pb-12">
      <PageHeader
        breadcrumb={<Breadcrumb items={crumbs} />}
        primaryAction={
          manual ? (
            <Button
              disabled={Boolean(blockedReason) || runMutation.isPending}
              onClick={() => {
                runMutation.reset();
                setModalOpen(true);
              }}
              size="sm"
              title={blockedReason}
              variant="primary"
            >
              {runMutation.isPending ? "Starting…" : "Run now"}
            </Button>
          ) : undefined
        }
        title={
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="truncate font-mono text-base font-semibold tracking-normal text-zinc-950 sm:text-lg dark:text-zinc-50">
              {definition ? workflowDisplayTitle(definition) : workflowId}
            </h1>
            {definition?.displayName && definition.id && definition.displayName !== definition.id ? (
              <span className="font-mono text-xs text-slate-500 dark:text-zinc-400">
                {definition.id}
              </span>
            ) : null}
            {definition ? <WorkflowCapabilityBadges definition={definition} /> : null}
            <CopyButton
              ariaLabel={`Copy workflow ID ${workflowId}`}
              copiedLabel="Copied"
              label="Copy ID"
              size="xs"
              value={workflowId}
              variant="ghost"
            />
          </div>
        }
      />

      {relevantProblems.length > 0 ? <WorkflowProblemsBanner problems={relevantProblems} /> : null}

      {isLoading ? (
        <SliceLoadingBlock />
      ) : !definition ? (
        <SliceNotice
          title={
            folderQuery.isError && !isNotFoundError(folderQuery.error)
              ? "Could not load workflow definition"
              : "Workflow definition not found"
          }
          tone={folderQuery.isError && !isNotFoundError(folderQuery.error) ? "error" : "info"}
        >
          {folderQuery.isError && !isNotFoundError(folderQuery.error)
            ? getErrorMessage(folderQuery.error)
            : `No active workflow named "${workflowId}" was found in @${account}. It may have been renamed or deleted; historical runs remain available below if present.`}
        </SliceNotice>
      ) : (
        <div className="space-y-4 rounded-lg border border-slate-200 bg-white p-4 shadow-xs dark:border-zinc-800 dark:bg-zinc-900">
          {definition.description ? (
            <p className="text-sm leading-6 text-slate-700 dark:text-zinc-200">
              {definition.description}
            </p>
          ) : null}

          {/* Provenance & source link */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600 dark:text-zinc-400">
            {configLink && definition.configFile ? (
              <span className="inline-flex flex-wrap items-center gap-1.5">
                <span className="font-semibold text-slate-500 dark:text-zinc-400">Defined in</span>
                <Link
                  className="break-all font-mono font-medium text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
                  params={configLink.params}
                  search={configLink.search}
                  to={configLink.to}
                >
                  {formatDepotPath(definition.configFile)}
                  {resolvedCommit ? `@${shortHash(resolvedCommit, 7)}` : ""}
                </Link>
              </span>
            ) : definition.folder ? (
              <span>
                Folder <code className="font-mono">{formatDepotPath(definition.folder)}</code>
              </span>
            ) : null}
            {definition.sourceOrigin ? (
              <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-px font-mono text-[11px] dark:border-zinc-700 dark:bg-zinc-800">
                {definition.sourceOrigin}
              </span>
            ) : null}
            {resolvedRef ? (
              <span className="font-mono text-[11px] text-slate-500 dark:text-zinc-400">
                {resolvedRef}
              </span>
            ) : null}
          </div>

          {/* Metadata grid */}
          <div className="grid gap-4 border-t border-slate-100 pt-3 sm:grid-cols-2 lg:grid-cols-3 dark:border-zinc-800">
            {/* Triggers & Schedule */}
            <div className="space-y-1.5">
              <h2 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-zinc-400">
                Triggers &amp; Schedule
              </h2>
              <div className="flex flex-wrap gap-1">
                {(definition.on ?? []).map((ev) => (
                  <span
                    className="rounded border border-slate-200 bg-slate-50 px-1.5 py-px font-mono text-[11px] text-zinc-800 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
                    key={ev}
                  >
                    {ev}
                  </span>
                ))}
              </div>
              {isScheduledWorkflow(definition) ? (
                <div className="space-y-1 pt-1 text-xs text-slate-600 dark:text-zinc-300">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {cron ? (
                      <code className="rounded bg-slate-100 px-1.5 py-px font-mono text-[11px] text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100">
                        {cron}
                      </code>
                    ) : null}
                    <span className="font-mono text-[11px] text-slate-500 dark:text-zinc-400">
                      {definition.schedule?.timezone || "UTC"}
                    </span>
                  </div>
                  {cronSummary && cronSummary !== cron ? (
                    <p className="text-xs text-slate-600 dark:text-zinc-400">{cronSummary}</p>
                  ) : null}
                  <div className="flex flex-wrap items-center gap-2">
                    <NextRunCountdown nextFireAt={definition.schedule?.nextFireAt} />
                    {definition.schedule?.lastFiredAt ? (
                      <span className="text-[11px] text-slate-500 dark:text-zinc-400">
                        Last fired <Timestamp relative value={definition.schedule.lastFiredAt} />
                      </span>
                    ) : null}
                  </div>
                </div>
              ) : null}
              {manual ? (
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  Manual access: {manualAccessLabel(definition)}
                </p>
              ) : null}
            </div>

            {/* Scope & Filters */}
            <div className="space-y-1.5">
              <h2 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-zinc-400">
                Scope &amp; Filters
              </h2>
              <dl className="space-y-1 text-xs text-slate-600 dark:text-zinc-300">
                <div className="flex flex-wrap gap-1">
                  <dt className="text-slate-500 dark:text-zinc-400">Folder:</dt>
                  <dd className="break-all font-mono">{formatDepotPath(definition.folder ?? definingFolder)}</dd>
                </div>
                {definition.targetSlice ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <dt className="text-slate-500 dark:text-zinc-400">Target slice:</dt>
                    <dd className="font-mono">{definition.targetSlice}</dd>
                    {definition.bindingStatus && definition.bindingStatus !== "resolved" ? (
                      <span className="rounded border border-amber-200 bg-amber-50 px-1 py-px text-[10px] font-medium text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
                        {definition.bindingStatus}
                      </span>
                    ) : null}
                  </div>
                ) : null}
                {(definition.paths ?? []).length > 0 ? (
                  <div className="flex flex-wrap gap-1">
                    <dt className="text-slate-500 dark:text-zinc-400">Paths:</dt>
                    <dd className="break-all font-mono">{(definition.paths ?? []).join(", ")}</dd>
                  </div>
                ) : null}
                {(definition.refs ?? []).length > 0 ? (
                  <div className="flex flex-wrap gap-1">
                    <dt className="text-slate-500 dark:text-zinc-400">Refs:</dt>
                    <dd className="font-mono">{(definition.refs ?? []).join(", ")}</dd>
                  </div>
                ) : null}
                {(definition.filter?.slices ?? []).length > 0 ? (
                  <div className="flex flex-wrap gap-1">
                    <dt className="text-slate-500 dark:text-zinc-400">Slices:</dt>
                    <dd className="font-mono">{(definition.filter?.slices ?? []).join(", ")}</dd>
                  </div>
                ) : null}
                {(definition.filter?.labels ?? []).length > 0 ? (
                  <div className="flex flex-wrap gap-1">
                    <dt className="text-slate-500 dark:text-zinc-400">Labels:</dt>
                    <dd className="font-mono">{(definition.filter?.labels ?? []).join(", ")}</dd>
                  </div>
                ) : null}
                {(definition.filter?.actorRoles ?? []).length > 0 ? (
                  <div className="flex flex-wrap gap-1">
                    <dt className="text-slate-500 dark:text-zinc-400">Actor roles:</dt>
                    <dd className="font-mono">{(definition.filter?.actorRoles ?? []).join(", ")}</dd>
                  </div>
                ) : null}
              </dl>
            </div>

            {/* Execution & Runners */}
            <div className="space-y-1.5">
              <h2 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-zinc-400">
                Execution &amp; Runners
              </h2>
              <dl className="space-y-1 text-xs text-slate-600 dark:text-zinc-300">
                <div className="flex flex-wrap items-center gap-1.5">
                  <dt className="text-slate-500 dark:text-zinc-400">Action:</dt>
                  <dd className="rounded border border-slate-200 bg-slate-50 px-1.5 py-px font-mono text-[11px] dark:border-zinc-700 dark:bg-zinc-800">
                    {definition.action || "unknown"}
                  </dd>
                  {definition.bash?.runtime ? (
                    <dd className="font-mono text-[11px] text-slate-500 dark:text-zinc-400">
                      {definition.bash.runtime}
                    </dd>
                  ) : null}
                  {definition.agent?.harness ? (
                    <dd className="font-mono text-[11px] text-slate-500 dark:text-zinc-400">
                      {definition.agent.harness}
                      {definition.agent.model ? ` (${definition.agent.model})` : ""}
                    </dd>
                  ) : null}
                </div>
                {(definition.runsOn ?? []).length > 0 ? (
                  <div className="flex flex-wrap items-center gap-1">
                    <dt className="text-slate-500 dark:text-zinc-400">Runners:</dt>
                    {(definition.runsOn ?? []).map((label) => (
                      <dd
                        className="rounded border border-slate-200 bg-slate-50 px-1.5 py-px font-mono text-[11px] dark:border-zinc-700 dark:bg-zinc-800"
                        key={label}
                      >
                        {label}
                      </dd>
                    ))}
                  </div>
                ) : null}
                {(definition.checks ?? []).length > 0 ? (
                  <div className="flex flex-wrap items-center gap-1">
                    <dt className="text-slate-500 dark:text-zinc-400">Checks:</dt>
                    {(definition.checks ?? []).map((chk) => (
                      <dd
                        className="rounded bg-slate-100 px-1.5 py-px font-mono text-[11px] dark:bg-zinc-800"
                        key={chk}
                      >
                        {chk}
                      </dd>
                    ))}
                  </div>
                ) : null}
                {definition.concurrency ? (
                  <div className="flex flex-wrap gap-1">
                    <dt className="text-slate-500 dark:text-zinc-400">Concurrency:</dt>
                    <dd className="font-mono">{definition.concurrency}</dd>
                  </div>
                ) : null}
                {timeoutMs > 0 ? (
                  <div className="flex flex-wrap gap-1">
                    <dt className="text-slate-500 dark:text-zinc-400">Timeout:</dt>
                    <dd className="font-mono">{formatDurationMs(timeoutMs, false)}</dd>
                  </div>
                ) : null}
                {(definition.inputs ?? []).length > 0 ? (
                  <div className="flex flex-wrap gap-1">
                    <dt className="text-slate-500 dark:text-zinc-400">Inputs:</dt>
                    <dd className="font-mono">
                      {(definition.inputs ?? []).map((i) => i.name).filter(Boolean).join(", ")}
                    </dd>
                  </div>
                ) : null}
              </dl>
            </div>
          </div>
        </div>
      )}

      {/* Paginated Run History */}
      <section aria-label="Run history" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">Run history</h2>
          {isSignedIn ? (
            <div className="flex flex-wrap items-center gap-2">
              <Select
                aria-label="Filter run history by status"
                onChange={(e) => setRunsStatus(e.target.value)}
                size="sm"
                value={runsStatus}
              >
                <option value="">All statuses</option>
                {WORKFLOW_RUN_STATUS_OPTIONS.map((status) => (
                  <option key={status} value={status}>
                    {status.replace("_", " ")}
                  </option>
                ))}
              </Select>
              <Select
                aria-label="Filter run history by trigger"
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
            </div>
          ) : null}
        </div>

        {!isSignedIn ? (
          <SliceNotice title="Sign in to view run history">
            Past runs and logs for this workflow are visible after signing in.
          </SliceNotice>
        ) : runsQuery.isPending ? (
          <SliceLoadingBlock />
        ) : runsQuery.isError ? (
          <Alert title="Could not load run history" tone="error">
            {getErrorMessage(runsQuery.error)}
          </Alert>
        ) : allRuns.length === 0 ? (
          <SliceNotice title="No runs yet">
            {runsStatus || runsEventKind
              ? "No runs match the current filters."
              : "Runs for this workflow will appear here once triggered."}
          </SliceNotice>
        ) : (
          <>
            <ul className="divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200 bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900">
              {allRuns.map((run) => {
                const runId = run.id ?? "";
                const csHandle = shortChangesetId(run.changesetId ?? "");
                const status = (run.status ?? "queued").toLowerCase();
                const active = status === "queued" || status === "running" || status === "waiting";
                return (
                  <li
                    className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs"
                    key={runId}
                  >
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <AutomationStatusBadge status={run.status} />
                      {runId ? (
                        <Link
                          className="font-mono font-medium text-zinc-900 underline-offset-2 hover:text-sky-700 hover:underline dark:text-zinc-100 dark:hover:text-sky-300"
                          params={{ runId }}
                          to="/runs/$runId"
                        >
                          {runId}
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
                      {run.commitId ? (
                        <span className="font-mono text-[11px] text-slate-500 dark:text-zinc-400">
                          {shortHash(run.commitId, 7)}
                        </span>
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
                    {run.error ? (
                      <p className="w-full truncate font-mono text-[11px] text-rose-700 dark:text-rose-300">
                        {run.error}
                      </p>
                    ) : null}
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
      </section>

      {definition ? (
        <RunAutomationModal
          automation={definition}
          busy={runMutation.isPending}
          commitId={resolvedCommit}
          error={runMutation.error ? getErrorMessage(runMutation.error) : undefined}
          onClose={() => setModalOpen(false)}
          onSubmit={(inputs) => runMutation.mutate(inputs)}
          open={modalOpen}
          resolvedRef={resolvedRef}
        />
      ) : null}
    </section>
  );
}
