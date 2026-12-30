import { cn } from "../../lib/cn";

export function ErrorBox({
  className,
  message,
  onDismiss
}: {
  className?: string;
  message: string;
  onDismiss?(): void;
}) {
  return (
    <div
      className={cn(
        "flex items-start justify-between gap-3 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 px-4 py-3 text-sm text-rose-800 dark:text-rose-200",
        className
      )}
      role="alert"
    >
      <span className="min-w-0 flex-1 break-words">{message}</span>
      {onDismiss ? (
        <button
          aria-label="Dismiss error"
          className="shrink-0 rounded px-1.5 py-0.5 text-xs font-semibold text-rose-900 underline decoration-rose-300 underline-offset-4 transition hover:bg-rose-100 hover:decoration-rose-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 dark:text-rose-100 dark:hover:bg-rose-900/40"
          onClick={onDismiss}
          type="button"
        >
          Dismiss
        </button>
      ) : null}
    </div>
  );
}