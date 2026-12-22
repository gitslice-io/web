import { Link } from "@tanstack/react-router";

import { buttonClassName } from "../../components/ui/Button";
import { PortalMenu } from "../../components/ui/PortalMenu";
import { cn } from "../../lib/cn";
import { CopyRow } from "./CopyRow";

const INSTALL_CLI_COMMAND = "curl -fsSL https://gitslice.io/install.sh | sh";

export function buildSliceQuickstartCommand(sliceLabel: string): string {
  const trimmed = sliceLabel.trim();
  return trimmed ? `${INSTALL_CLI_COMMAND} && gs init ${trimmed}` : INSTALL_CLI_COMMAND;
}

interface CheckoutMenuProps {
  gitUrl: string;
  sliceRef: string;
}

export function CheckoutMenu({ gitUrl, sliceRef }: CheckoutMenuProps) {
  const gsCommand = `gs init ${sliceRef}`;
  const workspaceDir = sliceRef.split(/[/:]/).pop() || "workspace";
  const lazyCommand = `gs init --lazy ${sliceRef} ./${workspaceDir}`;
  const quickstartCommand = buildSliceQuickstartCommand(sliceRef);

  return (
    <PortalMenu
      align="right"
      panelClassName="w-[min(28rem,calc(100vw-1rem))] max-h-[min(34rem,calc(100dvh-5rem))] overflow-y-auto p-3.5"
      renderTrigger={({ open, ref, toggle }) => (
        <button
          aria-expanded={open}
          aria-haspopup="menu"
          className={buttonClassName({
            className: "cursor-pointer gap-1.5 py-1.5",
            size: "sm",
            variant: "primary"
          })}
          onClick={toggle}
          ref={ref}
          type="button"
        >
          Checkout
          <span
            aria-hidden="true"
            className={cn(
              "text-[0.65rem] text-zinc-300 transition dark:text-zinc-600",
              open && "rotate-180"
            )}
          >
            ▾
          </span>
        </button>
      )}
    >
      {({ close }) => (
        <>
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-normal text-slate-600 dark:text-zinc-400">
              gs CLI
            </span>
            <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[0.65rem] font-semibold uppercase tracking-normal text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
              recommended
            </span>
          </div>
          <CopyRow label="gs command to check out this slice" value={gsCommand} />
          <p className="mt-1.5 text-xs leading-5 text-slate-500 dark:text-zinc-400">
            Creates a copy-on-write workspace for this slice. Sign in first with{" "}
            <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[0.7rem] text-slate-700 dark:bg-zinc-800 dark:text-zinc-300">
              gs auth login
            </code>
            .
          </p>

          <div className="mt-3 border-t border-slate-100 pt-3 dark:border-zinc-800">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-normal text-slate-600 dark:text-zinc-400">
                Lazy mount
              </span>
              <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[0.65rem] font-semibold uppercase tracking-normal text-sky-700 dark:bg-sky-950/40 dark:text-sky-300">
                on demand
              </span>
            </div>
            <CopyRow label="gs command to mount this slice" value={lazyCommand} />
            <p className="mt-1.5 text-xs leading-5 text-slate-500 dark:text-zinc-400">
              Mounts instantly without downloading every file—files stream on read, and edits stay
              local until you create a changeset (NFSv3 on macOS, FUSE on Linux).
            </p>
          </div>

          <div className="mt-3 border-t border-slate-100 pt-3 dark:border-zinc-800">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-normal text-slate-600 dark:text-zinc-400">
                Install + checkout
              </span>
              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[0.65rem] font-semibold uppercase tracking-normal text-slate-600 dark:bg-zinc-800 dark:text-zinc-300">
                new to gs
              </span>
            </div>
            <CopyRow label="install gs CLI and check out this slice" value={quickstartCommand} />
          </div>

          <div className="mt-3 border-t border-slate-100 pt-3 dark:border-zinc-800">
            <span className="text-xs font-semibold uppercase tracking-normal text-slate-600 dark:text-zinc-400">
              Git
            </span>
            <CopyRow label="git clone command" value={`git clone ${gitUrl}`} />
          </div>

          <div className="mt-3 flex items-center justify-between gap-3 border-t border-slate-100 pt-2.5 text-xs dark:border-zinc-800">
            <Link
              className="font-medium text-slate-600 underline decoration-slate-300 underline-offset-4 transition hover:text-zinc-950 hover:decoration-zinc-500 dark:text-zinc-400 dark:decoration-zinc-700 dark:hover:text-zinc-100"
              onClick={close}
              params={{ section: "cli" }}
              to="/doc/$section"
            >
              CLI docs
            </Link>
            <Link
              className="font-medium text-slate-600 underline decoration-slate-300 underline-offset-4 transition hover:text-zinc-950 hover:decoration-zinc-500 dark:text-zinc-400 dark:decoration-zinc-700 dark:hover:text-zinc-100"
              onClick={close}
              params={{ section: "vs-worktrees" }}
              to="/doc/$section"
            >
              vs. Git
            </Link>
          </div>
        </>
      )}
    </PortalMenu>
  );
}