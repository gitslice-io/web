import { MirrorBanner } from "../components/notification-center/MirrorAlerts";
import { lazy, Suspense, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  useNavigate,
  useParams,
  useSearch
} from "@tanstack/react-router";

import type { ApiClient } from "../api/useApi";
import type { SliceRef } from "../api/types";
import { useApi } from "../api/useApi";
import { useAppAuth } from "../auth/AppAuthProvider";
import { MobileDetailsProvider } from "../components/MobileDetails";
import { SliceTabHeader } from "../components/slices/SliceTabHeader";
import { SliceAccessNotice } from "../components/slices/SliceAccessNotice";
import { SliceDescription } from "../components/slices/SliceDescriptionPanel";
import {
  SliceLoadingBlock,
  SliceNotice,
  SlicePageHeader
} from "../components/slices/SlicePageParts";
import {
  useDraftChangesetController,
  type PendingEdit
} from "../components/source/SliceEditing";
import { cn } from "../lib/cn";
import { shortChangesetId } from "../lib/objectId";
import { useSlicePermissions } from "../lib/permissions";
import { readerSplatFromPath } from "../lib/readerRoutes";
import { listCodeIntelIndexesQuery } from "../queries/codeintel";
import { sliceTagsQuery } from "../queries/tags";
import { useSelection } from "../state/selection";
import { CopyMoveProvider } from "./slice-detail/CopyMove";
import { PageContainer } from "../components/ui/PageContainer";
import { canModifyPath } from "./slice-detail/DirectoryHeader";
import {
  ChangesetErrorToast,
  CreatingChangesetOverlay,
  MobileFileBar,
  PinnedCommitBanner,
  SliceHeaderActions
} from "./slice-detail/SliceDetailChrome";
import { SliceFolderNavigator } from "./slice-detail/SliceFolderNavigator";
import { SliceSourceWorkspace } from "./slice-detail/SliceSourceWorkspace";
import { buildGitCloneHint } from "../lib/sourceTree";
import { useGitCloneOrigin } from "./slice-detail/useGitCloneOrigin";
import { useSlicePathExplorer } from "./slice-detail/useSlicePathExplorer";

const LazyFileFinder = lazy(() =>
  import("./slice-detail/FileFinder").then((module) => ({ default: module.FileFinder }))
);
const LazyFolderPolicyDrawer = lazy(() =>
  import("./slice-detail/folder-policy/FolderPolicyDrawer").then((module) => ({
    default: module.FolderPolicyDrawer
  }))
);
const LazyHistoryDrawer = lazy(() =>
  import("./slice-detail/HistoryDrawer").then((module) => ({ default: module.HistoryDrawer }))
);
const LazyTagsDrawer = lazy(() =>
  import("./slice-detail/TagsDrawer").then((module) => ({ default: module.TagsDrawer }))
);

const LazySliceTools = lazy(() => import("./slice-detail/SliceTools"));

export function SliceDetailPage() {
  const { account = "", slice = "" } = useParams({ from: "/publicApp/slices/$account/$slice" });
  const { view, folder } = useSearch({ from: "/publicApp/slices/$account/$slice" });
  const routeSliceRef = account && slice ? { account, slice } : undefined;
  const routePermissions = useSlicePermissions(routeSliceRef);
  if (view) {
    return (
      <Suspense
        fallback={
          <section className="mx-auto w-full max-w-[100rem] pb-12">
            <SliceTabHeader
              account={account}
              active={view}
              showSettings={routePermissions.canAdmin}
              slice={slice}
              sliceRef={routeSliceRef}
            />
            <SliceLoadingBlock />
          </section>
        }
      >
        <LazySliceTools view={view} folder={folder} />
      </Suspense>
    );
  }
  return <SliceCodePage />;
}

function SliceCodePage() {
  const api = useApi();
  const navigate = useNavigate();
  const { isLoaded, isSignedIn } = useAppAuth();
  const { account } = useSelection();
  const params = useParams({ from: "/publicApp/slices/$account/$slice" });
  const search = useSearch({ from: "/publicApp/slices/$account/$slice" });
  const routeAccount = params.account ?? "";
  const routeSlice = params.slice ?? "";
  const selectedPath = search.path ?? "";
  const historyOpen = Boolean(search.history);
  const tagsOpen = Boolean(search.tags);
  const at = search.at ?? "";
  const policyOpen = Boolean(search.policy);
  const blameOn = Boolean(search.blame);
  const blameAt = search.blameAt ?? "";

  const [isCreatingChangeset, setIsCreatingChangeset] = useState(false);
  const [changesetError, setChangesetError] = useState("");

  const explorer = useSlicePathExplorer({
    api,
    isLoaded,
    routeAccount,
    routeSlice,
    selectedPath,
    at,
    historyOpen,
    tagsOpen,
    policyOpen
  });

  const {
    queries: { sliceQuery, latestQuery, pathQuery, directoryQuery, fileQuery },
    sliceInfo: {
      slice,
      sliceRef,
      routeSliceRef,
      sliceId,
      sliceRouteParams,
      sliceRouteKey,
      sliceLabel,
      commitId,
      includedPaths,
      createDirectory
    },
    selection: {
      entry,
      isDirectory,
      isFile,
      currentEntries,
      fileContent,
      fileData,
      folderReadme,
      readmeLoading
    },
    layout: {
      showTree,
      setTreeChoice,
      phoneTreeBar,
      treePanelVisibility,
      workspaceVisibility,
      detailsOpen,
      setDetailsOpen
    },
    drawers: {
      finderOpen,
      setFinderOpen,
      openHistory,
      closeHistory,
      closeTags,
      openPolicy,
      closePolicy
    },
    actions: { selectLocation, selectPath, setBlame, openLandedPath }
  } = explorer;

  // The banner names the tags on the pinned commit.
  const pinnedTagsQuery = useQuery({
    ...sliceTagsQuery(api, sliceId || sliceRouteKey, sliceRef),
    enabled: Boolean(at && sliceRef?.account && sliceRef?.slice)
  });
  const pinnedTagNames = at
    ? (pinnedTagsQuery.data?.tags ?? []).filter((tag) => tag.commitId === at).map((tag) => tag.name ?? "")
    : [];

  const slicePermissions = useSlicePermissions(slice ?? routeSliceRef);
  // An older commit is for reading: changesets start from the latest.
  const canEdit = Boolean(account && slicePermissions.canPropose && !at);
  const canConfigure = slicePermissions.canAdmin;

  const draftChangeset = useDraftChangesetController({
    api,
    commitId,
    sliceLabel,
    sliceRef,
    authorUsername: canEdit ? account : ""
  });

  async function stagePendingEdit(edit: PendingEdit) {
    if (!canEdit || !sliceRouteParams) {
      return;
    }
    setChangesetError("");
    setIsCreatingChangeset(true);
    try {
      const id = await draftChangeset.stageEditAndPersist(edit);
      if (id) {
        await navigate({
          params: { id: shortChangesetId(id) },
          to: "/cs/$id"
        });
      }
    } catch (error) {
      setChangesetError(
        error instanceof Error ? error.message : String(error)
      );
    } finally {
      setIsCreatingChangeset(false);
    }
  }

  if (!isLoaded || sliceQuery.isPending) {
    return (
      <PageContainer size="wide">
        <SliceTabHeader
          account={routeAccount}
          active="code"
          showSettings={canConfigure}
          slice={routeSlice}
          sliceRef={routeSliceRef}
        />
        <SliceLoadingBlock />
      </PageContainer>
    );
  }

  if (sliceQuery.isError) {
    return (
      <PageContainer size="wide">
        <SlicePageHeader title="Slice Home" />
        <div className="mt-6">
          <SliceAccessNotice
            error={sliceQuery.error}
            isSignedIn={Boolean(isLoaded && isSignedIn)}
            sliceKey={`${routeAccount}/${routeSlice}`}
          />
        </div>
      </PageContainer>
    );
  }

  if (!slice) {
    return (
      <PageContainer size="wide">
        <SlicePageHeader title="Slice Home" />
        <div className="mt-6">
          <SliceNotice title="Slice not found">
            No slice was returned for {sliceRouteKey || "unknown"}.
          </SliceNotice>
        </div>
      </PageContainer>
    );
  }

  function openReaderPath(path: string) {
    if (!sliceRouteParams) {
      return;
    }
    const splat = readerSplatFromPath(path);
    const nextSearch = at ? { at } : {};
    if (splat) {
      void navigate({
        params: { ...sliceRouteParams, _splat: splat },
        search: nextSearch,
        to: "/read/$account/$slice/$"
      });
    } else {
      void navigate({
        params: sliceRouteParams,
        search: nextSearch,
        to: "/read/$account/$slice"
      });
    }
  }

  const workspace = (
    <SliceSourceWorkspace
      at={at}
      blame={at ? undefined : { at: blameAt, on: blameOn, onChange: setBlame }}
      commitError={!at && !commitId ? latestQuery.error : null}
      commitId={commitId}
      createDirectory={createDirectory}
      directoryEntries={currentEntries}
      directoryError={directoryQuery.error}
      entry={entry}
      fileContent={fileContent}
      fileData={fileData}
      fileError={fileQuery.error}
      hideSkeletonOnPhone={!selectedPath && showTree}
      includedPaths={includedPaths}
      isDirectoryLoading={directoryQuery.isPending}
      isFileLoading={fileQuery.isPending}
      isLatestLoading={!at && !commitId && latestQuery.isPending}
      isPathLoading={pathQuery.isLoading}
      onOpenHistory={openHistory}
      onOpenPolicy={openPolicy}
      onOpenReader={openReaderPath}
      onSelectLocation={selectLocation}
      onSelectPath={selectPath}
      onStageEdit={canEdit ? stagePendingEdit : undefined}
      pathError={pathQuery.error}
      pendingEdits={draftChangeset.edits}
      readme={folderReadme}
      readmeLoading={readmeLoading}
      rootOnPhone={!selectedPath}
      selectedPath={selectedPath}
      sliceRef={sliceRef}
    />
  );

  return (
    <MobileDetailsProvider
      onToggle={() => setDetailsOpen((open) => !open)}
      open={detailsOpen}
    >
      <section className="mx-auto w-full max-w-[100rem] lg:flex lg:h-[calc(100dvh-8rem)] lg:flex-col lg:overflow-hidden">
        {selectedPath ? (
          <MobileFileBar
            name={selectedPath.split("/").filter(Boolean).pop() ?? selectedPath}
            onBack={() => selectPath("")}
          />
        ) : null}
        {at ? (
          <PinnedCommitBanner
            commitId={at}
            selectedPath={selectedPath}
            sliceRouteParams={sliceRouteParams}
            tagNames={pinnedTagNames}
          />
        ) : null}
        {slice.archived ? (
          <div className="mb-3">
            <SliceNotice title="This slice is archived">
              It is read-only and hidden from listings. Its history is still here. An account owner can restore it with{" "}
              <code>gs slice unarchive {sliceLabel}</code>.
            </SliceNotice>
          </div>
        ) : null}
        <SliceTabHeader
          account={sliceRouteParams?.account ?? routeAccount}
          active="code"
          fallbackLabel={sliceLabel}
          headerClassName={cn(
            selectedPath && "max-lg:static",
            selectedPath && !detailsOpen && "max-lg:hidden"
          )}
          navClassName={cn(selectedPath && "max-lg:hidden")}
          primaryAction={
            <SliceHeaderActionsContainer
              api={api}
              canConfigure={canConfigure}
              commitId={commitId}
              isLoaded={isLoaded}
              onOpenFinder={() => setFinderOpen(true)}
              sliceLabel={sliceLabel}
              sliceRef={sliceRef}
              sliceRouteParams={sliceRouteParams}
            />
          }
          showSettings={canConfigure}
          slice={sliceRouteParams?.slice ?? routeSlice}
          sliceRef={sliceRef}
        />

        {slicePermissions.isAccountAdmin && !slice.archived && !at && sliceRef ? (
          <MirrorBanner slice={sliceRef} />
        ) : null}
        {slice.description ? (
          <SliceDescription
            className={cn(
              "mt-1.5 max-w-3xl whitespace-pre-line text-sm leading-5 text-slate-600 dark:text-zinc-400",
              selectedPath && "max-lg:hidden"
            )}
            text={slice.description}
          />
        ) : null}

        <>
          <div
            className={cn(
              "mt-2 grid grid-cols-[minmax(0,1fr)] gap-2 lg:min-h-0 lg:gap-3 lg:flex-1",
              showTree
                ? "lg:grid-cols-[19rem_minmax(0,1fr)]"
                : "lg:grid-cols-[2.75rem_minmax(0,1fr)]"
            )}
          >
            <button
              aria-controls="slice-file-tree-panel"
              aria-expanded={false}
              aria-label="Show files"
              className={cn(
                "hidden h-full min-h-0 flex-col items-center gap-2.5 rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-50/80 dark:bg-zinc-900/90 px-1.5 py-3.5 text-xs font-semibold text-slate-700 dark:text-zinc-300 shadow-sm transition hover:border-slate-300 dark:hover:border-zinc-700 hover:bg-white dark:hover:bg-zinc-900 hover:text-zinc-950 dark:hover:text-zinc-50 active:scale-[0.98]",
                showTree ? "" : "lg:flex"
              )}
              onClick={() => setTreeChoice(true)}
              title="Show file tree"
              type="button"
            >
              <svg
                aria-hidden="true"
                className="h-4 w-4 shrink-0 text-slate-500 dark:text-zinc-400"
                fill="none"
                stroke="currentColor"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="1.75"
                viewBox="0 0 24 24"
              >
                <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
              </svg>
              <span aria-hidden="true" className="text-sm leading-none">
                »
              </span>
              <span className="[writing-mode:vertical-rl]">Files</span>
            </button>
            {phoneTreeBar ? (
              <button
                aria-controls="slice-file-tree-panel"
                aria-expanded={showTree}
                className="order-1 flex min-h-10 items-center justify-between rounded-md bg-slate-50 px-3 text-left text-sm font-medium text-zinc-950 hover:bg-slate-100 dark:bg-zinc-900 dark:text-zinc-50 dark:hover:bg-zinc-800 lg:hidden"
                onClick={() => setTreeChoice(!showTree)}
                type="button"
              >
                <span>Files</span>
                <span aria-hidden="true" className="text-xs font-normal text-slate-500 dark:text-zinc-400">
                  {showTree ? "Hide" : "Show"}
                </span>
              </button>
            ) : null}
            <aside
              className={cn(
                "min-w-0 lg:h-full lg:min-h-0 lg:overflow-y-auto",
                phoneTreeBar && "max-lg:order-2",
                treePanelVisibility
              )}
              id="slice-file-tree-panel"
            >
              <SliceFolderNavigator
                api={api}
                commitId={commitId}
                includedPaths={includedPaths}
                isLatestLoading={!at && !commitId && latestQuery.isPending}
                isSelectedDirectory={isDirectory}
                key={sliceRouteKey}
                onCollapse={() => setTreeChoice(false)}
                onSelectPath={selectPath}
                selectedPath={selectedPath}
                sliceId={sliceId || sliceRouteKey}
                sliceRef={sliceRef}
              />
            </aside>

            <div
              className={cn(
                "min-w-0 lg:h-full lg:min-h-0 lg:overflow-y-auto",
                workspaceVisibility
              )}
            >
              <CopyMoveProvider
                canModify={(path) => canModifyPath(includedPaths, path)}
                canWriteAccount={slicePermissions.canSubmitToAccount}
                commitId={commitId}
                enabled={Boolean(account && slicePermissions.canSubmit && !at)}
                onLanded={openLandedPath}
                slice={sliceRef}
              >
                {workspace}
              </CopyMoveProvider>
            </div>
          </div>
          {finderOpen && commitId && sliceRef ? (
            <Suspense fallback={null}>
              <LazyFileFinder
                api={api}
                commitId={commitId}
                includedPaths={includedPaths}
                onClose={() => setFinderOpen(false)}
                onSelectPath={selectPath}
                slice={sliceRef}
              />
            </Suspense>
          ) : null}
          {policyOpen ? (
            <Suspense fallback={null}>
              <LazyFolderPolicyDrawer
                api={api}
                folder={policyFolder(selectedPath, isFile, includedPaths)}
                onClose={closePolicy}
                open={policyOpen}
                readOnlyReason={!isSignedIn ? "Sign in to run" : slice.archived ? "Archived slice" : undefined}
                sliceRouteParams={sliceRouteParams}
                sliceRunnerNames={
                  slice.runnerNames && slice.runnerNames.length > 0 ? slice.runnerNames : undefined
                }
              />
            </Suspense>
          ) : null}
          {historyOpen ? (
            <Suspense fallback={null}>
              <LazyHistoryDrawer
                api={api}
                commitId={commitId}
                onClose={closeHistory}
                open={historyOpen}
                selectedPath={selectedPath}
                sliceId={sliceId || sliceRouteKey}
                sliceLabel={sliceLabel}
                sliceRef={sliceRef}
              />
            </Suspense>
          ) : null}
          {tagsOpen ? (
            <Suspense fallback={null}>
              <LazyTagsDrawer
                api={api}
                onClose={closeTags}
                open={tagsOpen}
                sliceId={sliceId || sliceRouteKey}
                sliceLabel={sliceLabel}
                sliceRef={sliceRef}
              />
            </Suspense>
          ) : null}
        </>
        {isCreatingChangeset ? <CreatingChangesetOverlay /> : null}
        {changesetError ? (
          <ChangesetErrorToast
            message={changesetError}
            onDismiss={() => setChangesetError("")}
          />
        ) : null}
      </section>
    </MobileDetailsProvider>
  );
}

// Isolates client-only clone-origin hydration and code-intel index polling into
// the header leaf so neither triggers a synchronous re-render over sibling
// <Suspense> boundaries (e.g. LazyEditableFileView) during SSR hydration.
function SliceHeaderActionsContainer({
  api,
  canConfigure,
  commitId,
  isLoaded,
  onOpenFinder,
  sliceLabel,
  sliceRef,
  sliceRouteParams
}: {
  api: ApiClient;
  canConfigure: boolean;
  commitId: string;
  isLoaded: boolean;
  onOpenFinder: () => void;
  sliceLabel: string;
  sliceRef: SliceRef | undefined;
  sliceRouteParams: { account: string; slice: string } | null;
}) {
  const gitCloneOrigin = useGitCloneOrigin();
  const codeIntelIndexesQuery = useQuery({
    ...listCodeIntelIndexesQuery(api, sliceRef, commitId, 5),
    enabled: Boolean(
      isLoaded &&
        sliceRef?.account &&
        sliceRef?.slice &&
        typeof api.listCodeIntelIndexes === "function"
    )
  });
  const gitCloneHint = buildGitCloneHint(sliceRef?.account, sliceRef?.slice, gitCloneOrigin);

  return (
    <SliceHeaderActions
      canConfigure={canConfigure}
      codeIntelIndexes={codeIntelIndexesQuery.data ?? []}
      commitId={commitId}
      gitUrl={gitCloneHint.url}
      onOpenFinder={onOpenFinder}
      sliceLabel={sliceLabel}
      sliceRouteParams={sliceRouteParams}
    />
  );
}

export function policyFolder(selectedPath: string, isFile: boolean, includedPaths: string[]) {
  let folder = selectedPath || includedPaths[0] || "";
  if (selectedPath && isFile) {
    folder = selectedPath.slice(0, selectedPath.lastIndexOf("/")) || folder;
  }
  folder = "/" + folder.replace(/^\/+|\/+$/g, "");
  return folder === "/" ? "" : folder;
}
