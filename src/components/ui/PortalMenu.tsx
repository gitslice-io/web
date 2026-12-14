import {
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
  POPOVER_SURFACE_CLASS,
  topLayerPortalContainer
} from "./OverlaySurface";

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

// Viewport-clamped dropdown rendered in the top-layer portal container (active
// <dialog> or document.body) so overflow:auto ancestors never clip it. Closes
// on outside click, Escape, external scroll, or resize.
export function PortalMenu({
  align = "right",
  children,
  panelClassName,
  renderTrigger
}: PortalMenuProps) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; side: "top" | "bottom" } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!open) {
      setCoords(null);
      return;
    }
    if (!triggerRef.current || !menuRef.current) {
      return;
    }

    const margin = 8;
    const trigger = triggerRef.current.getBoundingClientRect();
    const menu = menuRef.current.getBoundingClientRect();
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;

    let left = align === "left" ? trigger.left : trigger.right - menu.width;
    left = Math.min(
      Math.max(margin, left),
      Math.max(margin, viewportWidth - menu.width - margin)
    );

    let top = trigger.bottom + 4;
    let side: "top" | "bottom" = "bottom";
    if (top + menu.height > viewportHeight - margin && trigger.top - menu.height - 4 >= margin) {
      top = Math.max(margin, trigger.top - menu.height - 4);
      side = "top";
    } else if (top + menu.height > viewportHeight - margin) {
      top = Math.max(margin, trigger.top - menu.height - 4);
      side = "top";
    }

    setCoords({ top: Math.round(top), left: Math.round(left), side });
  }, [open, align]);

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
                  POPOVER_SURFACE_CLASS,
                  panelClassName
                )}
                data-side={coords?.side ?? "bottom"}
                ref={menuRef}
                role="menu"
                style={{
                  top: coords?.top ?? 0,
                  left: coords?.left ?? 0,
                  visibility: coords ? "visible" : "hidden"
                }}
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
