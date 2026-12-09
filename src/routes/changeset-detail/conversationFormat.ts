import type { ConversationTurn } from "../../api/types";

export interface HarnessVisual {
  label: string;
  dotClass: string;
  badgeClass: string;
}

const HARNESS_VISUALS: Record<string, HarnessVisual> = {
  claude: {
    label: "Claude Code",
    dotClass: "bg-amber-500",
    badgeClass:
      "border-amber-200/80 bg-amber-50/80 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200"
  },
  codex: {
    label: "Codex CLI",
    dotClass: "bg-emerald-500",
    badgeClass:
      "border-emerald-200/80 bg-emerald-50/80 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200"
  },
  cursor: {
    label: "Cursor",
    dotClass: "bg-sky-500",
    badgeClass:
      "border-sky-200/80 bg-sky-50/80 text-sky-900 dark:border-sky-900/60 dark:bg-sky-950/40 dark:text-sky-200"
  },
  opencode: {
    label: "OpenCode",
    dotClass: "bg-violet-500",
    badgeClass:
      "border-violet-200/80 bg-violet-50/80 text-violet-900 dark:border-violet-900/60 dark:bg-violet-950/40 dark:text-violet-200"
  },
  agy: {
    label: "Antigravity",
    dotClass: "bg-indigo-500",
    badgeClass:
      "border-indigo-200/80 bg-indigo-50/80 text-indigo-900 dark:border-indigo-900/60 dark:bg-indigo-950/40 dark:text-indigo-200"
  }
};

export function harnessVisual(harness?: string): HarnessVisual {
  const key = (harness ?? "").trim().toLowerCase();
  if (key && HARNESS_VISUALS[key]) {
    return HARNESS_VISUALS[key];
  }
  const fallbackLabel = key
    ? key.charAt(0).toUpperCase() + key.slice(1)
    : "Agent";
  return {
    label: fallbackLabel,
    dotClass: "bg-slate-400 dark:bg-zinc-400",
    badgeClass:
      "border-slate-200 bg-slate-50 text-slate-800 dark:border-zinc-700 dark:bg-zinc-800/80 dark:text-zinc-200"
  };
}

export function formatHarnessTitle(harness?: string, version?: string): string {
  const base = harnessVisual(harness).label;
  const trimmedVersion = (version ?? "").trim();
  return trimmedVersion ? `${base} ${trimmedVersion}` : base;
}

export function formatTokenCount(raw?: number | string): string {
  const n = typeof raw === "string" ? Number(raw) : Number(raw ?? 0);
  if (!Number.isFinite(n) || n <= 0) {
    return "0";
  }
  if (n >= 1_000_000) {
    return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  }
  if (n >= 10_000) {
    return `${(n / 1_000).toFixed(1).replace(/\.0$/, "")}k`;
  }
  return n.toLocaleString("en-US");
}

export type ConversationTurnGroup =
  | {
      kind: "turn";
      index: number;
      turn: ConversationTurn;
    }
  | {
      kind: "tool-batch";
      startIndex: number;
      endIndex: number;
      turns: Array<{ index: number; turn: ConversationTurn }>;
    };

/**
 * Reports whether a turn is an assistant step containing only tool calls
 * (no visible assistant message text).
 */
export function isPureToolCallTurn(turn: ConversationTurn): boolean {
  const role = (turn.role ?? "assistant").trim().toLowerCase();
  if (role !== "assistant") {
    return false;
  }
  const hasContent = (turn.content ?? "").trim().length > 0;
  const toolCalls = turn.toolCalls ?? [];
  return !hasContent && toolCalls.length > 0;
}

/**
 * Groups runs of 2+ consecutive pure tool-call assistant turns into collapsible
 * batches while leaving user prompts, assistant replies with text, and isolated
 * single tool-call turns ungrouped.
 */
export function groupConversationTurns(
  turns: ConversationTurn[]
): ConversationTurnGroup[] {
  const groups: ConversationTurnGroup[] = [];
  let i = 0;
  while (i < turns.length) {
    const turn = turns[i]!;
    if (!isPureToolCallTurn(turn)) {
      groups.push({ kind: "turn", index: i, turn });
      i++;
      continue;
    }
    const start = i;
    const batch: Array<{ index: number; turn: ConversationTurn }> = [];
    while (i < turns.length && isPureToolCallTurn(turns[i]!)) {
      batch.push({ index: i, turn: turns[i]! });
      i++;
    }
    if (batch.length === 1) {
      groups.push({ kind: "turn", index: start, turn: batch[0]!.turn });
    } else {
      groups.push({
        kind: "tool-batch",
        startIndex: start,
        endIndex: i - 1,
        turns: batch
      });
    }
  }
  return groups;
}

function normalizeComparablePath(path: string): string {
  return path.trim().replace(/^\/+/, "");
}

export function findMatchingChangedPath(
  toolPath: string | undefined,
  changedPaths: string[]
): string | undefined {
  const cleaned = normalizeComparablePath(toolPath ?? "");
  if (!cleaned || changedPaths.length === 0) {
    return undefined;
  }
  for (const candidate of changedPaths) {
    const normalized = normalizeComparablePath(candidate);
    if (
      normalized === cleaned ||
      normalized.endsWith(`/${cleaned}`) ||
      cleaned.endsWith(`/${normalized}`)
    ) {
      return candidate;
    }
  }
  return undefined;
}
