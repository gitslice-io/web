import type { LucideIcon, LucideProps } from "lucide-react";

import { cn } from "../../lib/cn";

/** Canonical stroke width for all Lucide UI icons on the 24x24 grid. */
export const ICON_STROKE_WIDTH = 1.75;

export type IconSize = "xs" | "sm" | "md";

export const ICON_SIZE_CLASSES: Record<IconSize, string> = {
  xs: "size-3.5",
  sm: "size-4",
  md: "size-5"
};

export interface IconProps extends Omit<LucideProps, "size"> {
  icon: LucideIcon;
  size?: IconSize;
}

/**
 * Standardized Lucide icon wrapper enforcing Gitslice's 24x24 / 1.75px stroke
 * grid and decorative `aria-hidden="true"` default (override with `aria-label`
 * only when the icon is standalone without adjacent text).
 */
export function Icon({
  icon: LucideComponent,
  size = "sm",
  strokeWidth = ICON_STROKE_WIDTH,
  className,
  ...props
}: IconProps) {
  const isLabelled = Boolean(props["aria-label"] || props["aria-labelledby"]);
  return (
    <LucideComponent
      aria-hidden={isLabelled ? undefined : true}
      className={cn("shrink-0", ICON_SIZE_CLASSES[size], className)}
      strokeWidth={strokeWidth}
      {...props}
    />
  );
}
