import type { ReactNode } from "react";

import type { Runner } from "../../api/types";
import {
  formatRunnerVersion,
  runnerGroups,
  runnerLabels,
  runnerName,
  runnerSpecChips,
  shortRunnerId,
  type RunnerCacheUsage
} from "../../lib/runners";
import { Button } from "../ui/Button";
import { CopyButton } from "../ui/CopyButton";

export function RunnerStatusPill({ online }: { online: boolean }) {
  return (
    <span
      className={
        online
          ? "inline-flex shrink-0 items-center gap-1.5 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
          : "inline-flex shrink-0 items-center gap-1.5 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-zinc-800 dark:text-zinc-400"
      }
    >
      <span
        aria-hidden="true"
        className={
          online
            ? "h-1.5 w-1.5 rounded-full bg-emerald-500"
            : "h-1.5 w-1.5 rounded-full bg-slate-400"
        }
      />
      {online ? "online" : "offline"}
    </span>
  );
}

export function RunnerIdChip({ id }: { id: string }) {
  if (!id) {
    return null;
  }
  return (
    <span className="inline-flex items-center gap-1 text-[11px] text-slate-400 dark:text-zinc-500">
      <code className="font-mono" title={id}>
        {shortRunnerId(id)}
      </code>
      <CopyButton
        ariaLabel={`Copy runner ID ${id}`}
        className="h-5 px-1.5 text-[10px] text-slate-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
        copiedLabel="Copied"
        label="Copy ID"
        size="xs"
        value={id}
        variant="ghost"
      />
    </span>
  );
}

export function RunnerSpecBadges({
  runner,
  compact = false
}: {
  runner?: Runner;
  compact?: boolean;
}) {
  if (!runner) {
    return null;
  }
  const chips = runnerSpecChips(runner.metadata, { compact });
  const version = formatRunnerVersion(runner.version);
  const groups = runnerGroups(runner);
  const labels = runnerLabels(runner);
  const harnesses = (runner.metadata?.agentHarnesses ?? []).filter(Boolean);
  const sandbox = harnesses.length > 0 ? (runner.metadata?.agentSandbox || "host") : "";

  if (
    chips.length === 0 &&
    !version &&
    groups.length === 0 &&
    labels.length === 0 &&
    harnesses.length === 0
  ) {
    return null;
  }

  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
      {chips.map((chip) => (
        <span
          className="inline-flex items-center rounded-md border border-slate-200/80 bg-slate-50 px-1.5 py-0.5 text-[11px] text-slate-700 dark:border-zinc-700/80 dark:bg-zinc-800/70 dark:text-zinc-300"
          key={chip.key}
          title={chip.title}
        >
          {chip.label}
        </span>
      ))}
      {version ? (
        <span className="inline-flex items-center rounded-md border border-slate-200/80 bg-white px-1.5 py-0.5 font-mono text-[11px] text-slate-600 dark:border-zinc-700/80 dark:bg-zinc-900 dark:text-zinc-400">
          {version}
        </span>
      ) : null}
      {harnesses.map((harness) => (
        <span
          className="inline-flex items-center rounded bg-emerald-50 px-1.5 py-0.5 font-mono text-[11px] font-medium text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
          key={`harness:${harness}`}
          title="Opted-in BYOA agent harness"
        >
          harness:{harness}
        </span>
      ))}
      {sandbox ? (
        <span
          className="inline-flex items-center rounded bg-amber-50 px-1.5 py-0.5 font-mono text-[11px] text-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
          title="BYOA agent execution sandbox mode"
        >
          sandbox:{sandbox}
        </span>
      ) : null}
      {groups.map((group) => (
        <span
          className="inline-flex items-center rounded bg-violet-50 px-1.5 py-0.5 font-mono text-[11px] text-violet-800 dark:bg-violet-950/40 dark:text-violet-300"
          key={group}
          title="Runner fleet group"
        >
          {group}
        </span>
      ))}
      {labels.map((label) => (
        <span
          className="inline-flex items-center rounded bg-sky-50 px-1.5 py-0.5 font-mono text-[11px] text-sky-800 dark:bg-sky-950/40 dark:text-sky-300"
          key={label}
          title="Purpose label"
        >
          {label}
        </span>
      ))}
    </div>
  );
}

export function RunnerCacheSpecItem({
  label,
  cache
}: {
  label: string;
  cache: RunnerCacheUsage;
}) {
  const pct = cache.ratio !== null ? Math.round(cache.ratio * 100) : null;
  const barWidth =
    cache.ratio !== null ? Math.min(100, Math.max(0, Math.round(cache.ratio * 100))) : null;

  return (
    <div>
      <dt className="text-[11px] text-slate-500 dark:text-zinc-400">{label}</dt>
      <dd
        className={
          cache.high
            ? "font-medium tabular-nums text-amber-700 dark:text-amber-300"
            : "tabular-nums text-zinc-900 dark:text-zinc-100"
        }
        title={pct !== null ? `${cache.label} (${pct}% of limit)` : cache.label}
      >
        {cache.label}
      </dd>
      {barWidth !== null ? (
        <div
          aria-hidden="true"
          className="mt-1 h-1 w-full max-w-[9rem] overflow-hidden rounded-full bg-slate-200 dark:bg-zinc-800"
        >
          <div
            className={
              cache.high
                ? "h-full rounded-full bg-amber-500 dark:bg-amber-400"
                : "h-full rounded-full bg-slate-400 dark:bg-zinc-500"
            }
            style={{ width: `${barWidth}%` }}
          />
        </div>
      ) : null}
    </div>
  );
}

export interface RunnerPoolMember {
  id: string;
  name: string;
  runner?: Runner;
}

export function RunnerPoolManager({
  pool,
  availableOnline,
  canEdit,
  disabled,
  loadingRunners,
  emptyState,
  onAdd,
  onRemove,
  onMakePrimary,
  error,
  saveMessage
}: {
  pool: RunnerPoolMember[];
  availableOnline: Runner[];
  canEdit: boolean;
  disabled: boolean;
  loadingRunners: boolean;
  emptyState: ReactNode;
  onAdd: (runnerId: string) => void;
  onRemove: (runnerId: string) => void;
  onMakePrimary?: (runnerId: string) => void;
  error?: string;
  saveMessage?: string | null;
}) {
  return (
    <div className="mt-3 grid gap-4">
      {pool.length > 0 ? (
        <ol className="divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm shadow-slate-200/50 dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900 dark:shadow-black/50">
          {pool.map((member, index) => {
            const isPrimary = index === 0;
            const online = member.runner?.status === "online";
            return (
              <li
                className="flex flex-wrap items-start justify-between gap-3 px-4 py-3"
                key={member.id}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={
                        isPrimary
                          ? "inline-flex shrink-0 items-center rounded-md bg-zinc-900 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white dark:bg-zinc-100 dark:text-zinc-950"
                          : "inline-flex shrink-0 items-center rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-slate-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-400"
                      }
                    >
                      {isPrimary ? "Primary" : `Fallback #${index + 1}`}
                    </span>
                    <span className="break-words text-sm font-medium text-zinc-950 dark:text-zinc-50">
                      {member.name}
                    </span>
                    {member.runner ? <RunnerStatusPill online={online} /> : null}
                    {member.runner?.manageable === false ? (
                      <span
                        className="inline-flex shrink-0 items-center rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-800 dark:bg-sky-950/40 dark:text-sky-300"
                        title="Shared from another account"
                      >
                        Shared
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-1">
                    <RunnerIdChip id={member.id} />
                  </div>
                  <RunnerSpecBadges compact runner={member.runner} />
                </div>

                {canEdit ? (
                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    {!isPrimary && onMakePrimary ? (
                      <Button
                        aria-label={`Make primary (${member.name})`}
                        disabled={disabled}
                        onClick={() => onMakePrimary(member.id)}
                        size="xs"
                        type="button"
                        variant="secondary"
                      >
                        Make primary
                      </Button>
                    ) : null}
                    <Button
                      aria-label={`Remove ${member.name}`}
                      disabled={disabled}
                      onClick={() => onRemove(member.id)}
                      size="xs"
                      type="button"
                      variant="ghost"
                    >
                      Remove
                    </Button>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ol>
      ) : (
        emptyState
      )}

      {canEdit ? (
        <div>
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-slate-600 dark:text-zinc-400">
              {pool.length > 0 ? "Add another online runner" : "Available online runners"}
            </p>
            {loadingRunners ? (
              <span className="text-xs text-slate-500 dark:text-zinc-400">Loading runners…</span>
            ) : null}
          </div>

          {!loadingRunners && availableOnline.length > 0 ? (
            <ul className="mt-2 divide-y divide-slate-200 overflow-hidden rounded-lg border border-dashed border-slate-300 bg-white dark:divide-zinc-800 dark:border-zinc-700 dark:bg-zinc-900">
              {availableOnline.map((runner) => {
                const name = runnerName(runner, runner.id ?? "");
                return (
                  <li
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                    key={runner.id ?? name}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-sm font-medium text-zinc-950 dark:text-zinc-50">
                          {name}
                        </span>
                        <RunnerStatusPill online />
                        {runner.manageable === false ? (
                          <span
                            className="inline-flex shrink-0 items-center rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-800 dark:bg-sky-950/40 dark:text-sky-300"
                            title="Shared from another account"
                          >
                            Shared
                          </span>
                        ) : null}
                        {runner.account ? (
                          <span className="text-xs text-slate-500 dark:text-zinc-400">
                            @{runner.account}
                          </span>
                        ) : null}
                      </div>
                      <RunnerSpecBadges compact runner={runner} />
                    </div>
                    <Button
                      aria-label={`Add to pool: ${name}`}
                      disabled={disabled || !runner.id}
                      onClick={() => {
                        if (runner.id) {
                          onAdd(runner.id);
                        }
                      }}
                      size="xs"
                      type="button"
                      variant="secondary"
                    >
                      + Add to pool
                    </Button>
                  </li>
                );
              })}
            </ul>
          ) : !loadingRunners && pool.length === 0 ? (
            <p className="mt-2 text-xs leading-5 text-slate-500 dark:text-zinc-400">
              No online runners available yet. On a machine with Docker or Podman, run{" "}
              <code className="font-mono text-zinc-800 dark:text-zinc-200">
                gs runner start --name &lt;name&gt;
              </code>{" "}
              (or share an existing runner with{" "}
              <code className="font-mono text-zinc-800 dark:text-zinc-200">
                gs runner expose &lt;runner&gt; &lt;account&gt;
              </code>
              ) and it will appear here to add in one click.
            </p>
          ) : !loadingRunners ? (
            <p className="mt-1.5 text-xs text-slate-500 dark:text-zinc-400">
              All online pool-eligible runners are already in this pool.
            </p>
          ) : null}
        </div>
      ) : null}

      {error ? (
        <p
          className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200"
          role="alert"
        >
          {error}
        </p>
      ) : saveMessage ? (
        <p
          className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200"
          role="status"
        >
          {saveMessage}
        </p>
      ) : null}
    </div>
  );
}
