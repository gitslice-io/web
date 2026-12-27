import type { AutomationDefinition } from "../api/types";
import { normalizeRelativePath } from "./repoPaths";
import { parseTime } from "./time";

export type WorkflowCapabilityKind = "scheduled" | "manual" | "triggered" | "check";

export const WORKFLOW_RUN_STATUS_OPTIONS = [
  "queued",
  "running",
  "waiting",
  "succeeded",
  "failed",
  "errored",
  "canceled",
  "timed_out"
] as const;

export const WORKFLOW_RUN_EVENT_OPTIONS = [
  "manual",
  "schedule",
  "push",
  "tag.created",
  "changeset.created",
  "changeset.updated",
  "changeset.approved",
  "changeset.submitted",
  "changeset.abandoned",
  "changeset.mirrored",
  "check_run.completed",
  "issue.created",
  "issue.updated",
  "issue.commented",
  "issue.labeled",
  "issue.assigned",
  "issue.closed",
  "issue.reopened",
  "webhook"
] as const;

export interface WorkflowCapability {
  kind: WorkflowCapabilityKind;
  label: string;
}

const CHECK_ONLY_EVENTS = new Set(["changeset.created", "changeset.updated"]);
const NON_TRIGGERED_EVENTS = new Set([
  "manual",
  "schedule",
  "call",
  "changeset.created",
  "changeset.updated"
]);

export function isWorkflowDisabled(def: Pick<AutomationDefinition, "enabled">): boolean {
  return def.enabled === false;
}

export function isScheduledWorkflow(def: Pick<AutomationDefinition, "on" | "schedule">): boolean {
  return Boolean(def.schedule?.cron?.trim()) || (def.on ?? []).includes("schedule");
}

export function isManualWorkflow(def: Pick<AutomationDefinition, "on">): boolean {
  return (def.on ?? []).includes("manual");
}

export function isCheckWorkflow(
  def: Pick<AutomationDefinition, "action" | "checks" | "on" | "required" | "sourceOrigin">
): boolean {
  if (def.sourceOrigin === "checks" || def.action === "check" || Boolean(def.required)) {
    return true;
  }
  if ((def.checks ?? []).length > 0) {
    return true;
  }
  return (def.on ?? []).some((ev) => CHECK_ONLY_EVENTS.has(ev));
}

export function getTriggeredEvents(def: Pick<AutomationDefinition, "on">): string[] {
  return (def.on ?? []).filter((ev) => Boolean(ev) && !NON_TRIGGERED_EVENTS.has(ev));
}

export function isTriggeredWorkflow(def: Pick<AutomationDefinition, "on">): boolean {
  return getTriggeredEvents(def).length > 0;
}

export function getWorkflowCapabilities(def: AutomationDefinition): WorkflowCapability[] {
  const out: WorkflowCapability[] = [];
  if (isScheduledWorkflow(def)) {
    out.push({ kind: "scheduled", label: "Scheduled" });
  }
  if (isManualWorkflow(def)) {
    out.push({ kind: "manual", label: "Manual" });
  }
  if (isTriggeredWorkflow(def)) {
    out.push({ kind: "triggered", label: "Triggered" });
  }
  if (isCheckWorkflow(def)) {
    out.push({ kind: "check", label: "Check" });
  }
  return out;
}

export function workflowDisplayTitle(
  def: Pick<AutomationDefinition, "displayName" | "id" | "name">
): string {
  return def.displayName?.trim() || def.id?.trim() || def.name?.trim() || "Workflow";
}

export function normalizeWorkflowId(raw: string): string {
  return raw.trim().replace(/^\/+/, "").replace(/\/+$/, "");
}

/**
 * Derives the canonical defining folder `/<account>` or `/<account>/<dir>` from
 * an account slug and workflow ID (e.g. `("gitslice", "web/build")` -> `"/gitslice/web"`,
 * `("gitslice", "daily-security-review")` -> `"/gitslice"`).
 */
export function workflowDefiningFolder(account: string, workflowId: string): string {
  const cleanAccount = account.trim().replace(/^\/+|\/+$/g, "");
  const cleanId = normalizeWorkflowId(workflowId);
  if (!cleanAccount) {
    return "";
  }
  const slash = cleanId.lastIndexOf("/");
  if (slash <= 0) {
    return `/${cleanAccount}`;
  }
  return `/${cleanAccount}/${cleanId.slice(0, slash)}`;
}

export function workflowRouteParams(account: string, workflowId: string) {
  return {
    account: account.trim(),
    _splat: normalizeWorkflowId(workflowId)
  };
}

export function configFileSliceLink(
  account: string,
  configFile?: string,
  commitId?: string
): {
  to: "/slices/$account/$slice";
  params: { account: string; slice: string };
  search: { path: string; at?: string };
} | null {
  const cleanAccount = account.trim();
  const cleanPath = (configFile ?? "").trim();
  if (!cleanAccount || !cleanPath) {
    return null;
  }
  const normalized = `/${normalizeRelativePath(cleanPath)}`;
  const at = (commitId ?? "").trim();
  return {
    to: "/slices/$account/$slice",
    params: { account: cleanAccount, slice: "home" },
    search: {
      path: normalized,
      ...(at ? { at } : {})
    }
  };
}

export function sliceHandleLink(
  handle?: string,
  fallbackAccount?: string
): {
  to: "/slices/$account/$slice";
  params: { account: string; slice: string };
  label: string;
} | null {
  const trimmed = (handle ?? "").trim().replace(/^\/+|\/+$/g, "");
  if (!trimmed) {
    return null;
  }
  const parts = trimmed.split("/").filter(Boolean);
  if (parts.length === 2) {
    const [account, slice] = parts;
    return {
      to: "/slices/$account/$slice",
      params: { account, slice },
      label: `${account}/${slice}`
    };
  }
  const cleanFallback = (fallbackAccount ?? "").trim().replace(/^\/+|\/+$/g, "");
  if (parts.length === 1 && cleanFallback) {
    const [slice] = parts;
    return {
      to: "/slices/$account/$slice",
      params: { account: cleanFallback, slice },
      label: `${cleanFallback}/${slice}`
    };
  }
  return null;
}

const WEEKDAY_NAMES: Record<string, string> = {
  "0": "Sundays",
  "1": "Mondays",
  "2": "Tuesdays",
  "3": "Wednesdays",
  "4": "Thursdays",
  "5": "Fridays",
  "6": "Saturdays",
  "7": "Sundays",
  sun: "Sundays",
  mon: "Mondays",
  tue: "Tuesdays",
  wed: "Wednesdays",
  thu: "Thursdays",
  fri: "Fridays",
  sat: "Saturdays"
};

function padTwo(n: number): string {
  return String(n).padStart(2, "0");
}

/**
 * Lightweight, deterministic human-readable summary for common 5-field cron expressions.
 * Falls back gracefully to the raw cron string for complex expressions.
 */
export function describeCronExpression(cron?: string): string {
  const trimmed = (cron ?? "").trim();
  if (!trimmed) {
    return "";
  }
  const lower = trimmed.toLowerCase();
  if (lower === "@hourly") return "Every hour";
  if (lower === "@daily" || lower === "@midnight") return "Daily at 00:00";
  if (lower === "@weekly") return "Sundays at 00:00";
  if (lower === "@monthly") return "Monthly on day 1 at 00:00";
  if (lower === "@yearly" || lower === "@annually") return "Yearly on Jan 1 at 00:00";

  const parts = trimmed.split(/\s+/);
  if (parts.length !== 5) {
    return trimmed;
  }
  const [min, hour, dom, mon, dow] = parts;

  if (min === "*" && hour === "*" && dom === "*" && mon === "*" && dow === "*") {
    return "Every minute";
  }
  const everyMin = /^\*\/(\d+)$/.exec(min);
  if (everyMin && hour === "*" && dom === "*" && mon === "*" && dow === "*") {
    const n = Number(everyMin[1]);
    return n === 1 ? "Every minute" : `Every ${n} minutes`;
  }
  const everyHour = /^\*\/(\d+)$/.exec(hour);
  if (/^\d+$/.test(min) && everyHour && dom === "*" && mon === "*" && dow === "*") {
    const m = Number(min);
    const h = Number(everyHour[1]);
    return m === 0
      ? h === 1
        ? "Every hour"
        : `Every ${h} hours`
      : `Every ${h} hours at :${padTwo(m)}`;
  }

  if (/^\d+$/.test(min) && hour === "*" && dom === "*" && mon === "*" && dow === "*") {
    const m = Number(min);
    return m === 0 ? "Every hour" : `Hourly at :${padTwo(m)}`;
  }

  if (/^\d+$/.test(min) && /^\d+$/.test(hour)) {
    const timeLabel = `${padTwo(Number(hour))}:${padTwo(Number(min))}`;
    if (dom === "*" && mon === "*") {
      if (dow === "*") {
        return `Daily at ${timeLabel}`;
      }
      if (dow === "1-5" || dow.toLowerCase() === "mon-fri") {
        return `Weekdays at ${timeLabel}`;
      }
      if (dow === "0,6" || dow === "6,0" || dow.toLowerCase() === "sat,sun") {
        return `Weekends at ${timeLabel}`;
      }
      const weekday = WEEKDAY_NAMES[dow.toLowerCase()];
      if (weekday) {
        return `${weekday} at ${timeLabel}`;
      }
    }
    if (/^\d+$/.test(dom) && mon === "*" && dow === "*") {
      return `Monthly on day ${Number(dom)} at ${timeLabel}`;
    }
  }

  return trimmed;
}

/**
 * Formats a future schedule timestamp relative to `nowMs`.
 * Callers must pass `nowMs` from client-only state (never during SSR) to avoid
 * React hydration mismatches.
 */
export function formatNextRunCountdown(
  nextFireAt?: string | null,
  nowMs?: number | null
): string {
  if (!nextFireAt || nowMs === null || nowMs === undefined) {
    return "";
  }
  const target = parseTime(nextFireAt);
  if (!target) {
    return "";
  }
  const diffMs = target.getTime() - nowMs;
  if (diffMs <= 0) {
    return "due now";
  }
  const totalSeconds = Math.floor(diffMs / 1000);
  if (totalSeconds < 60) {
    return `in ${Math.max(1, totalSeconds)}s`;
  }
  const totalMinutes = Math.floor(totalSeconds / 60);
  if (totalMinutes < 60) {
    const secs = totalSeconds % 60;
    return secs > 0 && totalMinutes < 10 ? `in ${totalMinutes}m ${secs}s` : `in ${totalMinutes}m`;
  }
  const totalHours = Math.floor(totalMinutes / 60);
  if (totalHours < 48) {
    const mins = totalMinutes % 60;
    return mins > 0 ? `in ${totalHours}h ${mins}m` : `in ${totalHours}h`;
  }
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  return hours > 0 ? `in ${days}d ${hours}h` : `in ${days}d`;
}

const BARE_RUN_ID_RE = /^(?:arun|trun|run|chk)_[A-Za-z0-9_-]{3,}$/;

/**
 * Recognizes a pasted bare run ID (`arun_...`, `trun_...`, `run_...`, `chk_...`)
 * for instant jump-to-run in the Command Palette.
 */
export function parseBareRunId(raw: string): string | null {
  const trimmed = raw.trim();
  return BARE_RUN_ID_RE.test(trimmed) ? trimmed : null;
}

export function mergeWorkflowDefinition(
  primary?: AutomationDefinition,
  fallback?: AutomationDefinition
): AutomationDefinition | undefined {
  if (!primary) return fallback;
  if (!fallback) return primary;
  return {
    ...fallback,
    ...primary,
    schedule:
      primary.schedule || fallback.schedule
        ? {
            cron: primary.schedule?.cron || fallback.schedule?.cron || "",
            timezone: primary.schedule?.timezone || fallback.schedule?.timezone || "",
            nextFireAt: primary.schedule?.nextFireAt || fallback.schedule?.nextFireAt || "",
            lastFiredAt: primary.schedule?.lastFiredAt || fallback.schedule?.lastFiredAt || ""
          }
        : undefined,
    lastRun: primary.lastRun ?? fallback.lastRun,
    runsOn: primary.runsOn?.length ? primary.runsOn : fallback.runsOn,
    targetSlice: primary.targetSlice || fallback.targetSlice,
    targetSliceId: primary.targetSliceId || fallback.targetSliceId,
    bindingStatus: primary.bindingStatus || fallback.bindingStatus,
    displayName: primary.displayName || fallback.displayName,
    configFile: primary.configFile || fallback.configFile,
    sourceOrigin: primary.sourceOrigin || fallback.sourceOrigin,
    definitionCommit: primary.definitionCommit || fallback.definitionCommit,
    hasInputs: primary.hasInputs || fallback.hasInputs || (primary.inputs?.length ?? 0) > 0
  };
}
