import { notificationsKeyPrefix } from "../../queries/notifications";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import type { SliceRef } from "../../api/types";
import { useApi } from "../../api/useApi";
import { shortHash } from "../../lib/objectId";
import { sliceGitMirrorKey } from "../../queries/slices";
import { Button } from "../ui/Button";
import { SliceNotice, getErrorMessage } from "./SlicePageParts";

export function MirrorReconciliation({ slice }: { slice: SliceRef }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const comparison = useMutation({
    retry: false,
    mutationFn: (previewId: string) =>
      api.reconcileSliceGitMirror(previewId ? { slice, apply: true, previewId } : { slice }),
    onSuccess: (result) => {
      if (result.markerCommit) {
        void queryClient.invalidateQueries({ queryKey: sliceGitMirrorKey(slice) });
        void queryClient.invalidateQueries({ queryKey: notificationsKeyPrefix });
      }
    }
  });
  const result = comparison.data;
  const previewId = result?.treesMatch && result.previewId;

  if (result?.markerCommit) {
    return (
      <p className="mt-3 text-sm text-emerald-700 dark:text-emerald-300" role="status">
        Added commit <code>{shortHash(result.markerCommit)}</code>. Mirror verification queued.
      </p>
    );
  }

  return (
    <div aria-live="polite" className="mt-3 space-y-3 border-t border-slate-200 pt-3 text-sm dark:border-zinc-800">
      {comparison.isError ? (
        <SliceNotice title="Could not reconcile mirror" tone="error">
          {getErrorMessage(comparison.error)}
        </SliceNotice>
      ) : result ? (
        <>
          <p className="font-semibold">{result.treesMatch ? "Files match" : "Files differ"}</p>
          <p className="break-words text-xs text-slate-600 dark:text-zinc-400">
            <code className="break-all">{result.url}</code> on <code>{result.branch}</code> has {result.remoteCommits}{" "}
            {result.remoteCommits === 1 ? "commit" : "commits"} since the last sync.
            {" "}Compared remote <code>{shortHash(result.remoteHead)}</code> with Gitslice{" "}
            <code>{shortHash(result.nativeCommit)}</code>.
          </p>
          {previewId ? (
            <p>
              Reconciliation adds one empty commit to <code>{result.branch}</code> and may trigger CI.
              All files and existing commits stay intact.
            </p>
          ) : (
            <p>Review the remote changes and land them in Gitslice before comparing again.</p>
          )}
        </>
      ) : (
        <p>The remote branch has diverged. Compare files to check whether the mirror can resume safely.</p>
      )}
      <div className="flex flex-wrap gap-2">
        {previewId ? (
          <Button disabled={comparison.isPending} onClick={() => comparison.mutate(previewId)} variant="primary">
            {comparison.isPending ? "Reconciling…" : "Reconcile mirror"}
          </Button>
        ) : (
          <Button disabled={comparison.isPending} onClick={() => comparison.mutate("")}>
            {comparison.isPending
              ? comparison.variables ? "Reconciling…" : "Comparing…"
              : "Compare files"}
          </Button>
        )}
        {result ? (
          <Button disabled={comparison.isPending} onClick={() => comparison.reset()} variant="ghost">Cancel</Button>
        ) : null}
      </div>
    </div>
  );
}
