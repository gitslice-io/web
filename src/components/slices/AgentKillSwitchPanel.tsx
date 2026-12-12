import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";

import type { SliceRef } from "../../api/types";
import { useApi } from "../../api/useApi";
import { useAppAuth } from "../../auth/AppAuthProvider";
import { formatRelativeTime } from "../../lib/time";
import {
  agentPauseStateKeyPrefix,
  agentPauseStateQuery
} from "../../queries/factory";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { ModalDialog } from "../ui/ModalDialog";
import { SliceNotice, SlicePanel, getErrorMessage } from "./SlicePageParts";

export interface AgentKillSwitchScope {
  account?: string;
  slice?: SliceRef;
}

function scopeLabel(scope: AgentKillSwitchScope): string {
  if (scope.slice?.account && scope.slice?.slice) {
    return `${scope.slice.account}/${scope.slice.slice}`;
  }
  return scope.account ? `@${scope.account}` : "this scope";
}

/**
 * Compact red banner rendered on AccountPage or SliceDetailPage ONLY while
 * autonomous agents are paused. Returns null when agents are active.
 */
export function AgentPausedBanner({
  account,
  slice,
  canAdmin,
  className = "mt-4"
}: AgentKillSwitchScope & { canAdmin: boolean; className?: string }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const { isLoaded, isSignedIn } = useAppAuth();
  const hasScope = Boolean(slice?.account && slice?.slice) || Boolean(account);
  const enabled = Boolean(isLoaded && isSignedIn && hasScope);

  const query = useQuery({
    ...agentPauseStateQuery(api, { account, slice }),
    enabled,
    retry: false
  });

  const resumeMutation = useMutation({
    mutationFn: () =>
      api.setAgentPauseState({
        ...(slice ? { slice } : { account }),
        automationsPaused: false,
        agentSubmitsPaused: false,
        reason: ""
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: agentPauseStateKeyPrefix });
    }
  });

  const state = query.data;
  const isPaused = Boolean(state?.automationsPaused || state?.agentSubmitsPaused);
  if (!enabled || !isPaused) {
    return null;
  }

  return (
    <div
      className={`${className} flex flex-wrap items-start justify-between gap-3 rounded-lg border border-rose-300 bg-rose-50 px-4 py-3 text-sm dark:border-rose-900/70 dark:bg-rose-950/35`}
      role="alert"
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-semibold text-rose-950 dark:text-rose-100">
            Autonomous agents paused for {scopeLabel({ account, slice })}
          </p>
          {state?.automationsPaused ? (
            <span className="rounded-full bg-rose-200/80 px-2 py-0.5 text-[11px] font-medium text-rose-900 dark:bg-rose-900/60 dark:text-rose-200">
              Dispatch halted
            </span>
          ) : null}
          {state?.agentSubmitsPaused ? (
            <span className="rounded-full bg-rose-200/80 px-2 py-0.5 text-[11px] font-medium text-rose-900 dark:bg-rose-900/60 dark:text-rose-200">
              Agent submits blocked
            </span>
          ) : null}
        </div>
        <p className="mt-0.5 text-xs leading-5 text-rose-900 dark:text-rose-200">
          {state?.reason
            ? `Reason: ${state.reason}`
            : "Human submits remain unblocked while autonomous agent activity is paused."}
          {state?.pausedByUsername ? ` · Paused by @${state.pausedByUsername}` : ""}
          {state?.pausedAt ? ` · ${formatRelativeTime(state.pausedAt)}` : ""}
        </p>
      </div>
      {canAdmin ? (
        <Button
          disabled={resumeMutation.isPending}
          onClick={() => resumeMutation.mutate()}
          size="xs"
          variant="primary"
        >
          {resumeMutation.isPending ? "Resuming..." : "Resume agents"}
        </Button>
      ) : null}
    </div>
  );
}

/**
 * Admin toggle panel for Slice Settings and Account Runners settings to pause
 * or resume autonomous agent dispatch and agent-authored submits using a native
 * <dialog> confirmation modal.
 */
export function AgentKillSwitchPanel({
  account,
  slice,
  canEdit
}: AgentKillSwitchScope & { canEdit: boolean }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const reasonInputId = useId();
  const pauseAutoCheckId = useId();
  const pauseSubmitCheckId = useId();

  const [dialogMode, setDialogMode] = useState<"pause" | "resume" | null>(null);
  const [pauseAutomations, setPauseAutomations] = useState(true);
  const [pauseSubmits, setPauseSubmits] = useState(true);
  const [reason, setReason] = useState("");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const hasScope = Boolean(slice?.account && slice?.slice) || Boolean(account);
  const query = useQuery({
    ...agentPauseStateQuery(api, { account, slice }),
    enabled: hasScope,
    retry: false
  });

  const mutation = useMutation({
    mutationFn: (vars: {
      automationsPaused: boolean;
      agentSubmitsPaused: boolean;
      reason: string;
    }) =>
      api.setAgentPauseState({
        ...(slice ? { slice } : { account }),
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
      setDialogMode(null);
      setReason("");
      const paused = Boolean(updated.automationsPaused || updated.agentSubmitsPaused);
      setStatusMessage(
        paused
          ? `Autonomous agents paused for ${scopeLabel({ account, slice })}.`
          : `Autonomous agents resumed for ${scopeLabel({ account, slice })}.`
      );
      await queryClient.invalidateQueries({ queryKey: agentPauseStateKeyPrefix });
    }
  });

  const state = query.data;
  const isPaused = Boolean(state?.automationsPaused || state?.agentSubmitsPaused);
  const label = scopeLabel({ account, slice });

  return (
    <SlicePanel>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 max-w-2xl">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
              Autonomous agent kill-switch
            </h2>
            <span
              className={
                isPaused
                  ? "inline-flex items-center gap-1.5 rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-800 dark:bg-rose-950/40 dark:text-rose-300"
                  : "inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
              }
            >
              <span
                aria-hidden="true"
                className={isPaused ? "h-1.5 w-1.5 rounded-full bg-rose-500" : "h-1.5 w-1.5 rounded-full bg-emerald-500"}
              />
              {query.isPending ? "Checking…" : isPaused ? "Paused" : "Active"}
            </span>
          </div>
          <p className="mt-1 text-sm leading-6 text-slate-600 dark:text-zinc-400">
            Instantly halt <code className="font-mono text-xs">action.agent</code> dispatch and
            agent-authored submits for <span className="font-mono text-xs">{label}</span> while
            keeping humans unblocked for emergency fixes. Equivalent to{" "}
            <code className="font-mono text-xs">gs policy pause-agents</code>.
          </p>
          {isPaused && state?.reason ? (
            <p className="mt-1.5 text-xs text-rose-800 dark:text-rose-300">
              Reason: {state.reason}
              {state.pausedByUsername ? ` · by @${state.pausedByUsername}` : ""}
            </p>
          ) : null}
        </div>
        {canEdit ? (
          <Button
            disabled={mutation.isPending || query.isPending}
            onClick={() => {
              setPauseAutomations(true);
              setPauseSubmits(true);
              setReason("");
              setDialogMode(isPaused ? "resume" : "pause");
            }}
            size="sm"
            variant={isPaused ? "primary" : "danger"}
          >
            {isPaused ? "Resume agents" : "Pause agents"}
          </Button>
        ) : null}
      </div>

      <div aria-live="polite" className="sr-only">
        {statusMessage ?? ""}
      </div>

      {statusMessage ? (
        <div className="mt-3">
          <SliceNotice title="Updated" tone="success">
            {statusMessage}
          </SliceNotice>
        </div>
      ) : null}

      {actionError ? (
        <div className="mt-3">
          <SliceNotice title="Could not update kill-switch" tone="error">
            {actionError}
          </SliceNotice>
        </div>
      ) : null}

      <ModalDialog
        onClose={() => {
          if (!mutation.isPending) {
            setDialogMode(null);
          }
        }}
        open={dialogMode !== null}
        subtitle={
          <p className="mt-1 text-xs text-slate-500 dark:text-zinc-400">
            {dialogMode === "pause"
              ? `Halts autonomous agent activity for ${label}. Humans remain unblocked.`
              : `Restores autonomous agent automation dispatch and agent submits for ${label}.`}
          </p>
        }
        title={
          dialogMode === "pause"
            ? `Pause autonomous agents for ${label}?`
            : `Resume autonomous agents for ${label}?`
        }
      >
        <form
          className="grid gap-4 p-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (dialogMode === "pause") {
              mutation.mutate({
                automationsPaused: pauseAutomations,
                agentSubmitsPaused: pauseSubmits,
                reason: reason.trim()
              });
            } else {
              mutation.mutate({
                automationsPaused: false,
                agentSubmitsPaused: false,
                reason: ""
              });
            }
          }}
        >
          {dialogMode === "pause" ? (
            <>
              <fieldset className="grid gap-2">
                <legend className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  Controls to engage
                </legend>
                <label
                  className="flex items-center gap-2 text-sm text-zinc-800 dark:text-zinc-200"
                  htmlFor={pauseAutoCheckId}
                >
                  <input
                    checked={pauseAutomations}
                    id={pauseAutoCheckId}
                    onChange={(e) => setPauseAutomations(e.target.checked)}
                    type="checkbox"
                  />
                  Pause autonomous agent automation dispatch
                </label>
                <label
                  className="flex items-center gap-2 text-sm text-zinc-800 dark:text-zinc-200"
                  htmlFor={pauseSubmitCheckId}
                >
                  <input
                    checked={pauseSubmits}
                    id={pauseSubmitCheckId}
                    onChange={(e) => setPauseSubmits(e.target.checked)}
                    type="checkbox"
                  />
                  Block agent-authored changeset submits &amp; CAS writes
                </label>
              </fieldset>
              <div className="grid gap-1.5">
                <label
                  className="text-xs font-medium text-zinc-800 dark:text-zinc-200"
                  htmlFor={reasonInputId}
                >
                  Reason (optional)
                </label>
                <Input
                  id={reasonInputId}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="e.g. Incident #412 — investigating runaway retry loop"
                  value={reason}
                />
              </div>
            </>
          ) : (
            <p className="text-sm text-slate-600 dark:text-zinc-300">
              Autonomous agent automations and agent-authored submits will resume immediately for{" "}
              <span className="font-mono font-medium">{label}</span>.
            </p>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button
              autoFocus={dialogMode === "pause"}
              disabled={mutation.isPending}
              onClick={() => setDialogMode(null)}
              size="md"
              variant="secondary"
            >
              Cancel
            </Button>
            <Button
              disabled={
                mutation.isPending ||
                (dialogMode === "pause" && !pauseAutomations && !pauseSubmits)
              }
              size="md"
              type="submit"
              variant={dialogMode === "pause" ? "danger-solid" : "primary"}
            >
              {mutation.isPending
                ? "Applying..."
                : dialogMode === "pause"
                  ? "Confirm pause"
                  : "Confirm resume"}
            </Button>
          </div>
        </form>
      </ModalDialog>
    </SlicePanel>
  );
}
