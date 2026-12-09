import type { ConversationToolCall, ConversationTurn } from "../../api/types";
import { MessageMarkdown } from "../../components/MessageMarkdown";
import { Timestamp } from "../../components/Timestamp";
import { cn } from "../../lib/cn";
import {
  type ConversationTurnGroup,
  findMatchingChangedPath,
  formatTokenCount
} from "./conversationFormat";

export function CollapsedToolTurnsGroup({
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

export function ConversationTurnCard({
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
