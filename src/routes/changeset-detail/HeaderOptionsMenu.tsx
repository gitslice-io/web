import type { ReactNode } from "react";

import { PortalMenu } from "../../components/ui/PortalMenu";
import { cn } from "../../lib/cn";
import { useCopyToClipboard } from "../../lib/useCopyToClipboard";

const ITEM_CLASS =
  "flex w-full items-center justify-between gap-3 rounded-md px-2.5 py-2 text-left text-sm text-zinc-800 transition hover:bg-slate-100 focus-visible:bg-slate-100 focus-visible:outline-none dark:text-zinc-200 dark:hover:bg-zinc-800 dark:focus-visible:bg-zinc-800";

// The header's quiet "⋯" menu: rarely used changeset-info actions (edit,
// copy link / id / base commit) that used to sit as separate buttons and chips
// around the title.
export function HeaderOptionsMenu({
  baseCommit,
  changesetId,
  onEdit,
  shareUrl
}: {
  baseCommit?: { full: string; short: string };
  changesetId: string;
  onEdit?: () => void;
  shareUrl?: string;
}) {
  return (
    <PortalMenu
      panelClassName="w-64 p-1"
      renderTrigger={({ open, ref, toggle }) => (
        <button
          aria-expanded={open}
          aria-haspopup="menu"
          aria-label="Changeset options"
          className={cn(
            "inline-flex size-8 shrink-0 items-center justify-center rounded-md text-slate-500 transition hover:bg-slate-100 hover:text-zinc-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-50",
            open && "bg-slate-100 text-zinc-950 dark:bg-zinc-800 dark:text-zinc-50"
          )}
          onClick={toggle}
          ref={ref}
          title="Changeset options"
          type="button"
        >
          <svg aria-hidden="true" className="size-4" fill="currentColor" viewBox="0 0 16 16">
            <circle cx="3" cy="8" r="1.5" />
            <circle cx="8" cy="8" r="1.5" />
            <circle cx="13" cy="8" r="1.5" />
          </svg>
        </button>
      )}
    >
      {({ close }) => (
        <>
          {onEdit ? (
            <button
              className={ITEM_CLASS}
              onClick={() => {
                close();
                onEdit();
              }}
              role="menuitem"
              type="button"
            >
              Edit{" "}
              <span className="text-xs text-slate-400 dark:text-zinc-500">title &amp; description</span>
            </button>
          ) : null}
          {shareUrl ? <CopyMenuItem label="Copy link" value={shareUrl} /> : null}
          {changesetId ? (
            <CopyMenuItem hint={changesetId} label="Copy ID" value={changesetId} />
          ) : null}
          {baseCommit ? (
            <CopyMenuItem hint={baseCommit.short} label="Copy base commit" value={baseCommit.full} />
          ) : null}
        </>
      )}
    </PortalMenu>
  );
}

function CopyMenuItem({
  hint,
  label,
  value
}: {
  hint?: ReactNode;
  label: string;
  value: string;
}) {
  const { announcement, copy, status } = useCopyToClipboard({ resetMs: 1500 });
  return (
    <>
      <button
        className={ITEM_CLASS}
        onClick={() => void copy(value)}
        role="menuitem"
        title={value}
        type="button"
      >
        <span>{status === "copied" ? "Copied" : status === "failed" ? "Copy failed" : label}</span>{" "}
        {hint ? (
          <span className="truncate font-mono text-xs text-slate-400 dark:text-zinc-500">{hint}</span>
        ) : null}
      </button>
      <span aria-live="polite" className="sr-only" role="status">
        {announcement}
      </span>
    </>
  );
}
