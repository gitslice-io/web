import {
  autoUpdate,
  flip,
  offset,
  shift,
  useFloating
} from "@floating-ui/react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject
} from "react";
import { createPortal } from "react-dom";

import { cn } from "../../lib/cn";
import {
  MobileOverlayScrim,
  POPOVER_ENTER_CLASS,
  POPOVER_SURFACE_BASE_CLASS,
  topLayerPortalContainer
} from "./OverlaySurface";

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

export interface PortalMenuRenderTriggerProps {
  open: boolean;
  ref: RefObject<HTMLButtonElement>;
  toggle: () => void;
}

export interface PortalMenuProps {
  align?: "left" | "right";
  children: ReactNode | ((controls: { close: () => void }) => ReactNode);
  panelClassName?: string;
  renderTrigger: (props: PortalMenuRenderTriggerProps) => ReactNode;
}

// Viewport-clamped dropdown positioned by Floating UI and rendered in the
// top-layer portal container (active <dialog> or document.body) so
// overflow:auto ancestors never clip it. Closes on outside click, Escape,
// external scroll, or resize.
export function PortalMenu({
  align = "right",
  children,
  panelClassName,
  renderTrigger
}: PortalMenuProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const { floatingStyles, isPositioned, placement, refs } = useFloating({
    open,
    onOpenChange: setOpen,
    placement: align === "left" ? "bottom-start" : "bottom-end",
    strategy: "fixed",
    // Position with top/left so `.surface-popover-enter`'s transform keyframes
    // animate in place instead of overriding Floating UI's translate(x, y).
    transform: false,
    whileElementsMounted: autoUpdate,
    middleware: [offset(4), flip({ padding: 8 }), shift({ padding: 8 })]
  });

  useIsomorphicLayoutEffect(() => {
    refs.setReference(triggerRef.current);
  }, [open, refs]);

  const setMenuRef = useCallback(
    (node: HTMLDivElement | null) => {
      menuRef.current = node;
      refs.setFloating(node);
    },
    [refs]
  );

  useEffect(() => {
    if (!open) {
      return;
    }

    const onOutsidePress = (event: Event) => {
      const target = event.target;
      if (
        target instanceof Node &&
        !triggerRef.current?.contains(target) &&
        !menuRef.current?.contains(target)
      ) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
        return;
      }
      if (
        event.key !== "ArrowDown" &&
        event.key !== "ArrowUp" &&
        event.key !== "Home" &&
        event.key !== "End"
      ) {
        return;
      }
      const container = menuRef.current;
      if (!container) {
        return;
      }
      const items = Array.from(
        container.querySelectorAll<HTMLElement>(
          '[role="menuitem"]:not([disabled]):not([aria-disabled="true"]), [role="menuitemradio"]:not([disabled]):not([aria-disabled="true"]), [role="menuitemcheckbox"]:not([disabled]):not([aria-disabled="true"])'
        )
      );
      if (items.length === 0) {
        return;
      }
      event.preventDefault();
      const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const currentIndex = active ? items.indexOf(active) : -1;
      let nextIndex = 0;
      switch (event.key) {
        case "ArrowDown":
          nextIndex = currentIndex >= 0 ? (currentIndex + 1) % items.length : 0;
          break;
        case "ArrowUp":
          nextIndex = currentIndex >= 0 ? (currentIndex - 1 + items.length) % items.length : items.length - 1;
          break;
        case "Home":
          nextIndex = 0;
          break;
        case "End":
          nextIndex = items.length - 1;
          break;
      }
      items[nextIndex]?.focus();
    };
    const onReflow = (event: Event) => {
      if (
        event.type === "scroll" &&
        event.target instanceof Node &&
        menuRef.current?.contains(event.target)
      ) {
        return;
      }
      setOpen(false);
    };

    document.addEventListener("pointerdown", onOutsidePress);
    document.addEventListener("mousedown", onOutsidePress);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onReflow);
    window.addEventListener("scroll", onReflow, true);

    return () => {
      document.removeEventListener("pointerdown", onOutsidePress);
      document.removeEventListener("mousedown", onOutsidePress);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onReflow);
      window.removeEventListener("scroll", onReflow, true);
    };
  }, [open]);

  const close = () => setOpen(false);
  const toggle = () => setOpen((current) => !current);
  const side: "top" | "bottom" = placement.startsWith("top") ? "top" : "bottom";

  return (
    <>
      {renderTrigger({ open, ref: triggerRef, toggle })}
      {open
        ? createPortal(
            <>
              <MobileOverlayScrim onClose={close} />
              <div
                className={cn(
                  "fixed z-[100] max-w-[calc(100vw-1rem)]",
                  POPOVER_SURFACE_BASE_CLASS,
                  isPositioned && POPOVER_ENTER_CLASS,
                  panelClassName
                )}
                data-side={side}
                ref={setMenuRef}
                role="menu"
                style={
                  isPositioned
                    ? floatingStyles
                    : { ...floatingStyles, opacity: 0, pointerEvents: "none" }
                }
              >
                {typeof children === "function" ? children({ close }) : children}
              </div>
            </>,
            topLayerPortalContainer(triggerRef.current)
          )
        : null}
    </>
  );
}
