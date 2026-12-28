import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";

import type { Slice, SliceRef } from "../../api/types";
import { useApi } from "../../api/useApi";
import { shortHash } from "../../lib/objectId";
import { formatDepotPath, normalizeDepotPathInput } from "../../lib/repoPaths";
import { notificationsKeyPrefix } from "../../queries/notifications";
import { sliceGitMirrorKey, sliceGitMirrorQuery } from "../../queries/slices";
import {
  LIVE_EVENTS_FALLBACK_POLL_MS,
  useLiveEventsStatus,
  useWatchScope
} from "../LiveEventsProvider";
import { Timestamp } from "../Timestamp";
import { Button } from "../ui/Button";
import { CopyButton } from "../ui/CopyButton";
import { MirrorReconciliation } from "./MirrorReconciliation";
import { SliceNotice, getErrorMessage } from "./SlicePageParts";

/**
 * Links-only configuration summary for file-backed slice & folder settings
 * (docs/design/43_file_backed_slice_config.md). Configuration edits happen in
 * version-controlled .gitslice/ YAML files; this panel links directly to each
 * governing file and surfaces Git mirror status and recovery actions.
 */
export function SliceConfigFilesPanel({
  canManageAccountSettings,
  routeAccount,
  routeSlice,
  slice
}: {
  canManageAccountSettings: boolean;
  routeAccount: string;
  routeSlice: string;
  slice: Slice;
}) {
  const api = useApi();
  const queryClient = useQueryClient();
  const account = slice.ref?.account || routeAccount;
  const sliceName = slice.ref?.slice || routeSlice;
  const settingsSlice: SliceRef | undefined =
    account && sliceName ? { account, slice: sliceName } : undefined;
  const includedPaths = slice.definition?.includedPaths ?? [];
  const manifestPath = `/${account}/.gitslice/slices/${sliceName}.yaml`;

  // When a slice spans a single directory, link folder policy files directly
  // inside that directory; for multi-directory slices, point to the account
  // root folder where account-wide defaults live.
  const policyRoot =
    includedPaths.length === 1 ? normalizeDepotPathInput(includedPaths[0]) : `/${account}`;
  const policySlice = includedPaths.length === 1 ? sliceName : "home";

  const [pushMessage, setPushMessage] = useState("");
  const [pushError, setPushError] = useState("");
  const { connected: liveConnected } = useLiveEventsStatus();

  useWatchScope({
    sliceRefs: settingsSlice ? [settingsSlice] : [],
    enabled: Boolean(canManageAccountSettings && settingsSlice)
  });

  const mirrorQuery = useQuery({
    ...sliceGitMirrorQuery(api, settingsSlice ?? { account: "", slice: "" }),
    enabled: Boolean(canManageAccountSettings && settingsSlice),
    refetchInterval: (query) =>
      query.state.data?.pending
        ? liveConnected
          ? false
          : LIVE_EVENTS_FALLBACK_POLL_MS
        : false
  });

  const mirror = mirrorQuery.data ?? null;
  const canCompare = mirror?.mode !== "follow" && Boolean(mirror?.diverged);

  const pushMutation = useMutation({
    mutationFn: () => {
      if (!settingsSlice) {
        throw new Error("Slice reference is not available.");
      }
      return api.pushSliceGitMirror({ slice: settingsSlice });
    },
    onSuccess: async (updated) => {
      setPushError("");
      setPushMessage("Mirror sync queued.");
      if (settingsSlice) {
        queryClient.setQueryData(sliceGitMirrorKey(settingsSlice), updated);
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: sliceGitMirrorKey(settingsSlice) }),
          queryClient.invalidateQueries({ queryKey: notificationsKeyPrefix })
        ]);
      }
    },
    onError: (err) => {
      setPushMessage("");
      setPushError(getErrorMessage(err));
    }
  });

  const pauseMutation = useMutation({
    mutationFn: (paused: boolean) => {
      if (!settingsSlice) {
        throw new Error("Slice reference is not available.");
      }
      return api.setSliceGitMirrorPaused({ slice: settingsSlice, paused });
    },
    onSuccess: async (updated, paused) => {
      setPushError("");
      setPushMessage(
        paused
          ? "Mirror paused. Automatic syncing and alerts stopped."
          : "Mirror resumed. Sync queued."
      );
      if (settingsSlice) {
        queryClient.setQueryData(sliceGitMirrorKey(settingsSlice), updated);
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: sliceGitMirrorKey(settingsSlice) }),
          queryClient.invalidateQueries({ queryKey: notificationsKeyPrefix })
        ]);
      }
    },
    onError: (err) => {
      setPushMessage("");
      setPushError(getErrorMessage(err));
    }
  });

  const dismissAlertMutation = useMutation({
    mutationFn: () => {
      if (!settingsSlice) {
        throw new Error("Slice reference is not available.");
      }
      return api.dismissSliceGitMirrorAlert({ slice: settingsSlice });
    },
    onSuccess: async (updated) => {
      setPushError("");
      setPushMessage("Mirror alert dismissed from inbox.");
      if (settingsSlice) {
        queryClient.setQueryData(sliceGitMirrorKey(settingsSlice), updated);
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: sliceGitMirrorKey(settingsSlice) }),
          queryClient.invalidateQueries({ queryKey: notificationsKeyPrefix })
        ]);
      }
    },
    onError: (err) => {
      setPushMessage("");
      setPushError(getErrorMessage(err));
    }
  });

  const configLinks = [
    {
      path: `${policyRoot}/.gitslice/config.yaml`,
      slice: policySlice,
      title: "Folder config (unified)",
      description:
        "CI checks, automations, code owners, merge rules, warm caches, local hooks, agent settings, and file schemas."
    },
    {
      path: manifestPath,
      slice: "home",
      title: "Slice manifest",
      description: "Description, included folder paths, and Git mirror settings (admin-gated)."
    }
  ];

  return (
    <section aria-label="Configuration files" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 max-w-2xl">
          <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
            Configuration files
          </h2>
          <p className="mt-1 text-sm leading-6 text-slate-600 dark:text-zinc-400">
            Declarative folder settings live in a single version-controlled{" "}
            <code className="font-mono text-xs">.gitslice/config.yaml</code> (and slice manifests
            under <code className="font-mono text-xs">.gitslice/slices/</code>) so changes are
            validated with <code className="font-mono text-xs">gs validate</code>, reviewed, and
            audited alongside code.
          </p>
        </div>
        {canManageAccountSettings ? (
          <div className="flex flex-wrap items-center gap-2">
            <Link
              className="shrink-0 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-950"
              params={{ account }}
              search={{ tab: "secrets" }}
              to="/accounts/$account"
            >
              Manage folder secrets
            </Link>
            <Link
              className="shrink-0 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-950"
              params={{ account }}
              search={{ tab: "runners" }}
              to="/accounts/$account"
            >
              Account runners
            </Link>
          </div>
        ) : null}
      </div>

      {includedPaths.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-600 dark:text-zinc-400">
          <span className="font-medium text-zinc-700 dark:text-zinc-300">Included paths:</span>
          {includedPaths.map((p) => (
            <code
              className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-xs text-zinc-800 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-200"
              key={p}
            >
              {formatDepotPath(p)}
            </code>
          ))}
        </div>
      ) : null}

      <div className="divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm shadow-slate-200/50 dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900 dark:shadow-black/50">
        {configLinks.map((item) => (
          <div
            className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
            key={item.path}
          >
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium text-zinc-950 dark:text-zinc-50">
                  {item.title}
                </span>
                <code className="truncate font-mono text-xs text-slate-600 dark:text-zinc-400">
                  {formatDepotPath(item.path)}
                </code>
              </div>
              <p className="mt-0.5 text-xs text-slate-600 dark:text-zinc-400">
                {item.description}
              </p>
            </div>
            <Link
              className="shrink-0 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
              params={{ account, slice: item.slice }}
              search={{ path: item.path }}
              to="/slices/$account/$slice"
            >
              Open file
            </Link>
          </div>
        ))}
      </div>

      {canManageAccountSettings ? (
        mirrorQuery.isLoading ? (
          <div className="rounded-lg border border-slate-200 bg-white p-4 text-xs text-slate-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
            Checking Git mirror status...
          </div>
        ) : mirrorQuery.isError ? (
          <SliceNotice title="Could not load Git mirror" tone="error">
            {getErrorMessage(mirrorQuery.error)}
          </SliceNotice>
        ) : mirror ? (
          <div id="git-mirror" className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm shadow-slate-200/50 dark:border-zinc-800 dark:bg-zinc-900 dark:shadow-black/50">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-zinc-400">
                    Git mirror ({mirror.mode || "push"})
                  </h3>
                  {mirror.paused ? (
                    <span className="rounded-full bg-slate-200/80 px-2 py-0.5 text-2xs font-medium text-slate-700 dark:bg-zinc-800 dark:text-zinc-300">
                      Paused
                    </span>
                  ) : mirror.pending && !mirror.lastError ? (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-2xs font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-200">
                      Syncing
                    </span>
                  ) : mirror.lastError ? (
                    <span className="rounded-full bg-red-100 px-2 py-0.5 text-2xs font-medium text-red-800 dark:bg-red-950 dark:text-red-200">
                      Error
                    </span>
                  ) : (
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-2xs font-medium text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">
                      Synced
                    </span>
                  )}
                  {mirror.alertDismissed && !mirror.paused ? (
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-2xs font-medium text-slate-600 dark:bg-zinc-800 dark:text-zinc-400">
                      Alert dismissed
                    </span>
                  ) : null}
                </div>
                <p className="break-all font-mono text-xs text-zinc-900 dark:text-zinc-100">
                  {mirror.url}
                  {mirror.branch ? ` (${mirror.branch})` : ""}
                </p>
                <p className="text-xs text-slate-600 dark:text-zinc-400">
                  {mirror.lastPushedCommit ? (
                    <>
                      Last synced commit{" "}
                      <code className="font-mono">{shortHash(mirror.lastPushedCommit)}</code>
                      {mirror.lastPushedAt ? (
                        <>
                          {" "}
                          <Timestamp value={mirror.lastPushedAt} />
                        </>
                      ) : null}
                      .{" "}
                    </>
                  ) : null}
                  Edit mirror configuration in{" "}
                  <code className="font-mono">{formatDepotPath(manifestPath)}</code>.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {mirror.paused ? (
                  <Button
                    disabled={pauseMutation.isPending}
                    onClick={() => pauseMutation.mutate(false)}
                    size="sm"
                    variant="primary"
                  >
                    {pauseMutation.isPending ? "Resuming..." : "Resume mirror"}
                  </Button>
                ) : (
                  <>
                    <Button
                      disabled={pushMutation.isPending || pauseMutation.isPending}
                      onClick={() => pushMutation.mutate()}
                      size="sm"
                      variant="secondary"
                    >
                      {pushMutation.isPending
                        ? "Syncing..."
                        : mirror.mode === "follow"
                          ? "Sync now"
                          : "Push now"}
                    </Button>
                    <Button
                      disabled={pushMutation.isPending || pauseMutation.isPending}
                      onClick={() => pauseMutation.mutate(true)}
                      size="sm"
                      variant="ghost"
                    >
                      {pauseMutation.isPending ? "Pausing..." : "Pause"}
                    </Button>
                    {mirror.lastError && !mirror.alertDismissed && mirror.mode !== "follow" ? (
                      <Button
                        disabled={dismissAlertMutation.isPending}
                        onClick={() => dismissAlertMutation.mutate()}
                        size="sm"
                        variant="ghost"
                      >
                        {dismissAlertMutation.isPending ? "Dismissing..." : "Dismiss alert"}
                      </Button>
                    ) : null}
                  </>
                )}
              </div>
            </div>
            {mirror.paused ? (
              <p className="mt-3 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-400">
                Automatic syncing and inbox alerts are paused. Your repository URL, branch, and
                secret configuration remain saved.
              </p>
            ) : null}
            {canCompare && settingsSlice ? (
              <MirrorReconciliation
                key={[account, sliceName, mirror.url, mirror.branch, mirror.lastPushedCommit].join(":")}
                paused={Boolean(mirror.paused)}
                slice={settingsSlice}
              />
            ) : mirror.lastError ? (
              <div className="mt-3">
                <SliceNotice title="Last mirror sync error" tone="error">
                  {mirror.lastError}
                </SliceNotice>
              </div>
            ) : null}
            {pushError ? (
              <div className="mt-3">
                <SliceNotice title="Could not trigger mirror sync" tone="error">
                  {pushError}
                </SliceNotice>
              </div>
            ) : pushMessage ? (
              <p className="mt-2 text-xs text-emerald-700 dark:text-emerald-300">{pushMessage}</p>
            ) : null}
          </div>
        ) : (
          <div className="rounded-lg border border-dashed border-slate-300 bg-white p-4 dark:border-zinc-700 dark:bg-zinc-900">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-zinc-400">
                    Git mirror
                  </h3>
                  <span className="rounded-full bg-slate-200/80 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:bg-zinc-800 dark:text-zinc-300">
                    Not configured
                  </span>
                </div>
                <p className="text-xs leading-5 text-slate-600 dark:text-zinc-400">
                  No Git mirror is configured for this slice yet. Push landed commits out to a
                  remote repository (<code className="font-mono">push</code>) or follow an
                  upstream Git branch into Gitslice (<code className="font-mono">follow</code>).
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <code className="break-all rounded border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-xs text-zinc-900 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100">
                    {`gs slice mirror set ${account}/${sliceName} --url https://github.com/<owner>/<repo>.git --mode follow`}
                  </code>
                  <CopyButton
                    ariaLabel="Copy git mirror setup command"
                    value={`gs slice mirror set ${account}/${sliceName} --url https://github.com/<owner>/<repo>.git --mode follow`}
                  />
                </div>
                <p className="text-xs text-slate-600 dark:text-zinc-400">
                  Or declare <code className="font-mono">mirror:</code> in{" "}
                  <code className="font-mono">{formatDepotPath(manifestPath)}</code>.{" "}
                  <Link
                    className="font-medium text-sky-700 underline-offset-2 hover:underline dark:text-sky-400"
                    params={{ section: "mirrors" }}
                    to="/doc/$section"
                  >
                    Mirror setup docs
                  </Link>
                </p>
              </div>
            </div>
          </div>
        )
      ) : null}
    </section>
  );
}
