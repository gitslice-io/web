import { cn } from "../../lib/cn";
import type { PatchsetRunStats, RunTimingStats } from "../../lib/runStats";

export function RunStatsBadges({
  stats,
  compact = false
}: {
  stats: RunTimingStats;
  compact?: boolean;
}) {
  if (!stats.runLabel && !stats.queueLabel && !stats.cacheBadge) {
    return null;
  }

  return (
    <span
      className="inline-flex flex-wrap items-center gap-1.5 text-xs"
      title={stats.tooltip || undefined}
    >
      {stats.runLabel ? (
        <span
          className={cn(
            "font-mono tabular-nums text-slate-600 dark:text-zinc-300",
            compact ? "text-[11px]" : "text-xs"
          )}
          data-testid="run-duration"
        >
          {stats.runLabel}
        </span>
      ) : null}
      {stats.queueLabel ? (
        <span
          className={cn(
            "font-mono tabular-nums text-slate-500 dark:text-zinc-400",
            compact ? "text-[11px]" : "text-xs"
          )}
          data-testid="run-queue-wait"
        >
          {stats.queueLabel}
        </span>
      ) : null}
      {stats.cacheBadge ? (
        <span
          className={cn(
            "rounded border px-1.5 py-0.5 font-mono text-[11px] font-medium leading-none",
            stats.cacheBadge.tone === "warm" &&
              "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300",
            stats.cacheBadge.tone === "partial" &&
              "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300",
            stats.cacheBadge.tone === "cold" &&
              "border-slate-200 bg-slate-50 text-slate-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-400"
          )}
          data-testid="run-cache-badge"
          title={stats.cacheBadge.title}
        >
          {stats.cacheBadge.label}
        </span>
      ) : null}
    </span>
  );
}

export function PatchsetStatsPills({ stats }: { stats: PatchsetRunStats }) {
  const hasCacheRate = stats.cacheRatePct !== null && stats.cacheTotal > 0;
  const hasImageCacheOnly = !hasCacheRate && stats.imageCachedCount > 0;
  if (!stats.wallLabel && !hasCacheRate && !hasImageCacheOnly) {
    return null;
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-1.5" data-testid="patchset-run-stats">
      {stats.wallLabel ? (
        <span
          className="rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-slate-600 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300"
          title={
            stats.slowestName
              ? `Total CI wall-clock time · Slowest: ${stats.slowestName} (${stats.slowestLabel})`
              : "Total CI wall-clock time"
          }
        >
          {stats.wallLabel}
        </span>
      ) : null}
      {hasCacheRate ? (
        <span
          className={cn(
            "rounded-md border px-1.5 py-0.5 font-mono text-[11px] tabular-nums font-medium",
            stats.cacheRatePct! >= 80
              ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
              : stats.cacheRatePct! >= 40
                ? "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300"
                : "border-slate-200 bg-slate-50 text-slate-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-400"
          )}
          title={`${stats.cacheHits} of ${stats.cacheTotal} declared container cache mounts started warm`}
        >
          cache {stats.cacheHits}/{stats.cacheTotal} ({stats.cacheRatePct}%)
        </span>
      ) : hasImageCacheOnly ? (
        <span
          className="rounded-md border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 font-mono text-[11px] font-medium text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
          title={`${stats.imageCachedCount} workflow image${stats.imageCachedCount === 1 ? "" : "s"} reused from cache`}
        >
          {stats.imageCachedCount} image{stats.imageCachedCount === 1 ? "" : "s"} cached
        </span>
      ) : null}
    </span>
  );
}
