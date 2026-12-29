import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";

import { isUnauthenticatedError } from "../../api/rpcError";
import type {
  CheckVerdict,
  PatchsetCIApprovalStatus,
  WorkflowRun
} from "../../api/types";
import { useApi } from "../../api/useApi";
import {
  LIVE_EVENTS_FALLBACK_POLL_MS,
  useLiveEventsStatus,
  useWatchScope
} from "../../components/LiveEventsProvider";
import { Timestamp } from "../../components/Timestamp";
import { Alert } from "../../components/ui/Alert";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
import { toast } from "../../components/ui/toast";
import { RunLogViewer } from "../../components/workflows/RunLogViewer";
import { PatchsetStatsPills, RunStatsBadges } from "../../components/workflows/RunStatsBadges";
import {
  EvidenceKindBadge,
  LiveElapsedDuration,
  StatusBadge
} from "../../components/workflows/StatusBadge";
import {
  deriveWorkflowRunStatus,
  formatRunReason,
  isUserAttestationEvidence,
  isWorkflowRunActive,
  safeDetailsUrl,
  shouldShowExitCode
} from "../../lib/checkStatus";
import { cn } from "../../lib/cn";
import { getRunTimingStats, summarizePatchsetStats } from "../../lib/runStats";
import { changesetKey, changesetKeyPrefix } from "../../queries/changesets";
import {
  changesetRunsKey,
  changesetRunsKeyPrefix,
  checksKey,
  checksKeyPrefix,
  usePatchsetChecksAndRuns
} from "../../queries/checks";
import { notificationsKeyPrefix } from "../../queries/notifications";
import { workflowRunQuery } from "../../queries/workflows";
import { errorMessage } from "./status";

export interface ChangesetChecksPanelProps {
  canApproveCI?: boolean;
  changesetId: string;
  ciApprovalStatus?: PatchsetCIApprovalStatus;
  embedded?: boolean;
  isAccountAdmin?: boolean;
  patchsetId: string;
  signedOut?: boolean;
  terminal?: boolean;
}

type PendingRunConfirm =
  | { kind: "cancel"; runId: string; token: string; message: string }
  | { kind: "rerun"; runId: string; token: string; message: string };

function SignInNotice({ embedded = false }: { embedded?: boolean }) {
  if (embedded) {
    return (
      <div className="flex items-center justify-between gap-3 px-3 py-2.5 text-xs text-slate-500 dark:text-zinc-400 md:px-5">
        <span className="font-semibold uppercase tracking-normal">Checks &amp; Workflows</span>
        <span>Sign in to see checks</span>
      </div>
    );
  }
  return (
    <section className="mt-3 rounded-lg border border-dashed border-slate-200 bg-white px-3 py-3 dark:border-zinc-800 dark:bg-zinc-900 md:px-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xs font-semibold uppercase tracking-normal text-slate-500 dark:text-zinc-400">
          Checks &amp; Workflows
        </h2>
        <span className="text-xs text-slate-500 dark:text-zinc-400">Sign in to see checks</span>
      </div>
    </section>
  );
}

function VerdictRunLogPanel({
  matchedRun,
  runId
}: {
  matchedRun?: WorkflowRun;
  runId: string;
}) {
  const api = useApi();
  const fetchedQuery = useQuery({
    ...workflowRunQuery(api, runId),
    enabled: Boolean(runId && !matchedRun && typeof api.getRun === "function")
  });
  const run = matchedRun ?? fetchedQuery.data;
  if (!run) {
    return (
      <div className="border-t border-slate-100 bg-slate-950 px-4 py-3 font-mono text-xs text-slate-400 dark:border-zinc-800">
        {fetchedQuery.isError
          ? errorMessage(fetchedQuery.error)
          : "Loading run logs…"}
      </div>
    );
  }
  return <RunLogViewer run={run} />;
}

export function ChangesetChecksPanel({
  canApproveCI = false,
  changesetId,
  ciApprovalStatus,
  embedded = false,
  isAccountAdmin = false,
  patchsetId,
  signedOut = false,
  terminal = false
}: ChangesetChecksPanelProps) {
  const api = useApi();
  const queryClient = useQueryClient();
  const { connected: liveConnected } = useLiveEventsStatus();

  const [openVerdictKey, setOpenVerdictKey] = useState("");
  const [openRunId, setOpenRunId] = useState("");
  const [overrideTargetKey, setOverrideTargetKey] = useState("");
  const [overrideReason, setOverrideReason] = useState("");
  const [showNotApplicable, setShowNotApplicable] = useState(false);
  const [showSuperseded, setShowSuperseded] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<PendingRunConfirm | null>(null);

  useWatchScope({
    changesetIds: changesetId ? [changesetId] : [],
    enabled: Boolean(changesetId) && !signedOut
  });

  const {
    checksQuery,
    runsQuery,
    checksResponse,
    verdicts,
    runs,
    hasPending
  } = usePatchsetChecksAndRuns({
    api,
    changesetId,
    patchsetId,
    enabled: Boolean(changesetId && patchsetId) && !signedOut,
    fallbackPollMs: liveConnected ? false : LIVE_EVENTS_FALLBACK_POLL_MS
  });

  const refreshAll = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: checksKey(changesetId, patchsetId) }),
      queryClient.invalidateQueries({ queryKey: checksKeyPrefix(changesetId) }),
      queryClient.invalidateQueries({ queryKey: changesetRunsKey(changesetId, patchsetId) }),
      queryClient.invalidateQueries({ queryKey: changesetRunsKeyPrefix(changesetId) }),
      queryClient.invalidateQueries({ queryKey: changesetKey(changesetId) }),
      queryClient.invalidateQueries({ queryKey: changesetKeyPrefix }),
      queryClient.invalidateQueries({ queryKey: notificationsKeyPrefix })
    ]);

  const approveCIMutation = useMutation({
    mutationFn: () => api.approvePatchsetCI({ changesetId, patchsetId }),
    onSuccess: async () => {
      toast.success("CI approved — running secretless checks");
      await refreshAll();
    }
  });

  const allowSecretsMutation = useMutation({
    mutationFn: () => api.allowPatchsetSecrets({ changesetId, patchsetId }),
    onSuccess: async () => {
      toast.success("Secrets allowed for this patchset — rerunning CI");
      await refreshAll();
    }
  });

  const approveAttestationMutation = useMutation({
    mutationFn: ({ checkKey, evidenceId }: { checkKey: string; evidenceId?: string }) =>
      api.approveLocalAttestation({
        changesetId,
        patchsetId,
        checkKey,
        ...(evidenceId ? { evidenceId } : {})
      }),
    onSuccess: async (_resp, vars) => {
      toast.success(`Approved local CI attestation for ${vars.checkKey}`);
      await refreshAll();
    }
  });

  const overrideCheckMutation = useMutation({
    mutationFn: ({ checkKey, reason }: { checkKey: string; reason: string }) =>
      api.reportCheck({
        changesetId,
        patchsetId,
        checkKey,
        status: "passed",
        adminOverride: true,
        overrideReason: reason.trim()
      }),
    onSuccess: async (_resp, vars) => {
      toast.info(`Overrode check ${vars.checkKey}`);
      setOverrideTargetKey("");
      setOverrideReason("");
      await refreshAll();
    }
  });

  const rerunMutation = useMutation({
    mutationFn: ({ runId, confirmToken }: { runId: string; confirmToken?: string }) =>
      api.rerunRun({ runId, ...(confirmToken ? { confirmToken } : {}) }),
    onSuccess: async (resp, vars) => {
      if (resp.confirmationRequired && resp.confirmToken) {
        setPendingConfirm({
          kind: "rerun",
          runId: vars.runId,
          token: resp.confirmToken,
          message: resp.confirmMessage || "Confirm rerunning this workflow."
        });
        return;
      }
      setPendingConfirm(null);
      toast.success("Rerun queued");
      await refreshAll();
    }
  });

  const cancelMutation = useMutation({
    mutationFn: ({ runId, confirmToken }: { runId: string; confirmToken?: string }) =>
      api.cancelRun({ runId, ...(confirmToken ? { confirmToken } : {}) }),
    onSuccess: async (resp, vars) => {
      if (resp.confirmationRequired && resp.confirmToken) {
        setPendingConfirm({
          kind: "cancel",
          runId: vars.runId,
          token: resp.confirmToken,
          message: resp.confirmMessage || "Confirm canceling this workflow run."
        });
        return;
      }
      setPendingConfirm(null);
      toast.info("Run canceled");
      await refreshAll();
    }
  });

  const { reset: resetApproveCI } = approveCIMutation;
  const { reset: resetAllowSecrets } = allowSecretsMutation;
  const { reset: resetApproveAttestation } = approveAttestationMutation;
  const { reset: resetOverrideCheck } = overrideCheckMutation;
  const { reset: resetRerun } = rerunMutation;
  const { reset: resetCancel } = cancelMutation;

  useEffect(() => {
    setOpenVerdictKey("");
    setOpenRunId("");
    setOverrideTargetKey("");
    setOverrideReason("");
    setShowNotApplicable(false);
    setShowSuperseded(false);
    setPendingConfirm(null);
    resetApproveCI();
    resetAllowSecrets();
    resetApproveAttestation();
    resetOverrideCheck();
    resetRerun();
    resetCancel();
  }, [
    changesetId,
    patchsetId,
    resetApproveCI,
    resetAllowSecrets,
    resetApproveAttestation,
    resetOverrideCheck,
    resetRerun,
    resetCancel
  ]);

  const runsById = useMemo(() => {
    const map = new Map<string, WorkflowRun>();
    for (const run of runs) {
      if (run.id) {
        map.set(run.id, run);
      }
    }
    return map;
  }, [runs]);

  const applicableVerdicts = useMemo(
    () =>
      verdicts.filter(
        (v) => v.status !== "not_applicable" && v.applicability !== "not_applicable"
      ),
    [verdicts]
  );

  const notApplicableVerdicts = useMemo(
    () =>
      verdicts.filter(
        (v) => v.status === "not_applicable" || v.applicability === "not_applicable"
      ),
    [verdicts]
  );

  const verdictLinkedRunIds = useMemo(() => {
    const set = new Set<string>();
    for (const verdict of verdicts) {
      const rid = (verdict.activeEvidence?.runId ?? "").trim();
      if (rid) {
        set.add(rid);
      }
    }
    return set;
  }, [verdicts]);

  const rootRuns = useMemo(() => runs.filter((r) => !r.parentRunId), [runs]);
  const extraActiveRuns = useMemo(
    () =>
      rootRuns.filter(
        (r) => Boolean(r.id) && !verdictLinkedRunIds.has(r.id!) && !r.supersededByRunId
      ),
    [rootRuns, verdictLinkedRunIds]
  );
  const supersededRuns = useMemo(
    () =>
      rootRuns.filter(
        (r) => Boolean(r.id) && !verdictLinkedRunIds.has(r.id!) && Boolean(r.supersededByRunId)
      ),
    [rootRuns, verdictLinkedRunIds]
  );

  const userAttestationVerdicts = useMemo(
    () =>
      applicableVerdicts.filter((v) => isUserAttestationEvidence(v.activeEvidence)),
    [applicableVerdicts]
  );

  if (!changesetId || !patchsetId) {
    return null;
  }

  if (signedOut) {
    return <SignInNotice embedded={embedded} />;
  }

  if (checksQuery.isError && isUnauthenticatedError(checksQuery.error)) {
    return <SignInNotice embedded={embedded} />;
  }

  const patchsetMatchesStatus = Boolean(
    !ciApprovalStatus?.patchsetId || ciApprovalStatus.patchsetId === patchsetId
  );
  const ciApprovalApplies = Boolean(ciApprovalStatus?.required && patchsetMatchesStatus);
  const ciApprovalPending = Boolean(!terminal && ciApprovalApplies && !ciApprovalStatus?.approved);
  const ciApprovalGranted = Boolean(ciApprovalApplies && ciApprovalStatus?.approved);
  const secretsApprovalApplies = Boolean(
    ciApprovalStatus?.secretsApprovalRequired && patchsetMatchesStatus
  );
  const secretsApprovalPending = Boolean(
    !terminal && !ciApprovalPending && secretsApprovalApplies && !ciApprovalStatus?.secretsApproved
  );
  const secretsApprovalGranted = Boolean(
    secretsApprovalApplies && ciApprovalStatus?.secretsApproved
  );
  const anyGateApplies = ciApprovalApplies || secretsApprovalApplies;
  const configError =
    checksResponse?.evaluationStatus === "config_error"
      ? checksResponse.errorMessage || "Folder check configuration failed to parse."
      : "";

  const totalVerdicts = applicableVerdicts.length;
  const totalRuns = extraActiveRuns.length + supersededRuns.length;

  if (
    !anyGateApplies &&
    !configError &&
    checksQuery.isPending &&
    (runsQuery.isPending || runsQuery.isError) &&
    totalVerdicts === 0 &&
    notApplicableVerdicts.length === 0 &&
    totalRuns === 0
  ) {
    return null;
  }

  if (checksQuery.isError && totalRuns === 0 && !anyGateApplies) {
    if (embedded) {
      return (
        <div className="bg-rose-50/70 px-3 py-2.5 text-xs text-rose-900 dark:bg-rose-950/25 dark:text-rose-200 md:px-5">
          {errorMessage(checksQuery.error)}
        </div>
      );
    }
    return (
      <section className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-3 text-sm text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200 md:px-5">
        <h2 className="font-semibold">Checks</h2>
        <p className="mt-1">{errorMessage(checksQuery.error)}</p>
      </section>
    );
  }

  if (
    totalVerdicts === 0 &&
    notApplicableVerdicts.length === 0 &&
    totalRuns === 0 &&
    !anyGateApplies &&
    !configError
  ) {
    if (embedded) {
      return null;
    }
    return (
      <section className="mt-3 rounded-lg border border-dashed border-slate-200 bg-white px-3 py-3 dark:border-zinc-800 dark:bg-zinc-900 md:px-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-xs font-semibold uppercase tracking-normal text-slate-500 dark:text-zinc-400">
            Checks
          </h2>
          <span className="text-xs text-slate-500 dark:text-zinc-400">No checks</span>
        </div>
      </section>
    );
  }

  const effectiveCanApproveCI = Boolean(canApproveCI || checksResponse?.canApproveCi);
  const canTriggerSecretAllowance = Boolean(
    checksResponse?.canAllowSecrets ||
      (ciApprovalStatus?.secretsRequireAccountAdmin ? isAccountAdmin : canApproveCI)
  );

  const patchsetStats = summarizePatchsetStats(rootRuns.filter((r) => !r.supersededByRunId));
  const hasEmbeddedStats = Boolean(
    patchsetStats.wallLabel ||
      (patchsetStats.cacheRatePct !== null && patchsetStats.cacheTotal > 0) ||
      patchsetStats.imageCachedCount > 0
  );

  const summaryParts: string[] = [];
  if (totalVerdicts > 0) {
    summaryParts.push(`${totalVerdicts} check${totalVerdicts === 1 ? "" : "s"}`);
  }
  if (extraActiveRuns.length > 0) {
    summaryParts.push(
      `${extraActiveRuns.length} workflow run${extraActiveRuns.length === 1 ? "" : "s"}`
    );
  }

  const actionError =
    approveCIMutation.error ??
    allowSecretsMutation.error ??
    approveAttestationMutation.error ??
    overrideCheckMutation.error ??
    rerunMutation.error ??
    cancelMutation.error;

  const ciApprovalBanner = ciApprovalPending ? (
    <div
      className="flex flex-wrap items-start justify-between gap-3 border-b border-amber-200/80 bg-amber-50/80 px-3 py-3 text-xs text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-100 md:px-5"
      data-testid="ci-approval-banner"
    >
      <div className="min-w-0 space-y-1">
        <p className="font-semibold">
          External contribution — CI checks are paused until a maintainer approves this patchset.
        </p>
        <p className="text-amber-900/85 dark:text-amber-200/85">
          Approving runs workflows, checks, and draft Git mirroring without repository secrets for
          this patchset only.
        </p>
        {ciApprovalStatus?.touchesSensitiveConfig ? (
          <p className="font-medium text-rose-800 dark:text-rose-200">
            Sensitive CI/build configuration changed
            {ciApprovalStatus.sensitivePath ? (
              <>
                {" "}
                (<code className="font-mono text-[11px]">{ciApprovalStatus.sensitivePath}</code>)
              </>
            ) : null}{" "}
            — requires an account admin to approve CI.
          </p>
        ) : null}
      </div>
      {effectiveCanApproveCI ? (
        <Button
          className="shrink-0"
          disabled={approveCIMutation.isPending}
          onClick={() => approveCIMutation.mutate()}
          variant="primary"
        >
          {approveCIMutation.isPending ? "Approving CI..." : "Run CI without secrets"}
        </Button>
      ) : null}
    </div>
  ) : secretsApprovalPending ? (
    <div
      className="flex flex-wrap items-start justify-between gap-3 border-b border-amber-200/80 bg-amber-50/80 px-3 py-3 text-xs text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-100 md:px-5"
      data-testid="secret-approval-banner"
    >
      <div className="min-w-0 space-y-1">
        <p className="font-semibold">CI ran without folder secrets for this revision.</p>
        <p className="text-amber-900/85 dark:text-amber-200/85">
          Allowing secrets authorizes eligible folder credentials and reruns CI checks for this
          revision only. Code review approval does not unlock secrets.
        </p>
        {ciApprovalStatus?.secretsRequireAccountAdmin ? (
          <p className="font-medium text-rose-800 dark:text-rose-200">
            Modifies{" "}
            <code className="font-mono text-[11px]">
              {ciApprovalStatus.secretsSensitivePath || ".gitslice/"}
            </code>{" "}
            — requires an account administrator to allow secrets.
          </p>
        ) : null}
      </div>
      {canTriggerSecretAllowance ? (
        <Button
          className="shrink-0"
          disabled={allowSecretsMutation.isPending}
          onClick={() => allowSecretsMutation.mutate()}
          variant="primary"
        >
          {allowSecretsMutation.isPending ? "Allowing secrets..." : "Allow secrets & rerun CI"}
        </Button>
      ) : null}
    </div>
  ) : secretsApprovalGranted ? (
    <div
      className="border-b border-slate-100 bg-emerald-50/50 px-3 py-2 text-xs text-emerald-900 dark:border-zinc-800 dark:bg-emerald-950/20 dark:text-emerald-200 md:px-5"
      data-testid="secret-approval-approved-note"
    >
      Folder secrets allowed for this revision
      {ciApprovalStatus?.secretsApprovedBy ? (
        <>
          {" "}
          by <span className="font-medium">{ciApprovalStatus.secretsApprovedBy}</span>
        </>
      ) : null}
      .
    </div>
  ) : ciApprovalGranted ? (
    <div
      className="border-b border-slate-100 bg-emerald-50/50 px-3 py-2 text-xs text-emerald-900 dark:border-zinc-800 dark:bg-emerald-950/20 dark:text-emerald-200 md:px-5"
      data-testid="ci-approval-approved-note"
    >
      Secretless CI approved for this patchset
      {ciApprovalStatus?.approvedBy ? (
        <>
          {" "}
          by <span className="font-medium">{ciApprovalStatus.approvedBy}</span>
        </>
      ) : null}
      .
    </div>
  ) : null;

  const userAttestationBanner =
    userAttestationVerdicts.length > 0 && !terminal ? (
      <div
        className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-200/70 bg-amber-50/70 px-3 py-2.5 text-xs text-amber-950 dark:border-amber-900/50 dark:bg-amber-950/25 dark:text-amber-100 md:px-5"
        data-testid="user-attestation-banner"
      >
        <div className="min-w-0 space-y-0.5">
          <p className="font-semibold">
            {userAttestationVerdicts.length === 1
              ? "1 check has a local container attestation uploaded via gs ci."
              : `${userAttestationVerdicts.length} checks have local container attestations uploaded via gs ci.`}
          </p>
          <p className="text-amber-900/85 dark:text-amber-200/85">
            Inspect the attestation log and approve local CI, or rerun on hosted/pool CI.
          </p>
        </div>
      </div>
    ) : null;

  const panelBody = (
    <>
      {!embedded ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-3 py-2.5 dark:border-zinc-800 md:px-5">
          <div className="min-w-0">
            <h2 className="text-xs font-semibold uppercase tracking-normal text-slate-500 dark:text-zinc-400">
              {totalVerdicts > 0 ? "Checks" : "Workflows"}
            </h2>
            <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-zinc-400">
              Patchset {patchsetId}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {summaryParts.length > 0 ? (
              <span className="text-xs text-slate-500 dark:text-zinc-400">
                {summaryParts.join(" · ")}
              </span>
            ) : null}
            <PatchsetStatsPills stats={patchsetStats} />
            {hasPending ? (
              <span className="inline-flex items-center gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-500" />
                Live
              </span>
            ) : null}
          </div>
        </div>
      ) : hasEmbeddedStats ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/50 px-3 py-1.5 text-xs dark:border-zinc-800 dark:bg-zinc-950/40 md:px-5">
          <span className="text-slate-500 dark:text-zinc-400">
            {summaryParts.length > 0 ? summaryParts.join(" · ") : "Run stats"}
          </span>
          <PatchsetStatsPills stats={patchsetStats} />
        </div>
      ) : null}

      {configError ? (
        <div className="border-b border-rose-200 px-3 py-3 dark:border-rose-900/60 md:px-5">
          <Alert title="Check policy configuration error" tone="error">
            <span className="font-mono text-xs">{configError}</span>
          </Alert>
        </div>
      ) : null}

      {ciApprovalBanner}
      {userAttestationBanner}

      {pendingConfirm ? (
        <div className="border-b border-amber-200 px-3 py-2.5 dark:border-amber-900/60 md:px-5">
          <Alert title="Confirmation required" tone="warning">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>{pendingConfirm.message}</span>
              <div className="flex items-center gap-2">
                <Button onClick={() => setPendingConfirm(null)} size="xs" variant="ghost">
                  Dismiss
                </Button>
                <Button
                  disabled={rerunMutation.isPending || cancelMutation.isPending}
                  onClick={() => {
                    if (pendingConfirm.kind === "cancel") {
                      cancelMutation.mutate({
                        runId: pendingConfirm.runId,
                        confirmToken: pendingConfirm.token
                      });
                    } else {
                      rerunMutation.mutate({
                        runId: pendingConfirm.runId,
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
        <p
          className="border-b border-slate-100 px-3 py-2 text-sm text-rose-700 dark:border-zinc-800 dark:text-rose-300 md:px-5"
          role="alert"
        >
          {errorMessage(actionError)}
        </p>
      ) : null}

      {/* Check Verdicts */}
      {applicableVerdicts.length > 0 ? (
        <ul className="divide-y divide-slate-100 dark:divide-zinc-800">
          {applicableVerdicts.map((verdict) => {
            const key = verdict.checkKey || "";
            const evidence = verdict.activeEvidence;
            const override = verdict.overrideEvidence;
            const runId = (evidence?.runId ?? "").trim();
            const matchedRun = runId ? runsById.get(runId) : undefined;
            const canViewLog = Boolean(runId || (evidence?.hasLog && evidence.id));
            const expanded = Boolean(key && openVerdictKey === key);
            const detailsHref = safeDetailsUrl(evidence?.detailsUrl || matchedRun?.detailsUrl);
            const isOverridden = (verdict.status ?? "").toLowerCase() === "overridden";
            const runActive = matchedRun ? isWorkflowRunActive(matchedRun) : false;
            const canCancelRun = Boolean(
              runId &&
                runActive &&
                (matchedRun?.allowedActions ? matchedRun.allowedActions.cancel : true)
            );
            const canRerunRun = Boolean(
              runId &&
                !runActive &&
                (matchedRun?.allowedActions ? matchedRun.allowedActions.rerun : true)
            );
            const canApproveLocal = Boolean(
              !terminal &&
                verdict.canApproveAttestation &&
                isUserAttestationEvidence(evidence)
            );
            const canOverride = Boolean(
              !terminal &&
                (verdict.canOverride || checksResponse?.canOverride) &&
                verdict.status !== "passed" &&
                verdict.status !== "overridden" &&
                verdict.status !== "not_applicable"
            );
            const stats = matchedRun ? getRunTimingStats(matchedRun, null) : null;
            const showExit = matchedRun ? shouldShowExitCode(matchedRun) : false;
            const queueReason =
              matchedRun && (matchedRun.phase ?? "").toLowerCase() === "queued"
                ? (matchedRun.queueReason ?? "").trim()
                : "";

            return (
              <li data-check-key={key} key={key}>
                <div className="flex flex-col gap-1.5 px-3 py-2.5 text-xs md:px-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className="break-all font-mono text-xs font-semibold text-zinc-950 dark:text-zinc-50">
                        {key}
                      </span>
                      <StatusBadge status={verdict.status} />
                      {verdict.required ? (
                        <span className="rounded border border-amber-300 bg-amber-50 px-1.5 py-px text-[10px] font-semibold uppercase text-amber-900 dark:border-amber-800/80 dark:bg-amber-950/50 dark:text-amber-200">
                          Required
                        </span>
                      ) : (
                        <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-px text-[10px] font-medium uppercase text-slate-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-400">
                          Optional
                        </span>
                      )}
                      <EvidenceKindBadge evidenceKind={evidence?.evidenceKind} />
                      {showExit && matchedRun?.exitCode !== undefined ? (
                        <span className="rounded border border-rose-200 bg-rose-50 px-1.5 py-px font-mono text-[11px] font-medium text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                          exit {matchedRun.exitCode}
                        </span>
                      ) : null}
                      {matchedRun?.assignedRunnerName ? (
                        <span className="font-mono text-[11px] text-slate-500 dark:text-zinc-400">
                          on {matchedRun.assignedRunnerName}
                        </span>
                      ) : null}
                      {stats ? <RunStatsBadges compact stats={stats} /> : null}
                      {matchedRun && runActive ? (
                        <LiveElapsedDuration
                          active
                          className="rounded bg-slate-100 px-1.5 py-px text-[11px] text-slate-600 dark:bg-zinc-800 dark:text-zinc-300"
                          end={matchedRun.finishedAt}
                          start={matchedRun.startedAt || matchedRun.createdAt}
                        />
                      ) : null}
                      {evidence?.reusedFromSubjectId ? (
                        <span
                          className="rounded border border-emerald-200 bg-emerald-50 px-1.5 py-px text-[10px] font-medium text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200"
                          title={`Reused from ${evidence.reusedFromSubjectId}`}
                        >
                          Carried over
                        </span>
                      ) : null}
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      {detailsHref ? (
                        <a
                          className="font-medium text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
                          href={detailsHref}
                          rel="noopener noreferrer"
                          target="_blank"
                        >
                          Details
                        </a>
                      ) : null}
                      {runId ? (
                        <Link
                          className="font-medium text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
                          params={{ runId }}
                          to="/runs/$runId"
                        >
                          Open run ↗
                        </Link>
                      ) : null}
                      {canViewLog ? (
                        <Button
                          aria-expanded={expanded}
                          onClick={() => setOpenVerdictKey(expanded ? "" : key)}
                          size="xs"
                          variant="ghost"
                        >
                          {expanded ? "Hide logs" : "View logs"}
                        </Button>
                      ) : null}
                      {canApproveLocal ? (
                        <Button
                          disabled={
                            approveAttestationMutation.isPending &&
                            approveAttestationMutation.variables?.checkKey === key
                          }
                          onClick={() =>
                            approveAttestationMutation.mutate({
                              checkKey: key,
                              evidenceId: evidence?.id
                            })
                          }
                          size="xs"
                          variant="primary"
                        >
                          {approveAttestationMutation.isPending &&
                          approveAttestationMutation.variables?.checkKey === key
                            ? "Approving…"
                            : "Approve local CI"}
                        </Button>
                      ) : null}
                      {canCancelRun ? (
                        <Button
                          disabled={
                            cancelMutation.isPending && cancelMutation.variables?.runId === runId
                          }
                          onClick={() => cancelMutation.mutate({ runId })}
                          size="xs"
                          variant="danger"
                        >
                          Cancel
                        </Button>
                      ) : canRerunRun ? (
                        <Button
                          disabled={
                            rerunMutation.isPending && rerunMutation.variables?.runId === runId
                          }
                          onClick={() => rerunMutation.mutate({ runId })}
                          size="xs"
                          variant="secondary"
                        >
                          {rerunMutation.isPending && rerunMutation.variables?.runId === runId
                            ? "Rerunning…"
                            : "Rerun"}
                        </Button>
                      ) : null}
                      {canOverride ? (
                        <Button
                          onClick={() => {
                            if (overrideTargetKey === key) {
                              setOverrideTargetKey("");
                              setOverrideReason("");
                            } else {
                              setOverrideTargetKey(key);
                              setOverrideReason("");
                            }
                          }}
                          size="xs"
                          variant="ghost"
                        >
                          Override
                        </Button>
                      ) : null}
                    </div>
                  </div>

                  {/* Overridden notice while preserving underlying activeEvidence */}
                  {isOverridden && override ? (
                    <div
                      className="rounded-md border border-violet-200 bg-violet-50/70 px-2.5 py-1.5 text-xs text-violet-950 dark:border-violet-900/60 dark:bg-violet-950/30 dark:text-violet-100"
                      data-testid={`override-banner-${key}`}
                    >
                      <span className="font-semibold">Admin override</span>
                      {override.actorSubjectId ? (
                        <>
                          {" "}
                          by <span className="font-mono">{override.actorSubjectId}</span>
                        </>
                      ) : null}
                      {override.overrideReason ? `: ${override.overrideReason}` : "."}
                      {evidence?.reportedStatus ? (
                        <span className="ml-1.5 text-violet-800/80 dark:text-violet-200/80">
                          (Underlying result: {evidence.reportedStatus})
                        </span>
                      ) : null}
                    </div>
                  ) : null}

                  {evidence?.summary ? (
                    <p
                      className={cn(
                        "break-words text-xs",
                        verdict.status === "failed" || evidence.reportedStatus === "failed"
                          ? "text-rose-700 dark:text-rose-300"
                          : "text-slate-600 dark:text-zinc-300"
                      )}
                    >
                      {evidence.summary}
                    </p>
                  ) : null}

                  {queueReason ? (
                    <p className="text-xs text-amber-800 dark:text-amber-300">{queueReason}</p>
                  ) : null}

                  {matchedRun?.error && !evidence?.summary ? (
                    <p
                      className={cn(
                        "text-xs",
                        deriveWorkflowRunStatus(matchedRun) === "canceled"
                          ? "text-slate-600 dark:text-zinc-400"
                          : "text-rose-700 dark:text-rose-300"
                      )}
                    >
                      {matchedRun.error}
                    </p>
                  ) : null}

                  {overrideTargetKey === key ? (
                    <form
                      className="mt-1 flex flex-wrap items-center gap-2 rounded-md border border-violet-200 bg-violet-50/50 p-2 dark:border-violet-900/60 dark:bg-violet-950/20"
                      onSubmit={(event) => {
                        event.preventDefault();
                        if (!overrideReason.trim()) return;
                        overrideCheckMutation.mutate({ checkKey: key, reason: overrideReason });
                      }}
                    >
                      <Input
                        aria-label={`Override reason for ${key}`}
                        className="h-7 min-w-[14rem] flex-1 px-2 text-xs"
                        onChange={(e) => setOverrideReason(e.target.value)}
                        placeholder="Justification for admin override (required)"
                        value={overrideReason}
                      />
                      <Button
                        disabled={overrideCheckMutation.isPending || !overrideReason.trim()}
                        size="xs"
                        type="submit"
                        variant="primary"
                      >
                        {overrideCheckMutation.isPending ? "Saving…" : "Confirm override"}
                      </Button>
                      <Button
                        onClick={() => {
                          setOverrideTargetKey("");
                          setOverrideReason("");
                        }}
                        size="xs"
                        type="button"
                        variant="ghost"
                      >
                        Cancel
                      </Button>
                    </form>
                  ) : null}
                </div>

                {expanded ? (
                  runId ? (
                    <VerdictRunLogPanel matchedRun={matchedRun} runId={runId} />
                  ) : evidence?.id ? (
                    <RunLogViewer evidenceId={evidence.id} evidenceLabel={key} />
                  ) : null
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}

      {/* Non-check WorkflowRuns for this patchset */}
      {extraActiveRuns.length > 0 ? (
        <div
          className={cn(
            applicableVerdicts.length > 0 && "border-t border-slate-100 dark:border-zinc-800"
          )}
        >
          {applicableVerdicts.length > 0 ? (
            <div className="border-b border-slate-100 bg-slate-50/60 px-3 py-1.5 dark:border-zinc-800 dark:bg-zinc-950/50 md:px-5">
              <h3 className="text-[11px] font-semibold uppercase tracking-normal text-slate-500 dark:text-zinc-400">
                Workflow runs
              </h3>
            </div>
          ) : null}
          <ul className="divide-y divide-slate-100 dark:divide-zinc-800">
            {extraActiveRuns.map((run) => (
              <PatchsetWorkflowRunRow
                canceling={cancelMutation.isPending && cancelMutation.variables?.runId === run.id}
                key={run.id}
                onCancel={(rid) => cancelMutation.mutate({ runId: rid })}
                onRerun={(rid) => rerunMutation.mutate({ runId: rid })}
                onToggle={(rid) => setOpenRunId((curr) => (curr === rid ? "" : rid))}
                open={openRunId === run.id}
                rerunning={rerunMutation.isPending && rerunMutation.variables?.runId === run.id}
                run={run}
              />
            ))}
          </ul>
        </div>
      ) : null}

      {/* Not applicable checks collapsible footer */}
      {notApplicableVerdicts.length > 0 ? (
        <div className="border-t border-slate-100 bg-slate-50/60 dark:border-zinc-800 dark:bg-zinc-950/40">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 md:px-5">
            <span className="text-xs text-slate-500 dark:text-zinc-400">
              {notApplicableVerdicts.length} not applicable check
              {notApplicableVerdicts.length === 1 ? "" : "s"}
            </span>
            <button
              aria-expanded={showNotApplicable}
              className="text-xs font-medium text-slate-600 underline-offset-2 hover:text-zinc-950 hover:underline dark:text-zinc-400 dark:hover:text-zinc-100"
              onClick={() => setShowNotApplicable((prev) => !prev)}
              type="button"
            >
              {showNotApplicable ? "Hide" : "Show"}
            </button>
          </div>
          {showNotApplicable ? (
            <ul className="divide-y divide-slate-100 border-t border-slate-100 dark:divide-zinc-800 dark:border-zinc-800">
              {notApplicableVerdicts.map((v: CheckVerdict) => (
                <li
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs md:px-5"
                  key={v.checkKey}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-slate-600 dark:text-zinc-400">
                      {v.checkKey}
                    </span>
                    <StatusBadge status="not_applicable" />
                  </div>
                  {v.applicabilityReason ? (
                    <span className="text-slate-500 dark:text-zinc-400">
                      {v.applicabilityReason}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {/* Previous / superseded attempts collapsible footer */}
      {supersededRuns.length > 0 ? (
        <div className="border-t border-slate-100 bg-slate-50/60 dark:border-zinc-800 dark:bg-zinc-950/40">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 md:px-5">
            <span className="text-xs text-slate-500 dark:text-zinc-400">
              {supersededRuns.length} previous attempt
              {supersededRuns.length === 1 ? "" : "s"}
            </span>
            <button
              aria-expanded={showSuperseded}
              className="text-xs font-medium text-slate-600 underline-offset-2 hover:text-zinc-950 hover:underline dark:text-zinc-400 dark:hover:text-zinc-100"
              onClick={() => setShowSuperseded((prev) => !prev)}
              type="button"
            >
              {showSuperseded ? "Hide" : "Show"}
            </button>
          </div>
          {showSuperseded ? (
            <ul className="divide-y divide-slate-100 border-t border-slate-100 dark:divide-zinc-800 dark:border-zinc-800">
              {supersededRuns.map((run) => (
                <PatchsetWorkflowRunRow
                  canceling={false}
                  key={run.id}
                  onToggle={(rid) => setOpenRunId((curr) => (curr === rid ? "" : rid))}
                  open={openRunId === run.id}
                  rerunning={false}
                  run={run}
                />
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </>
  );

  if (embedded) {
    return <div>{panelBody}</div>;
  }

  return (
    <section className="mt-3 rounded-lg border border-slate-200 bg-white shadow-sm shadow-slate-200/50 dark:border-zinc-800 dark:bg-zinc-900 dark:shadow-black/50">
      {panelBody}
    </section>
  );
}

function PatchsetWorkflowRunRow({
  canceling,
  onCancel,
  onRerun,
  onToggle,
  open,
  rerunning,
  run
}: {
  canceling: boolean;
  onCancel?: (runId: string) => void;
  onRerun?: (runId: string) => void;
  onToggle: (runId: string) => void;
  open: boolean;
  rerunning: boolean;
  run: WorkflowRun;
}) {
  const runId = run.id ?? "";
  const status = deriveWorkflowRunStatus(run);
  const active = isWorkflowRunActive(run);
  const stats = getRunTimingStats(run, null);
  const canCancel = Boolean(
    onCancel && runId && active && (run.allowedActions ? run.allowedActions.cancel : true)
  );
  const canRerun = Boolean(
    onRerun && runId && !active && (run.allowedActions ? run.allowedActions.rerun : true)
  );
  const queueReason =
    (run.phase ?? "").toLowerCase() === "queued" ? (run.queueReason ?? "").trim() : "";
  const reasonLabel = formatRunReason(run.reason);

  return (
    <li>
      <div className="flex flex-col gap-1 px-3 py-2.5 text-xs md:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="break-all font-mono font-semibold text-zinc-950 dark:text-zinc-50">
              {run.workflowId || runId}
            </span>
            <StatusBadge run={run} />
            {run.eventKind ? (
              <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-px font-mono text-[11px] text-slate-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                {run.eventKind}
              </span>
            ) : null}
            {run.assignedRunnerName ? (
              <span className="font-mono text-[11px] text-slate-500 dark:text-zinc-400">
                on {run.assignedRunnerName}
              </span>
            ) : null}
            <RunStatsBadges compact stats={stats} />
            {active ? (
              <LiveElapsedDuration
                active
                className="rounded bg-slate-100 px-1.5 py-px text-[11px] text-slate-600 dark:bg-zinc-800 dark:text-zinc-300"
                end={run.finishedAt}
                start={run.startedAt || run.createdAt}
              />
            ) : run.createdAt ? (
              <span className="text-slate-500 dark:text-zinc-400">
                <Timestamp relative value={run.createdAt} />
              </span>
            ) : null}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {runId ? (
              <Link
                className="font-medium text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
                params={{ runId }}
                to="/runs/$runId"
              >
                Open run ↗
              </Link>
            ) : null}
            {runId ? (
              <Button
                aria-expanded={open}
                onClick={() => onToggle(runId)}
                size="xs"
                variant="ghost"
              >
                {open ? "Hide log" : "View log"}
              </Button>
            ) : null}
            {canCancel ? (
              <Button
                disabled={canceling}
                onClick={() => onCancel?.(runId)}
                size="xs"
                variant="danger"
              >
                Cancel
              </Button>
            ) : canRerun ? (
              <Button
                disabled={rerunning}
                onClick={() => onRerun?.(runId)}
                size="xs"
                variant="secondary"
              >
                {rerunning ? "Rerunning…" : "Rerun"}
              </Button>
            ) : null}
          </div>
        </div>

        {queueReason ? (
          <p className="text-xs text-amber-800 dark:text-amber-300">{queueReason}</p>
        ) : null}
        {run.error || (reasonLabel && status !== "succeeded") ? (
          <p
            className={cn(
              "text-xs",
              status === "canceled"
                ? "text-slate-600 dark:text-zinc-400"
                : "text-rose-700 dark:text-rose-300"
            )}
          >
            {run.error || reasonLabel}
          </p>
        ) : null}
      </div>
      {open ? <RunLogViewer run={run} /> : null}
    </li>
  );
}
