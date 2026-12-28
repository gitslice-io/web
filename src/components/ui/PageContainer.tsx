import type { HTMLAttributes, ReactNode } from "react";

import { cn } from "../../lib/cn";

export type PageContainerSize = "narrow" | "standard" | "wide" | "full";

const SIZE_CLASSES: Record<PageContainerSize, string> = {
  narrow: "max-w-3xl",
  standard: "max-w-5xl",
  wide: "max-w-[100rem]",
  full: "max-w-full"
};

export interface PageContainerProps extends HTMLAttributes<HTMLElement> {
  as?: "section" | "div";
  size?: PageContainerSize;
  children: ReactNode;
}

/** Canonical centered page-width wrapper to keep horizontal measure consistent across routes. */
export function PageContainer({
  as: Component = "section",
  size = "standard",
  className,
  children,
  ...props
}: PageContainerProps) {
  return (
    <Component className={cn("mx-auto w-full min-w-0", SIZE_CLASSES[size], className)} {...props}>
      {children}
    </Component>
  );
}
