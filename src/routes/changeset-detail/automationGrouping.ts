import type { CheckRun, AutomationRun } from "../../api/types";
import { sortCheckRuns } from "../../lib/checkStatus";

export interface AutomationGroup {
  checks: CheckRun[];
  automation: AutomationRun;
  previousRuns: AutomationRun[];
}

export interface GroupedAutomation {
  primaryAutomations: AutomationGroup[];
  skippedAutomations: AutomationRun[];
  standaloneChecks: CheckRun[];
  activeCheckRuns: CheckRun[];
}

const finalAutomationStatuses = new Set(["succeeded", "failed", "errored", "canceled", "timed_out"]);

function automationPriority(status?: string): number {
  const s = (status ?? "queued").toLowerCase();
  if (s === "failed" || s === "errored" || s === "timed_out") return 0;
  if (!finalAutomationStatuses.has(s)) return 1;
  if (s === "succeeded") return 2;
  return 3;
}

function parseRerunEvent(eventId?: string): { base: string; rerun: number } | null {
  const raw = (eventId ?? "").trim();
  if (!raw) return null;
  const idx = raw.indexOf(".rerun.");
  if (idx === -1) {
    return { base: raw, rerun: 0 };
  }
  const n = Number.parseInt(raw.slice(idx + ".rerun.".length), 10);
  if (!Number.isFinite(n) || n < 0) {
    return { base: raw, rerun: 0 };
  }
  return { base: raw.slice(0, idx), rerun: n };
}

function parseTimestampMs(value?: string): number {
  if (!value) return Number.NaN;
  return Date.parse(value);
}

/**
 * Orders two runs for the same automation newest-first:
 * 1. If they share the same base eventId (e.g. `evt_1` vs `evt_1.rerun.1`), higher rerun index wins.
 * 2. Newer `createdAt` timestamp wins.
 * 3. Original API order (ListAutomationRuns returns newest first) breaks ties.
 */
function compareRunsNewestFirst(
  a: { run: AutomationRun; index: number },
  b: { run: AutomationRun; index: number }
): number {
  const evA = parseRerunEvent(a.run.eventId);
  const evB = parseRerunEvent(b.run.eventId);
  if (evA && evB && evA.base === evB.base && evA.rerun !== evB.rerun) {
    return evB.rerun - evA.rerun;
  }
  const tsA = parseTimestampMs(a.run.createdAt);
  const tsB = parseTimestampMs(b.run.createdAt);
  const hasA = Number.isFinite(tsA);
  const hasB = Number.isFinite(tsB);
  if (hasA && hasB && tsA !== tsB) {
    return tsB - tsA;
  }
  if (hasA !== hasB) {
    return hasA ? -1 : 1;
  }
  return a.index - b.index;
}

function deduplicateAutomationRuns(
  runs: readonly AutomationRun[]
): Array<{ latest: AutomationRun; previousRuns: AutomationRun[] }> {
  const buckets = new Map<string, Array<{ run: AutomationRun; index: number }>>();
  const order: string[] = [];

  runs.forEach((run, index) => {
    const autoId = (run.automationId ?? "").trim();
    const key = autoId
      ? `${autoId}\u0000${(run.eventKind ?? "").trim()}`
      : `__anon:${run.id ?? index}`;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = [];
      buckets.set(key, bucket);
      order.push(key);
    }
    bucket.push({ run, index });
  });

  return order.map((key) => {
    const bucket = buckets.get(key)!;
    bucket.sort(compareRunsNewestFirst);
    return {
      latest: bucket[0]!.run,
      previousRuns: bucket.slice(1).map((item) => item.run)
    };
  });
}

/**
 * Groups a patchset's automation runs and check runs into an Automations-first view:
 * - Multiple attempts for the same (automationId, eventKind) on the patchset are
 *   collapsed so only the latest attempt drives status and readiness; earlier
 *   superseded runs are preserved in `previousRuns` for audit/log inspection.
 * - Checks whose automationRunId matches an active automation run are nested under
 *   that automation; checks belonging solely to superseded runs are excluded from
 *   active readiness and standalone checks.
 * - `action: "check"` automations that succeeded with 0 spawned checks (e.g. ancestor
 *   folder automations whose path filters matched nothing) are separated into
 *   `skippedAutomations` so they can be collapsed cleanly.
 * - Any check without a matching automation run stays in `standaloneChecks`.
 */
export function groupAutomationsAndChecks(
  automationRuns: AutomationRun[],
  checkRuns: CheckRun[],
  patchsetId: string
): GroupedAutomation {
  const relevantAutomations = automationRuns.filter(
    (run) => !run.patchsetId || run.patchsetId === patchsetId
  );
  const deduplicated = deduplicateAutomationRuns(relevantAutomations);

  const activeAutomationIds = new Set<string>();
  const supersededAutomationIds = new Set<string>();
  const automationByName = new Map<string, string>();
  for (const { latest, previousRuns } of deduplicated) {
    if (latest.id) {
      activeAutomationIds.add(latest.id);
    }
    if (latest.automationId && latest.id && !automationByName.has(latest.automationId)) {
      automationByName.set(latest.automationId, latest.id);
    }
    for (const prev of previousRuns) {
      if (prev.id && !activeAutomationIds.has(prev.id)) {
        supersededAutomationIds.add(prev.id);
      }
    }
  }

  const checksByAutomation = new Map<string, CheckRun[]>();
  const standaloneChecks: CheckRun[] = [];
  const activeCheckRuns: CheckRun[] = [];

  for (const check of checkRuns) {
    const parentId = check.automationRunId ?? "";
    if (parentId && supersededAutomationIds.has(parentId)) {
      continue;
    }
    activeCheckRuns.push(check);
    const matchedByName =
      !parentId && check.checkName ? (automationByName.get(check.checkName) ?? "") : "";
    const targetAutomationId =
      parentId && activeAutomationIds.has(parentId) ? parentId : matchedByName;
    if (targetAutomationId) {
      const bucket = checksByAutomation.get(targetAutomationId) ?? [];
      bucket.push(check);
      checksByAutomation.set(targetAutomationId, bucket);
    } else {
      standaloneChecks.push(check);
    }
  }

  const primaryAutomations: AutomationGroup[] = [];
  const skippedAutomations: AutomationRun[] = [];

  for (const { latest: automation, previousRuns } of deduplicated) {
    const id = automation.id ?? "";
    const checks = sortCheckRuns(checksByAutomation.get(id) ?? []);
    const status = (automation.status ?? "").toLowerCase();
    const isNoopCheckAutomation =
      automation.action === "check" && status === "succeeded" && checks.length === 0;

    if (isNoopCheckAutomation) {
      skippedAutomations.push(automation);
    } else {
      primaryAutomations.push({ automation, checks, previousRuns });
    }
  }

  primaryAutomations.sort(
    (a, b) => automationPriority(a.automation.status) - automationPriority(b.automation.status)
  );

  return {
    primaryAutomations,
    skippedAutomations,
    standaloneChecks: sortCheckRuns(standaloneChecks),
    activeCheckRuns
  };
}
