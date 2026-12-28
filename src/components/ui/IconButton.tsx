import { forwardRef, type ButtonHTMLAttributes } from "react";

import { cn } from "../../lib/cn";
import { buttonClassName, type ButtonSize, type ButtonVariant } from "./Button";

const ICON_BUTTON_SIZE_CLASSES: Record<ButtonSize, string> = {
  xs: "size-7 px-0",
  sm: "size-8 px-0",
  md: "size-9 px-0"
};

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  "aria-label": string;
  variant?: ButtonVariant;
  size?: ButtonSize;
}

/**
 * Square icon-only button enforcing an accessible label, consistent control
 * height (`size-7` / `size-8` / `size-9`), and generous touch targets on
 * coarse pointers.
 */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(
  ({ variant = "ghost", size = "sm", className, type = "button", ...props }, ref) => (
    <button
      className={buttonClassName({
        variant,
        size,
        className: cn(
          "shrink-0 [@media(pointer:coarse)]:min-h-10 [@media(pointer:coarse)]:min-w-10",
          ICON_BUTTON_SIZE_CLASSES[size],
          className
        )
      })}
      ref={ref}
      type={type}
      {...props}
    />
  )
);

IconButton.displayName = "IconButton";
