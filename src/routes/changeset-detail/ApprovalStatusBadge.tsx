import { cn } from "../../lib/cn";
import type { ApprovalSummary } from "./approvalSummary";

export function ApprovalStatusBadge({
  className,
  summary
}: {
  className?: string;
  summary: ApprovalSummary;
}) {
  const toneClass =
    summary.badgeTone === "met" || summary.badgeTone === "approved"
      ? "border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200"
      : summary.badgeTone === "needed"
        ? "border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200"
        : "border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 text-slate-600 dark:text-zinc-400";

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-semibold md:py-1 md:text-xs",
        toneClass,
        className
      )}
    >
      {summary.badgeTone === "met" || summary.badgeTone === "approved" ? (
        <svg
          aria-hidden="true"
          className="h-3 w-3 shrink-0"
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="2.4"
          viewBox="0 0 24 24"
        >
          <polyline points="20 6 9 17 4 12" />
        </svg>
      ) : summary.badgeTone === "needed" ? (
        <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
      ) : null}
      {summary.badgeLabel}
    </span>
  );
}
