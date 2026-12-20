import type { AutomationRun, CheckRun } from "../../api/types";
import type { RunMetrics } from "../../gen/proto/core/v1/common_pb";
import { isTerminalCheckStatus } from "../../lib/checkStatus";
import { parseTime } from "../../lib/time";
import { isFinalAutomationStatus } from "../../components/automations/AutomationRunLog";

export type RunMetricsLike = Partial<{
  setupMs: number | string | bigint;
  runMs: number | string | bigint;
  imageCached: boolean;
  cacheHits: number;
  cacheMisses: number;
  runtime: string;
}> | RunMetrics;

export interface RunCacheBadge {
  label: string;
  title: string;
  tone: "warm" | "partial" | "cold";
}

export interface RunTimingStats {
  runMs: number | null;
  runLabel: string;
  queueMs: number | null;
  queueLabel: string;
  active: boolean;
  cacheBadge: RunCacheBadge | null;
  tooltip: string;
}

export interface PatchsetRunStats {
  wallMs: number | null;
  wallLabel: string;
  active: boolean;
  cacheHits: number;
  cacheTotal: number;
  cacheRatePct: number | null;
  imageCachedCount: number;
  slowestName: string;
  slowestLabel: string;
}

const MIN_VISIBLE_QUEUE_MS = 2000;
const MIN_SLOWEST_CALLOUT_MS = 5000;

function toNonNegativeNumber(v: number | string | bigint | undefined | null): number {
  if (typeof v === "bigint") {
    return v > 0n ? Number(v) : 0;
  }
  if (typeof v === "number") {
    return Number.isFinite(v) && v > 0 ? v : 0;
  }
  if (typeof v === "string" && v.trim() !== "") {
    const parsed = Number(v);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }
  return 0;
}

/** Format a millisecond duration compactly: "450ms", "19s", "2m05s", "1h02m05s". */
export function formatDurationMs(ms: number, active = false): string {
  const clamped = Math.max(0, ms);
  const suffix = active ? "…" : "";
  if (clamped < 1000) {
    return `${Math.round(clamped)}ms${suffix}`;
  }
  const totalSec = Math.round(clamped / 1000);
  if (totalSec < 60) {
    return `${totalSec}s${suffix}`;
  }
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hours > 0) {
    return `${hours}h${String(mins).padStart(2, "0")}m${String(secs).padStart(2, "0")}s${suffix}`;
  }
  return `${mins}m${String(secs).padStart(2, "0")}s${suffix}`;
}

function isRunningStatus(status?: string): boolean {
  const s = (status ?? "").trim().toLowerCase();
  return s === "running" || s === "waiting";
}

function isQueuedStatus(status?: string): boolean {
  return (status ?? "").trim().toLowerCase() === "queued";
}

export function buildCacheBadge(metrics?: RunMetricsLike | null): RunCacheBadge | null {
  if (!metrics) {
    return null;
  }
  const hits = Math.max(0, Math.floor(toNonNegativeNumber(metrics.cacheHits)));
  const misses = Math.max(0, Math.floor(toNonNegativeNumber(metrics.cacheMisses)));
  const total = hits + misses;
  const imageCached = Boolean(metrics.imageCached);

  if (total > 0) {
    const pct = Math.round((hits / total) * 100);
    const titleParts = [`${hits}/${total} cache directories warm (${pct}%)`];
    if (imageCached) {
      titleParts.push("container image cached");
    }
    if (hits === total) {
      return {
        tone: "warm",
        label: total === 1 ? "cached" : `${hits}/${total} cached`,
        title: titleParts.join(" · ")
      };
    }
    if (hits > 0) {
      return {
        tone: "partial",
        label: `${hits}/${total} cached`,
        title: titleParts.join(" · ")
      };
    }
    return {
      tone: "cold",
      label: total === 1 ? "cold cache" : `0/${total} cached`,
      title: titleParts.join(" · ")
    };
  }
  if (imageCached) {
    return {
      tone: "warm",
      label: "image cached",
      title: "Container image reused from local cache"
    };
  }
  return null;
}

export function getRunTimingStats(
  input: {
    status?: string;
    createdAt?: string;
    startedAt?: string;
    finishedAt?: string;
    durationMs?: number | string | bigint;
    metrics?: RunMetricsLike | null;
  },
  now: Date = new Date()
): RunTimingStats {
  const created = parseTime(input.createdAt);
  const started = parseTime(input.startedAt);
  const finished = parseTime(input.finishedAt);
  const running = isRunningStatus(input.status);
  const queued = isQueuedStatus(input.status);

  let runMs: number | null = null;
  let activeRun = false;
  const recordedDuration = toNonNegativeNumber(input.durationMs);
  const setupMs = toNonNegativeNumber(input.metrics?.setupMs);
  const execMs = toNonNegativeNumber(input.metrics?.runMs);

  if (recordedDuration > 0 && !running && !queued) {
    runMs = recordedDuration;
  } else if (started && finished) {
    runMs = Math.max(0, finished.getTime() - started.getTime());
  } else if (started && running) {
    runMs = Math.max(0, now.getTime() - started.getTime());
    activeRun = true;
  } else if (!running && !queued && (setupMs > 0 || execMs > 0)) {
    runMs = setupMs + execMs;
  }

  let queueMs: number | null = null;
  let activeQueue = false;
  if (created && started) {
    queueMs = Math.max(0, started.getTime() - created.getTime());
  } else if (created && queued) {
    queueMs = Math.max(0, now.getTime() - created.getTime());
    activeQueue = true;
  }

  const runLabel = runMs !== null ? formatDurationMs(runMs, activeRun) : "";
  const queueLabel =
    queueMs !== null && queueMs >= MIN_VISIBLE_QUEUE_MS
      ? `queued ${formatDurationMs(queueMs, activeQueue)}`
      : "";

  const cacheBadge = buildCacheBadge(input.metrics);

  const tooltipParts: string[] = [];
  if (queueMs !== null && queueMs >= 500) {
    tooltipParts.push(`Queue: ${formatDurationMs(queueMs, activeQueue)}`);
  }
  if (setupMs > 0) {
    tooltipParts.push(
      `Setup: ${formatDurationMs(setupMs)}${input.metrics?.imageCached ? " (image cached)" : ""}`
    );
  } else if (input.metrics?.imageCached) {
    tooltipParts.push("Image: cached");
  }
  if (execMs > 0) {
    tooltipParts.push(`Exec: ${formatDurationMs(execMs)}`);
  } else if (runLabel) {
    tooltipParts.push(`Duration: ${runLabel}`);
  }
  if (cacheBadge) {
    tooltipParts.push(cacheBadge.title);
  }
  if (input.metrics?.runtime) {
    tooltipParts.push(`Runtime: ${input.metrics.runtime}`);
  }

  return {
    runMs,
    runLabel,
    queueMs,
    queueLabel,
    active: activeRun || activeQueue,
    cacheBadge,
    tooltip: tooltipParts.join(" · ")
  };
}

export function getMergedRunTimingStats(
  automation: AutomationRun,
  check: CheckRun,
  now: Date = new Date()
): RunTimingStats {
  const metrics = check.metrics ?? automation.metrics ?? null;
  const checkStatus = check.status || automation.status;
  return getRunTimingStats(
    {
      status: checkStatus,
      createdAt: check.createdAt || automation.createdAt,
      startedAt: check.startedAt || automation.startedAt,
      finishedAt: check.finishedAt || automation.finishedAt,
      durationMs: check.durationMs,
      metrics
    },
    now
  );
}

export function summarizePatchsetStats(
  groups: ReadonlyArray<{ automation: AutomationRun; checks: CheckRun[] }>,
  standaloneChecks: ReadonlyArray<CheckRun>,
  now: Date = new Date()
): PatchsetRunStats {
  let earliestStartMs: number | null = null;
  let latestEndMs: number | null = null;
  let anyActive = false;
  let cacheHits = 0;
  let cacheTotal = 0;
  let imageCachedCount = 0;
  let finishedCount = 0;
  let slowestMs = 0;
  let slowestName = "";

  const recordBounds = (
    createdAt?: string,
    startedAt?: string,
    finishedAt?: string,
    active = false
  ) => {
    const start = parseTime(createdAt) ?? parseTime(startedAt);
    if (start) {
      const ms = start.getTime();
      if (earliestStartMs === null || ms < earliestStartMs) {
        earliestStartMs = ms;
      }
    }
    if (active) {
      anyActive = true;
      return;
    }
    const end = parseTime(finishedAt);
    if (end) {
      const ms = end.getTime();
      if (latestEndMs === null || ms > latestEndMs) {
        latestEndMs = ms;
      }
    }
  };

  const recordMetrics = (metrics?: RunMetricsLike | null) => {
    if (!metrics) {
      return;
    }
    const hits = Math.max(0, Math.floor(toNonNegativeNumber(metrics.cacheHits)));
    const misses = Math.max(0, Math.floor(toNonNegativeNumber(metrics.cacheMisses)));
    if (hits + misses > 0) {
      cacheHits += hits;
      cacheTotal += hits + misses;
    } else if (metrics.imageCached) {
      imageCachedCount += 1;
    }
  };

  const recordSlowest = (name: string, runMs: number | null, active: boolean) => {
    if (active || runMs === null || runMs <= 0) {
      return;
    }
    finishedCount += 1;
    if (runMs > slowestMs) {
      slowestMs = runMs;
      slowestName = name;
    }
  };

  for (const { automation, checks } of groups) {
    if (checks.length === 1 && automation.automationId && checks[0]?.checkName === automation.automationId) {
      const check = checks[0]!;
      const active = !isTerminalCheckStatus(check.status) || !isFinalAutomationStatus(automation.status);
      recordBounds(
        check.createdAt || automation.createdAt,
        check.startedAt || automation.startedAt,
        check.finishedAt || automation.finishedAt,
        active
      );
      recordMetrics(check.metrics ?? automation.metrics);
      const stats = getMergedRunTimingStats(automation, check, now);
      recordSlowest(automation.automationId || check.checkName || "", stats.runMs, active);
      continue;
    }

    const autoActive = !isFinalAutomationStatus(automation.status);
    recordBounds(automation.createdAt, automation.startedAt, automation.finishedAt, autoActive);
    if (checks.length === 0) {
      recordMetrics(automation.metrics);
      const stats = getRunTimingStats(automation, now);
      recordSlowest(automation.automationId || "", stats.runMs, autoActive);
      continue;
    }

    let anyCheckHasMetrics = false;
    for (const check of checks) {
      const checkActive = !isTerminalCheckStatus(check.status);
      recordBounds(check.createdAt, check.startedAt, check.finishedAt, checkActive);
      if (check.metrics) {
        anyCheckHasMetrics = true;
        recordMetrics(check.metrics);
      }
      const stats = getRunTimingStats(check, now);
      recordSlowest(check.checkName || "", stats.runMs, checkActive);
    }
    if (!anyCheckHasMetrics) {
      recordMetrics(automation.metrics);
    }
  }

  for (const check of standaloneChecks) {
    const checkActive = !isTerminalCheckStatus(check.status);
    recordBounds(check.createdAt, check.startedAt, check.finishedAt, checkActive);
    recordMetrics(check.metrics);
    const stats = getRunTimingStats(check, now);
    recordSlowest(check.checkName || "", stats.runMs, checkActive);
  }

  let wallMs: number | null = null;
  if (earliestStartMs !== null) {
    const endMs = anyActive ? now.getTime() : latestEndMs;
    if (endMs !== null && endMs >= earliestStartMs) {
      wallMs = endMs - earliestStartMs;
    }
  }

  const wallLabel = wallMs !== null ? formatDurationMs(wallMs, anyActive) : "";
  const cacheRatePct = cacheTotal > 0 ? Math.round((cacheHits / cacheTotal) * 100) : null;
  const showSlowest = finishedCount >= 2 && slowestMs >= MIN_SLOWEST_CALLOUT_MS && Boolean(slowestName);

  return {
    wallMs,
    wallLabel,
    active: anyActive,
    cacheHits,
    cacheTotal,
    cacheRatePct,
    imageCachedCount,
    slowestName: showSlowest ? slowestName : "",
    slowestLabel: showSlowest ? formatDurationMs(slowestMs) : ""
  };
}
