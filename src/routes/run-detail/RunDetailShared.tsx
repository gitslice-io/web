import { Link } from "@tanstack/react-router";

import {
  isNotFoundError,
  isPermissionDeniedError,
  isUnauthenticatedError
} from "../../api/rpcError";
import { currentPath, rememberReturnTo } from "../../auth/returnTo";
import { OutputChip } from "../../components/automations/AutomationRunLog";
import { SliceNotice } from "../../components/slices/SlicePageParts";
import { Button } from "../../components/ui/Button";
import { cn } from "../../lib/cn";
import { getErrorMessage } from "../../lib/errors";

export function RunAccessNotice({
  error,
  isSignedIn,
  onRetry,
  runId
}: {
  error: unknown;
  isSignedIn: boolean;
  onRetry: () => void;
  runId: string;
}) {
  const unauth = isUnauthenticatedError(error);
  const denied = isPermissionDeniedError(error);
  const missing = isNotFoundError(error);

  if (!isSignedIn && (unauth || denied || missing)) {
    return (
      <SliceNotice title="Sign in to view this run">
        <p>
          Run <code className="font-mono text-xs">{runId}</code> may be private or require an
          authenticated session. Sign in to view its details and logs.
        </p>
        <Link
          className="mt-3 inline-flex rounded-md bg-zinc-950 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white"
          onClick={() => rememberReturnTo(currentPath())}
          reloadDocument
          to="/login"
        >
          Sign in
        </Link>
      </SliceNotice>
    );
  }

  if (unauth) {
    return (
      <SliceNotice title="Your session expired">
        <p>Sign in again to view run {runId}.</p>
        <Link
          className="mt-3 inline-flex rounded-md bg-zinc-950 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white"
          onClick={() => rememberReturnTo(currentPath())}
          reloadDocument
          to="/login"
        >
          Sign in
        </Link>
      </SliceNotice>
    );
  }

  if (denied) {
    return (
      <SliceNotice title="No access to this run">
        <p>
          You don&apos;t have permission to view run{" "}
          <code className="font-mono text-xs">{runId}</code>. It may belong to a private folder or
          account you aren&apos;t a member of.
        </p>
        <p className="mt-2">
          If an agent created it with your email, check your{" "}
          <Link className="font-medium underline underline-offset-2" to="/claims">
            claims page
          </Link>
          .
        </p>
      </SliceNotice>
    );
  }

  if (missing) {
    return (
      <SliceNotice title="Run not found">
        <p>
          No automation run or check run matches{" "}
          <code className="font-mono text-xs">{runId}</code>. Check the ID or verify you have
          access to its account.
        </p>
      </SliceNotice>
    );
  }

  return (
    <SliceNotice title="Could not load run" tone="error">
      <p>{getErrorMessage(error, "Unable to fetch run details.")}</p>
      <div className="mt-3">
        <Button onClick={onRetry} size="xs" variant="secondary">
          Retry
        </Button>
      </div>
    </SliceNotice>
  );
}

export function LiveStatusPill({ connected }: { connected: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-semibold",
        connected
          ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200"
          : "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200"
      )}
      data-testid="run-live-pill"
      title={
        connected
          ? "Connected to live push updates"
          : "Live stream reconnecting — polling periodically"
      }
    >
      <span
        aria-hidden
        className={cn(
          "h-1.5 w-1.5 animate-pulse rounded-full",
          connected ? "bg-emerald-500" : "bg-amber-500"
        )}
      />
      {connected ? "Live" : "Updating"}
    </span>
  );
}

export function KeyValueSection({
  defaultOpen = false,
  entries,
  renderChip = false,
  title
}: {
  defaultOpen?: boolean;
  entries: [string, string][];
  renderChip?: boolean;
  title: string;
}) {
  if (entries.length === 0) {
    return null;
  }
  return (
    <details
      className="rounded-md border border-slate-200 bg-slate-50/70 dark:border-zinc-800 dark:bg-zinc-950/50"
      open={defaultOpen}
    >
      <summary className="cursor-pointer select-none px-3 py-2 text-xs font-semibold uppercase tracking-wide text-slate-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-100">
        {title} ({entries.length})
      </summary>
      <div className="border-t border-slate-200 px-3 py-2.5 dark:border-zinc-800">
        {renderChip ? (
          <div className="flex flex-wrap gap-1.5">
            {entries.map(([k, v]) => (
              <OutputChip key={k} k={k} v={v} />
            ))}
          </div>
        ) : (
          <dl className="grid gap-1.5 sm:grid-cols-[minmax(8rem,auto)_minmax(0,1fr)]">
            {entries.map(([k, v]) => (
              <div className="contents" key={k}>
                <dt className="truncate font-mono text-xs font-medium text-slate-600 dark:text-zinc-400">
                  {k}
                </dt>
                <dd className="break-all font-mono text-xs text-zinc-900 dark:text-zinc-100">
                  {v || <span className="italic text-slate-400">(empty)</span>}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </details>
  );
}
