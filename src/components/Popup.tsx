import type { ReactNode } from "react";

import { ModalDialog } from "./ui/ModalDialog";

interface PopupProps {
  open: boolean;
  onClose(): void;
  title: string;
  description?: string;
  children: ReactNode;
}

/**
 * Centered compact modal dialog backed by the canonical native `<dialog>`
 * `ModalDialog` primitive so all modals share top-layer stacking, light-dismiss,
 * focus restoration, and enter motion.
 */
export function Popup({ children, description, onClose, open, title }: PopupProps) {
  return (
    <ModalDialog
      closeLabel={`Close ${title}`}
      closeVariant="icon"
      maxWidthClassName="max-w-md"
      onClose={onClose}
      open={open}
      subtitle={
        description ? (
          <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-zinc-400">{description}</p>
        ) : undefined
      }
      title={title}
    >
      <div className="p-4">{children}</div>
    </ModalDialog>
  );
}
