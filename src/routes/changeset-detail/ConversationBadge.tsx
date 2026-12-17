import type { PatchsetConversationSummary } from "../../api/types";
import { cn } from "../../lib/cn";
import { formatHarnessTitle, harnessVisual } from "./conversationFormat";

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
