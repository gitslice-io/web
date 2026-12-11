// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useNativeDialog } from "./useNativeDialog";

function DialogHarness({ open, onClose }: { open: boolean; onClose(): void }) {
  const { dialogRef, dialogProps } = useNativeDialog({ open, onClose });
  return (
    <dialog data-testid="dlg" ref={dialogRef} {...dialogProps}>
      content
    </dialog>
  );
}

function installAsyncDialogApi(dialog: HTMLDialogElement) {
  let isOpen = false;
  Object.defineProperty(dialog, "open", {
    configurable: true,
    get: () => isOpen
  });
  const showModal = vi.fn(() => {
    isOpen = true;
    dialog.setAttribute("open", "");
  });
  const close = vi.fn(() => {
    isOpen = false;
    dialog.removeAttribute("open");
    // Real browsers dispatch `close` asynchronously after `dialog.close()`.
    queueMicrotask(() => {
      dialog.dispatchEvent(new Event("close"));
    });
  });
  dialog.showModal = showModal;
  dialog.close = close;
  return { showModal, close };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("useNativeDialog", () => {
  it("does not close or reopen the dialog when an inline onClose callback identity changes", () => {
    const firstOnClose = vi.fn();
    const secondOnClose = vi.fn();

    const { getByTestId, rerender } = render(
      <DialogHarness onClose={firstOnClose} open={false} />
    );
    const dialog = getByTestId("dlg") as HTMLDialogElement;
    const { showModal, close } = installAsyncDialogApi(dialog);

    rerender(<DialogHarness onClose={firstOnClose} open={true} />);
    expect(showModal).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(0);

    // Re-render with a fresh inline onClose while staying open.
    rerender(<DialogHarness onClose={secondOnClose} open={true} />);
    expect(showModal).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(0);

    // A user-initiated close calls the latest callback.
    fireEvent(dialog, new Event("close"));
    expect(firstOnClose).not.toHaveBeenCalled();
    expect(secondOnClose).toHaveBeenCalledTimes(1);
  });

  it("ignores async close events from programmatic closes without suppressing later user closes", async () => {
    const onClose = vi.fn();
    const { getByTestId, rerender } = render(
      <DialogHarness onClose={onClose} open={false} />
    );
    const dialog = getByTestId("dlg") as HTMLDialogElement;
    installAsyncDialogApi(dialog);

    rerender(<DialogHarness onClose={onClose} open={true} />);
    rerender(<DialogHarness onClose={onClose} open={false} />);

    // Flush the async `close` event dispatched by `dialog.close()`.
    await Promise.resolve();
    expect(onClose).not.toHaveBeenCalled();

    // Reopen and verify a real user-initiated close still notifies.
    rerender(<DialogHarness onClose={onClose} open={true} />);
    fireEvent(dialog, new Event("close"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("does not dismiss when pointer events bubble from a descendant positioned outside the dialog rect", () => {
    const onClose = vi.fn();
    function NestedOverlayHarness() {
      const { dialogRef, dialogProps } = useNativeDialog({ open: true, onClose });
      return (
        <dialog data-testid="dlg" ref={dialogRef} {...dialogProps}>
          <div data-testid="portaled-overlay">Overlay option</div>
        </dialog>
      );
    }

    const { getByTestId } = render(<NestedOverlayHarness />);
    const dialog = getByTestId("dlg") as HTMLDialogElement;
    vi.spyOn(dialog, "getBoundingClientRect").mockReturnValue({
      bottom: 200,
      height: 100,
      left: 100,
      right: 300,
      top: 100,
      width: 200,
      x: 100,
      y: 100,
      toJSON: () => ({})
    });

    const overlay = getByTestId("portaled-overlay");
    fireEvent.pointerDown(overlay, { clientX: 50, clientY: 250 });
    fireEvent.pointerUp(overlay, { clientX: 50, clientY: 250 });
    expect(onClose).not.toHaveBeenCalled();

    // Direct click on the dialog backdrop outside the rect still dismisses.
    fireEvent.pointerDown(dialog, { clientX: 50, clientY: 250 });
    fireEvent.pointerUp(dialog, { clientX: 50, clientY: 250 });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
