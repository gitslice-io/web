import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";

import type { SliceRef } from "../../api/types";
import { useApi } from "../../api/useApi";
import { notificationsKeyPrefix } from "../../queries/notifications";
import { sliceSecretsQuery } from "../../queries/secrets";
import {
  sliceGitMirrorKey,
  sliceGitMirrorQuery
} from "../../queries/slices";
import { ConfirmDialog } from "../ConfirmDialog";
import {
  LIVE_EVENTS_FALLBACK_POLL_MS,
  useLiveEventsStatus,
  useWatchScope
} from "../LiveEventsProvider";
import { InfoPopover } from "../ui/InfoPopover";
import { MirrorReconciliation } from "./MirrorReconciliation";
import { SliceLoadingBlock, SliceNotice, SlicePanel, getErrorMessage } from "./SlicePageParts";
import { MirrorConfigForm } from "./git-mirror/MirrorConfigForm";
import { MirrorStatusCard } from "./git-mirror/MirrorStatusCard";
import {
  buildSetMirrorInput,
  collectMirrorSecretNames,
  draftOf,
  type MirrorDraft
} from "./git-mirror/mirrorDraft";

export const sliceGitMirrorQueryKey = sliceGitMirrorKey;

/**
 * The slice's Git mirror (design/35_git_mirrors.md): the server pushes every
 * landing and tag to a repository elsewhere, such as GitHub. The token is one
 * of the slice's secrets, chosen by name.
 */
export function SliceGitMirrorPanel({ slice }: { slice: SliceRef }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const queryKey = sliceGitMirrorKey(slice);
  const [draft, setDraft] = useState<MirrorDraft>(draftOf(null));
  const [removing, setRemoving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const { connected: liveConnected } = useLiveEventsStatus();
  useWatchScope({
    sliceRefs: slice.account && slice.slice ? [slice] : [],
    enabled: Boolean(slice.account && slice.slice)
  });

  const mirrorQuery = useQuery({
    ...sliceGitMirrorQuery(api, slice),
    // Live mirror events invalidate the query; fall back to low-frequency polling when disconnected.
    refetchInterval: (query) =>
      query.state.data?.pending
        ? liveConnected
          ? false
          : LIVE_EVENTS_FALLBACK_POLL_MS
        : false
  });
  const secretsQuery = useQuery(sliceSecretsQuery(api, slice));
  const mirror = mirrorQuery.data ?? null;
  useEffect(() => {
    setDraft(draftOf(mirror));
    // Reset the form when the saved setting changes, not on every poll.
  }, [
    mirror?.url,
    mirror?.branch,
    mirror?.username,
    mirror?.tokenSecret,
    mirror?.mode,
    mirror?.webhookSecret,
    mirror?.pollIntervalSeconds,
    mirror?.mirrorChangesets,
    mirror?.changesetRefPrefix,
    mirror?.openPullRequests,
    mirror?.prIdentity,
    mirror?.requireUserIdentity
  ]);

  const refresh = () => queryClient.invalidateQueries({ queryKey });
  const onError = (err: unknown) => {
    setMessage("");
    setError(getErrorMessage(err));
  };
  const save = useMutation({
    mutationFn: () => api.setSliceGitMirror(buildSetMirrorInput(slice, draft)),
    onSuccess: async (saved) => {
      setError("");
      setMessage(
        saved.mode === "follow"
          ? "Saved. Follower sync starts in a moment."
          : "Saved. The first push starts in a moment."
      );
      queryClient.setQueryData(queryKey, saved);
      await refresh();
    },
    onError
  });
  const push = useMutation({
    mutationFn: () => api.pushSliceGitMirror({ slice }),
    onSuccess: async (saved) => {
      setError("");
      setMessage(saved.mode === "follow" ? "Sync queued." : "Push queued.");
      queryClient.setQueryData(queryKey, saved);
      await refresh();
    },
    onError
  });
  const togglePaused = useMutation({
    mutationFn: (paused: boolean) => api.setSliceGitMirrorPaused({ slice, paused }),
    onSuccess: async (saved, paused) => {
      setError("");
      setMessage(
        paused
          ? "Mirror paused. Automatic syncing and alerts stopped."
          : "Mirror resumed. Sync queued."
      );
      queryClient.setQueryData(queryKey, saved);
      await Promise.all([
        refresh(),
        queryClient.invalidateQueries({ queryKey: notificationsKeyPrefix })
      ]);
    },
    onError
  });
  const remove = useMutation({
    mutationFn: () => api.deleteSliceGitMirror({ slice }),
    onSuccess: async () => {
      setRemoving(false);
      setError("");
      setMessage("Mirroring stopped. The remote keeps what it has.");
      queryClient.setQueryData(queryKey, null);
      await Promise.all([
        refresh(),
        queryClient.invalidateQueries({ queryKey: notificationsKeyPrefix })
      ]);
    },
    onError: (err) => {
      setRemoving(false);
      onError(err);
    }
  });
  const busy = save.isPending || push.isPending || togglePaused.isPending || remove.isPending;
  const secretNames = collectMirrorSecretNames(secretsQuery.data, draft);
  const changed = JSON.stringify(draft) !== JSON.stringify(draftOf(mirror));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate();
  };

  return (
    <SlicePanel>
      <div className="flex items-center gap-1.5">
        <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">Git mirror &amp; follower sync</h2>
        <InfoPopover docHash="adoption-modes" docSection="mirrors" label="About Git mirrors">
          In push mode, Gitslice is the source of truth. In follow mode, GitHub stays the source of
          truth, direct submits to <code className="font-mono text-[11px]">main</code> are disabled,
          and changesets can open draft GitHub PRs.
        </InfoPopover>
      </div>
      <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-600 dark:text-zinc-400">
        Push landings from this slice to GitHub, or follow a GitHub branch continuously.
      </p>

      {mirrorQuery.isLoading ? (
        <div className="mt-4">
          <SliceLoadingBlock />
        </div>
      ) : mirrorQuery.isError ? (
        <div className="mt-4">
          <SliceNotice title="Could not load the mirror" tone="error">
            {getErrorMessage(mirrorQuery.error)}
          </SliceNotice>
        </div>
      ) : (
        <>
          {mirror ? <MirrorStatusCard mirror={mirror} /> : null}
          {mirror && mirror.mode !== "follow" && mirror.diverged ? (
            <MirrorReconciliation
              key={[slice.account, slice.slice, mirror.url, mirror.branch, mirror.lastPushedCommit].join(":")}
              paused={Boolean(mirror.paused)}
              slice={slice}
            />
          ) : null}
          <MirrorConfigForm
            busy={busy}
            changed={changed}
            draft={draft}
            isPausePending={togglePaused.isPending}
            isPushPending={push.isPending}
            isSavePending={save.isPending}
            mirror={mirror}
            onChangeDraft={setDraft}
            onPush={() => push.mutate()}
            onRequestRemove={() => setRemoving(true)}
            onSubmit={submit}
            onTogglePaused={() => togglePaused.mutate(!mirror?.paused)}
            secretNames={secretNames}
            slice={slice}
          />
        </>
      )}

      {error ? (
        <div className="mt-3">
          <SliceNotice title="Could not change the mirror" tone="error">
            {error}
          </SliceNotice>
        </div>
      ) : message ? (
        <p className="mt-3 text-sm text-emerald-700 dark:text-emerald-300">{message}</p>
      ) : null}

      <ConfirmDialog
        busy={remove.isPending}
        confirmLabel="Stop mirroring"
        message={<>The server stops pushing to {mirror?.url}. The repository keeps what it has.</>}
        onCancel={() => setRemoving(false)}
        onConfirm={() => remove.mutate()}
        open={removing}
        title="Stop mirroring?"
        tone="danger"
      />
    </SlicePanel>
  );
}
