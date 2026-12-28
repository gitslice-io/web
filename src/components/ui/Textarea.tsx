import { forwardRef, type TextareaHTMLAttributes } from "react";

import { cn } from "../../lib/cn";

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  monospace?: boolean;
  invalid?: boolean;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ monospace = false, invalid = false, className, ...props }, ref) => (
    <textarea
      aria-invalid={invalid || props["aria-invalid"]}
      className={cn(
        "min-w-0 rounded-md border bg-white px-3 py-2 text-base text-zinc-950 shadow-2xs outline-none transition placeholder:text-slate-400 focus:ring-2 disabled:bg-slate-50 disabled:text-slate-500 dark:bg-zinc-900 dark:text-zinc-50 dark:placeholder:text-zinc-500 dark:disabled:bg-zinc-950 sm:text-sm",
        invalid
          ? "border-rose-500 focus:border-rose-500 focus:ring-rose-500/20 dark:border-rose-500 dark:focus:border-rose-400 dark:focus:ring-rose-400/20"
          : "border-slate-300 focus:border-sky-500 focus:ring-sky-500/20 dark:border-zinc-700 dark:focus:border-sky-400 dark:focus:ring-sky-400/20",
        monospace && "font-mono",
        className
      )}
      ref={ref}
      {...props}
    />
  )
);

Textarea.displayName = "Textarea";
