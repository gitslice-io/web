import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

import type {
  ConversationToolCall,
  ConversationTurn,
  Patchset,
  PatchsetConversationSummary
} from "../../api/types";
import type { ApiClient } from "../../api/useApi";
import { MessageMarkdown } from "../../components/MessageMarkdown";
import { Timestamp } from "../../components/Timestamp";
import { SliceNotice } from "../../components/slices/SlicePageParts";
import { Drawer } from "../../components/ui/Drawer";
import { cn } from "../../lib/cn";
import { getErrorMessage } from "../../lib/errors";
import { numericPatchsetNumber } from "../../lib/patchsets";
import { patchsetConversationQuery } from "../../queries/changesets";

interface HarnessVisual {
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

function findMatchingChangedPath(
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

/**
 * Compact, high-signal pill placed in the changeset header when one or more
 * patchsets carry an attached coding-agent conversation slice.
 */
export function ConversationTriggerBadge({
  className,
  onOpen,
  patchsetNumber,
  summary
}: {
  className?: string;
  onOpen(): void;
  patchsetNumber?: number;
  summary: PatchsetConversationSummary;
}) {
  const visual = harnessVisual(summary.harness);
  const harnessTitle = formatHarnessTitle(summary.harness, summary.harnessVersion);
  const models = summary.models ?? [];
  const primaryModel = models[0] ?? "";
  const extraModels = models.length > 1 ? ` +${models.length - 1}` : "";
  const turnCount = summary.turnCount ?? 0;

  return (
    <button
      className={cn(
        "inline-flex max-w-full items-center gap-1.5 rounded border px-2 py-0.5 text-xs font-medium transition hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/40 dark:hover:brightness-110 md:py-1",
        visual.badgeClass,
        className
      )}
      onClick={onOpen}
      title={`Inspect scoped ${harnessTitle} conversation${patchsetNumber ? ` for Patchset ${patchsetNumber}` : ""} (${turnCount} ${turnCount === 1 ? "turn" : "turns"}${models.length ? ` · ${models.join(", ")}` : ""})`}
      type="button"
    >
      <span
        aria-hidden="true"
        className={cn("inline-block size-1.5 shrink-0 rounded-full", visual.dotClass)}
      />
      <span className="truncate font-semibold">{harnessTitle}</span>
      {primaryModel ? (
        <span className="hidden truncate font-mono text-[11px] opacity-80 sm:inline">
          · {primaryModel}
          {extraModels}
        </span>
      ) : null}
      <span className="shrink-0 opacity-75">
        · {turnCount} {turnCount === 1 ? "turn" : "turns"}
      </span>
    </button>
  );
}

interface ConversationDrawerProps {
  api: ApiClient;
  changedPaths: string[];
  changesetId: string;
  onClose(): void;
  onFocusFile?(path: string): void;
  onSelectPatchset(patchsetId: string): void;
  open: boolean;
  patchsets: Patchset[];
  selectedPatchsetId: string;
}

/**
 * Slide-over drawer displaying the strictly scoped coding-agent conversation
 * slice that produced a changeset patchset, with harness/version metadata,
 * per-reply model badges, token usage, collapsible thinking, and clickable
 * tool-call file links.
 */
export function ConversationDrawer({
  api,
  changedPaths,
  changesetId,
  onClose,
  onFocusFile,
  onSelectPatchset,
  open,
  patchsets,
  selectedPatchsetId
}: ConversationDrawerProps) {
  const patchsetsWithConversations = useMemo(
    () =>
      patchsets.filter(
        (ps) => ps.conversationSummary && (ps.conversationSummary.turnCount ?? 0) > 0
      ),
    [patchsets]
  );

  const activePatchset = useMemo(() => {
    if (selectedPatchsetId) {
      const exact = patchsets.find(
        (ps) =>
          ps.id === selectedPatchsetId ||
          String(numericPatchsetNumber(ps)) === selectedPatchsetId
      );
      if (exact) {
        return exact;
      }
    }
    return (
      patchsetsWithConversations[patchsetsWithConversations.length - 1] ??
      patchsets[patchsets.length - 1]
    );
  }, [patchsets, patchsetsWithConversations, selectedPatchsetId]);

  const targetPatchsetId = activePatchset?.id ?? selectedPatchsetId;
  const targetPatchsetNumber = activePatchset
    ? numericPatchsetNumber(activePatchset)
    : undefined;

  const conversationQuery = useQuery({
    ...patchsetConversationQuery(api, changesetId, targetPatchsetId),
    enabled: Boolean(open && changesetId && targetPatchsetId),
    retry: false
  });

  const conversation = conversationQuery.data?.conversation;
  const summary = conversation?.summary ?? activePatchset?.conversationSummary;
  const turns = conversation?.turns ?? [];
  const turnGroups = useMemo(() => groupConversationTurns(turns), [turns]);
  const visual = harnessVisual(summary?.harness);
  const harnessTitle = summary
    ? formatHarnessTitle(summary.harness, summary.harnessVersion)
    : "Agent conversation";
  const models = summary?.models ?? [];
  const totalIn = Number(summary?.inputTokens ?? 0);
  const totalOut = Number(summary?.outputTokens ?? 0);
  const hasTokens = totalIn > 0 || totalOut > 0;

  return (
    <Drawer
      ariaLabel="Agent conversation"
      closeText="Close"
      closeVariant="button"
      headerExtra={
        <div className="mt-3 space-y-2.5">
          {patchsetsWithConversations.length > 1 ? (
            <div
              aria-label="Patchset conversations"
              className="flex flex-wrap items-center gap-1"
              role="tablist"
            >
              {patchsetsWithConversations.map((ps) => {
                const psId = ps.id ?? "";
                const psNum = numericPatchsetNumber(ps);
                const selected = psId === targetPatchsetId;
                const psHarness = harnessVisual(ps.conversationSummary?.harness);
                return (
                  <button
                    aria-selected={selected}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition",
                      selected
                        ? "border-zinc-900 bg-zinc-950 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-950"
                        : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-zinc-600 dark:hover:bg-zinc-800"
                    )}
                    key={psId}
                    onClick={() => onSelectPatchset(psId)}
                    role="tab"
                    type="button"
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        "inline-block size-1.5 rounded-full",
                        selected ? "bg-current" : psHarness.dotClass
                      )}
                    />
                    <span>Patchset {psNum}</span>
                    <span className="opacity-70">
                      ({ps.conversationSummary?.turnCount ?? 0})
                    </span>
                  </button>
                );
              })}
            </div>
          ) : null}

          {summary ? (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 font-semibold",
                  visual.badgeClass
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn("inline-block size-1.5 rounded-full", visual.dotClass)}
                />
                {harnessTitle}
              </span>

              {models.map((model) => (
                <span
                  className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] font-medium text-slate-700 dark:border-zinc-700 dark:bg-zinc-800/80 dark:text-zinc-200"
                  key={model}
                  title={`Model used in this slice: ${model}`}
                >
                  {model}
                </span>
              ))}

              <span className="inline-flex items-center rounded-full border border-slate-200 bg-white px-2 py-0.5 font-medium text-slate-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
                {summary.turnCount ?? turns.length}{" "}
                {(summary.turnCount ?? turns.length) === 1 ? "turn" : "turns"}
              </span>

              {hasTokens ? (
                <span
                  className="inline-flex items-center rounded-full border border-slate-200 bg-white px-2 py-0.5 font-mono text-slate-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
                  title={`Total input tokens: ${totalIn.toLocaleString("en-US")}, output tokens: ${totalOut.toLocaleString("en-US")}`}
                >
                  {formatTokenCount(totalIn)} in · {formatTokenCount(totalOut)} out
                </span>
              ) : null}

              <span className="inline-flex items-center rounded-full border border-slate-200 bg-white px-2 py-0.5 text-slate-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
                {summary.mode === "full" ? "Full capture" : "Messages"}
              </span>

              {summary.redacted ? (
                <span
                  className="inline-flex items-center gap-1 rounded-full border border-emerald-200/80 bg-emerald-50/70 px-2 py-0.5 font-medium text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
                  title="Common credentials and tokens were redacted before storage."
                >
                  Secrets redacted
                </span>
              ) : null}
            </div>
          ) : null}
        </div>
      }
      onClose={onClose}
      open={open}
      size="5xl"
      subtitle={
        summary ? (
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500 dark:text-zinc-400">
            <span>
              Scoped strictly to Patchset {targetPatchsetNumber ?? "—"}
            </span>
            {summary.externalSessionId ? (
              <span
                className="max-w-[16rem] truncate font-mono text-[11px]"
                title={`Session ID: ${summary.externalSessionId}`}
              >
                session {summary.externalSessionId}
              </span>
            ) : null}
            {summary.startCursor || summary.endCursor ? (
              <span
                className="max-w-[16rem] truncate font-mono text-[11px]"
                title={`Transcript cursor range: ${summary.startCursor || "start"} .. ${summary.endCursor || "end"}`}
              >
                {summary.startCursor || "start"} → {summary.endCursor || "end"}
              </span>
            ) : null}
          </div>
        ) : (
          <p className="mt-1 text-xs text-slate-500 dark:text-zinc-400">
            Prompt and agent reasoning slice attached to this patchset.
          </p>
        )
      }
      title={
        targetPatchsetNumber
          ? `Agent Context · Patchset ${targetPatchsetNumber}`
          : "Agent Context"
      }
      titleClassName="text-base font-semibold tracking-tight"
    >
      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-4 sm:px-5 sm:py-5">
        {!open ? null : conversationQuery.isPending ? (
          <div className="space-y-3" aria-label="Loading conversation">
            <div className="h-20 animate-pulse rounded-lg bg-slate-100 dark:bg-zinc-800/80" />
            <div className="h-36 animate-pulse rounded-lg bg-slate-100 dark:bg-zinc-800/80" />
            <div className="h-24 animate-pulse rounded-lg bg-slate-100 dark:bg-zinc-800/80" />
          </div>
        ) : conversationQuery.isError &&
          /not found/i.test(String(conversationQuery.error)) ? (
          <SliceNotice title="No conversation attached to this patchset.">
            Attach the scoped coding-agent slice from your workspace with{" "}
            <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs dark:bg-zinc-800">
              gs cs attach-conversation
            </code>{" "}
            or create future changesets with{" "}
            <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs dark:bg-zinc-800">
              --attach-conversation
            </code>
            .
          </SliceNotice>
        ) : conversationQuery.isError ? (
          <SliceNotice title="Could not load conversation" tone="error">
            {getErrorMessage(conversationQuery.error)}
          </SliceNotice>
        ) : turns.length === 0 ? (
          <SliceNotice title="This attached conversation has no turns." />
        ) : (
          <ol className="space-y-4">
            {turnGroups.map((group) => {
              const handleFocusFile = onFocusFile
                ? (path: string) => {
                    onClose();
                    onFocusFile(path);
                  }
                : undefined;

              if (group.kind === "tool-batch") {
                return (
                  <CollapsedToolTurnsGroup
                    changedPaths={changedPaths}
                    group={group}
                    key={`tool-batch-${group.startIndex}-${group.endIndex}`}
                    onFocusFile={handleFocusFile}
                  />
                );
              }
              return (
                <ConversationTurnCard
                  changedPaths={changedPaths}
                  index={group.index}
                  key={`${group.turn.sourceEventId || group.index}-${group.turn.role || "turn"}`}
                  onFocusFile={handleFocusFile}
                  turn={group.turn}
                />
              );
            })}
          </ol>
        )}
      </div>
    </Drawer>
  );
}

function CollapsedToolTurnsGroup({
  changedPaths,
  group,
  onFocusFile
}: {
  changedPaths: string[];
  group: Extract<ConversationTurnGroup, { kind: "tool-batch" }>;
  onFocusFile?(path: string): void;
}) {
  const toolCounts = new Map<string, number>();
  let totalCalls = 0;
  let errorCount = 0;
  let totalIn = 0;
  let totalOut = 0;

  for (const item of group.turns) {
    totalIn += Number(item.turn.inputTokens ?? 0);
    totalOut += Number(item.turn.outputTokens ?? 0);
    for (const call of item.turn.toolCalls ?? []) {
      totalCalls++;
      if (call.isError) {
        errorCount++;
      }
      const toolName = (call.name ?? "").trim() || "tool";
      toolCounts.set(toolName, (toolCounts.get(toolName) ?? 0) + 1);
    }
  }

  const sortedTools = Array.from(toolCounts.entries()).sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0])
  );
  const shownTools = sortedTools.slice(0, 4);
  const extraToolKinds = sortedTools.length - shownTools.length;
  const hasTokens = totalIn > 0 || totalOut > 0;

  return (
    <li className="min-w-0">
      <details className="group rounded-lg border border-slate-200/90 bg-slate-50/70 transition dark:border-zinc-800 dark:bg-zinc-900/60">
        <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs select-none hover:bg-slate-100/70 dark:hover:bg-zinc-800/50 [&::-webkit-details-marker]:hidden">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <svg
              aria-hidden="true"
              className="size-3.5 shrink-0 text-slate-400 transition-transform group-open:rotate-90 dark:text-zinc-500"
              fill="none"
              stroke="currentColor"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              viewBox="0 0 24 24"
            >
              <path d="M9 18l6-6-6-6" />
            </svg>
            <span className="inline-flex items-center rounded bg-slate-200/80 px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-slate-700 dark:bg-zinc-800 dark:text-zinc-300">
              Tool calls
            </span>
            <span className="font-medium text-slate-700 dark:text-zinc-200">
              {group.turns.length} consecutive tool turns · {totalCalls}{" "}
              {totalCalls === 1 ? "call" : "calls"}
            </span>
            {errorCount > 0 ? (
              <span className="inline-flex items-center rounded-full border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[11px] font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300">
                {errorCount} {errorCount === 1 ? "error" : "errors"}
              </span>
            ) : null}
            {shownTools.length > 0 ? (
              <span className="flex flex-wrap items-center gap-1 font-mono text-[11px] text-slate-500 dark:text-zinc-400">
                {shownTools.map(([name, count]) => (
                  <span
                    className="rounded border border-slate-200/80 bg-white/80 px-1.5 py-0.5 dark:border-zinc-700/80 dark:bg-zinc-900/80"
                    key={name}
                  >
                    {name} ×{count}
                  </span>
                ))}
                {extraToolKinds > 0 ? (
                  <span className="px-0.5 text-slate-400 dark:text-zinc-500">
                    +{extraToolKinds} more
                  </span>
                ) : null}
              </span>
            ) : null}
          </div>

          <div className="flex shrink-0 items-center gap-2 font-mono text-[11px] text-slate-500 dark:text-zinc-400">
            {hasTokens ? (
              <span>
                {formatTokenCount(totalIn)} in · {formatTokenCount(totalOut)} out
              </span>
            ) : null}
            <span className="opacity-70">
              #{group.startIndex + 1}–#{group.endIndex + 1}
            </span>
          </div>
        </summary>

        <div className="border-t border-slate-200/80 px-3 py-3 dark:border-zinc-800/80">
          <ol className="space-y-3">
            {group.turns.map(({ index, turn }) => (
              <ConversationTurnCard
                changedPaths={changedPaths}
                index={index}
                key={`${turn.sourceEventId || index}-${turn.role || "turn"}`}
                onFocusFile={onFocusFile}
                turn={turn}
              />
            ))}
          </ol>
        </div>
      </details>
    </li>
  );
}

function ConversationTurnCard({
  changedPaths,
  index,
  onFocusFile,
  turn
}: {
  changedPaths: string[];
  index: number;
  onFocusFile?(path: string): void;
  turn: ConversationTurn;
}) {
  const role = (turn.role ?? "assistant").toLowerCase();
  const isUser = role === "user";
  const isSystem = role === "system";
  const toolCalls = turn.toolCalls ?? [];
  const inTok = Number(turn.inputTokens ?? 0);
  const outTok = Number(turn.outputTokens ?? 0);
  const hasTurnTokens = inTok > 0 || outTok > 0;

  return (
    <li
      className={cn(
        "min-w-0 rounded-lg border transition",
        isUser
          ? "border-slate-200 bg-slate-50/90 dark:border-zinc-800 dark:bg-zinc-900/70"
          : isSystem
            ? "border-dashed border-slate-200 bg-slate-50/40 dark:border-zinc-800 dark:bg-zinc-950/40"
            : "border-slate-200 bg-white shadow-xs dark:border-zinc-800 dark:bg-zinc-900"
      )}
    >
      <div
        className={cn(
          "flex flex-wrap items-center justify-between gap-2 border-b px-3.5 py-2 text-xs",
          isUser
            ? "border-slate-200/80 dark:border-zinc-800"
            : "border-slate-100 dark:border-zinc-800/80"
        )}
      >
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span
            className={cn(
              "inline-flex items-center rounded px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide",
              isUser
                ? "bg-slate-200/80 text-slate-800 dark:bg-zinc-800 dark:text-zinc-200"
                : isSystem
                  ? "bg-slate-100 text-slate-600 dark:bg-zinc-800/60 dark:text-zinc-400"
                  : "bg-sky-50 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300"
            )}
          >
            {isUser ? "Prompt" : isSystem ? "System" : "Assistant"}
          </span>

          {!isUser && turn.model ? (
            <span
              className="inline-flex max-w-full items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] font-medium text-zinc-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
              title={
                turn.provider
                  ? `Model: ${turn.model} (${turn.provider})`
                  : `Model: ${turn.model}`
              }
            >
              <span className="truncate">{turn.model}</span>
              {turn.provider ? (
                <span className="shrink-0 font-sans text-[10px] text-slate-500 dark:text-zinc-400">
                  · {turn.provider}
                </span>
              ) : null}
            </span>
          ) : null}

          {hasTurnTokens ? (
            <span className="font-mono text-[11px] text-slate-500 dark:text-zinc-400">
              {formatTokenCount(inTok)} in · {formatTokenCount(outTok)} out
            </span>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-2 text-[11px] text-slate-500 dark:text-zinc-400">
          <span className="font-mono opacity-60">#{index + 1}</span>
          {turn.timestamp ? <Timestamp value={turn.timestamp} /> : null}
        </div>
      </div>

      <div className="space-y-3 px-3.5 py-3">
        {turn.thinking ? (
          <details className="group rounded-md border border-slate-200/80 bg-slate-50/70 dark:border-zinc-800 dark:bg-zinc-950/60">
            <summary className="cursor-pointer select-none px-3 py-1.5 text-xs font-medium text-slate-600 transition hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200">
              Reasoning
            </summary>
            <div className="border-t border-slate-200/70 px-3 py-2 text-xs leading-relaxed text-slate-600 whitespace-pre-wrap break-words dark:border-zinc-800 dark:text-zinc-400">
              {turn.thinking}
            </div>
          </details>
        ) : null}

        {turn.content ? (
          <div className="min-w-0 text-sm text-zinc-900 dark:text-zinc-100">
            <MessageMarkdown source={turn.content} />
          </div>
        ) : null}

        {toolCalls.length > 0 ? (
          <div className="space-y-1.5 pt-0.5">
            <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-zinc-400">
              Tool calls ({toolCalls.length})
            </div>
            <ul className="space-y-1.5">
              {toolCalls.map((call, callIdx) => (
                <ToolCallRow
                  call={call}
                  changedPaths={changedPaths}
                  key={`${call.name || "tool"}-${call.path || callIdx}-${callIdx}`}
                  onFocusFile={onFocusFile}
                />
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </li>
  );
}

function ToolCallRow({
  call,
  changedPaths,
  onFocusFile
}: {
  call: ConversationToolCall;
  changedPaths: string[];
  onFocusFile?(path: string): void;
}) {
  const matchedDiffPath = findMatchingChangedPath(call.path, changedPaths);

  return (
    <li className="min-w-0 rounded-md border border-slate-200/80 bg-slate-50/70 px-2.5 py-1.5 text-xs dark:border-zinc-800 dark:bg-zinc-950/60">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span
          className={cn(
            "inline-flex shrink-0 items-center rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold",
            call.isError
              ? "bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300"
              : "bg-slate-200/80 text-slate-800 dark:bg-zinc-800 dark:text-zinc-200"
          )}
        >
          {call.name || "tool"}
        </span>

        {call.path ? (
          matchedDiffPath && onFocusFile ? (
            <button
              className="min-w-0 truncate font-mono text-[11px] text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
              onClick={() => onFocusFile(matchedDiffPath)}
              title={`Jump to ${matchedDiffPath} in diff`}
              type="button"
            >
              {call.path}
            </button>
          ) : (
            <span
              className="min-w-0 truncate font-mono text-[11px] text-slate-700 dark:text-zinc-300"
              title={call.path}
            >
              {call.path}
            </span>
          )
        ) : null}

        {call.summary ? (
          <span className="min-w-0 break-all font-mono text-[11px] text-slate-500 dark:text-zinc-400">
            {call.summary}
          </span>
        ) : null}
      </div>

      {call.output ? (
        <details className="mt-1.5">
          <summary className="cursor-pointer select-none text-[11px] font-medium text-slate-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200">
            Output
          </summary>
          <pre className="mt-1 max-h-60 overflow-auto rounded border border-slate-200 bg-white p-2 font-mono text-[11px] text-slate-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
            {call.output}
          </pre>
        </details>
      ) : null}
    </li>
  );
}
