import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { Suspense, lazy, useEffect, useState } from "react";

import type { CodeIntelLocation } from "../api/types";
import { useApi } from "../api/useApi";
import { useAppAuth } from "../auth/AppAuthProvider";
import { Breadcrumb } from "../components/Breadcrumb";
import { DiffViewer } from "../components/diff/DiffViewer";
import { type DiffReviewProps } from "../components/diff/InlineReviewWidgets";
import { MobileDetailsProvider } from "../components/MobileDetails";
import { PageHeader } from "../components/PageHeader";
import { cn } from "../lib/cn";
import { shortChangesetId } from "../lib/objectId";
import { numericPatchsetNumber, sortedPatchsets } from "../lib/patchsets";
import { useChangesetPermissions } from "../lib/permissions";
import { changesetPageTitle } from "../lib/socialMeta";
import {
  changesetQuery as changesetQuery_,
  dependentChangesetsQuery,
  stackQuery as stackQuery_,
  type DependentChangeset
} from "../queries/changesets";
import { sliceRefQuery } from "../queries/slices";
import { useSelection } from "../state/selection";
import { ChangesetLoadError } from "./changeset-detail/ChangesetLoadError";
import { ChangesetSkeleton } from "./changeset-detail/ChangesetSkeleton";
import { ConversationTriggerBadge } from "./changeset-detail/ConversationBadge";
import { HeaderCard } from "./changeset-detail/HeaderCard";
import { PageMessage } from "./changeset-detail/PageMessage";
import { PatchsetComparePanel } from "./changeset-detail/PatchsetComparePanel";
import { ReadinessStrip } from "./changeset-detail/ReadinessStrip";
import { ReviewDiscussionPanel } from "./changeset-detail/ReviewDiscussionPanel";
import { StackStrip } from "./changeset-detail/StackStrip";
import { deriveChangesetViewModel } from "./changeset-detail/changesetViewModel";
import { changesetBreadcrumbItems, changesetSliceSearch } from "./changeset-detail/status";
import { useChangesetActions } from "./changeset-detail/useChangesetActions";
import { useChangesetReviewState } from "./changeset-detail/useChangesetReviewState";
import { useChangesetUrlState } from "./changeset-detail/useChangesetUrlState";
import { usePatchsetDiffComparison } from "./changeset-detail/usePatchsetDiffComparison";

const LazyFileVersionDrawer = lazy(() =>
  import("./changeset-detail/FileVersionDrawer").then((mod) => ({
    default: mod.FileVersionDrawer
  }))
);
const LazyConversationDrawer = lazy(() =>
  import("./changeset-detail/ConversationDrawer").then((mod) => ({
    default: mod.ConversationDrawer
  }))
);

const NO_DEPENDENTS: DependentChangeset[] = [];

export function ChangesetDetailPage() {
  const api = useApi();
  const { isLoaded, isSignedIn } = useAppAuth();
  const viewerSignedOut = isLoaded && !isSignedIn;
  const {
    account: viewerAccount,
    accounts: viewerAccounts,
    subjectId: viewerSubjectId
  } = useSelection();
  const params = useParams({ from: "/publicApp/cs/$id" });
  const changesetId = params.id ?? "";
  const navigate = useNavigate();
  const search = useSearch({ from: "/publicApp/cs/$id" });
  const [detailsOpen, setDetailsOpen] = useState(false);

  const changesetQuery = useQuery({
    ...changesetQuery_(api, changesetId),
    enabled: Boolean(isLoaded && changesetId),
    refetchInterval: (query) =>
      query.state.data?.status === "pending_publish" ? 2500 : false
  });

  const changeset = changesetQuery.data;
  const authoringSlice = changeset?.authoringSlice;
  const authoringSliceQuery = useQuery({
    ...sliceRefQuery(api, authoringSlice?.account ?? "", authoringSlice?.slice ?? ""),
    enabled: Boolean(
      isLoaded &&
        authoringSlice?.account &&
        authoringSlice?.slice &&
        typeof api.resolveSlice === "function"
    ),
    staleTime: 60_000,
    retry: false
  });
  const changesetPermissions = useChangesetPermissions(changeset, authoringSliceQuery.data);

  const pageTitle = changeset
    ? changesetPageTitle(changeset.title ?? "", authoringSlice?.account ?? "", authoringSlice?.slice ?? "")
    : "";
  useEffect(() => {
    if (pageTitle) {
      document.title = pageTitle;
    }
  }, [pageTitle]);

  useEffect(() => {
    const id = changeset?.id ?? "";
    const requested = changesetId.toLowerCase().replace(/^cs_/, "");
    if (!id || !requested || id.replace(/^cs_/, "").startsWith(requested)) {
      return;
    }
    void navigate({
      params: { id: shortChangesetId(id) },
      replace: true,
      search,
      to: "/cs/$id"
    });
  }, [changeset?.id, changesetId, navigate, search]);

  const sliceChangesetsQuery = useQuery({
    enabled: Boolean(
      changeset?.id && authoringSlice?.account && authoringSlice?.slice
    ),
    ...dependentChangesetsQuery(api, authoringSlice, changeset?.id ?? "")
  });

  const stackId = changeset?.stackId ?? "";
  const stackQuery = useQuery({
    ...stackQuery_(api, stackId),
    enabled: Boolean(
      isLoaded && stackId && typeof api.getStack === "function"
    ),
    retry: false
  });

  const dependentChangesets = sliceChangesetsQuery.data ?? NO_DEPENDENTS;
  const canonicalChangesetId = changeset?.id || changesetId;
  const sliceSearch = changeset ? changesetSliceSearch(changeset) : "";

  const {
    patchsets,
    timeline,
    fromPatchset,
    fromIsBase,
    toIsBase,
    selectedToPatchset,
    selectedFromPatchset,
    selectedToPatchsetMetadata,
    changedPaths,
    fileMetadataByPath,
    usesLazyFileDiffs,
    diffQuery,
    fileStates,
    requestFileDiff,
    retryFileDiff
  } = usePatchsetDiffComparison({
    api,
    changeset,
    canonicalChangesetId,
    fromSearch: search.from,
    toSearch: search.to,
    focusFilePath: search.file
  });

  const reviewState = useChangesetReviewState({
    api,
    canonicalChangesetId,
    resolvedChangesetId: changeset?.id ?? "",
    changesetId,
    currentPatchsetId: changeset?.currentPatchsetId,
    selectedToPatchsetId: selectedToPatchsetMetadata?.id,
    isLoaded: Boolean(isLoaded),
    isSignedIn: Boolean(isSignedIn)
  });

  const codeIntelCommitId =
    selectedToPatchsetMetadata?.baseCommitId || changeset?.baseCommitId || "";

  const urlState = useChangesetUrlState({
    authoringSlice,
    changedPaths,
    changesetId,
    codeIntelCommitId,
    fileMetadataByPath,
    search
  });

  const actions = useChangesetActions({
    api,
    changeset,
    changesetId,
    canonicalChangesetId
  });

  if (!changesetId) {
    return (
      <PageMessage
        title="Missing changeset"
        message="No changeset id was provided."
      />
    );
  }

  if (!isLoaded || changesetQuery.isPending) {
    return <ChangesetSkeleton />;
  }

  if (changesetQuery.isError) {
    return (
      <ChangesetLoadError
        changesetId={changesetId}
        error={changesetQuery.error}
        signedIn={Boolean(isLoaded && isSignedIn)}
      />
    );
  }

  if (!changeset) {
    return (
      <PageMessage
        title="Changeset not found"
        message="The API returned no changeset."
      />
    );
  }

  const viewModel = deriveChangesetViewModel({
    canonicalChangesetId,
    changeset,
    changesetPermissions,
    conversationSearch: urlState.conversationSearch,
    fromIsBase,
    fromPatchset,
    patchsets,
    selectedFromPatchset,
    selectedToPatchset,
    selectedToPatchsetMetadata,
    stack: stackQuery.data,
    timeline,
    toIsBase,
    viewerAccount,
    viewerAccounts,
    viewerSubjectId
  });
  const isDiffRefreshing =
    !usesLazyFileDiffs && diffQuery.isFetching && diffQuery.isPlaceholderData;

  return (
    <MobileDetailsProvider
      onToggle={() => setDetailsOpen((open) => !open)}
      open={detailsOpen}
    >
      <section className="mx-auto w-full max-w-[100rem]">
        <PageHeader
          className={cn(!detailsOpen && "max-lg:hidden")}
          breadcrumb={
            <Breadcrumb
              items={changesetBreadcrumbItems({
                changeset,
                sliceSearch,
                viewerAccounts
              })}
            />
          }
        />
        {!detailsOpen && sliceSearch ? (
          <div className="mb-2 flex items-center lg:hidden">
            <Link
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 transition hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-50"
              search={{ slice: sliceSearch }}
              to="/changesets"
            >
              <span aria-hidden="true">←</span>
              <span>{sliceSearch} changesets</span>
            </Link>
          </div>
        ) : null}

        <HeaderCard
          abandonReason={actions.abandonReason}
          actionBusy={actions.actionBusy}
          actionError={actions.actionError}
          abandonPending={actions.abandonPending}
          approvalSummary={viewModel.approvalSummary}
          approvePending={actions.approvePending}
          approveStackCount={viewModel.showApproveStack ? viewModel.approvableStackIds.length : 0}
          approveStackPending={actions.approveStackPending}
          canAbandon={changesetPermissions.canAbandon}
          canApprove={viewModel.canApprove}
          canComment={Boolean(isSignedIn)}
          canRequestChanges={viewModel.canRequestChanges}
          canSubmit={changesetPermissions.canSubmit}
          changeset={changeset}
          conversationBadge={
            viewModel.preferredConversationPatchset?.conversationSummary ? (
              <ConversationTriggerBadge
                onOpen={() =>
                  urlState.openConversation(viewModel.preferredConversationPatchset?.id ?? "")
                }
                patchsetNumber={numericPatchsetNumber(
                  viewModel.preferredConversationPatchset
                )}
                summary={viewModel.preferredConversationPatchset.conversationSummary}
              />
            ) : undefined
          }
          dependentChangesets={dependentChangesets}
          mergePending={actions.mergePending}
          onAbandon={actions.submitAbandon}
          onAbandonReasonChange={actions.setAbandonReason}
          onApprove={actions.approve}
          onApproveStack={
            viewModel.showApproveStack && stackId
              ? () => actions.approveStack(stackId, viewModel.approvableStackIds)
              : undefined
          }
          onMerge={actions.merge}
          onSaveInfo={changesetPermissions.canEditInfo ? actions.saveInfo : undefined}
          onSubmitReview={
            isSignedIn
              ? async (input) => {
                  await reviewState.submitReview(input);
                }
              : undefined
          }
          patchsetCompare={
            <PatchsetComparePanel
              currentPatchsetId={changeset.currentPatchsetId}
              fromPatchset={fromPatchset}
              isRefreshing={isDiffRefreshing}
              onCompareChange={urlState.updateCompareSearch}
              patchsets={patchsets}
              toPatchset={selectedToPatchset}
            />
          }
          readiness={
            <ReadinessStrip
              approvalSummary={viewModel.approvalSummary}
              canApproveCI={changesetPermissions.canReview && !viewModel.terminal}
              changesRequestedCount={changeset.changesRequestedCount ?? 0}
              changesetId={canonicalChangesetId}
              ciApprovalStatus={changeset.ciApprovalStatus}
              patchsetId={viewModel.readinessPatchsetId}
              pathPrefix={viewModel.pathPrefix}
              signedOut={viewerSignedOut}
              terminal={viewModel.terminal}
              unresolvedThreadCount={changeset.unresolvedThreadCount ?? 0}
            />
          }
          reviewPending={reviewState.reviewPending}
          stack={
            viewModel.stackEntries.length > 1 ? (
              <StackStrip
                currentChangesetId={canonicalChangesetId}
                stack={stackQuery.data}
                viewerIdentity={viewModel.viewerIdentity}
              />
            ) : undefined
          }
          terminal={viewModel.terminal}
        />

        <ReviewDiscussionPanel
          canComment={Boolean(isSignedIn)}
          key={`discussion:${canonicalChangesetId || changesetId}`}
          onCreateGeneralThread={reviewState.handleCreateGeneralThread}
          onJumpToFile={urlState.focusDiffFile}
          onReplyThread={reviewState.handleReplyReviewThread}
          onSetThreadStatus={reviewState.handleSetThreadStatus}
          pathPrefix={viewModel.pathPrefix}
          reviews={reviewState.changesetReviews}
          threads={reviewState.reviewThreads}
        />

        <DiffViewer
          codeIntel={
            authoringSlice?.account && authoringSlice?.slice
              ? {
                  changedTreeId: viewModel.changedTreeId,
                  changesetId: canonicalChangesetId,
                  commitId: viewModel.codeIntelCommitId,
                  onOpenLocation: (loc: CodeIntelLocation) => urlState.openSymbolLocation(loc),
                  originalTreeId: viewModel.originalTreeId,
                  patchsetId: viewModel.codeIntelPatchsetId,
                  slice: authoringSlice
                }
              : undefined
          }
          diffResponse={diffQuery.data}
          error={diffQuery.error}
          fileStates={fileStates}
          focusFilePath={search.file}
          isError={diffQuery.isError}
          isLoading={!usesLazyFileDiffs && diffQuery.isPending && !diffQuery.data}
          isRefreshing={isDiffRefreshing}
          key={`diff:${canonicalChangesetId}`}
          onFileNeeded={requestFileDiff}
          onFileRetry={retryFileDiff}
          onViewFile={urlState.openFileView}
          onViewModeChange={urlState.setDiffViewMode}
          pathPrefix={viewModel.pathPrefix}
          review={
            {
              annotationsByPath: reviewState.annotationsByPath,
              canComment: Boolean(isSignedIn),
              onCreateThread: reviewState.handleCreateReviewThread,
              onReplyThread: reviewState.handleReplyReviewThread,
              onSetThreadStatus: reviewState.handleSetThreadStatus,
              threadsByPath: reviewState.threadsByPath
            } satisfies DiffReviewProps
          }
          viewedScope={canonicalChangesetId}
          viewMode={urlState.diffViewMode}
        />
        {urlState.fileViewTarget ? (
          <Suspense fallback={null}>
            <LazyFileVersionDrawer
              api={api}
              changedLabel={viewModel.changedLabel}
              changedTreeId={viewModel.changedTreeId}
              changesetId={canonicalChangesetId}
              commitId={viewModel.codeIntelCommitId}
              onClose={urlState.closeFileView}
              onOpenLocation={urlState.openSymbolLocation}
              onSideChange={urlState.setFileViewSide}
              originalLabel={viewModel.originalLabel}
              originalTreeId={viewModel.originalTreeId}
              patchsetId={viewModel.codeIntelPatchsetId}
              side={urlState.fileViewSide}
              slice={authoringSlice}
              target={urlState.fileViewTarget}
            />
          </Suspense>
        ) : null}
        {urlState.conversationOpen ? (
          <Suspense fallback={null}>
            <LazyConversationDrawer
              api={api}
              changedPaths={changedPaths}
              changesetId={canonicalChangesetId}
              onClose={urlState.closeConversation}
              onFocusFile={urlState.focusDiffFile}
              onSelectPatchset={urlState.selectConversationPatchset}
              open={urlState.conversationOpen}
              patchsets={patchsets}
              selectedPatchsetId={viewModel.selectedConversationPatchsetId}
            />
          </Suspense>
        ) : null}
      </section>
    </MobileDetailsProvider>
  );
}

export { sortedPatchsets };
