import { Link } from "@tanstack/react-router";
import { useRef, useState } from "react";

import type { Release } from "../../api/types";
import { useApi } from "../../api/useApi";
import { AuthorLabel } from "../../components/AccountAvatar";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { getErrorMessage } from "../../components/slices/SlicePageParts";
import { MarkdownViewer } from "../../components/source/MarkdownViewer";
import { Button } from "../../components/ui/Button";
import { cn } from "../../lib/cn";
import { downloadApiFile, formatFileSize, resolveApiUrl } from "../../lib/downloads";
import { shortHash } from "../../lib/objectId";
import { formatFullTime, formatRelativeTime } from "../../lib/time";

export interface ReleaseCardProps {
  account: string;
  canRelease: boolean;
  getToken?: () => Promise<string | null>;
  isLatest: boolean;
  onChanged(): Promise<void>;
  release: Release;
  slice: string;
}

export function ReleaseCard({
  account,
  canRelease,
  getToken,
  isLatest,
  onChanged,
  release,
  slice
}: ReleaseCardProps) {
  const api = useApi();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [pendingAction, setPendingAction] = useState<"idle" | "publishing" | "uploading" | "deleting">("idle");
  const [pendingDeleteAsset, setPendingDeleteAsset] = useState<{ id: string; name: string } | null>(null);
  const [error, setError] = useState("");
  const busy = pendingAction !== "idle";

  const releaseId = release.id ?? "";
  const assets = release.assets ?? [];
  const timestamp = release.publishedAt || release.createdAt || "";

  const handleUploadAsset = async (file: File) => {
    if (!releaseId) return;
    setPendingAction("uploading");
    setError("");
    try {
      const token = getToken ? await getToken() : null;
      const uploadUrl = resolveApiUrl(
        `/v1/releases/${encodeURIComponent(releaseId)}/assets/${encodeURIComponent(file.name)}`
      );
      const resp = await fetch(uploadUrl, {
        method: "PUT",
        headers: {
          "Content-Type": file.type || "application/octet-stream",
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: file
      });
      if (!resp.ok) {
        throw new Error(`Upload failed (${resp.status})`);
      }
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not upload asset.");
    } finally {
      setPendingAction("idle");
    }
  };

  const handlePublishDraft = async () => {
    if (!releaseId) return;
    setPendingAction("publishing");
    setError("");
    try {
      await api.updateRelease({ id: releaseId, draft: false });
      await onChanged();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setPendingAction("idle");
    }
  };

  const handleDeleteAsset = async (assetId: string) => {
    if (!releaseId || !assetId) return;
    setPendingAction("deleting");
    setError("");
    try {
      await api.deleteReleaseAsset({ releaseId, assetId });
      await onChanged();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setPendingAction("idle");
      setPendingDeleteAsset(null);
    }
  };

  return (
    <article className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xs dark:border-zinc-800 dark:bg-zinc-900">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 bg-slate-50/70 px-4 py-3.5 dark:border-zinc-800 dark:bg-zinc-950/60 sm:px-5">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center rounded-md border border-slate-300 bg-white px-2 py-0.5 font-mono text-xs font-semibold text-zinc-950 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-50">
              {release.tagName}
            </span>
            {isLatest ? (
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/45 dark:text-emerald-300">
                Latest
              </span>
            ) : null}
            {release.prerelease ? (
              <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/45 dark:text-amber-200">
                Pre-release
              </span>
            ) : null}
            {release.draft ? (
              <span className="rounded-full border border-slate-300 bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                Draft
              </span>
            ) : null}
          </div>
          <h2 className="text-base font-semibold text-zinc-950 dark:text-zinc-50 sm:text-lg">
            {release.title || release.tagName}
          </h2>
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 dark:text-zinc-400">
            <AuthorLabel
              className="font-medium text-slate-700 dark:text-zinc-300"
              name={release.authorUsername || release.authorSubjectId || "unknown"}
            />
            {timestamp ? (
              <time dateTime={timestamp} title={formatFullTime(timestamp)}>
                {release.draft ? "saved" : "released"} {formatRelativeTime(timestamp)}
              </time>
            ) : null}
            {release.commitId ? (
              <Link
                className="font-mono text-sky-700 hover:underline dark:text-sky-300"
                params={{ account, slice }}
                search={{ at: release.commitId }}
                to="/slices/$account/$slice"
              >
                {shortHash(release.commitId)}
              </Link>
            ) : null}
          </div>
        </div>

        {canRelease ? (
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {release.draft ? (
              <Button
                disabled={busy}
                onClick={() => void handlePublishDraft()}
                size="xs"
                variant="primary"
              >
                {pendingAction === "publishing" ? "Publishing..." : "Publish"}
              </Button>
            ) : null}
            <input
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) {
                  void handleUploadAsset(f);
                }
                e.target.value = "";
              }}
              ref={fileInputRef}
              type="file"
            />
            <Button
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
              size="xs"
              variant="secondary"
            >
              {pendingAction === "uploading" ? "Uploading..." : "Upload asset"}
            </Button>
          </div>
        ) : null}
      </div>

      <div className="px-4 py-4 sm:px-5">
        {release.body ? (
          <div className="text-sm leading-6 text-zinc-800 dark:text-zinc-200">
            <MarkdownViewer source={release.body} />
          </div>
        ) : (
          <p className="text-sm italic text-slate-400 dark:text-zinc-500">
            No release notes provided.
          </p>
        )}

        {error ? (
          <p className="mt-3 text-xs text-rose-700 dark:text-rose-300">{error}</p>
        ) : null}

        {assets.length > 0 ? (
          <div className="mt-4 overflow-hidden rounded-md border border-slate-200 dark:border-zinc-800">
            <div className="border-b border-slate-100 bg-slate-50/80 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:border-zinc-800 dark:bg-zinc-950/70 dark:text-zinc-400">
              Assets ({assets.length})
            </div>
            <ul className="divide-y divide-slate-100 dark:divide-zinc-800">
              {assets.map((asset) => (
                <li
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                  key={asset.id || asset.name}
                >
                  <div className="min-w-0 flex-1">
                    <button
                      className="font-mono font-semibold text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
                      onClick={() => {
                        if (!asset.downloadUrl || !asset.name) return;
                        setError("");
                        void downloadApiFile(asset.downloadUrl, asset.name, getToken).catch((err) =>
                          setError(err instanceof Error ? err.message : "Download failed")
                        );
                      }}
                      type="button"
                    >
                      {asset.name}
                    </button>
                    {asset.sha256 ? (
                      <span
                        className="ml-2 hidden font-mono text-[10px] text-slate-400 dark:text-zinc-500 sm:inline"
                        title={`SHA-256: ${asset.sha256}`}
                      >
                        sha256:{asset.sha256.slice(0, 12)}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 items-center gap-3 text-slate-500 dark:text-zinc-400">
                    <span className="tabular-nums">{formatFileSize(asset.sizeBytes)}</span>
                    {Number(asset.downloadCount ?? 0) > 0 ? (
                      <span className="hidden tabular-nums sm:inline">
                        {asset.downloadCount} {Number(asset.downloadCount) === 1 ? "dl" : "dls"}
                      </span>
                    ) : null}
                    {canRelease && asset.id ? (
                      <button
                        className={cn(
                          "text-[11px] font-medium text-rose-700 hover:underline dark:text-rose-300"
                        )}
                        disabled={busy}
                        onClick={() =>
                          setPendingDeleteAsset({
                            id: asset.id!,
                            name: asset.name || "this asset"
                          })
                        }
                        type="button"
                      >
                        Remove
                      </button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
      <ConfirmDialog
        busy={pendingAction === "deleting"}
        confirmLabel="Remove asset"
        message={
          <>
            This permanently deletes the asset from release{" "}
            <code className="font-mono text-xs">{release.tagName}</code>. Existing download links
            for this file will stop working.
          </>
        }
        onCancel={() => setPendingDeleteAsset(null)}
        onConfirm={() => {
          if (pendingDeleteAsset) {
            void handleDeleteAsset(pendingDeleteAsset.id);
          }
        }}
        open={Boolean(pendingDeleteAsset)}
        title={`Remove ${pendingDeleteAsset?.name ?? "asset"}?`}
        tone="danger"
      />
    </article>
  );
}
