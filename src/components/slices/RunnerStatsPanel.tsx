import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";

import type {
  GetRunnerStatsResponse,
  Runner,
  RunnerStatsBucket,
  RunnerStatsSummary,
  RunnerWorkflowStat,
  SliceRef
} from "../../api/types";
import { useApi } from "../../api/useApi";
import { shortChangesetId } from "../../lib/objectId";
import { formatDurationMs } from "../../lib/runStats";
import { formatByteSize, formatRunnerCacheUsage, runnerName } from "../../lib/runners";
import { formatRelativeTime } from "../../lib/time";
import {
  accountRunnerPoolKey,
  accountRunnerPoolQuery,
  runnersKey,
  type RunnerStatsWindow
} from "../../queries/runners";
import { sliceRefKeyPrefix } from "../../queries/slices";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { StatusBadge } from "../workflows/StatusBadge";
import { RunnerCacheSpecItem, RunnerSpecBadges } from "./RunnerUI";
import { getErrorMessage } from "./SlicePageParts";

const WINDOWS: readonly RunnerStatsWindow[] = ["24h", "7d", "30d"];

export function formatUptimeSeconds(rawSeconds: number | string | bigint | undefined): string {
  const secs =
    typeof rawSeconds === "bigint"
      ? Number(rawSeconds)
      : typeof rawSeconds === "string"
        ? Number(rawSeconds)
        : (rawSeconds ?? 0);
  if (!Number.isFinite(secs) || secs <= 0) {
    return "";
  }
  if (secs < 60) {
    return `${Math.round(secs)}s`;
  }
  const mins = Math.floor(secs / 60);
  if (mins < 60) {
    return `${mins}m`;
  }
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hours < 24) {
    return remMins > 0 ? `${hours}h ${remMins}m` : `${hours}h`;
  }
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;
}

function passRatePercent(summary?: RunnerStatsSummary): number | null {
  if (!summary) {
    return null;
  }
  const passed = summary.passedRuns ?? 0;
  const failed = summary.failedRuns ?? 0;
  const completed = passed + failed;
  if (completed === 0) {
    return null;
  }
  return Math.round((passed / completed) * 100);
}

const LOW_DISK_WARN_BYTES = 5 * 1024 * 1024 * 1024;
const LOW_DISK_CRIT_BYTES = 1 * 1024 * 1024 * 1024;

function diskStatus(runner?: Runner): { freeBytes: number; low: boolean; crit: boolean } {
  const raw = runner?.metadata?.diskFreeBytes;
  const freeBytes =
    typeof raw === "bigint" ? Number(raw) : typeof raw === "string" ? Number(raw) : (raw ?? 0);
  const valid = Number.isFinite(freeBytes) && freeBytes > 0;
  return {
    freeBytes: valid ? freeBytes : 0,
    low: valid && freeBytes < LOW_DISK_WARN_BYTES,
    crit: valid && freeBytes < LOW_DISK_CRIT_BYTES
  };
}

function parseSliceTarget(input: string): SliceRef | null {
  const trimmed = input.trim().replace(/^@+/, "");
  const match = /^([^/:\s]+)[/:]([^/:\s]+)$/.exec(trimmed);
  if (!match) {
    return null;
  }
  return { account: match[1], slice: match[2] };
}

export function RunnerWindowSwitcher({
  window,
  onChange
}: {
  window: RunnerStatsWindow;
  onChange: (next: RunnerStatsWindow) => void;
}) {
  return (
    <div
      aria-label="Stats window"
      className="inline-flex rounded-md border border-slate-200 bg-white p-0.5 shadow-xs dark:border-zinc-800 dark:bg-zinc-900"
      role="group"
    >
      {WINDOWS.map((w) => {
        const active = window === w;
        return (
          <button
            aria-pressed={active}
            className={
              active
                ? "min-h-7 rounded px-2.5 py-1 text-xs font-medium bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950"
                : "min-h-7 rounded px-2.5 py-1 text-xs font-medium text-slate-600 transition hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
            }
            key={w}
            onClick={() => onChange(w)}
            type="button"
          >
            {w}
          </button>
        );
      })}
    </div>
  );
}

export function RunnerStatsStrip({ runner }: { runner: Runner }) {
  const s = runner.stats24h;
  const totalRuns = s?.totalRuns ?? 0;
  const running = s?.runningRuns ?? 0;
  const queued = s?.queuedRuns ?? 0;
  const errored = s?.erroredRuns ?? 0;
  const slots = runner.metadata?.concurrency ?? 0;
  const disk = diskStatus(runner);

  if (totalRuns === 0 && running === 0 && queued === 0 && !disk.low) {
    return null;
  }

  const passPct = passRatePercent(s);
  const errorRate = totalRuns > 0 ? errored / totalRuns : 0;

  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-slate-600 dark:text-zinc-400">
      {running > 0 ? (
        <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 font-medium text-sky-800 dark:bg-sky-950/50 dark:text-sky-300">
          <span aria-hidden="true" className="h-1.5 w-1.5 animate-pulse rounded-full bg-sky-500" />
          {slots > 0 ? `${running}/${slots} busy` : `${running} running`}
        </span>
      ) : null}
      {queued > 0 ? (
        <span className="inline-flex items-center rounded-full bg-amber-50 px-2 py-0.5 font-medium text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
          {queued} queued
        </span>
      ) : null}
      {totalRuns > 0 ? (
        <span className="tabular-nums">
          <strong className="font-medium text-zinc-900 dark:text-zinc-100">{totalRuns}</strong>{" "}
          {totalRuns === 1 ? "run" : "runs"} (24h)
          {passPct !== null ? ` · ${passPct}% pass` : ""}
          {s?.queueP50Ms !== undefined ? ` · ${formatDurationMs(s.queueP50Ms, false)} queue p50` : ""}
          {s?.runP50Ms ? ` · ${formatDurationMs(s.runP50Ms, false)} run p50` : ""}
        </span>
      ) : null}
      {errored > 0 && errorRate >= 0.05 ? (
        <span className="inline-flex items-center rounded-full bg-rose-50 px-2 py-0.5 font-medium text-rose-800 dark:bg-rose-950/40 dark:text-rose-300">
          {errored} errored
        </span>
      ) : null}
      {disk.low ? (
        <span
          className={
            disk.crit
              ? "inline-flex items-center rounded-full bg-rose-50 px-2 py-0.5 font-medium text-rose-800 dark:bg-rose-950/40 dark:text-rose-300"
              : "inline-flex items-center rounded-full bg-amber-50 px-2 py-0.5 font-medium text-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
          }
        >
          Low disk: {formatByteSize(disk.freeBytes)} free
        </span>
      ) : null}
    </div>
  );
}

function formatBucketLabel(iso: string | undefined, window: RunnerStatsWindow): string {
  if (!iso) {
    return "";
  }
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) {
    return iso;
  }
  if (window === "24h") {
    return dt.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  }
  return dt.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function ThroughputChartCard({
  buckets,
  window
}: {
  buckets: RunnerStatsBucket[];
  window: RunnerStatsWindow;
}) {
  if (buckets.length === 0) {
    return null;
  }
  const maxRuns = Math.max(1, ...buckets.map((b) => b.totalRuns ?? 0));
  const firstLabel = formatBucketLabel(buckets[0]?.bucketStart, window);
  const midLabel = formatBucketLabel(buckets[Math.floor(buckets.length / 2)]?.bucketStart, window);
  const lastLabel = formatBucketLabel(buckets[buckets.length - 1]?.bucketStart, window);

  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
            Throughput ({window === "24h" ? "hourly" : "daily"})
          </h2>
          <p className="text-xs tabular-nums text-slate-500 dark:text-zinc-400">
            Peak {maxRuns} {maxRuns === 1 ? "run" : "runs"}/{window === "24h" ? "hr" : "day"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 dark:text-zinc-400">
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="h-2 w-2 rounded-xs bg-emerald-500" />
            Passed
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="h-2 w-2 rounded-xs bg-rose-500" />
            Failed
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="h-2 w-2 rounded-xs bg-amber-500" />
            Errored
          </span>
        </div>
      </div>

      <div
        aria-label="Runner throughput chart"
        className="flex h-28 items-end gap-1 rounded-md border border-slate-200/80 bg-slate-50/70 px-2.5 py-2 sm:h-32 dark:border-zinc-800 dark:bg-zinc-950/60"
      >
        {buckets.map((b) => {
          const total = b.totalRuns ?? 0;
          const passed = b.passedRuns ?? 0;
          const failed = b.failedRuns ?? 0;
          const errored = b.erroredRuns ?? 0;
          const other = Math.max(0, total - passed - failed - errored);
          const heightPct = total === 0 ? 3 : Math.max(8, Math.round((total / maxRuns) * 100));
          const title = `${formatBucketLabel(b.bucketStart, window)}: ${total} runs (${passed} passed, ${failed} failed, ${errored} errored)${b.queueP50Ms ? ` · queue p50 ${formatDurationMs(b.queueP50Ms, false)}` : ""}`;
          return (
            <div
              className="flex h-full flex-1 flex-col justify-end"
              key={b.bucketStart ?? title}
              title={title}
            >
              {total === 0 ? (
                <div className="h-[2px] w-full rounded-sm bg-slate-200 dark:bg-zinc-800" />
              ) : (
                <div
                  className="flex w-full flex-col-reverse overflow-hidden rounded-sm"
                  style={{ height: `${heightPct}%` }}
                >
                  {passed > 0 ? (
                    <div
                      className="w-full bg-emerald-500/85 dark:bg-emerald-500/75"
                      style={{ flexGrow: passed }}
                    />
                  ) : null}
                  {other > 0 ? (
                    <div
                      className="w-full bg-slate-400/70 dark:bg-zinc-600"
                      style={{ flexGrow: other }}
                    />
                  ) : null}
                  {errored > 0 ? (
                    <div className="w-full bg-amber-500/90" style={{ flexGrow: errored }} />
                  ) : null}
                  {failed > 0 ? (
                    <div className="w-full bg-rose-500/90" style={{ flexGrow: failed }} />
                  ) : null}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="mt-1.5 flex items-center justify-between text-[11px] tabular-nums text-slate-500 dark:text-zinc-400">
        <span>{firstLabel}</span>
        <span>{midLabel}</span>
        <span>{lastLabel}</span>
      </div>
    </section>
  );
}

function PerWorkflowBreakdown({ workflows }: { workflows: RunnerWorkflowStat[] }) {
  if (workflows.length === 0) {
    return null;
  }

  return (
    <section className="rounded-lg border border-slate-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
      <div className="border-b border-slate-200 px-4 py-3 dark:border-zinc-800">
        <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
          By workflow ({workflows.length})
        </h2>
      </div>

      <ul className="divide-y divide-slate-100 sm:hidden dark:divide-zinc-800/80">
        {workflows.map((w) => (
          <li className="grid gap-2 px-4 py-3" key={w.workflowId}>
            <div className="flex items-start justify-between gap-2">
              <span className="break-all font-mono text-xs font-medium text-zinc-950 dark:text-zinc-50">
                {w.workflowId}
              </span>
              <span className="shrink-0 text-xs tabular-nums text-slate-600 dark:text-zinc-400">
                <span className="font-medium text-emerald-700 dark:text-emerald-400">
                  {w.passedRuns ?? 0} ok
                </span>
                {(w.failedRuns ?? 0) > 0 ? (
                  <>
                    {" · "}
                    <span className="font-medium text-rose-700 dark:text-rose-400">
                      {w.failedRuns} fail
                    </span>
                  </>
                ) : null}
                {(w.erroredRuns ?? 0) > 0 ? (
                  <>
                    {" · "}
                    <span className="font-medium text-amber-700 dark:text-amber-400">
                      {w.erroredRuns} err
                    </span>
                  </>
                ) : null}
              </span>
            </div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs tabular-nums">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-500 dark:text-zinc-400">Runs</dt>
                <dd className="font-medium text-zinc-900 dark:text-zinc-100">{w.totalRuns ?? 0}</dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-500 dark:text-zinc-400">Queue p50</dt>
                <dd className="text-slate-700 dark:text-zinc-300">
                  {formatDurationMs(w.queueP50Ms, false) || "0s"}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-500 dark:text-zinc-400">Run p50 / p95</dt>
                <dd className="text-zinc-900 dark:text-zinc-100">
                  {formatDurationMs(w.runP50Ms, false) || "0s"} /{" "}
                  {formatDurationMs(w.runP95Ms, false) || "0s"}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-500 dark:text-zinc-400">Busy</dt>
                <dd className="text-slate-700 dark:text-zinc-300">
                  {formatDurationMs(w.totalExecMs, false) || "0s"}
                </dd>
              </div>
            </dl>
          </li>
        ))}
      </ul>

      <div className="hidden overflow-x-auto sm:block">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-medium text-slate-500 dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-400">
            <tr>
              <th className="px-4 py-2">Workflow</th>
              <th className="px-3 py-2 text-right">Runs</th>
              <th className="px-3 py-2 text-right">Pass / Fail / Err</th>
              <th className="px-3 py-2 text-right">Queue p50</th>
              <th className="px-3 py-2 text-right">Run p50</th>
              <th className="px-3 py-2 text-right">Run p95</th>
              <th className="px-4 py-2 text-right">Busy</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 tabular-nums dark:divide-zinc-800/80">
            {workflows.map((w) => (
              <tr key={w.workflowId}>
                <td className="px-4 py-2.5 font-mono text-xs text-zinc-900 dark:text-zinc-100">
                  {w.workflowId}
                </td>
                <td className="px-3 py-2.5 text-right text-slate-700 dark:text-zinc-300">
                  {w.totalRuns ?? 0}
                </td>
                <td className="px-3 py-2.5 text-right text-xs text-slate-600 dark:text-zinc-400">
                  <span className="text-emerald-700 dark:text-emerald-400">
                    {w.passedRuns ?? 0}
                  </span>
                  {" / "}
                  <span className={(w.failedRuns ?? 0) > 0 ? "text-rose-700 dark:text-rose-400" : ""}>
                    {w.failedRuns ?? 0}
                  </span>
                  {" / "}
                  <span
                    className={(w.erroredRuns ?? 0) > 0 ? "text-amber-700 dark:text-amber-400" : ""}
                  >
                    {w.erroredRuns ?? 0}
                  </span>
                </td>
                <td className="px-3 py-2.5 text-right text-slate-600 dark:text-zinc-400">
                  {formatDurationMs(w.queueP50Ms, false) || "0s"}
                </td>
                <td className="px-3 py-2.5 text-right font-medium text-zinc-900 dark:text-zinc-100">
                  {formatDurationMs(w.runP50Ms, false) || "0s"}
                </td>
                <td className="px-3 py-2.5 text-right text-slate-600 dark:text-zinc-400">
                  {formatDurationMs(w.runP95Ms, false) || "0s"}
                </td>
                <td className="px-4 py-2.5 text-right text-slate-600 dark:text-zinc-400">
                  {formatDurationMs(w.totalExecMs, false) || "0s"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function RunnerPoolAssignmentsCard({ runner }: { runner: Runner }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const account = runner.account ?? "";
  const runnerId = runner.id ?? "";
  const manageable = runner.manageable !== false;
  const [sliceInput, setSliceInput] = useState("");
  const sliceRef = parseSliceTarget(sliceInput);

  const canManageAccountPool = Boolean(
    manageable &&
      account &&
      runnerId &&
      typeof api.setAccountRunnerPool === "function"
  );
  const canManageSlicePool = Boolean(
    manageable &&
      runnerId &&
      typeof api.setSliceRunnerPool === "function"
  );

  const accountPoolQuery = useQuery({
    ...accountRunnerPoolQuery(api, account),
    enabled: Boolean(account && typeof api.getAccountRunnerPool === "function")
  });

  const poolAccounts = runner.poolAccounts ?? [];
  const poolSlices = runner.poolSlices ?? [];
  const inOwnAccountPool =
    Boolean(account && runnerId) &&
    (poolAccounts.includes(account) ||
      (accountPoolQuery.data?.runnerIds ?? []).includes(runnerId));

  const invalidatePools = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: runnersKey }),
      queryClient.invalidateQueries({ queryKey: sliceRefKeyPrefix }),
      ...(account
        ? [queryClient.invalidateQueries({ queryKey: accountRunnerPoolKey(account) })]
        : [])
    ]);
  };

  const toggleAccountPool = useMutation({
    mutationFn: (add: boolean) =>
      api.setAccountRunnerPool({
        account,
        runnerId,
        ...(add ? { add: true } : { remove: true })
      }),
    onSuccess: invalidatePools
  });

  const addSlicePool = useMutation({
    mutationFn: (slice: SliceRef) =>
      api.setSliceRunnerPool({ runnerId, slice, add: true }),
    onSuccess: async () => {
      setSliceInput("");
      await invalidatePools();
    }
  });

  const removeSlicePool = useMutation({
    mutationFn: (slice: SliceRef) =>
      api.setSliceRunnerPool({ runnerId, slice, remove: true }),
    onSuccess: invalidatePools
  });

  if (
    poolAccounts.length === 0 &&
    poolSlices.length === 0 &&
    !canManageAccountPool &&
    !canManageSlicePool
  ) {
    return null;
  }

  const label = runnerName(runner);
  const mutationError =
    toggleAccountPool.error ?? addSlicePool.error ?? removeSlicePool.error;

  function handleAssignSlice(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sliceRef) {
      addSlicePool.mutate(sliceRef);
    }
  }

  return (
    <section
      aria-label="Runner pool assignments"
      className="rounded-lg border border-slate-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
          Pool assignments
        </h2>
        {canManageAccountPool ? (
          <Button
            disabled={toggleAccountPool.isPending}
            onClick={() => toggleAccountPool.mutate(!inOwnAccountPool)}
            size="xs"
            type="button"
            variant={inOwnAccountPool ? "ghost" : "secondary"}
          >
            {toggleAccountPool.isPending
              ? "Updating…"
              : inOwnAccountPool
                ? `Remove from @${account} pool`
                : `Add to @${account} default pool`}
          </Button>
        ) : null}
      </div>

      <div className="mt-3 grid gap-3 text-xs text-slate-600 dark:text-zinc-400 sm:grid-cols-2">
        <div>
          <p className="font-medium text-zinc-800 dark:text-zinc-200">Account pools</p>
          {poolAccounts.length > 0 ? (
            <ul className="mt-1.5 flex flex-wrap gap-1.5">
              {poolAccounts.map((acct) => (
                <li key={acct}>
                  <Link
                    className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-zinc-800 hover:underline dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
                    params={{ account: acct }}
                    search={{ tab: "runners" }}
                    to="/accounts/$account"
                  >
                    @{acct}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1">Not in any account default pool.</p>
          )}
        </div>

        <div>
          <p className="font-medium text-zinc-800 dark:text-zinc-200">Slice pool overrides</p>
          {poolSlices.length > 0 ? (
            <ul className="mt-1.5 flex flex-wrap gap-1.5">
              {poolSlices.map((ref) => {
                const sliceLabel = `${ref.account}/${ref.slice}`;
                return (
                  <li
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-zinc-800 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
                    key={sliceLabel}
                  >
                    <span>{sliceLabel}</span>
                    {canManageSlicePool ? (
                      <button
                        aria-label={`Remove ${label} from slice pool ${sliceLabel}`}
                        className="ml-0.5 text-slate-500 hover:text-rose-700 dark:text-zinc-400 dark:hover:text-rose-300"
                        disabled={removeSlicePool.isPending}
                        onClick={() => removeSlicePool.mutate(ref)}
                        type="button"
                      >
                        ×
                      </button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="mt-1">No slice overrides assigned.</p>
          )}

          {canManageSlicePool ? (
            <form className="mt-2 flex flex-wrap items-center gap-2" onSubmit={handleAssignSlice}>
              <Input
                aria-label="Slice pool override"
                className="h-8 max-w-[14rem] px-2 font-mono text-xs"
                onChange={(event) => setSliceInput(event.target.value)}
                placeholder="account/slice"
                value={sliceInput}
              />
              <Button
                disabled={addSlicePool.isPending || !sliceRef}
                size="xs"
                type="submit"
                variant="secondary"
              >
                {addSlicePool.isPending ? "Assigning…" : "Assign slice pool"}
              </Button>
            </form>
          ) : null}
        </div>
      </div>

      {mutationError ? (
        <p className="mt-2 text-xs text-rose-700 dark:text-rose-300" role="alert">
          {getErrorMessage(mutationError)}
        </p>
      ) : null}
    </section>
  );
}

export function RunnerStatsView({
  data,
  window
}: {
  data: GetRunnerStatsResponse;
  window: RunnerStatsWindow;
}) {
  const runner = data.runner;
  const summary = data.summary;
  const workflows = data.workflows ?? [];
  const buckets = data.buckets ?? [];
  const recentRuns = data.recentRuns ?? [];
  const passPct = passRatePercent(summary);
  const uptime = formatUptimeSeconds(runner?.metadata?.uptimeSeconds);
  const slots = runner?.metadata?.concurrency ?? 0;
  const running = summary?.runningRuns ?? 0;
  const queued = summary?.queuedRuns ?? 0;
  const disk = diskStatus(runner);
  const checkCache = formatRunnerCacheUsage(
    runner?.metadata?.checkCacheUsedBytes,
    runner?.metadata?.checkCacheMaxBytes
  );
  const builderCache = formatRunnerCacheUsage(
    runner?.metadata?.builderCacheUsedBytes,
    runner?.metadata?.builderCacheMaxBytes
  );

  return (
    <div className="grid gap-6">
      {runner ? (
        <section className="rounded-lg border border-slate-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-600 dark:text-zinc-400">
            {runner.version ? <span className="font-mono">v{runner.version}</span> : null}
            {uptime ? <span>Uptime {uptime}</span> : null}
            <span>
              {runner.status === "online"
                ? "Connected"
                : runner.lastSeenAt
                  ? `Last seen ${formatRelativeTime(runner.lastSeenAt)}`
                  : "Offline"}
            </span>
            {running > 0 ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 font-medium text-sky-800 dark:bg-sky-950/50 dark:text-sky-300">
                <span aria-hidden="true" className="h-1.5 w-1.5 animate-pulse rounded-full bg-sky-500" />
                {slots > 0 ? `${running}/${slots} busy` : `${running} running`}
              </span>
            ) : null}
            {queued > 0 ? (
              <span className="inline-flex items-center rounded-full bg-amber-50 px-2 py-0.5 font-medium text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                {queued} queued
              </span>
            ) : null}
            {disk.low ? (
              <span
                className={
                  disk.crit
                    ? "inline-flex items-center rounded-full bg-rose-50 px-2 py-0.5 font-medium text-rose-800 dark:bg-rose-950/40 dark:text-rose-300"
                    : "inline-flex items-center rounded-full bg-amber-50 px-2 py-0.5 font-medium text-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
                }
              >
                Low disk: {formatByteSize(disk.freeBytes)} free
              </span>
            ) : null}
          </div>
          <RunnerSpecBadges runner={runner} />
          {checkCache || builderCache ? (
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-slate-100 pt-3 text-xs sm:grid-cols-4 dark:border-zinc-800/80">
              {checkCache ? <RunnerCacheSpecItem cache={checkCache} label="Check cache" /> : null}
              {builderCache ? (
                <RunnerCacheSpecItem cache={builderCache} label="Builder cache" />
              ) : null}
            </dl>
          ) : null}
        </section>
      ) : null}

      {runner ? <RunnerPoolAssignmentsCard runner={runner} /> : null}

      {!summary || (summary.totalRuns ?? 0) === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 bg-white px-4 py-8 text-center text-sm text-slate-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
          No workflow runs recorded on this runner in the last {window}.
        </div>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
              <dt className="text-xs text-slate-500 dark:text-zinc-400">Runs ({window})</dt>
              <dd className="mt-1 text-2xl font-semibold tabular-nums text-zinc-950 dark:text-zinc-50">
                {summary.totalRuns ?? 0}
              </dd>
              <p className="mt-1 text-xs tabular-nums text-slate-500 dark:text-zinc-400">
                {summary.passedRuns ?? 0} ok · {summary.failedRuns ?? 0} fail
                {(summary.erroredRuns ?? 0) > 0 ? ` · ${summary.erroredRuns} err` : ""}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
              <dt className="text-xs text-slate-500 dark:text-zinc-400">Pass rate</dt>
              <dd className="mt-1 text-2xl font-semibold tabular-nums text-zinc-950 dark:text-zinc-50">
                {passPct !== null ? `${passPct}%` : "—"}
              </dd>
              <p className="mt-1 text-xs tabular-nums text-slate-500 dark:text-zinc-400">
                Busy {formatDurationMs(summary.totalExecMs, false) || "0s"}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
              <dt className="text-xs text-slate-500 dark:text-zinc-400">Queue latency p50</dt>
              <dd className="mt-1 text-2xl font-semibold tabular-nums text-zinc-950 dark:text-zinc-50">
                {formatDurationMs(summary.queueP50Ms, false) || "0s"}
              </dd>
              <p className="mt-1 text-xs tabular-nums text-slate-500 dark:text-zinc-400">
                p95 {formatDurationMs(summary.queueP95Ms, false) || "0s"} · avg{" "}
                {formatDurationMs(summary.queueMeanMs, false) || "0s"}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
              <dt className="text-xs text-slate-500 dark:text-zinc-400">Run duration p50</dt>
              <dd className="mt-1 text-2xl font-semibold tabular-nums text-zinc-950 dark:text-zinc-50">
                {formatDurationMs(summary.runP50Ms, false) || "0s"}
              </dd>
              <p className="mt-1 text-xs tabular-nums text-slate-500 dark:text-zinc-400">
                p95 {formatDurationMs(summary.runP95Ms, false) || "0s"} · e2e{" "}
                {formatDurationMs(summary.totalP50Ms, false) || "0s"}
              </p>
            </div>
          </dl>

          <ThroughputChartCard buckets={buckets} window={window} />

          <PerWorkflowBreakdown workflows={workflows} />

          {recentRuns.length > 0 ? (
            <section className="rounded-lg border border-slate-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
              <div className="border-b border-slate-200 px-4 py-3 dark:border-zinc-800">
                <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                  Recent runs ({recentRuns.length})
                </h2>
              </div>
              <ul className="divide-y divide-slate-100 text-xs dark:divide-zinc-800/80">
                {recentRuns.map((run) => (
                  <li
                    className="flex flex-col gap-1 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3"
                    key={run.id}
                  >
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <StatusBadge run={run} />
                      {run.id ? (
                        <Link
                          className="min-w-0 truncate font-mono text-xs font-medium text-zinc-900 underline-offset-2 hover:text-sky-700 hover:underline dark:text-zinc-100 dark:hover:text-sky-300"
                          params={{ runId: run.id }}
                          to="/runs/$runId"
                        >
                          {run.workflowId || run.id}
                        </Link>
                      ) : (
                        <span className="min-w-0 truncate font-mono text-xs text-zinc-900 dark:text-zinc-100">
                          {run.workflowId}
                        </span>
                      )}
                      {run.changesetId ? (
                        <Link
                          className="shrink-0 font-mono text-xs text-sky-700 underline decoration-sky-300 underline-offset-2 hover:decoration-sky-700 dark:text-sky-300"
                          params={{ id: shortChangesetId(run.changesetId) || run.changesetId }}
                          to="/cs/$id"
                        >
                          {shortChangesetId(run.changesetId) || run.changesetId}
                        </Link>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 items-center gap-2.5 text-xs tabular-nums text-slate-500 dark:text-zinc-400">
                      <span>
                        queue {formatDurationMs(run.queueMs, false) || "0s"} · run{" "}
                        {formatDurationMs(run.durationMs, false) || "0s"}
                        {run.createdAt ? ` · ${formatRelativeTime(run.createdAt)}` : ""}
                      </span>
                      {run.id ? (
                        <Link
                          className="font-medium text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
                          params={{ runId: run.id }}
                          to="/runs/$runId"
                        >
                          Open run ↗
                        </Link>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}
