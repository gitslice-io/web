import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { useMemo, useState } from "react";

import { isDefiniteClientError, isNotFoundError } from "../api/rpcError";
import type { WorkflowRun } from "../api/types";
import { useApi } from "../api/useApi";
import { useAppAuth } from "../auth/AppAuthProvider";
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
import { manualAccessLabel, RunWorkflowModal } from "../components/workflows/RunWorkflowModal";
import { LiveElapsedDuration, StatusBadge } from "../components/workflows/StatusBadge";
import {
  NextRunCountdown,
  WorkflowCapabilityBadges
} from "../components/workflows/WorkflowBadges";
import { canAdmin, membershipFor } from "../lib/accounts";
import { isWorkflowRunActive } from "../lib/checkStatus";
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
  normalizeWorkflowId,
  WORKFLOW_RUN_CONCLUSION_OPTIONS,
  WORKFLOW_RUN_EVENT_OPTIONS,
  WORKFLOW_RUN_PHASE_OPTIONS,
  workflowDefiningFolder,
  workflowDisplayTitle
} from "../lib/workflows";
import {
  inspectTemplateQuery,
  workflowDetailKey,
  workflowDetailQuery,
  workflowRunsFeedKeyPrefix,
  workflowRunsFeedQuery,
  workflowRunsOfKeyPrefix,
  workflowSliceBindingsKey,
  workflowSliceBindingsQuery
} from "../queries/workflows";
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
  const [confirmChallenge, setConfirmChallenge] = useState<{ token: string; message: string } | null>(
    null
  );
  const [runsPhase, setRunsPhase] = useState("");
  const [runsConclusion, setRunsConclusion] = useState("");
  const [runsEventKind, setRunsEventKind] = useState("");
  const [selectedTemplateRef, setSelectedTemplateRef] = useState("");
  const [inspectOpen, setInspectOpen] = useState(false);

  useWatchScope({
    accountWorkflows: account ? [account] : [],
    enabled: Boolean(isLoaded && isSignedIn && account)
  });

  // Single-RPC GetWorkflow lookup.
  const detailQuery = useQuery({
    ...workflowDetailQuery(api, account, workflowId),
    enabled: Boolean(isLoaded && account && workflowId),
    retry: (failures, error) => !isDefiniteClientError(error) && failures < 2
  });

  const definition = detailQuery.data;

  const runsQuery = useInfiniteQuery({
    ...workflowRunsFeedQuery(api, {
      account,
      workflowId,
      phase: runsPhase || undefined,
      conclusion: runsConclusion || undefined,
      eventKind: runsEventKind || undefined,
      limit: 25
    }),
    enabled: Boolean(isLoaded && isSignedIn && account && workflowId)
  });

  const canManageGrants = Boolean(
    definition?.allowedActions ? definition.allowedActions.manageGrants : isAccountAdmin
  );
  const showBindingsSection = Boolean(definition?.targetSlice);

  const bindingsQuery = useQuery({
    ...workflowSliceBindingsQuery(api, account, workflowId, "", true),
    enabled: Boolean(
      isLoaded &&
        isSignedIn &&
        account &&
        workflowId &&
        showBindingsSection &&
        typeof api.listSliceBindings === "function"
    )
  });

  const templateRefs = useMemo(() => {
    const refs: string[] = [];
    const seen = new Set<string>();
    const push = (raw?: string) => {
      const trimmed = (raw ?? "").trim();
      if (!trimmed || seen.has(trimmed)) return;
      seen.add(trimmed);
      refs.push(trimmed);
    };
    if (definition?.uses?.ref) {
      push(definition.uses.ref);
    }
    for (const step of definition?.steps ?? []) {
      if (step.uses?.ref) {
        push(step.uses.ref);
      }
    }
    return refs;
  }, [definition?.steps, definition?.uses?.ref]);

  const activeTemplateRef =
    selectedTemplateRef && templateRefs.includes(selectedTemplateRef)
      ? selectedTemplateRef
      : templateRefs[0] ?? "";

  const inspectQuery = useQuery({
    ...inspectTemplateQuery(api, activeTemplateRef, account),
    enabled: Boolean(
      inspectOpen && activeTemplateRef && typeof api.inspectTemplate === "function"
    )
  });

  const triggerMutation = useMutation({
    mutationFn: ({
      inputs,
      confirmToken
    }: {
      inputs?: Record<string, string>;
      confirmToken?: string;
    }) =>
      api.triggerWorkflow({
        account,
        workflowId,
        ...(inputs && Object.keys(inputs).length > 0 ? { inputs } : {}),
        ...(confirmToken ? { confirmToken } : {})
      }),
    onSuccess: async (resp) => {
      if (resp.confirmationRequired && resp.confirmToken) {
        setConfirmChallenge({
          token: resp.confirmToken,
          message: resp.confirmMessage || "Confirm running this workflow."
        });
        return;
      }
      setConfirmChallenge(null);
      toast.success(`Started ${workflowId}`);
      setModalOpen(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: workflowRunsFeedKeyPrefix }),
        queryClient.invalidateQueries({ queryKey: workflowRunsOfKeyPrefix }),
        queryClient.invalidateQueries({ queryKey: workflowDetailKey(account, workflowId) })
      ]);
      if (resp.run?.id) {
        void navigate({ params: { runId: resp.run.id }, to: "/runs/$runId" });
      }
    }
  });

  const approveBindingMutation = useMutation({
    mutationFn: (targetSlice: string) =>
      api.approveSliceBinding({ account, workflowId, targetSlice }),
    onSuccess: async () => {
      toast.success(`Approved slice binding for ${workflowId}`);
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: workflowSliceBindingsKey(account, workflowId, "", true)
        }),
        queryClient.invalidateQueries({ queryKey: workflowDetailKey(account, workflowId) })
      ]);
    }
  });

  const revokeBindingMutation = useMutation({
    mutationFn: (targetSlice: string) =>
      api.revokeSliceBinding({ account, workflowId, targetSlice }),
    onSuccess: async (resp) => {
      const revoked = resp.revokedGrants ?? 0;
      const canceled = resp.canceledRuns ?? 0;
      toast.info(
        canceled > 0
          ? `Revoked ${revoked} grant${revoked === 1 ? "" : "s"} and canceled ${canceled} active run${canceled === 1 ? "" : "s"}`
          : `Revoked ${revoked} slice binding grant${revoked === 1 ? "" : "s"}`
      );
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: workflowSliceBindingsKey(account, workflowId, "", true)
        }),
        queryClient.invalidateQueries({ queryKey: workflowDetailKey(account, workflowId) }),
        queryClient.invalidateQueries({ queryKey: workflowRunsFeedKeyPrefix })
      ]);
    }
  });

  const allRuns: WorkflowRun[] = useMemo(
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

  const isLoading = !isLoaded || (!definition && detailQuery.isPending);
  const resolvedCommit = definition?.definitionCommit || "";
  const configLink = configFileSliceLink(account, definition?.configFile, resolvedCommit);

  const manual = Boolean(definition && isManualWorkflow(definition));
  const triggerAllowedByServer =
    definition?.allowedActions ? Boolean(definition.allowedActions.trigger) : true;
  const blockedReason = !isSignedIn
    ? "Sign in to run"
    : !canWrite
      ? "Requires write access"
      : definition && isWorkflowDisabled(definition)
        ? "Workflow is disabled"
        : !triggerAllowedByServer
          ? "Not permitted to trigger"
          : definition?.manual?.roles?.length &&
              !definition.manual.roles.includes("writer") &&
              !isAccountAdmin
            ? "Requires account admin"
            : undefined;

  const cron = definition?.schedule?.cron ?? "";
  const cronSummary = describeCronExpression(cron);
  const timeoutMs = definition?.timeoutMs ? Number(definition.timeoutMs) : 0;
  const grants = bindingsQuery.data ?? [];
  const activeGrants = grants.filter((g) => !g.revokedAt);
  const revokedGrants = grants.filter((g) => Boolean(g.revokedAt));

  return (
    <section className="mx-auto w-full max-w-5xl space-y-5 pb-12">
      <PageHeader
        breadcrumb={<Breadcrumb items={crumbs} />}
        primaryAction={
          manual ? (
            <Button
              disabled={Boolean(blockedReason) || triggerMutation.isPending}
              onClick={() => {
                triggerMutation.reset();
                setConfirmChallenge(null);
                setModalOpen(true);
              }}
              size="sm"
              title={blockedReason}
              variant="primary"
            >
              {triggerMutation.isPending ? "Starting…" : "Run now"}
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

      {isLoading ? (
        <SliceLoadingBlock />
      ) : !definition ? (
        <SliceNotice
          title={
            detailQuery.isError && !isNotFoundError(detailQuery.error)
              ? "Could not load workflow definition"
              : "Workflow definition not found"
          }
          tone={detailQuery.isError && !isNotFoundError(detailQuery.error) ? "error" : "info"}
        >
          {detailQuery.isError && !isNotFoundError(detailQuery.error)
            ? getErrorMessage(detailQuery.error)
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
            {definition.revisionDigest ? (
              <span
                className="font-mono text-[11px] text-slate-500 dark:text-zinc-400"
                title={`Revision digest ${definition.revisionDigest}`}
              >
                rev {shortHash(definition.revisionDigest, 8)}
              </span>
            ) : null}
            {definition.authorityDigest ? (
              <span
                className="font-mono text-[11px] text-slate-500 dark:text-zinc-400"
                title={`Authority digest ${definition.authorityDigest}`}
              >
                auth {shortHash(definition.authorityDigest, 8)}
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
                  <dd className="break-all font-mono">
                    {formatDepotPath(definition.folder ?? definingFolder)}
                  </dd>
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
                  {definition.executionTarget ? (
                    <dd className="rounded border border-slate-200 bg-slate-50 px-1.5 py-px font-mono text-[11px] dark:border-zinc-700 dark:bg-zinc-800">
                      {definition.executionTarget}
                    </dd>
                  ) : null}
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
                    {(definition.checks ?? []).map((chk) => {
                      const label = chk.checkKey || chk.name || "";
                      return (
                        <dd
                          className="rounded bg-slate-100 px-1.5 py-px font-mono text-[11px] dark:bg-zinc-800"
                          key={label}
                          title={
                            [
                              chk.producerMode,
                              chk.required ? "required" : "optional",
                              chk.localCi ? `local_ci: ${chk.localCi}` : ""
                            ]
                              .filter(Boolean)
                              .join(" · ")
                          }
                        >
                          {label}
                        </dd>
                      );
                    })}
                  </div>
                ) : null}
                {definition.concurrencyMode || definition.concurrencyGroup ? (
                  <div className="flex flex-wrap gap-1">
                    <dt className="text-slate-500 dark:text-zinc-400">Concurrency:</dt>
                    <dd className="font-mono">
                      {[definition.concurrencyMode, definition.concurrencyGroup]
                        .filter(Boolean)
                        .join(" · ")}
                    </dd>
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

      {/* Slice Binding Grants UI */}
      {definition && showBindingsSection ? (
        <section
          aria-label="Slice binding grants"
          className="space-y-3 rounded-lg border border-slate-200 bg-white p-4 shadow-xs dark:border-zinc-800 dark:bg-zinc-900"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                Slice binding grants
              </h2>
              <p className="mt-0.5 text-xs text-slate-600 dark:text-zinc-400">
                Cross-folder slice bindings pin checkout scope and workflow authority digest. Revoking
                a grant immediately cancels active runs bound to it.
              </p>
            </div>
            {canManageGrants && definition.targetSlice ? (
              <Button
                disabled={approveBindingMutation.isPending}
                onClick={() => approveBindingMutation.mutate(definition.targetSlice!)}
                size="xs"
                variant="primary"
              >
                {approveBindingMutation.isPending ? "Approving…" : "Approve slice binding"}
              </Button>
            ) : null}
          </div>

          {approveBindingMutation.error || revokeBindingMutation.error ? (
            <Alert tone="error">
              {getErrorMessage(approveBindingMutation.error ?? revokeBindingMutation.error)}
            </Alert>
          ) : null}

          {!isSignedIn ? (
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              Sign in to inspect slice binding grants.
            </p>
          ) : bindingsQuery.isPending ? (
            <p className="text-xs text-slate-500 dark:text-zinc-400">Loading slice grants…</p>
          ) : bindingsQuery.isError ? (
            <Alert tone="error">{getErrorMessage(bindingsQuery.error)}</Alert>
          ) : grants.length === 0 ? (
            <p className="rounded-md border border-dashed border-slate-200 px-3 py-2 text-xs text-slate-500 dark:border-zinc-800 dark:text-zinc-400">
              No slice binding grants recorded for <code className="font-mono">{definition.targetSlice}</code> yet.
            </p>
          ) : (
            <div className="space-y-2">
              {activeGrants.length > 0 ? (
                <ul className="divide-y divide-slate-100 rounded-md border border-slate-200 dark:divide-zinc-800 dark:border-zinc-800">
                  {activeGrants.map((grant) => (
                    <li
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs"
                      key={`${grant.targetSliceHandle}:${grant.targetSliceVersion}:${grant.authorityDigest}`}
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-semibold text-zinc-950 dark:text-zinc-50">
                            {grant.targetSliceHandle}
                          </span>
                          <span className="rounded border border-emerald-200 bg-emerald-50 px-1.5 py-px text-[10px] font-semibold uppercase text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
                            Active
                          </span>
                          {grant.targetSliceVersion ? (
                            <span className="font-mono text-[11px] text-slate-500 dark:text-zinc-400">
                              v{grant.targetSliceVersion}
                            </span>
                          ) : null}
                          {grant.authorityDigest ? (
                            <span
                              className="font-mono text-[11px] text-slate-500 dark:text-zinc-400"
                              title={`Authority digest ${grant.authorityDigest}`}
                            >
                              auth {shortHash(grant.authorityDigest, 8)}
                            </span>
                          ) : null}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500 dark:text-zinc-400">
                          {grant.approvedBy ? <span>Approved by {grant.approvedBy}</span> : null}
                          {grant.approvedAt ? <Timestamp relative value={grant.approvedAt} /> : null}
                          {(grant.checkoutPrefixes ?? []).length > 0 ? (
                            <span className="font-mono">
                              prefixes: {(grant.checkoutPrefixes ?? []).join(", ")}
                            </span>
                          ) : null}
                        </div>
                      </div>
                      {canManageGrants && grant.targetSliceHandle ? (
                        <Button
                          disabled={revokeBindingMutation.isPending}
                          onClick={() => revokeBindingMutation.mutate(grant.targetSliceHandle!)}
                          size="xs"
                          variant="danger"
                        >
                          {revokeBindingMutation.isPending ? "Revoking…" : "Revoke grant"}
                        </Button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : null}

              {revokedGrants.length > 0 ? (
                <details className="rounded-md border border-slate-200 bg-slate-50/50 text-xs dark:border-zinc-800 dark:bg-zinc-950/40">
                  <summary className="cursor-pointer px-3 py-2 font-medium text-slate-600 dark:text-zinc-400">
                    Revoked grants ({revokedGrants.length})
                  </summary>
                  <ul className="divide-y divide-slate-100 border-t border-slate-200 dark:divide-zinc-800 dark:border-zinc-800">
                    {revokedGrants.map((grant) => (
                      <li
                        className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[11px] text-slate-500 dark:text-zinc-400"
                        key={`revoked:${grant.targetSliceHandle}:${grant.targetSliceVersion}:${grant.revokedAt}`}
                      >
                        <span className="font-mono">
                          {grant.targetSliceHandle}
                          {grant.targetSliceVersion ? ` v${grant.targetSliceVersion}` : ""}
                        </span>
                        <span>
                          Revoked {grant.revokedAt ? <Timestamp relative value={grant.revokedAt} /> : ""}
                        </span>
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </div>
          )}
        </section>
      ) : null}

      {/* Template Inspector UI */}
      {definition && templateRefs.length > 0 ? (
        <section
          aria-label="Template inspector"
          className="space-y-3 rounded-lg border border-slate-200 bg-white p-4 shadow-xs dark:border-zinc-800 dark:bg-zinc-900"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                Template inspector
              </h2>
              <p className="mt-0.5 text-xs text-slate-600 dark:text-zinc-400">
                Inspect resolved commit pins, transitive templates, inputs, and security ceilings.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {templateRefs.length > 1 ? (
                <Select
                  aria-label="Select template reference"
                  onChange={(e) => setSelectedTemplateRef(e.target.value)}
                  size="sm"
                  value={activeTemplateRef}
                >
                  {templateRefs.map((ref) => (
                    <option key={ref} value={ref}>
                      {ref}
                    </option>
                  ))}
                </Select>
              ) : (
                <code className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100">
                  {activeTemplateRef}
                </code>
              )}
              <Button
                aria-expanded={inspectOpen}
                onClick={() => setInspectOpen((prev) => !prev)}
                size="xs"
                variant="secondary"
              >
                {inspectOpen ? "Hide template details" : "Inspect template"}
              </Button>
            </div>
          </div>

          {inspectOpen ? (
            inspectQuery.isPending ? (
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                Resolving template metadata…
              </p>
            ) : inspectQuery.isError ? (
              <Alert tone="error">{getErrorMessage(inspectQuery.error)}</Alert>
            ) : inspectQuery.data ? (
              <div
                className="space-y-3 rounded-md border border-slate-200 bg-slate-50/70 p-3 text-xs dark:border-zinc-800 dark:bg-zinc-950/60"
                data-testid="template-inspector-details"
              >
                <dl className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-zinc-400">
                      Resolved ref
                    </dt>
                    <dd className="mt-0.5 break-all font-mono text-zinc-900 dark:text-zinc-100">
                      {inspectQuery.data.resolvedRef || activeTemplateRef}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-zinc-400">
                      Commit
                    </dt>
                    <dd className="mt-0.5 font-mono text-zinc-900 dark:text-zinc-100">
                      {inspectQuery.data.commitId ? shortHash(inspectQuery.data.commitId, 10) : "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-zinc-400">
                      Revision digest
                    </dt>
                    <dd className="mt-0.5 font-mono text-zinc-900 dark:text-zinc-100">
                      {inspectQuery.data.revisionDigest
                        ? shortHash(inspectQuery.data.revisionDigest, 10)
                        : "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-zinc-400">
                      Authority digest
                    </dt>
                    <dd className="mt-0.5 font-mono text-zinc-900 dark:text-zinc-100">
                      {inspectQuery.data.authorityDigest
                        ? shortHash(inspectQuery.data.authorityDigest, 10)
                        : "—"}
                    </dd>
                  </div>
                </dl>

                {inspectQuery.data.template ? (
                  <div className="flex flex-wrap gap-3 border-t border-slate-200/80 pt-2 text-slate-600 dark:border-zinc-800 dark:text-zinc-300">
                    {inspectQuery.data.template.action ? (
                      <span>
                        Action:{" "}
                        <code className="font-mono">{inspectQuery.data.template.action}</code>
                      </span>
                    ) : null}
                    {inspectQuery.data.template.egress ? (
                      <span>
                        Egress:{" "}
                        <code className="font-mono">{inspectQuery.data.template.egress}</code>
                      </span>
                    ) : null}
                    {(inspectQuery.data.template.secrets ?? []).length > 0 ? (
                      <span>
                        Secrets:{" "}
                        <code className="font-mono">
                          {(inspectQuery.data.template.secrets ?? []).join(", ")}
                        </code>
                      </span>
                    ) : null}
                    {(inspectQuery.data.template.network ?? []).length > 0 ? (
                      <span>
                        Network:{" "}
                        <code className="font-mono">
                          {(inspectQuery.data.template.network ?? []).join(", ")}
                        </code>
                      </span>
                    ) : null}
                  </div>
                ) : null}

                {(inspectQuery.data.availableTags ?? []).length > 0 ? (
                  <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-200/80 pt-2 dark:border-zinc-800">
                    <span className="font-semibold text-slate-500 dark:text-zinc-400">
                      Available tags:
                    </span>
                    {(inspectQuery.data.availableTags ?? []).map((tag) => (
                      <span
                        className="rounded border border-slate-200 bg-white px-1.5 py-px font-mono text-[11px] dark:border-zinc-700 dark:bg-zinc-900"
                        key={tag}
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                ) : null}

                {(inspectQuery.data.transitivePins ?? []).length > 0 ? (
                  <div className="space-y-1 border-t border-slate-200/80 pt-2 dark:border-zinc-800">
                    <p className="font-semibold text-slate-600 dark:text-zinc-300">
                      Transitive template pins ({inspectQuery.data.transitivePins!.length})
                    </p>
                    <ul className="space-y-1 font-mono text-[11px]">
                      {(inspectQuery.data.transitivePins ?? []).map((pin) => (
                        <li
                          className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-200 bg-white px-2 py-1 dark:border-zinc-800 dark:bg-zinc-900"
                          key={`${pin.depth}:${pin.ref}:${pin.resolvedCommitId}`}
                        >
                          <span className="text-zinc-900 dark:text-zinc-100">
                            {pin.depth ? `d${pin.depth} · ` : ""}
                            {pin.ref}
                          </span>
                          <span className="text-slate-500 dark:text-zinc-400">
                            {pin.resolvedCommitId ? shortHash(pin.resolvedCommitId, 8) : ""}
                            {pin.revisionDigest ? ` · rev ${shortHash(pin.revisionDigest, 8)}` : ""}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            ) : null
          ) : null}
        </section>
      ) : null}

      {/* Paginated Run History */}
      <section aria-label="Run history" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">Run history</h2>
          {isSignedIn ? (
            <div className="flex flex-wrap items-center gap-2">
              <Select
                aria-label="Filter run history by phase"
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
                aria-label="Filter run history by conclusion"
                onChange={(e) => setRunsConclusion(e.target.value)}
                size="sm"
                value={runsConclusion}
              >
                <option value="">All conclusions</option>
                {WORKFLOW_RUN_CONCLUSION_OPTIONS.map((conclusion) => (
                  <option key={conclusion} value={conclusion}>
                    {conclusion.replace("_", " ")}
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
            {runsPhase || runsConclusion || runsEventKind
              ? "No runs match the current filters."
              : "Runs for this workflow will appear here once triggered."}
          </SliceNotice>
        ) : (
          <>
            <ul className="divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200 bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900">
              {allRuns.map((run) => {
                const runId = run.id ?? "";
                const csHandle = shortChangesetId(run.changesetId ?? "");
                const active = isWorkflowRunActive(run);
                return (
                  <li
                    className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs"
                    key={runId}
                  >
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <StatusBadge run={run} />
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
        <RunWorkflowModal
          busy={triggerMutation.isPending}
          commitId={resolvedCommit}
          confirmChallenge={confirmChallenge}
          error={triggerMutation.error ? getErrorMessage(triggerMutation.error) : undefined}
          onClose={() => {
            setModalOpen(false);
            setConfirmChallenge(null);
          }}
          onSubmit={(inputs, confirmToken) => triggerMutation.mutate({ inputs, confirmToken })}
          open={modalOpen}
          workflow={definition}
        />
      ) : null}
    </section>
  );
}
