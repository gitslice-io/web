import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";

import type { ReconcileSliceGitMirrorResponse, SliceRef } from "../../api/types";
import { useApi } from "../../api/useApi";
import { shortHash } from "../../lib/objectId";
import { notificationsKeyPrefix } from "../../queries/notifications";
import { sliceGitMirrorKey } from "../../queries/slices";
import { ConfirmDialog } from "../ConfirmDialog";
import { Button } from "../ui/Button";
import { SliceNotice, getErrorMessage } from "./SlicePageParts";

type ReconcileAction =
  | { kind: "compare" }
  | { kind: "marker"; previewId: string }
  | { kind: "overwrite"; previewId: string };

function comparisonContextLine(result: ReconcileSliceGitMirrorResponse) {
  const branch = result.branch || "main";
  const remoteShort = result.remoteHead ? shortHash(result.remoteHead) : "";
  const nativeShort = result.nativeCommit ? shortHash(result.nativeCommit) : "";

  if (result.state === "history_rewritten") {
    return (
      <>
        Remote history on <code>{branch}</code> was rewritten since the last sync
        {result.lastPushedCommit ? (
          <> (last push <code>{shortHash(result.lastPushedCommit)}</code> is no longer an ancestor)</>
        ) : null}
        .
        {remoteShort && nativeShort ? (
          <>
            {" "}
            Compared remote <code>{remoteShort}</code> with Gitslice <code>{nativeShort}</code>.
          </>
        ) : null}
      </>
    );
  }

  if (result.state === "no_prior_push") {
    return (
      <>
        Remote <code>{branch}</code> already has commits and Gitslice has no recorded push to it yet.
        {remoteShort && nativeShort ? (
          <>
            {" "}
            Compared remote <code>{remoteShort}</code> with Gitslice <code>{nativeShort}</code>.
          </>
        ) : null}
      </>
    );
  }

  return (
    <>
      <code className="break-all">{result.url}</code> on <code>{branch}</code> has{" "}
      {result.remoteCommits ?? 0} {result.remoteCommits === 1 ? "commit" : "commits"} since the last
      sync.
      {remoteShort && nativeShort ? (
        <>
          {" "}
          Compared remote <code>{remoteShort}</code> with Gitslice <code>{nativeShort}</code>.
        </>
      ) : null}
    </>
  );
}

export function MirrorReconciliation({
  compact = false,
  onClose,
  paused = false,
  slice
}: {
  compact?: boolean;
  onClose?: () => void;
  paused?: boolean;
  slice: SliceRef;
}) {
  const api = useApi();
  const queryClient = useQueryClient();
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);

  const comparison = useMutation({
    retry: false,
    mutationFn: (action: ReconcileAction) => {
      if (action.kind === "marker") {
        return api.reconcileSliceGitMirror({ slice, apply: true, previewId: action.previewId });
      }
      if (action.kind === "overwrite") {
        return api.reconcileSliceGitMirror({
          slice,
          apply: true,
          previewId: action.previewId,
          mode: "overwrite"
        });
      }
      return api.reconcileSliceGitMirror({ slice });
    },
    onSuccess: (result) => {
      setConfirmOverwrite(false);
      if (result.markerCommit) {
        void queryClient.invalidateQueries({ queryKey: sliceGitMirrorKey(slice) });
        void queryClient.invalidateQueries({ queryKey: notificationsKeyPrefix });
      }
    },
    onError: () => {
      setConfirmOverwrite(false);
    }
  });

  const pushNow = useMutation({
    retry: false,
    mutationFn: () => api.pushSliceGitMirror({ slice }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: sliceGitMirrorKey(slice) });
      void queryClient.invalidateQueries({ queryKey: notificationsKeyPrefix });
    }
  });

  const result = comparison.data;
  const previewId = result?.treesMatch && result.previewId ? result.previewId : "";
  const overwritePreviewId = !result?.treesMatch && result?.overwritePreviewId ? result.overwritePreviewId : "";
  const alreadySyncable = result?.state === "already_syncable";
  const applying =
    comparison.isPending &&
    (comparison.variables?.kind === "marker" || comparison.variables?.kind === "overwrite");

  if (result?.markerCommit) {
    return (
      <p className="mt-3 text-xs text-emerald-700 dark:text-emerald-300 sm:text-sm" role="status">
        Added commit <code className="font-mono">{shortHash(result.markerCommit)}</code>.{" "}
        {paused
          ? "Mirror updated. Resume the mirror when ready."
          : "Mirror verification queued."}
      </p>
    );
  }

  if (pushNow.isSuccess) {
    return (
      <p className="mt-3 text-xs text-emerald-700 dark:text-emerald-300 sm:text-sm" role="status">
        Push queued. Mirror status will update shortly.
      </p>
    );
  }

  return (
    <div
      aria-live="polite"
      className={
        compact
          ? "mt-2 space-y-2 border-t border-amber-200/80 pt-2 text-xs dark:border-amber-900/70"
          : "mt-3 space-y-3 border-t border-slate-200 pt-3 text-sm dark:border-zinc-800"
      }
    >
      {comparison.isError ? (
        compact ? (
          <div
            className="rounded-md border border-rose-200 bg-rose-50/90 px-2.5 py-2 text-xs text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-200"
            role="alert"
          >
            <p className="font-semibold">Could not compare mirror</p>
            <p className="mt-0.5 leading-5">{getErrorMessage(comparison.error)}</p>
          </div>
        ) : (
          <SliceNotice title="Could not reconcile mirror" tone="error">
            {getErrorMessage(comparison.error)}
          </SliceNotice>
        )
      ) : pushNow.isError ? (
        <div
          className="rounded-md border border-rose-200 bg-rose-50/90 px-2.5 py-2 text-xs text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-200"
          role="alert"
        >
          {getErrorMessage(pushNow.error)}
        </div>
      ) : alreadySyncable ? (
        <>
          <p className="font-semibold">Branch is ready to sync</p>
          <p className="text-xs text-slate-600 dark:text-zinc-400">
            The remote branch <code>{result.branch || "main"}</code> is no longer diverged.
            {paused
              ? " Resume the mirror to push pending changes."
              : " Run a normal push to clear the error and resume mirroring."}
          </p>
        </>
      ) : result ? (
        <>
          <p className="font-semibold">{result.treesMatch ? "Files match" : "Files differ"}</p>
          <p className="break-words text-xs text-slate-600 dark:text-zinc-400">
            {comparisonContextLine(result)}
          </p>
          {previewId ? (
            <p className={compact ? "text-xs leading-5" : undefined}>
              Reconciliation adds one empty commit to <code>{result.branch || "main"}</code> and may
              trigger CI. All files and existing commits stay intact.
            </p>
          ) : (
            <p className={compact ? "text-xs leading-5" : undefined}>
              Review the remote changes and land them in Gitslice before comparing again
              {overwritePreviewId
                ? ", or overwrite remote files with Gitslice’s current snapshot."
                : "."}
            </p>
          )}
        </>
      ) : (
        <p className={compact ? "text-xs leading-5" : undefined}>
          The remote branch has diverged. Compare files to check whether the mirror can resume safely.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {alreadySyncable ? (
          <>
            {!paused ? (
              <Button
                disabled={pushNow.isPending}
                onClick={() => pushNow.mutate()}
                size="sm"
                variant="primary"
              >
                {pushNow.isPending ? "Queuing…" : "Push now"}
              </Button>
            ) : null}
            <Button
              disabled={pushNow.isPending}
              onClick={() => {
                pushNow.reset();
                comparison.reset();
              }}
              size="sm"
              variant="ghost"
            >
              Cancel
            </Button>
          </>
        ) : previewId ? (
          <>
            <Button
              disabled={comparison.isPending}
              onClick={() => comparison.mutate({ kind: "marker", previewId })}
              size="sm"
              variant="primary"
            >
              {applying ? "Reconciling…" : "Reconcile mirror"}
            </Button>
            {!applying ? (
              <Button
                disabled={comparison.isPending}
                onClick={() => comparison.reset()}
                size="sm"
                variant="ghost"
              >
                Cancel
              </Button>
            ) : null}
          </>
        ) : (
          <>
            <Button
              disabled={comparison.isPending}
              onClick={() => comparison.mutate({ kind: "compare" })}
              size="sm"
              variant="secondary"
            >
              {comparison.isPending
                ? applying
                  ? "Reconciling…"
                  : "Comparing…"
                : comparison.isError
                  ? "Try again"
                  : "Compare files"}
            </Button>
            {overwritePreviewId && !compact ? (
              <Button
                disabled={comparison.isPending}
                onClick={() => setConfirmOverwrite(true)}
                size="sm"
                variant="danger"
              >
                Overwrite remote files…
              </Button>
            ) : null}
            {overwritePreviewId && compact && slice.account && slice.slice ? (
              <Link
                className="text-xs font-medium text-amber-950 underline underline-offset-2 hover:text-amber-800 dark:text-amber-200 dark:hover:text-amber-100"
                hash="git-mirror"
                onClick={onClose}
                params={{ account: slice.account, slice: slice.slice }}
                to="/slices/$account/$slice/settings"
              >
                Overwrite in settings →
              </Link>
            ) : null}
            {result || comparison.isError ? (
              <Button
                disabled={comparison.isPending}
                onClick={() => comparison.reset()}
                size="sm"
                variant="ghost"
              >
                {comparison.isError ? "Clear error" : "Cancel"}
              </Button>
            ) : null}
          </>
        )}
      </div>

      {overwritePreviewId && result ? (
        <ConfirmDialog
          busy={comparison.isPending}
          confirmLabel={comparison.isPending ? "Syncing files…" : "Overwrite remote files"}
          message={
            <div className="space-y-2">
              <p>
                This appends a single commit to{" "}
                <code className="font-mono text-xs">{result.branch || "main"}</code> on{" "}
                <code className="break-all font-mono text-xs">{result.url}</code> that replaces
                the remote branch&apos;s files with Gitslice&apos;s current snapshot (
                <code className="font-mono text-xs">
                  {result.nativeCommit ? shortHash(result.nativeCommit) : "current"}
                </code>
                ).
              </p>
              <p className="text-xs text-slate-600 dark:text-zinc-400">
                The push is guarded against concurrent changes to remote commit{" "}
                <code className="font-mono">{shortHash(result.remoteHead || "")}</code>. Previous
                remote commits stay in Git history as the parent commit, and CI workflows may run.
              </p>
            </div>
          }
          onCancel={() => setConfirmOverwrite(false)}
          onConfirm={() =>
            comparison.mutate({ kind: "overwrite", previewId: overwritePreviewId })
          }
          open={confirmOverwrite}
          title="Overwrite remote files to match Gitslice?"
          tone="danger"
        />
      ) : null}
    </div>
  );
}
