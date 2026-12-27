// Shared elevation surface classes and mobile scrim for floating popovers and
// dropdown menus so overlays feel consistently layered across every page.

export const POPOVER_SURFACE_BASE_CLASS =
  "surface-popover rounded-xl bg-white dark:bg-zinc-900";

export const POPOVER_ENTER_CLASS = "surface-popover-enter";

export const POPOVER_SURFACE_CLASS = `${POPOVER_SURFACE_BASE_CLASS} ${POPOVER_ENTER_CLASS}`;

/**
 * Returns the portal target for floating overlays (`SelectMenu`, `PortalMenu`,
 * `SymbolPopover`, `Popup`). When opened inside a modal `<dialog>` (top layer),
 * portaling into `document.body` renders behind the dialog and is made inert by
 * the browser; portaling into the open `<dialog>` keeps `position: fixed`
 * viewport-relative while remaining interactive in the top layer.
 */
export function topLayerPortalContainer(anchor?: Element | null): HTMLElement {
  const nearestDialog = anchor?.closest?.("dialog[open]");
  if (nearestDialog instanceof HTMLElement) {
    return nearestDialog;
  }
  const openDialogs = document.querySelectorAll("dialog[open]");
  const topDialog = openDialogs[openDialogs.length - 1];
  if (topDialog instanceof HTMLElement) {
    return topDialog;
  }
  return document.body;
}

export function MobileOverlayScrim({ onClose }: { onClose: () => void }) {
  return (
    <div
      aria-hidden="true"
      className="surface-scrim-enter fixed inset-0 z-[95] bg-slate-950/25 backdrop-blur-[2px] dark:bg-black/55 sm:hidden"
      data-testid="mobile-overlay-scrim"
      onClick={onClose}
    />
  );
}
