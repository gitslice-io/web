import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";

import type { AgentDaemon, SliceRef } from "../../api/types";
import { useApi } from "../../api/useApi";
import {
  daemonName,
  formatByteSize,
  formatExposedTarget,
  formatRunnerCacheUsage
} from "../../lib/runners";
import { checkRunsAllKeyPrefix } from "../../queries/checks";
import { runnersKey } from "../../queries/runners";
import { sliceRefKeyPrefix } from "../../queries/slices";
import { useWatchScope } from "../LiveEventsProvider";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { formatUptimeSeconds } from "./RunnerStatsPanel";
import { RunnerCacheSpecItem } from "./RunnerUI";
import { getErrorMessage } from "./SlicePageParts";

const MAX_NAME_LENGTH = 64;
const LABEL_SUGGESTIONS = ["ci", "deploy", "prod", "gpu", "macos"] as const;

// parseExposeTarget reads "account/slice", "account:slice", or bare "account"
// (which shares the runner across the whole account via its home slice).
function parseExposeTarget(input: string): SliceRef | null {
  const trimmed = input.trim().replace(/^@+/, "");
  if (!trimmed) {
    return null;
  }
  const slashMatch = /^([^/:\s]+)[/:]([^/:\s]+)$/.exec(trimmed);
  if (slashMatch) {
    return { account: slashMatch[1], slice: slashMatch[2] };
  }
  const accountMatch = /^([a-zA-Z0-9][a-zA-Z0-9_-]*)$/.exec(trimmed);
  return accountMatch ? { account: accountMatch[1], slice: "home" } : null;
}

export function RunnerManagePanel({ daemon }: { daemon: AgentDaemon }) {
  const api = useApi();
  const queryClient = useQueryClient();
  useWatchScope({
    accountRunners: daemon.account ? [daemon.account] : [],
    enabled: Boolean(daemon.account && (daemon.mine || daemon.manageable))
  });
  const shown = daemonName(daemon);
  const renamed = Boolean(daemon.displayName) && daemon.displayName !== daemon.name;
  const exposedTo = daemon.exposedTo ?? [];
  const serverLabels = daemon.labels ?? [];
  const manageable = daemon.manageable !== false;

  const [name, setName] = useState(() => daemon.displayName || daemon.name || "");
  const [labelInput, setLabelInput] = useState("");
  const [exposeInput, setExposeInput] = useState("");
  const exposeRef = parseExposeTarget(exposeInput);

  useEffect(() => {
    setName(daemon.displayName || daemon.name || "");
  }, [daemon.id, daemon.displayName, daemon.name]);

  const refreshDaemons = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: runnersKey }),
      queryClient.invalidateQueries({ queryKey: sliceRefKeyPrefix })
    ]);
  };

  const expose = useMutation({
    mutationFn: (slice: SliceRef) => api.exposeRunner({ daemonId: daemon.id, slice }),
    onSuccess: async () => {
      setExposeInput("");
      await refreshDaemons();
    }
  });

  const unexpose = useMutation({
    mutationFn: (slice: SliceRef) => api.unexposeRunner({ daemonId: daemon.id, slice }),
    onSuccess: refreshDaemons
  });

  const updateLabels = useMutation({
    mutationFn: (labels: string[]) => api.setRunnerLabels({ daemonId: daemon.id, labels }),
    onSuccess: async () => {
      setLabelInput("");
      await refreshDaemons();
    }
  });

  const rename = useMutation({
    mutationFn: (displayName: string) =>
      api.renameRunner({ daemonId: daemon.id, displayName }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: runnersKey }),
        queryClient.invalidateQueries({ queryKey: sliceRefKeyPrefix }),
        queryClient.invalidateQueries({ queryKey: checkRunsAllKeyPrefix })
      ]);
    }
  });

  function submitRename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = name.trim();
    if (!next || next === shown) {
      return;
    }
    rename.mutate(next);
  }

  function addLabel(raw: string) {
    const clean = raw.trim().toLowerCase();
    if (!clean) {
      return;
    }
    const existing = serverLabels.map((l) => l.toLowerCase());
    if (existing.includes(clean)) {
      setLabelInput("");
      return;
    }
    updateLabels.mutate([...serverLabels, clean]);
  }

  function removeLabel(target: string) {
    updateLabels.mutate(serverLabels.filter((l) => l.toLowerCase() !== target.toLowerCase()));
  }

  const unusedSuggestions = LABEL_SUGGESTIONS.filter(
    (suggestion) => !serverLabels.some((l) => l.toLowerCase() === suggestion)
  );
  const checkCache = formatRunnerCacheUsage(
    daemon.metadata?.checkCacheUsedBytes,
    daemon.metadata?.checkCacheMaxBytes
  );
  const builderCache = formatRunnerCacheUsage(
    daemon.metadata?.builderCacheUsedBytes,
    daemon.metadata?.builderCacheMaxBytes
  );

  return (
    <div className="mt-3 grid gap-4 border-t border-slate-200 pt-3 dark:border-zinc-800 sm:grid-cols-2">
      {daemon.metadata ? (
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 rounded-md border border-slate-200 bg-slate-50/70 p-2.5 text-xs dark:border-zinc-800 dark:bg-zinc-950/60 sm:col-span-2 sm:grid-cols-4">
          {daemon.metadata.hostname ? (
            <div>
              <dt className="text-[11px] text-slate-500 dark:text-zinc-400">Host</dt>
              <dd
                className="truncate font-mono text-zinc-900 dark:text-zinc-100"
                title={daemon.metadata.hostname}
              >
                {daemon.metadata.hostname}
              </dd>
            </div>
          ) : null}
          {daemon.metadata.cpuModel ? (
            <div className="col-span-2">
              <dt className="text-[11px] text-slate-500 dark:text-zinc-400">CPU</dt>
              <dd
                className="truncate text-zinc-900 dark:text-zinc-100"
                title={daemon.metadata.cpuModel}
              >
                {daemon.metadata.cpuModel}
              </dd>
            </div>
          ) : null}
          {formatByteSize(daemon.metadata.diskFreeBytes) ? (
            <div>
              <dt className="text-[11px] text-slate-500 dark:text-zinc-400">Free disk</dt>
              <dd className="text-zinc-900 dark:text-zinc-100">
                {formatByteSize(daemon.metadata.diskFreeBytes)}
              </dd>
            </div>
          ) : null}
          {checkCache ? <RunnerCacheSpecItem cache={checkCache} label="Check cache" /> : null}
          {builderCache ? (
            <RunnerCacheSpecItem cache={builderCache} label="Builder cache" />
          ) : null}
          {formatUptimeSeconds(daemon.metadata.uptimeSeconds) ? (
            <div>
              <dt className="text-[11px] text-slate-500 dark:text-zinc-400">Uptime</dt>
              <dd className="text-zinc-900 dark:text-zinc-100">
                {formatUptimeSeconds(daemon.metadata.uptimeSeconds)}
              </dd>
            </div>
          ) : null}
          <div>
            <dt className="text-[11px] text-slate-500 dark:text-zinc-400">Execution</dt>
            <dd className="text-zinc-900 dark:text-zinc-100">
              {daemon.metadata.allowHostExec ? "Container + host" : "Container only"}
            </dd>
          </div>
        </dl>
      ) : null}

      {manageable && typeof api.setRunnerLabels === "function" ? (
        <div className="grid content-start gap-2 text-xs text-slate-600 dark:text-zinc-400 sm:col-span-2">
          <p className="font-medium text-zinc-800 dark:text-zinc-200">Purpose labels</p>
          <p>
            Tag this runner (for example <code className="font-mono">ci</code>,{" "}
            <code className="font-mono">deploy</code>, <code className="font-mono">gpu</code>)
            to route checks or deploy automations to it without restarting.
          </p>
          {serverLabels.length > 0 ? (
            <ul className="flex flex-wrap gap-1.5">
              {serverLabels.map((label) => (
                <li
                  className="inline-flex items-center gap-1 rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 font-mono text-sky-900 dark:border-sky-900/60 dark:bg-sky-950/40 dark:text-sky-200"
                  key={label}
                >
                  <span>{label}</span>
                  <button
                    aria-label={`Remove label ${label} from ${shown}`}
                    className="ml-0.5 text-sky-600 hover:text-rose-700 dark:text-sky-300 dark:hover:text-rose-300"
                    disabled={updateLabels.isPending}
                    onClick={() => removeLabel(label)}
                    type="button"
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              addLabel(labelInput);
            }}
          >
            <Input
              aria-label={`Add label to ${shown}`}
              className="h-8 max-w-xs px-2 font-mono text-xs"
              onChange={(event) => setLabelInput(event.target.value)}
              placeholder="deploy, prod-vm, gpu…"
              value={labelInput}
            />
            <Button
              disabled={updateLabels.isPending || !labelInput.trim()}
              size="xs"
              type="submit"
              variant="secondary"
            >
              {updateLabels.isPending ? "Saving…" : "Add label"}
            </Button>
            {unusedSuggestions.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1">
                {unusedSuggestions.map((suggestion) => (
                  <button
                    aria-label={`Quick add label ${suggestion} to ${shown}`}
                    className="rounded border border-dashed border-slate-300 px-1.5 py-0.5 font-mono text-[11px] text-slate-600 transition hover:border-slate-400 hover:text-zinc-900 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-400 dark:hover:border-zinc-500 dark:hover:text-zinc-100"
                    disabled={updateLabels.isPending}
                    key={suggestion}
                    onClick={() => addLabel(suggestion)}
                    type="button"
                  >
                    +{suggestion}
                  </button>
                ))}
              </div>
            ) : null}
          </form>
          {updateLabels.error ? (
            <p className="text-xs text-rose-700 dark:text-rose-300" role="alert">
              {getErrorMessage(updateLabels.error)}
            </p>
          ) : null}
        </div>
      ) : null}

      <form className="grid content-start gap-2" onSubmit={submitRename}>
        <label className="grid gap-1 text-xs font-medium text-zinc-800 dark:text-zinc-200">
          Display name
          <Input
            className="h-8 px-2"
            maxLength={MAX_NAME_LENGTH}
            onChange={(event) => setName(event.target.value)}
            value={name}
          />
        </label>
        {rename.error ? (
          <p className="text-xs text-rose-700 dark:text-rose-300" role="alert">
            {getErrorMessage(rename.error)}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            disabled={rename.isPending || !name.trim() || name.trim() === shown}
            size="xs"
            type="submit"
            variant="primary"
          >
            {rename.isPending ? "Saving…" : "Save name"}
          </Button>
          {renamed ? (
            <Button
              className="underline underline-offset-2"
              disabled={rename.isPending}
              onClick={() => rename.mutate("")}
              size="xs"
              variant="ghost"
            >
              Use {daemon.name}
            </Button>
          ) : null}
        </div>
      </form>

      {manageable ? (
        <div className="grid content-start gap-2 text-xs text-slate-600 dark:text-zinc-400">
          <p className="font-medium text-zinc-800 dark:text-zinc-200">
            Share with accounts or slices
          </p>
          <p>
            {exposedTo.length === 0
              ? "Not shared with any account or slice yet."
              : "Shared with (their admins can add this runner to pools or target its labels):"}
          </p>
          {exposedTo.length > 0 ? (
            <ul className="flex flex-wrap gap-1.5">
              {exposedTo.map((ref) => {
                const key = `${ref.account}/${ref.slice}`;
                const label = formatExposedTarget(ref);
                return (
                  <li
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-zinc-800 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
                    key={key}
                  >
                    <span>{label}</span>
                    <button
                      aria-label={`Stop sharing ${shown} with ${label}`}
                      className="ml-0.5 text-slate-500 hover:text-rose-700 dark:text-zinc-400 dark:hover:text-rose-300"
                      disabled={unexpose.isPending}
                      onClick={() => unexpose.mutate(ref)}
                      type="button"
                    >
                      ×
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}
          <form
            className="flex items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (exposeRef) {
                expose.mutate(exposeRef);
              }
            }}
          >
            <Input
              aria-label={`Share ${shown} with an account or slice`}
              className="h-8 px-2 text-xs"
              onChange={(event) => setExposeInput(event.target.value)}
              placeholder="account or account/slice"
              value={exposeInput}
            />
            <Button
              disabled={expose.isPending || !exposeRef}
              size="xs"
              type="submit"
              variant="secondary"
            >
              {expose.isPending ? "Sharing…" : "Share"}
            </Button>
          </form>
          {expose.error || unexpose.error ? (
            <p className="text-xs text-rose-700 dark:text-rose-300" role="alert">
              {getErrorMessage(expose.error ?? unexpose.error)}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
