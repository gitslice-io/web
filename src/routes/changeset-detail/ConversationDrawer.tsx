import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

import type { Patchset, PatchsetConversationSummary } from "../../api/types";
import type { ApiClient } from "../../api/useApi";
import { SliceNotice } from "../../components/slices/SlicePageParts";
import { Drawer } from "../../components/ui/Drawer";
import { cn } from "../../lib/cn";
import { getErrorMessage } from "../../lib/errors";
import { numericPatchsetNumber } from "../../lib/patchsets";
import { patchsetConversationQuery } from "../../queries/changesets";
import { CollapsedToolTurnsGroup, ConversationTurnCard } from "./ConversationTurnCard";
import {
  formatHarnessTitle,
  formatTokenCount,
  groupConversationTurns,
  harnessVisual
} from "./conversationFormat";

export {
  formatHarnessTitle,
  formatTokenCount,
  groupConversationTurns,
  harnessVisual,
  isPureToolCallTurn,
  type ConversationTurnGroup
} from "./conversationFormat";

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
              // focusDiffFile atomically sets ?file= and clears ?conversation;
              // calling onClose() first would trigger history.back() and race.
              const handleFocusFile = onFocusFile;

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
