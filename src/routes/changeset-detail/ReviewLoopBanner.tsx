import type { ChangesetReviewLoop } from "../../api/types";
import { cn } from "../../lib/cn";
import { getErrorMessage } from "../../components/slices/SlicePageParts";

interface ReviewLoopBannerProps {
  busy?: boolean;
  canControl: boolean;
  error?: unknown;
  loop?: ChangesetReviewLoop;
  onPause(): void;
  onResume(addRounds?: number): void;
  onStart(): void;
  waitingOn?: string;
}

function statusPillMeta(status?: string): { label: string; className: string; dotClass: string } {
  switch ((status ?? "").toLowerCase()) {
    case "active":
      return {
        label: "Loop active",
        className:
          "border-sky-200 bg-sky-50 text-sky-900 dark:border-sky-900/60 dark:bg-sky-950/50 dark:text-sky-200",
        dotClass: "bg-sky-500 animate-pulse"
      };
    case "converged":
      return {
        label: "Converged — ready for sign-off",
        className:
          "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-200",
        dotClass: "bg-emerald-500"
      };
    case "escalated":
      return {
        label: "Escalated to human",
        className:
          "border-violet-200 bg-violet-50 text-violet-900 dark:border-violet-900/60 dark:bg-violet-950/50 dark:text-violet-200",
        dotClass: "bg-violet-500"
      };
    case "paused":
      return {
        label: "Loop paused",
        className:
          "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-200",
        dotClass: "bg-amber-500"
      };
    default:
      return {
        label: status || "Stopped",
        className:
          "border-slate-200 bg-slate-50 text-slate-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
        dotClass: "bg-slate-400"
      };
  }
}

function formatWaitingOn(waitingOn?: string): string {
  switch ((waitingOn ?? "").toLowerCase()) {
    case "reviewer":
      return "Reviewer agent";
    case "author":
      return "Author / fixer agent";
    case "human":
      return "Human sign-off";
    default:
      return waitingOn || "";
  }
}

function formatEscalationReason(reason?: string): string {
  switch ((reason ?? "").toLowerCase()) {
    case "max_rounds":
      return "Reached round cap";
    case "disagreement":
      return "Repeatedly reopened thread";
    case "human_takeover":
      return "Paused for human takeover";
    case "converged":
      return "Approved with 0 blocking threads";
    default:
      return reason || "";
  }
}

export function ReviewLoopBanner({
  busy = false,
  canControl,
  error,
  loop,
  onPause,
  onResume,
  onStart,
  waitingOn
}: ReviewLoopBannerProps) {
  if (!loop) {
    if (!canControl) {
      return null;
    }
    return (
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-slate-200 bg-slate-50/70 px-3 py-2 text-xs text-slate-600 dark:border-zinc-800 dark:bg-zinc-900/50 dark:text-zinc-400 md:px-4">
        <span>
          Autonomous multi-agent review loop is off. Start a bounded loop to let reviewer &amp;
          fixer agents iterate and notify you only on escalation.
        </span>
        <button
          className="shrink-0 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-zinc-900 transition hover:bg-slate-50 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
          disabled={busy}
          onClick={onStart}
          type="button"
        >
          {busy ? "Starting..." : "Start review loop"}
        </button>
      </div>
    );
  }

  const meta = statusPillMeta(loop.status);
  const statusLower = (loop.status ?? "").toLowerCase();
  const isActive = statusLower === "active";
  const isResumable = statusLower === "paused" || statusLower === "escalated";
  const effectiveWaitingOn = formatWaitingOn(loop.waitingOn || waitingOn);
  const reasonLabel = formatEscalationReason(loop.escalationReason);

  return (
    <section
      aria-label="Autonomous review loop"
      className={cn(
        "mt-3 rounded-lg border px-3 py-2.5 text-xs shadow-xs md:px-4",
        statusLower === "escalated"
          ? "border-violet-200 bg-violet-50/45 dark:border-violet-900/60 dark:bg-violet-950/20"
          : statusLower === "converged"
            ? "border-emerald-200 bg-emerald-50/45 dark:border-emerald-900/60 dark:bg-emerald-950/20"
            : "border-slate-200 bg-white dark:border-zinc-800 dark:bg-zinc-900"
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold",
              meta.className
            )}
          >
            <span aria-hidden="true" className={cn("inline-block size-1.5 rounded-full", meta.dotClass)} />
            <span>{meta.label}</span>
          </span>
          <span className="font-mono text-[11px] font-medium text-slate-700 dark:text-zinc-300">
            Round {loop.round ?? 0}/{loop.maxRounds ?? 5}
          </span>
          {loop.severityGate ? (
            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] uppercase text-slate-600 dark:bg-zinc-800 dark:text-zinc-400">
              gate: {loop.severityGate}
            </span>
          ) : null}
          {effectiveWaitingOn ? (
            <span className="text-slate-600 dark:text-zinc-400">
              Waiting on: <strong className="font-medium text-zinc-900 dark:text-zinc-100">{effectiveWaitingOn}</strong>
            </span>
          ) : null}
          {reasonLabel && statusLower !== "active" ? (
            <span className="text-slate-500 dark:text-zinc-400">· {reasonLabel}</span>
          ) : null}
        </div>

        {canControl ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {isActive ? (
              <button
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                disabled={busy}
                onClick={onPause}
                type="button"
              >
                {busy ? "Pausing..." : "Pause / Take over"}
              </button>
            ) : null}
            {isResumable ? (
              <button
                className="rounded-md bg-zinc-950 px-2.5 py-1 text-xs font-semibold text-white transition hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white"
                disabled={busy}
                onClick={() => onResume(3)}
                type="button"
              >
                {busy ? "Resuming..." : "+3 Rounds & Resume"}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      {error ? (
        <p className="mt-1.5 text-xs text-rose-700 dark:text-rose-300" role="alert">
          {getErrorMessage(error)}
        </p>
      ) : null}
    </section>
  );
}
