import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "@tanstack/react-router";
import { useMemo, useRef, useState, type FormEvent } from "react";

import type { Release } from "../api/types";
import { useApi } from "../api/useApi";
import { useAppAuth } from "../auth/AppAuthProvider";
import { AuthorLabel } from "../components/AccountAvatar";
import { Breadcrumb } from "../components/Breadcrumb";
import { PageHeader } from "../components/PageHeader";
import { SliceNavBar } from "../components/slices/SliceNavBar";
import {
  SliceLoadingBlock,
  SliceNotice,
  getErrorMessage
} from "../components/slices/SlicePageParts";
import { MarkdownViewer } from "../components/source/MarkdownViewer";
import { Button } from "../components/ui/Button";
import { CopyButton } from "../components/ui/CopyButton";
import { Input } from "../components/ui/Input";
import { cn } from "../lib/cn";
import { downloadApiFile, formatFileSize, resolveApiUrl } from "../lib/downloads";
import { shortHash } from "../lib/objectId";
import { useSlicePermissions } from "../lib/permissions";
import { sliceBreadcrumbItems } from "../lib/sliceRoutes";
import { formatFullTime, formatRelativeTime } from "../lib/time";
import { releasesListQuery, releasesSliceKeyPrefix } from "../queries/releases";
import { sliceRefQuery } from "../queries/slices";
import { sliceTagsKey, sliceTagsQuery } from "../queries/tags";
import { useSelection } from "../state/selection";
import { TagsListContent } from "./slice-detail/tags/TagsListContent";

type ReleasesView = "releases" | "tags";

export function SliceReleasesPage() {
  const api = useApi();
  const queryClient = useQueryClient();
  const { getToken, isLoaded, isSignedIn } = useAppAuth();
  const { accounts: viewerAccounts } = useSelection();
  const params = useParams({ from: "/publicApp/slices/$account/$slice/releases" });
  const account = params.account ?? "";
  const slice = params.slice ?? "";
  const sliceRef = useMemo(() => ({ account, slice }), [account, slice]);
  const sliceRouteKey = `${account}:${slice}`;

  const [view, setView] = useState<ReleasesView>("releases");
  const [composerOpen, setComposerOpen] = useState(false);
  const [tagName, setTagName] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [prerelease, setPrerelease] = useState(false);
  const [draft, setDraft] = useState(false);
  const [formError, setFormError] = useState("");

  const [tagComposerOpen, setTagComposerOpen] = useState(false);
  const [newTagName, setNewTagName] = useState("");
  const [newTagCommitId, setNewTagCommitId] = useState("");
  const [newTagMessage, setNewTagMessage] = useState("");
  const [tagFormError, setTagFormError] = useState("");

  const sliceQ = useQuery({
    ...sliceRefQuery(api, account, slice),
    enabled: Boolean(isLoaded && account && slice)
  });
  const sliceId = sliceQ.data?.id ?? "";
  const slicePermissions = useSlicePermissions(sliceQ.data ?? sliceRef);
  const canRelease = Boolean(isSignedIn && (slicePermissions.canWrite || slicePermissions.canAdmin));

  const releasesQ = useQuery({
    ...releasesListQuery(api, sliceRef, canRelease),
    enabled: Boolean(isLoaded && account && slice)
  });

  const tagsQ = useQuery({
    ...sliceTagsQuery(api, sliceId || sliceRouteKey, sliceRef),
    enabled: Boolean(isLoaded && account && slice && view === "tags")
  });

  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: releasesSliceKeyPrefix(account, slice) });
  };

  const invalidateTags = async () => {
    await queryClient.invalidateQueries({
      queryKey: sliceTagsKey(sliceId || sliceRouteKey, sliceRef)
    });
  };

  const createMutation = useMutation({
    mutationFn: () =>
      api.createRelease({
        slice: sliceRef,
        tagName: tagName.trim(),
        title: title.trim() || tagName.trim(),
        body: body.trim(),
        prerelease,
        draft
      }),
    onError: (err) => setFormError(getErrorMessage(err)),
    onSuccess: async () => {
      setTagName("");
      setTitle("");
      setBody("");
      setPrerelease(false);
      setDraft(false);
      setFormError("");
      setComposerOpen(false);
      await invalidate();
    }
  });

  const createTagMutation = useMutation({
    mutationFn: () =>
      api.createTag({
        slice: sliceRef,
        name: newTagName.trim(),
        ...(newTagCommitId.trim() ? { commitId: newTagCommitId.trim() } : {}),
        ...(newTagMessage.trim() ? { message: newTagMessage.trim() } : {})
      }),
    onError: (err) => setTagFormError(getErrorMessage(err)),
    onSuccess: async () => {
      setNewTagName("");
      setNewTagCommitId("");
      setNewTagMessage("");
      setTagFormError("");
      setTagComposerOpen(false);
      await invalidateTags();
    }
  });

  const handleCreate = (event: FormEvent) => {
    event.preventDefault();
    if (!tagName.trim()) {
      setFormError("Enter a version tag (for example v1.0.0).");
      return;
    }
    setFormError("");
    createMutation.mutate();
  };

  const handleCreateTag = (event: FormEvent) => {
    event.preventDefault();
    if (!newTagName.trim()) {
      setTagFormError("Enter a tag name (for example v1.2.0).");
      return;
    }
    setTagFormError("");
    createTagMutation.mutate();
  };

  const releases = releasesQ.data ?? [];
  const tags = tagsQ.data?.tags ?? [];
  const latestPublishedId = useMemo(
    () => releases.find((r) => !r.draft && !r.prerelease)?.id ?? "",
    [releases]
  );
  const sliceCrumbs = sliceBreadcrumbItems(sliceRef, viewerAccounts);
  const gitCloneCommand = `git clone ${resolveApiUrl(`/git/${account}/${slice}.git`)}`;

  return (
    <section className="mx-auto w-full max-w-[100rem]">
      <h1 className="sr-only">
        {account}:{slice} Releases &amp; Tags
      </h1>
      <PageHeader
        breadcrumb={
          <Breadcrumb
            items={[
              { label: "Home", to: "/" },
              ...sliceCrumbs
            ]}
          />
        }
        className="mb-1.5 py-2.5"
        primaryAction={
          canRelease ? (
            view === "releases" ? (
              <Button
                onClick={() => setComposerOpen((prev) => !prev)}
                size="sm"
                variant="primary"
              >
                {composerOpen ? "Close form" : "Draft a release"}
              </Button>
            ) : (
              <Button
                onClick={() => setTagComposerOpen((prev) => !prev)}
                size="sm"
                variant="primary"
              >
                {tagComposerOpen ? "Close form" : "New tag"}
              </Button>
            )
          ) : undefined
        }
      />

      <SliceNavBar
        account={account}
        active="releases"
        showSettings={slicePermissions.canAdmin}
        slice={slice}
      />

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <div
            aria-label="Releases and tags view"
            className="inline-flex h-8 overflow-hidden rounded-md border border-slate-200 bg-slate-50 p-0.5 dark:border-zinc-800 dark:bg-zinc-950"
            role="group"
          >
            <button
              aria-pressed={view === "releases"}
              className={cn(
                "inline-flex items-center gap-1.5 rounded px-2.5 text-xs font-medium transition",
                view === "releases"
                  ? "bg-white text-zinc-950 shadow-xs dark:bg-zinc-900 dark:text-zinc-50"
                  : "text-slate-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-50"
              )}
              onClick={() => {
                setView("releases");
                setTagComposerOpen(false);
              }}
              type="button"
            >
              <span>Releases</span>
              {releasesQ.data ? (
                <span className="rounded-full bg-black/5 px-1.5 text-[11px] tabular-nums dark:bg-white/10">
                  {releases.length}
                </span>
              ) : null}
            </button>
            <button
              aria-pressed={view === "tags"}
              className={cn(
                "inline-flex items-center gap-1.5 rounded px-2.5 text-xs font-medium transition",
                view === "tags"
                  ? "bg-white text-zinc-950 shadow-xs dark:bg-zinc-900 dark:text-zinc-50"
                  : "text-slate-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-50"
              )}
              onClick={() => {
                setView("tags");
                setComposerOpen(false);
              }}
              type="button"
            >
              <span>Tags</span>
              {tagsQ.data ? (
                <span className="rounded-full bg-black/5 px-1.5 text-[11px] tabular-nums dark:bg-white/10">
                  {tags.length}
                </span>
              ) : null}
            </button>
          </div>
          <p className="text-xs text-slate-500 dark:text-zinc-400">
            {view === "releases"
              ? "Releases package release notes and binary assets on top of version tags."
              : "Tags are lightweight version pointers to a slice commit."}
          </p>
        </div>
      </div>

      {/* Native Git remote discovery hint */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2 text-xs text-slate-600 dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-400">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="font-medium text-zinc-800 dark:text-zinc-200">Git remote:</span>
          <code className="truncate font-mono text-[11px] text-slate-700 dark:text-zinc-300">
            {gitCloneCommand}
          </code>
        </div>
        <CopyButton value={gitCloneCommand} />
      </div>

      {view === "releases" ? (
        <>
          {composerOpen ? (
            <form
              className="mb-5 rounded-lg border border-slate-200 bg-white p-4 shadow-xs dark:border-zinc-800 dark:bg-zinc-900"
              onSubmit={handleCreate}
            >
              <h2 className="mb-3 text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                New release
              </h2>
              <div className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <Input
                    aria-label="Tag version"
                    autoFocus
                    onChange={(e) => setTagName(e.target.value)}
                    placeholder="Tag version (e.g. v1.2.0)"
                    value={tagName}
                  />
                  <Input
                    aria-label="Release title"
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Release title (defaults to tag name)"
                    value={title}
                  />
                </div>
                <textarea
                  aria-label="Release notes"
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-zinc-950 outline-none focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50 dark:focus:ring-zinc-800"
                  onChange={(e) => setBody(e.target.value)}
                  placeholder="Write release notes (Markdown supported)..."
                  rows={5}
                  value={body}
                />
                <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700 dark:text-zinc-300">
                  <label className="inline-flex cursor-pointer items-center gap-1.5">
                    <input
                      checked={prerelease}
                      className="accent-zinc-950"
                      onChange={(e) => setPrerelease(e.target.checked)}
                      type="checkbox"
                    />
                    Mark as pre-release
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-1.5">
                    <input
                      checked={draft}
                      className="accent-zinc-950"
                      onChange={(e) => setDraft(e.target.checked)}
                      type="checkbox"
                    />
                    Save as draft
                  </label>
                </div>
                {formError ? (
                  <p className="text-xs text-rose-700 dark:text-rose-300">{formError}</p>
                ) : null}
                <div className="flex justify-end gap-2">
                  <Button
                    disabled={createMutation.isPending}
                    onClick={() => setComposerOpen(false)}
                    size="sm"
                    type="button"
                    variant="secondary"
                  >
                    Cancel
                  </Button>
                  <Button
                    disabled={createMutation.isPending}
                    size="sm"
                    type="submit"
                    variant="primary"
                  >
                    {createMutation.isPending
                      ? "Saving..."
                      : draft
                        ? "Save draft"
                        : "Publish release"}
                  </Button>
                </div>
              </div>
            </form>
          ) : null}

          {!isLoaded || releasesQ.isPending ? (
            <SliceLoadingBlock />
          ) : releasesQ.isError ? (
            <SliceNotice title="Could not load releases" tone="error">
              {getErrorMessage(releasesQ.error)}
            </SliceNotice>
          ) : releases.length === 0 ? (
            <SliceNotice title="No releases published yet.">
              Package versioned release notes and downloadable binaries with SHA-256 checksums directly on this slice.
            </SliceNotice>
          ) : (
            <div className="space-y-4">
              {releases.map((release) => (
                <ReleaseCard
                  account={account}
                  canRelease={canRelease}
                  getToken={isLoaded && isSignedIn ? getToken : undefined}
                  isLatest={release.id === latestPublishedId}
                  key={release.id || release.tagName}
                  onChanged={invalidate}
                  release={release}
                  slice={slice}
                />
              ))}
            </div>
          )}
        </>
      ) : (
        <>
          {tagComposerOpen && canRelease ? (
            <form
              className="mb-4 rounded-lg border border-slate-200 bg-white p-4 shadow-xs dark:border-zinc-800 dark:bg-zinc-900"
              onSubmit={handleCreateTag}
            >
              <h2 className="mb-3 text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                Create tag
              </h2>
              <div className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <Input
                    aria-label="Tag name"
                    autoFocus
                    onChange={(e) => setNewTagName(e.target.value)}
                    placeholder="Tag name (e.g. v1.2.0)"
                    value={newTagName}
                  />
                  <Input
                    aria-label="Commit (optional)"
                    onChange={(e) => setNewTagCommitId(e.target.value)}
                    placeholder="Commit hash (defaults to latest)"
                    value={newTagCommitId}
                  />
                </div>
                <Input
                  aria-label="Tag message"
                  onChange={(e) => setNewTagMessage(e.target.value)}
                  placeholder="Optional annotation message"
                  value={newTagMessage}
                />
                {tagFormError ? (
                  <p className="text-xs text-rose-700 dark:text-rose-300">{tagFormError}</p>
                ) : null}
                <div className="flex justify-end gap-2">
                  <Button
                    disabled={createTagMutation.isPending}
                    onClick={() => setTagComposerOpen(false)}
                    size="sm"
                    type="button"
                    variant="secondary"
                  >
                    Cancel
                  </Button>
                  <Button
                    disabled={createTagMutation.isPending}
                    size="sm"
                    type="submit"
                    variant="primary"
                  >
                    {createTagMutation.isPending ? "Creating..." : "Create tag"}
                  </Button>
                </div>
              </div>
            </form>
          ) : null}

          <TagsListContent
            canCreate={canRelease}
            errorMessage={tagsQ.isError ? getErrorMessage(tagsQ.error) : undefined}
            isError={tagsQ.isError}
            isPending={!isLoaded || tagsQ.isPending}
            sliceId={sliceId || sliceRouteKey}
            sliceLabel={sliceRouteKey}
            sliceRef={sliceRef}
            tags={tags}
            variant="page"
          />
        </>
      )}
    </section>
  );
}

function ReleaseCard({
  account,
  canRelease,
  getToken,
  isLatest,
  onChanged,
  release,
  slice
}: {
  account: string;
  canRelease: boolean;
  getToken?: () => Promise<string | null>;
  isLatest: boolean;
  onChanged(): Promise<void>;
  release: Release;
  slice: string;
}) {
  const api = useApi();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const releaseId = release.id ?? "";
  const assets = release.assets ?? [];
  const timestamp = release.publishedAt || release.createdAt || "";

  const handleUploadAsset = async (file: File) => {
    if (!releaseId) return;
    setBusy(true);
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
      setBusy(false);
    }
  };

  const handlePublishDraft = async () => {
    if (!releaseId) return;
    setBusy(true);
    setError("");
    try {
      await api.updateRelease({ id: releaseId, draft: false });
      await onChanged();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteAsset = async (assetId: string) => {
    if (!releaseId || !assetId) return;
    setBusy(true);
    setError("");
    try {
      await api.deleteReleaseAsset({ releaseId, assetId });
      await onChanged();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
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
                Publish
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
              {busy ? "Uploading..." : "Upload asset"}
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
                        onClick={() => void handleDeleteAsset(asset.id!)}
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
    </article>
  );
}
