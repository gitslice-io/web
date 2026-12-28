import { forwardRef, type InputHTMLAttributes } from "react";

import { cn } from "../../lib/cn";

export type InputSize = "xs" | "sm" | "md";

const SIZE_CLASSES: Record<InputSize, string> = {
  xs: "h-7 px-2 text-xs",
  sm: "h-8 px-2.5 text-xs",
  md: "h-9 px-3 text-base sm:text-sm"
};

export interface InputClassOptions {
  size?: InputSize;
  monospace?: boolean;
  invalid?: boolean;
  className?: string;
}

export function inputClassName({
  size = "md",
  monospace = false,
  invalid = false,
  className
}: InputClassOptions = {}): string {
  return cn(
    "min-w-0 rounded-md border bg-white text-zinc-950 shadow-2xs outline-none transition placeholder:text-slate-400 focus:ring-2 disabled:bg-slate-50 disabled:text-slate-500 dark:bg-zinc-900 dark:text-zinc-50 dark:placeholder:text-zinc-500 dark:disabled:bg-zinc-950",
    invalid
      ? "border-rose-500 focus:border-rose-500 focus:ring-rose-500/20 dark:border-rose-500 dark:focus:border-rose-400 dark:focus:ring-rose-400/20"
      : "border-slate-300 focus:border-sky-500 focus:ring-sky-500/20 dark:border-zinc-700 dark:focus:border-sky-400 dark:focus:ring-sky-400/20",
    SIZE_CLASSES[size],
    monospace && "font-mono",
    className
  );
}

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "size"> {
  size?: InputSize;
  monospace?: boolean;
  invalid?: boolean;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ size = "md", monospace = false, invalid = false, className, ...props }, ref) => (
    <input
      aria-invalid={invalid || props["aria-invalid"]}
      className={inputClassName({ size, monospace, invalid, className })}
      ref={ref}
      {...props}
    />
  )
);

Input.displayName = "Input";
