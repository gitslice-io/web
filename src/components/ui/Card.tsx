import type { HTMLAttributes, ReactNode } from "react";

import { cn } from "../../lib/cn";

export type CardPadding = "none" | "compact" | "default" | "spacious";

const PADDING_CLASSES: Record<CardPadding, string> = {
  none: "",
  compact: "p-3",
  default: "p-4",
  spacious: "p-5"
};

export interface CardProps extends HTMLAttributes<HTMLElement> {
  as?: "section" | "div" | "article";
  padding?: CardPadding;
  children: ReactNode;
}

/**
 * Canonical static surface container. Uses subtle container borders
 * (`slate-200`/`zinc-800`) and `rounded-lg` so interactive controls inside
 * (`border-slate-300`/`zinc-700`, `rounded-md`) read as clearly clickable.
 */
export function Card({
  as: Component = "section",
  padding = "default",
  className,
  children,
  ...props
}: CardProps) {
  return (
    <Component
      className={cn(
        "rounded-lg border border-slate-200 bg-white shadow-2xs dark:border-zinc-800 dark:bg-zinc-900",
        PADDING_CLASSES[padding],
        className
      )}
      {...props}
    >
      {children}
    </Component>
  );
}

export interface CardHeaderProps {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
}

/** Standard card header bar (`px-4 py-3`) with hairline bottom divider. */
export function CardHeader({ title, description, actions, className }: CardHeaderProps) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 px-4 py-3 dark:border-zinc-800",
        className
      )}
    >
      <div className="min-w-0 flex-1">
        <div className="text-sm font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
          {title}
        </div>
        {description ? (
          <p className="mt-0.5 text-xs leading-5 text-slate-500 dark:text-zinc-400">
            {description}
          </p>
        ) : null}
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </div>
  );
}
