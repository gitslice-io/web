import { useEffect, useState, useSyncExternalStore } from "react";

import type { CheckRun } from "../../api/types";
import {
  checkStatusClass,
  checkStatusDotClass,
  formatProvenanceLabel,
  humanizeCheckStatus,
  isUserUploadedProvenance,
  normalizeCheckStatus,
  normalizeProvenance
} from "../../lib/checkStatus";
import { cn } from "../../lib/cn";
import { formatDurationMs } from "../../lib/runStats";
import { formatDuration, formatRelativeTime, parseTime } from "../../lib/time";

const noopSubscribe = () => () => undefined;

function useInBrowser(): boolean {
  return useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false
  );
}

/**
 * SSR-safe duration indicator.
 * - Completed runs render a deterministic duration on both SSR and client.
 * - Active runs avoid calling `Date.now()` during SSR/hydration and tick once per
 *   second in the browser after mount so there is never a React hydration mismatch.
 */
export function LiveElapsedDuration({
  active,
  className,
  durationMs,
  end,
  start
}: {
  active: boolean;
  className?: string;
  durationMs?: number | string | bigint;
  end?: string | Date | null;
  start?: string | Date | null;
}) {
  const inBrowser = useInBrowser();
  const [nowMs, setNowMs] = useState<number | null>(null);

  const hasEnd = Boolean(parseTime(end));
  const hasStart = Boolean(parseTime(start));
  const shouldTick = inBrowser && active && !hasEnd && hasStart;

  useEffect(() => {
    if (!shouldTick) {
      setNowMs(null);
      return;
    }
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [shouldTick]);

  let label = "";
  const numericDuration =
    typeof durationMs === "bigint"
      ? Number(durationMs)
      : typeof durationMs === "string"
        ? Number(durationMs)
        : typeof durationMs === "number"
          ? durationMs
          : 0;

  if (!active && Number.isFinite(numericDuration) && numericDuration > 0) {
    label = formatDurationMs(numericDuration, false);
  } else if (hasStart && hasEnd) {
    label = formatDuration(start, end, false);
  } else if (shouldTick && nowMs !== null) {
    label = formatDuration(start, null, true, new Date(nowMs));
  }

  if (!label) {
    return null;
  }

  return (
    <span
      className={cn("font-mono tabular-nums", className)}
      data-testid="live-elapsed-duration"
    >
      {label}
    </span>
  );
}

export function downloadTextFile(content: string, filename: string): void {
  if (typeof document === "undefined" || typeof URL === "undefined" || !URL.createObjectURL) {
    return;
  }
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  try {
    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function CheckStatusBadge({ status }: { status?: string }) {
  const normalized = normalizeCheckStatus(status);
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-semibold md:py-1 md:text-xs",
        checkStatusClass(normalized)
      )}
      title={normalized}
    >
      <span aria-hidden className={cn("h-1.5 w-1.5 rounded-full", checkStatusDotClass(normalized))} />
      {humanizeCheckStatus(normalized)}
    </span>
  );
}

export function ProvenanceTag({ provenance }: { provenance?: string }) {
  const normalized = normalizeProvenance(provenance);
  const userUploaded = isUserUploadedProvenance(provenance);
  return (
    <span
      className={cn(
        "rounded-md border px-2 py-0.5 text-[11px] font-semibold tracking-normal md:py-1 md:text-xs",
        userUploaded
          ? "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200"
          : "border-slate-200 bg-white text-slate-600 uppercase dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400"
      )}
      title={
        userUploaded
          ? "User-uploaded local container run (ran locally via .gitslice/Dockerfile)"
          : `provenance: ${normalized}`
      }
    >
      {formatProvenanceLabel(provenance)}
    </span>
  );
}

export function queuedOfflineDaemonMessage(run: CheckRun) {
  if (
    normalizeCheckStatus(run.status) !== "queued" ||
    !run.daemonId ||
    run.daemonOnline ||
    !run.daemonLastSeenAt
  ) {
    return "";
  }
  const daemon = run.daemonName || run.daemonId;
  return `Waiting for ${daemon}, offline, last seen ${formatRelativeTime(run.daemonLastSeenAt)}`;
}
