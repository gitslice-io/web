import type { ReactNode } from "react";

import { cn } from "../../lib/cn";

export function NumberedCodeView({
  codeBody,
  numberedLineCount,
  onSelectLine,
  selectedLine
}: {
  codeBody: ReactNode;
  numberedLineCount: number;
  onSelectLine(lineNumber: number): void;
  selectedLine: number | null;
}) {
  if (numberedLineCount <= 0) {
    return <>{codeBody}</>;
  }

  return (
    <div className="flex min-w-max">
      <div
        aria-label="Line numbers"
        className="sticky left-0 z-10 shrink-0 select-none border-r border-slate-200 bg-slate-50/95 py-4 text-right font-mono text-[11px] leading-6 text-slate-400 dark:border-zinc-800 dark:bg-zinc-950/95 dark:text-zinc-500 sm:text-xs"
      >
        {Array.from({ length: numberedLineCount }, (_, index) => {
          const lineNumber = index + 1;
          const active = selectedLine === lineNumber;
          return (
            <button
              aria-current={active ? "location" : undefined}
              className={cn(
                "block h-6 w-full min-w-[1.75rem] px-1.5 text-right tabular-nums transition hover:text-zinc-950 dark:hover:text-zinc-100 sm:min-w-[3rem] sm:px-3",
                active && "bg-amber-100/80 font-semibold text-amber-900 dark:bg-amber-900/35 dark:text-amber-200"
              )}
              id={`L${lineNumber}`}
              key={lineNumber}
              onClick={() => onSelectLine(lineNumber)}
              type="button"
            >
              {lineNumber}
            </button>
          );
        })}
      </div>
      <div className="relative min-w-0 flex-1">
        {codeBody}
        {selectedLine !== null ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 border-l-2 border-amber-500 bg-amber-300/20 dark:border-amber-400 dark:bg-amber-400/15"
            style={{ height: 24, top: 16 + (selectedLine - 1) * 24 }}
          />
        ) : null}
      </div>
    </div>
  );
}
