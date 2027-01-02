import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { Suspense, lazy, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

import type { CodeIntelLocation } from "../api/types";
import { useApi } from "../api/useApi";
import { useAppAuth } from "../auth/AppAuthProvider";
import { Breadcrumb } from "../components/Breadcrumb";
import { DiffViewer } from "../components/diff/DiffViewer";
import { type DiffReviewProps } from "../components/diff/InlineReviewWidgets";
import {
  LIVE_EVENTS_FALLBACK_POLL_MS,
  useLiveEventsStatus,
  useWatchScope
} from "../components/LiveEventsProvider";
import { PageHeader } from "../components/PageHeader";
import { safeDetailsUrl } from "../lib/checkStatus";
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
import { changesetImpactQuery } from "../queries/codeintel";
import { useSelection } from "../state/selection";
import { ChangesetLoadError } from "./changeset-detail/ChangesetLoadError";
import { ChangesetSkeleton } from "./changeset-detail/ChangesetSkeleton";
import { ConversationTriggerBadge } from "./changeset-detail/ConversationBadge";
import { HeaderCard } from "./changeset-detail/HeaderCard";
import { ImpactCard } from "./changeset-detail/ImpactCard";
import { PageMessage } from "./changeset-detail/PageMessage";
import { PatchsetComparePanel } from "./changeset-detail/PatchsetComparePanel";
import {
  ReadinessStrip,
  useChangesetChecksSummary,
  type ChecksSummary
} from "./changeset-detail/ReadinessStrip";
import { ReviewDiscussionPanel } from "./changeset-detail/ReviewDiscussionPanel";
import { ReviewLoopBanner } from "./changeset-detail/ReviewLoopBanner";
import { StackStrip } from "./changeset-detail/StackStrip";
import { deriveChangesetViewModel } from "./changeset-detail/changesetViewModel";
import {
  changesetBreadcrumbItems,
  changesetSliceSearch,
  humanizeStatus,
  isMergeableStatus,
  isTerminalStatus,
  statusClass
} from "./changeset-detail/status";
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

type ReviewTab = "files" | "discussion";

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

  const [activeTab, setActiveTab] = useState<ReviewTab>(() =>
    search.tab === "discussion" && !search.file ? "discussion" : "files"
  );
  useEffect(() => {
    if (search.file) {
      setActiveTab("files");
    } else if (search.tab === "discussion") {
      setActiveTab("discussion");
    } else {
      setActiveTab("files");
    }
  }, [changesetId, search.file, search.focus, search.tab, search.thread]);

  const { connected: liveConnected } = useLiveEventsStatus();

  const changesetQuery = useQuery({
    ...changesetQuery_(api, changesetId),
    enabled: Boolean(isLoaded && changesetId),
    refetchInterval: (query) =>
      query.state.data?.status === "pending_publish"
        ? liveConnected
          ? false
          : LIVE_EVENTS_FALLBACK_POLL_MS
        : false
  });

  const changeset = changesetQuery.data;
  const authoringSlice = changeset?.authoringSlice;
  const watchChangesetId = changeset?.id || changesetId;
  useWatchScope({
    changesetIds: watchChangesetId ? [watchChangesetId] : [],
    sliceRefs:
      authoringSlice?.account && authoringSlice?.slice ? [authoringSlice] : [],
    enabled: Boolean(isLoaded && isSignedIn && watchChangesetId)
  });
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

  const readinessPatchsetIdForChecks =
    (!toIsBase ? selectedToPatchsetMetadata?.id : undefined) ||
    changeset?.currentPatchsetId ||
    selectedToPatchsetMetadata?.id ||
    "";

  const reviewState = useChangesetReviewState({
    api,
    canonicalChangesetId,
    resolvedChangesetId: changeset?.id ?? "",
    changesetId,
    currentPatchsetId: changeset?.currentPatchsetId,
    selectedToPatchsetId: readinessPatchsetIdForChecks,
    isLoaded: Boolean(isLoaded),
    isSignedIn: Boolean(isSignedIn)
  });

  const { checksSummary } = useChangesetChecksSummary({
    changesetId: changeset ? canonicalChangesetId : "",
    ciApprovalStatus: changeset?.ciApprovalStatus,
    patchsetId: readinessPatchsetIdForChecks,
    signedOut: viewerSignedOut,
    terminal: changeset ? isTerminalStatus(changeset.status) : false
  });

  const impactQuery = useQuery({
    ...changesetImpactQuery(api, {
      changesetId: changeset?.id ?? "",
      includeOpenConflicts: Boolean(isSignedIn && changeset && !isTerminalStatus(changeset.status)),
      patchsetId: readinessPatchsetIdForChecks || undefined,
      viewerKey: isSignedIn ? viewerSubjectId || viewerAccount || "signed-in" : "anon"
    }),
    enabled: Boolean(
      isLoaded &&
        changeset?.id &&
        typeof api.analyzeChangesetImpact === "function"
    )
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

  const filesChangedCount =
    changedPaths.length ||
    diffQuery.data?.changedPaths?.length ||
    selectedToPatchsetMetadata?.changedPaths?.length ||
    changeset.affectedPaths?.length ||
    0;

  const openThreadCountFromList = reviewState.reviewThreads.filter(
    (thread) => thread.status !== "resolved"
  ).length;
  const unresolvedThreadsCount = Math.max(
    changeset.unresolvedThreadCount ?? 0,
    openThreadCountFromList
  );
  const summaryDiscussionCount =
    (changeset.reviewThreadCount ?? 0) + (changeset.reviewCount ?? 0);
  const loadedDiscussionCount =
    reviewState.changesetReviews.length + reviewState.reviewThreads.length;
  const discussionCountKnown =
    reviewState.discussionLoaded ||
    summaryDiscussionCount > 0 ||
    unresolvedThreadsCount > 0;
  const discussionCount = reviewState.discussionLoaded
    ? loadedDiscussionCount
    : Math.max(summaryDiscussionCount, unresolvedThreadsCount);

  const activeVersionNumber =
    selectedToPatchsetMetadata?.number || changeset.currentPatchsetNumber || "";
  const canMergeNow =
    !viewModel.terminal &&
    changesetPermissions.canSubmit &&
    Boolean(changeset.currentPatchsetId) &&
    isMergeableStatus(changeset.status);
  const externalPr = changeset.externalPr;
  const safeExternalPrUrl = safeDetailsUrl(externalPr?.url);
  const showReviewAction = (!viewModel.terminal && viewModel.canApprove) || canMergeNow;
  const conversationSummary = viewModel.preferredConversationPatchset?.conversationSummary;
  const conversationTurnCount = conversationSummary?.turnCount ?? 0;

  const handleJumpToFile = (path: string, threadId?: string) => {
    setActiveTab("files");
    urlState.focusDiffFile(path, threadId);
  };

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const toggle = event.key === "ArrowRight" || event.key === "ArrowLeft";
    if (!toggle && event.key !== "Home" && event.key !== "End") return;
    event.preventDefault();
    const files = event.key === "Home" || (toggle && activeTab !== "files");
    const next = files ? "files" : "discussion";
    setActiveTab(next);
    document.getElementById("changeset-tab-" + next)?.focus();
  };

  const showApprovalPill =
    !viewModel.terminal &&
    (viewModel.approvalSummary.hasRequirements ||
      viewModel.approvalSummary.currentApprovals.length > 0);
  const changesRequestedCount = changeset.changesRequestedCount ?? 0;

  return (
    <>
      <section className="mx-auto w-full max-w-[100rem]">
        <PageHeader
          // Non-sticky on changeset detail so the Sticky Decision Bar owns top-0 while scrolling.
          // On phones the one-line back link below replaces the full trail.
          className={cn(
            "static z-auto mb-2 border-b-0 bg-transparent py-1.5 backdrop-blur-none dark:bg-transparent",
            sliceSearch && "max-lg:hidden"
          )}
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
        {sliceSearch ? (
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
            conversationSummary && viewModel.preferredConversationPatchset ? (
              <ConversationTriggerBadge
                onOpen={() =>
                  urlState.openConversation(viewModel.preferredConversationPatchset?.id ?? "")
                }
                patchsetNumber={numericPatchsetNumber(
                  viewModel.preferredConversationPatchset
                )}
                summary={conversationSummary}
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
          onDismissActionError={actions.dismissActionError}
          onMerge={actions.merge}
          onSaveInfo={changesetPermissions.canEditInfo ? actions.saveInfo : undefined}
          onSubmitReview={
            isSignedIn
              ? async (input) => {
                  await reviewState.submitReview(input);
                }
              : undefined
          }
          readiness={
            <ReadinessStrip
              approvalSummary={viewModel.approvalSummary}
              canApproveCI={changesetPermissions.canReview && !viewModel.terminal}
              changesRequestedCount={changesRequestedCount}
              changesetId={canonicalChangesetId}
              ciApprovalStatus={changeset.ciApprovalStatus}
              isAccountAdmin={changesetPermissions.slice.isAccountAdmin}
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

        {!viewModel.terminal &&
        (changeset.reviewLoop ||
          (Boolean(isSignedIn) && typeof api.startReviewLoop === "function")) ? (
          <ReviewLoopBanner
            busy={reviewState.loopBusy}
            canControl={Boolean(isSignedIn)}
            error={reviewState.loopError}
            loop={changeset.reviewLoop}
            onPause={() => void reviewState.pauseReviewLoop("human_takeover")}
            onResume={(addRounds) => void reviewState.resumeReviewLoop(addRounds)}
            onStart={() => void reviewState.startReviewLoop({ maxRounds: 5, severityGate: "p1" })}
            waitingOn={changeset.waitingOn}
          />
        ) : null}

        {/* 2-Tab Review Switcher + inline Version comparison toolbar */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-slate-200 dark:border-zinc-800">
          <div
            aria-label="Changeset review sections"
            className="-mb-px flex min-w-0 max-w-full items-center gap-1"
            role="tablist"
          >
            <button
              aria-controls="changeset-panel-files"
              aria-label={`Files changed (${filesChangedCount})`}
              aria-selected={activeTab === "files"}
              className={cn(
                "inline-flex items-center gap-1 border-b-2 px-1.5 py-2 text-xs font-semibold sm:gap-1.5 sm:px-3 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sky-500 sm:text-[13px]",
                activeTab === "files"
                  ? "border-sky-600 text-zinc-950 dark:border-sky-400 dark:text-zinc-50"
                  : "border-transparent text-slate-600 hover:border-slate-300 hover:text-zinc-950 dark:text-zinc-400 dark:hover:border-zinc-700 dark:hover:text-zinc-100"
              )}
              id="changeset-tab-files"
              onClick={() => setActiveTab("files")}
              onKeyDown={handleTabKeyDown}
              role="tab"
              tabIndex={activeTab === "files" ? 0 : -1}
              type="button"
            >
              <span>Files<span className="max-sm:hidden"> changed</span></span>
              <span
                className={cn(
                  "inline-flex min-w-[1.25rem] items-center justify-center rounded-full px-1.5 py-0.5 font-mono text-[11px] font-medium tabular-nums leading-none",
                  activeTab === "files"
                    ? "bg-sky-50 text-sky-700 dark:bg-sky-950/70 dark:text-sky-300"
                    : "bg-slate-100 text-slate-600 dark:bg-zinc-800 dark:text-zinc-400"
                )}
              >
                {filesChangedCount}
              </span>
            </button>

            <button
              aria-controls="changeset-panel-discussion"
              aria-label={`Discussion & Reviews${discussionCountKnown ? ` (${discussionCount})` : ""}${unresolvedThreadsCount ? `, ${unresolvedThreadsCount} unresolved` : ""}`}
              aria-selected={activeTab === "discussion"}
              className={cn(
                "inline-flex items-center gap-1 border-b-2 px-1.5 py-2 text-xs font-semibold sm:gap-1.5 sm:px-3 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sky-500 sm:text-[13px]",
                activeTab === "discussion"
                  ? "border-sky-600 text-zinc-950 dark:border-sky-400 dark:text-zinc-50"
                  : "border-transparent text-slate-600 hover:border-slate-300 hover:text-zinc-950 dark:text-zinc-400 dark:hover:border-zinc-700 dark:hover:text-zinc-100"
              )}
              id="changeset-tab-discussion"
              onClick={() => setActiveTab("discussion")}
              onKeyDown={handleTabKeyDown}
              role="tab"
              tabIndex={activeTab === "discussion" ? 0 : -1}
              type="button"
            >
              <span>Discussion<span className="max-sm:hidden"> &amp; Reviews</span></span>
              <span
                aria-busy={!discussionCountKnown || undefined}
                className={cn(
                  "inline-flex min-w-[1.25rem] items-center justify-center rounded-full px-1.5 py-0.5 font-mono text-[11px] font-medium tabular-nums leading-none",
                  activeTab === "discussion"
                    ? "bg-sky-50 text-sky-700 dark:bg-sky-950/70 dark:text-sky-300"
                    : "bg-slate-100 text-slate-600 dark:bg-zinc-800 dark:text-zinc-400"
                )}
              >
                {discussionCountKnown ? discussionCount : "…"}
              </span>
              {unresolvedThreadsCount > 0 ? (
                <span className="text-[11px] font-medium text-amber-800 max-sm:hidden dark:text-amber-200">
                  {unresolvedThreadsCount} unresolved
                </span>
              ) : null}
            </button>
          </div>

          {activeTab === "files" ? (
            <div className="w-full min-w-0 max-w-full pb-1.5 lg:w-auto">
              <PatchsetComparePanel
                align="right"
                currentPatchsetId={changeset.currentPatchsetId}
                fromPatchset={fromPatchset}
                isRefreshing={isDiffRefreshing}
                onCompareChange={urlState.updateCompareSearch}
                patchsets={patchsets}
                toPatchset={selectedToPatchset}
              />
            </div>
          ) : null}
        </div>

        <ScrollingReviewBar key={canonicalChangesetId}>
          <div className="flex min-w-0 basis-full items-center gap-2 sm:min-w-48 sm:flex-1">
            <span
              className={cn(
                "inline-flex shrink-0 rounded border px-1.5 py-0.5 text-[11px] font-semibold leading-none",
                statusClass(changeset.status)
              )}
              title={changeset.status || "unknown"}
            >
              {humanizeStatus(changeset.status)}
            </span>
            <button
              className="min-w-0 truncate text-left text-xs font-semibold text-zinc-950 transition hover:text-sky-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:text-zinc-50 dark:hover:text-sky-300 sm:text-[13px]"
              onClick={() => {
                if (typeof window !== "undefined") {
                  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
                  window.scrollTo({ top: 0, behavior: reducedMotion ? "instant" : "smooth" });
                }
              }}
              title={changeset.title || "Untitled changeset"}
              type="button"
            >
              {changeset.title || "Untitled changeset"}
            </button>
          </div>

          <div className="flex max-w-full flex-wrap items-center gap-1.5 sm:gap-2">
            {activeVersionNumber ? (
              <span
                className="inline-flex items-center rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-700 dark:border-zinc-700 dark:bg-zinc-800/80 dark:text-zinc-200"
                title={`Viewing Version ${activeVersionNumber}`}
              >
                v{activeVersionNumber}
              </span>
            ) : null}

            {showApprovalPill ? (
              <span
                className={cn(
                  "inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium",
                  checksSummary && "max-md:hidden",
                  viewModel.approvalSummary.badgeTone === "met" ||
                    viewModel.approvalSummary.badgeTone === "approved"
                    ? "border-emerald-200 bg-emerald-50/80 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200"
                    : viewModel.approvalSummary.badgeTone === "needed"
                      ? "border-amber-200 bg-amber-50/80 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200"
                      : "border-slate-200 bg-slate-50 text-slate-600 dark:border-zinc-700 dark:bg-zinc-800/70 dark:text-zinc-300"
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "inline-block size-1.5 rounded-full",
                    viewModel.approvalSummary.badgeTone === "met" ||
                      viewModel.approvalSummary.badgeTone === "approved"
                      ? "bg-emerald-500"
                      : viewModel.approvalSummary.badgeTone === "needed"
                        ? "bg-amber-500"
                        : "bg-slate-400 dark:bg-zinc-500"
                  )}
                />
                <span>{viewModel.approvalSummary.badgeLabel}</span>
              </span>
            ) : null}

            {checksSummary ? (
              <DecisionChecksPill summary={checksSummary} />
            ) : null}

            {!viewModel.terminal && changesRequestedCount > 0 ? (
              <span className="inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50/80 px-1.5 py-0.5 text-[11px] font-medium text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                <span aria-hidden="true" className="inline-block size-1.5 rounded-full bg-rose-500" />
                <span>Changes requested</span>
              </span>
            ) : null}

            {externalPr && (externalPr.number || externalPr.url) && (!safeExternalPrUrl || showReviewAction) ? (
              <DecisionExternalPrChip externalPr={externalPr} safeUrl={safeExternalPrUrl} />
            ) : null}

            {conversationSummary ? (
              <button
                className="inline-flex min-h-8 items-center gap-1.5 rounded-md border border-sky-200 bg-sky-50/80 px-2 text-xs font-medium text-sky-900 transition hover:bg-sky-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:border-sky-900/70 dark:bg-sky-950/50 dark:text-sky-200 dark:hover:bg-sky-950/80"
                onClick={() =>
                  urlState.openConversation(viewModel.preferredConversationPatchset?.id ?? "")
                }
                title={`Inspect agent context (${conversationTurnCount} ${conversationTurnCount === 1 ? "turn" : "turns"})`}
                type="button"
              >
                <AgentContextIcon />
                <span className="max-sm:sr-only">Agent context</span>
                {conversationTurnCount > 0 ? (
                  <span className="hidden font-mono text-[11px] opacity-75 sm:inline">
                    {conversationTurnCount}
                  </span>
                ) : null}
              </button>
            ) : null}

            {!viewModel.terminal && viewModel.canApprove ? (
              <button
                className="inline-flex min-h-8 items-center rounded-md bg-emerald-600 px-2.5 text-xs font-semibold text-white transition hover:bg-emerald-700 active:translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-emerald-500 dark:text-zinc-950 dark:hover:bg-emerald-400"
                disabled={actions.actionBusy || reviewState.reviewPending}
                onClick={actions.approve}
                type="button"
              >
                {actions.approvePending ? "Approving…" : "Approve"}
              </button>
            ) : canMergeNow ? (
              <button
                className="inline-flex min-h-8 items-center rounded-md bg-zinc-950 px-2.5 text-xs font-semibold text-white transition hover:bg-zinc-800 active:translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white"
                disabled={actions.actionBusy}
                onClick={actions.merge}
                type="button"
              >
                {actions.mergePending ? "Submitting…" : "Submit"}
              </button>
            ) : safeExternalPrUrl ? (
              <a
                className="inline-flex min-h-8 items-center gap-1 rounded-md bg-zinc-950 px-2.5 text-xs font-semibold text-white transition hover:bg-zinc-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white"
                href={safeExternalPrUrl}
                rel="noopener noreferrer"
                target="_blank"
              >
                <span>Open GitHub PR</span>
              </a>
            ) : null}
          </div>
        </ScrollingReviewBar>

        {/* Keep DiffViewer mounted across tab toggles so expanded hunks and lazy diffs stay intact */}
        <div
          aria-labelledby="changeset-tab-files"
          className={cn(activeTab !== "files" && "hidden")}
          hidden={activeTab !== "files"}
          id="changeset-panel-files"
          role="tabpanel"
        >
          {impactQuery.data ? (
            <ImpactCard
              impact={impactQuery.data}
              onJumpToFile={handleJumpToFile}
              pathPrefix={viewModel.pathPrefix}
            />
          ) : null}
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
            focusComment={search.focus === "comment"}
            focusFilePath={search.file}
            focusThreadId={search.thread}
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
        </div>

        {activeTab === "discussion" ? (
          <div
            aria-labelledby="changeset-tab-discussion"
            id="changeset-panel-discussion"
            role="tabpanel"
          >
            {!isSignedIn &&
            reviewState.changesetReviews.length === 0 &&
            reviewState.reviewThreads.length === 0 ? (
              <div className="mt-3 rounded-lg border border-dashed border-slate-300 bg-white px-4 py-6 text-center text-sm text-slate-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-400">
                No reviews or comments yet. Sign in to join the discussion.
              </div>
            ) : (
              <ReviewDiscussionPanel
                canComment={Boolean(isSignedIn)}
                changesetId={canonicalChangesetId}
                focusThreadId={search.thread}
                key={`discussion:${canonicalChangesetId || changesetId}`}
                onCreateGeneralThread={reviewState.handleCreateGeneralThread}
                onJumpToFile={handleJumpToFile}
                onReplyThread={reviewState.handleReplyReviewThread}
                onSetThreadStatus={reviewState.handleSetThreadStatus}
                pathPrefix={viewModel.pathPrefix}
                reviews={reviewState.changesetReviews}
                threads={reviewState.reviewThreads}
              />
            )}
          </div>
        ) : null}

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
    </>
  );
}

// Keep the title and actions in one place until the review tabs scroll offscreen.
// The sticky wrapper takes no space, so switching the bar on cannot move the diff.
function ScrollingReviewBar({ children }: { children: ReactNode }) {
  const marker = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!marker.current || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => {
      setVisible(!entry.isIntersecting && entry.boundingClientRect.bottom <= 0);
    });
    observer.observe(marker.current);
    return () => observer.disconnect();
  }, []);

  // DiffViewer uses this offset for its own sticky file switcher and sidebar.
  useEffect(() => {
    const element = bar.current;
    const section = element?.closest("section");
    if (!element || !section || typeof ResizeObserver === "undefined") return;
    const update = () => section.style.setProperty("--page-header-height", element.offsetHeight + "px");
    const observer = new ResizeObserver(update);
    update();
    observer.observe(element);
    return () => {
      observer.disconnect();
      section.style.removeProperty("--page-header-height");
    };
  }, [visible]);

  return (
    <>
      <div aria-hidden="true" className="h-px" ref={marker} />
      {visible ? (
        <div className="sticky top-0 z-30 h-0">
          <div
            aria-label="Changeset decision bar"
            className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-b border-slate-200 bg-white px-3 py-2 shadow-sm dark:border-zinc-800 dark:bg-zinc-900 md:px-4"
            data-testid="decision-bar"
            ref={bar}
            role="region"
          >
            {children}
          </div>
        </div>
      ) : null}
    </>
  );
}

function DecisionChecksPill({ summary }: { summary: ChecksSummary }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium",
        summary.tone === "passed" &&
          "border-emerald-200 bg-emerald-50/80 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200",
        summary.tone === "running" &&
          "border-amber-200 bg-amber-50/80 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200",
        summary.tone === "failed" &&
          "border-rose-200 bg-rose-50/80 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200",
        summary.tone === "muted" &&
          "border-slate-200 bg-slate-50 text-slate-600 dark:border-zinc-700 dark:bg-zinc-800/70 dark:text-zinc-300"
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "inline-block size-1.5 rounded-full",
          summary.tone === "passed" && "bg-emerald-500",
          summary.tone === "running" && cn("bg-amber-500", summary.live && "animate-pulse"),
          summary.tone === "failed" && "bg-rose-500",
          summary.tone === "muted" && "bg-slate-400 dark:bg-zinc-500"
        )}
      />
      <span>{summary.label}</span>
    </span>
  );
}

function DecisionExternalPrChip({
  externalPr,
  safeUrl
}: {
  externalPr: { number?: number; state?: string; url?: string };
  safeUrl?: string;
}) {
  const state = externalPr.state || "open";
  const label = externalPr.number ? `PR #${externalPr.number}` : "GitHub PR";
  const dotClass =
    state === "merged"
      ? "bg-purple-500"
      : state === "closed"
        ? "bg-rose-500"
        : "bg-emerald-500";
  const baseClass =
    "inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[11px] font-medium text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300";

  if (!safeUrl) {
    return (
      <span className={baseClass}>
        <span aria-hidden="true" className={cn("inline-block size-1.5 rounded-full", dotClass)} />
        <span>{label}</span>
      </span>
    );
  }
  return (
    <a
      className={cn(
        baseClass,
        "transition hover:border-slate-300 hover:text-zinc-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:hover:border-zinc-600 dark:hover:text-zinc-50"
      )}
      href={safeUrl}
      rel="noopener noreferrer"
      target="_blank"
      title={`GitHub Pull Request ${externalPr.number ? `#${externalPr.number}` : ""} (${state})`}
    >
      <span aria-hidden="true" className={cn("inline-block size-1.5 rounded-full", dotClass)} />
      <span>{label}</span>
    </a>
  );
}

function AgentContextIcon() {
  return (
    <svg
      aria-hidden="true"
      className="size-3.5 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.9"
      viewBox="0 0 24 24"
    >
      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
      <path d="M8 10h8" />
      <path d="M8 13h5" />
    </svg>
  );
}

export { sortedPatchsets };
