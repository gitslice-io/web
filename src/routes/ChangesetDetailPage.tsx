import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  useNavigate,
  useParams,
  useRouter,
  useSearch
} from "@tanstack/react-router";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState
} from "react";

import { useApi } from "../api/useApi";
import { useAppAuth } from "../auth/AppAuthProvider";
import { Breadcrumb } from "../components/Breadcrumb";
import { type ViewMode } from "../components/diff/diffViewShared";
import { DiffViewer } from "../components/diff/DiffViewer";
import {
  normalizeReviewPath,
  type DiffReviewProps
} from "../components/diff/InlineReviewWidgets";
import { type DiffFile } from "../components/diff/parseDiff";
import type { CheckAnnotation, CodeIntelLocation, ReviewThread } from "../api/types";
import { MobileDetailsProvider } from "../components/MobileDetails";
import { PageHeader } from "../components/PageHeader";
import { cn } from "../lib/cn";
import { shortChangesetId } from "../lib/objectId";
import { useChangesetPermissions } from "../lib/permissions";
import { changesetPageTitle } from "../lib/socialMeta";
import {
  changesetKey,
  changesetQuery as changesetQuery_,
  changesetReviewsKey,
  changesetReviewsQuery,
  dependentChangesetsQuery,
  reviewThreadsKey,
  reviewThreadsQuery,
  stackQuery as stackQuery_,
  type DependentChangeset
} from "../queries/changesets";
import { checkRunsQuery } from "../queries/checks";
import { sliceRefQuery } from "../queries/slices";
import { useSelection } from "../state/selection";
import {
  ChangesetSkeleton,
  ConversationDrawer,
  ConversationTriggerBadge,
  HeaderCard,
  PageMessage,
  PatchsetComparePanel,
  ReadinessStrip,
  StackStrip,
  numericPatchsetNumber,
  summarizeApprovals
} from "./changeset-detail";
import { ChangesetLoadError } from "./changeset-detail/ChangesetLoadError";
import { ReviewDiscussionPanel } from "./changeset-detail/ReviewDiscussionPanel";
import type { ReviewVerdict } from "./changeset-detail/ReviewActions";
import { samePath } from "./changeset-detail/diffFiles";
import {
  FileVersionDrawer,
  fileVersionSides,
  type FileVersionSide,
  type FileVersionTarget
} from "./changeset-detail/FileVersionDrawer";
import { resolveEffectiveFromStepId, sortedPatchsets } from "../lib/patchsets";
import {
  changesetBreadcrumbItems,
  changesetSliceSearch,
  isTerminalStatus
} from "./changeset-detail/status";
import { useChangesetActions } from "./changeset-detail/useChangesetActions";
import { usePatchsetDiffComparison } from "./changeset-detail/usePatchsetDiffComparison";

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
  const router = useRouter();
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

  const queryClient = useQueryClient();
  const reviewThreadsQ = useQuery({
    ...reviewThreadsQuery(api, canonicalChangesetId),
    enabled: Boolean(isLoaded && canonicalChangesetId)
  });
  const changesetReviewsQ = useQuery({
    ...changesetReviewsQuery(api, canonicalChangesetId),
    enabled: Boolean(isLoaded && canonicalChangesetId)
  });
  const activeCheckPatchsetId =
    changeset?.currentPatchsetId || selectedToPatchsetMetadata?.id || "";
  const inlineCheckRunsQ = useQuery({
    ...checkRunsQuery(api, canonicalChangesetId, activeCheckPatchsetId),
    enabled: Boolean(isLoaded && isSignedIn && canonicalChangesetId && activeCheckPatchsetId)
  });

  const invalidateReviewState = useCallback(async () => {
    if (!canonicalChangesetId) return;
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: reviewThreadsKey(canonicalChangesetId) }),
      queryClient.invalidateQueries({ queryKey: changesetReviewsKey(canonicalChangesetId) }),
      queryClient.invalidateQueries({ queryKey: changesetKey(canonicalChangesetId) }),
      queryClient.invalidateQueries({ queryKey: changesetKey(changesetId) })
    ]);
  }, [canonicalChangesetId, changesetId, queryClient]);

  const submitReviewMutation = useMutation({
    mutationFn: async (input: { body: string; verdict: ReviewVerdict }) => {
      await api.submitChangesetReview({
        changesetId: canonicalChangesetId,
        verdict: input.verdict,
        body: input.body
      });
    },
    onSuccess: invalidateReviewState
  });

  const reviewThreads = reviewThreadsQ.data ?? [];
  const changesetReviews = changesetReviewsQ.data ?? [];

  const threadsByPath = useMemo(() => {
    const map = new Map<string, ReviewThread[]>();
    for (const th of reviewThreads) {
      const p = normalizeReviewPath(th.path);
      if (!p) continue;
      const list = map.get(p) ?? [];
      list.push(th);
      map.set(p, list);
    }
    return map;
  }, [reviewThreads]);

  const annotationsByPath = useMemo(() => {
    const map = new Map<string, CheckAnnotation[]>();
    for (const run of inlineCheckRunsQ.data ?? []) {
      for (const ann of run.annotations ?? []) {
        const p = normalizeReviewPath(ann.path);
        if (!p) continue;
        const list = map.get(p) ?? [];
        list.push(ann);
        map.set(p, list);
      }
    }
    return map;
  }, [inlineCheckRunsQ.data]);

  const handleCreateReviewThread = useCallback(
    async (input: {
      body: string;
      endLine: number;
      path: string;
      side: "new" | "old";
      startLine: number;
      suggestion?: string;
    }) => {
      await api.createReviewThread({
        changesetId: canonicalChangesetId,
        patchsetId: selectedToPatchsetMetadata?.id || changeset?.currentPatchsetId || undefined,
        path: input.path,
        side: input.side,
        startLine: input.startLine,
        endLine: input.endLine,
        body: input.body,
        suggestion: input.suggestion
      });
      await invalidateReviewState();
    },
    [api, canonicalChangesetId, changeset?.currentPatchsetId, invalidateReviewState, selectedToPatchsetMetadata?.id]
  );

  const handleCreateGeneralThread = useCallback(
    async (body: string) => {
      await api.createReviewThread({
        changesetId: canonicalChangesetId,
        patchsetId: changeset?.currentPatchsetId || undefined,
        body
      });
      await invalidateReviewState();
    },
    [api, canonicalChangesetId, changeset?.currentPatchsetId, invalidateReviewState]
  );

  const handleReplyReviewThread = useCallback(
    async (input: { body: string; suggestion?: string; threadId: string }) => {
      await api.replyReviewThread({
        changesetId: canonicalChangesetId,
        threadId: input.threadId,
        body: input.body,
        suggestion: input.suggestion
      });
      await invalidateReviewState();
    },
    [api, canonicalChangesetId, invalidateReviewState]
  );

  const handleSetThreadStatus = useCallback(
    async (input: { status: "open" | "resolved"; threadId: string }) => {
      await api.setReviewThreadStatus({
        changesetId: canonicalChangesetId,
        threadId: input.threadId,
        status: input.status
      });
      await invalidateReviewState();
    },
    [api, canonicalChangesetId, invalidateReviewState]
  );

  const updateCompareSearch = useCallback(
    (next: { from?: string; to?: string }) => {
      void navigate({
        params: { id: changesetId },
        replace: true,
        resetScroll: false,
        search: (prev) => {
          const merged = { ...prev, ...next };
          for (const key of ["from", "to"] as const) {
            if (!merged[key]) {
              delete merged[key];
            }
          }
          return merged;
        },
        to: "/cs/$id"
      });
    },
    [changesetId, navigate]
  );

  const [viewedFile, setViewedFile] = useState<FileVersionTarget>();
  const fileViewPath = search.view ?? "";
  const fileViewTarget = useMemo<FileVersionTarget | undefined>(() => {
    if (!fileViewPath) {
      return undefined;
    }
    if (viewedFile && samePath(viewedFile.path, fileViewPath)) {
      return viewedFile;
    }
    const metadataPath = changedPaths.find((path) => samePath(path, fileViewPath));
    return { path: fileViewPath, ...(metadataPath ? fileMetadataByPath.get(metadataPath) : {}) };
  }, [changedPaths, fileMetadataByPath, fileViewPath, viewedFile]);
  const fileViewSide: FileVersionSide =
    search.side ??
    (fileVersionSides(fileViewTarget?.changeKind).original ? "original" : "changed");
  const fileViewOpenedInAppRef = useRef(false);
  useEffect(() => {
    if (!fileViewPath) {
      fileViewOpenedInAppRef.current = false;
    }
  }, [fileViewPath]);

  const openFileView = useCallback(
    (file: DiffFile) => {
      fileViewOpenedInAppRef.current = true;
      setViewedFile({ changeKind: file.changeKind, oldPath: file.oldPath, path: file.path });
      void navigate({
        params: { id: changesetId },
        search: (prev) => ({
          ...prev,
          side: fileVersionSides(file.changeKind).original ? "original" : "changed",
          view: file.path
        }),
        to: "/cs/$id"
      });
    },
    [changesetId, navigate]
  );
  const setFileViewSide = useCallback(
    (side: FileVersionSide) => {
      void navigate({
        params: { id: changesetId },
        replace: true,
        resetScroll: false,
        search: (prev) => ({ ...prev, side }),
        to: "/cs/$id"
      });
    },
    [changesetId, navigate]
  );
  const diffViewMode: ViewMode = search.diff === "split" ? "split" : "unified";
  const setDiffViewMode = useCallback(
    (mode: ViewMode) => {
      void navigate({
        params: { id: changesetId },
        replace: true,
        resetScroll: false,
        search: (prev) => ({
          ...prev,
          diff: mode === "split" ? ("split" as const) : undefined
        }),
        to: "/cs/$id"
      });
    },
    [changesetId, navigate]
  );
  const closeFileView = useCallback(() => {
    if (!fileViewPath) {
      return;
    }
    if (fileViewOpenedInAppRef.current) {
      fileViewOpenedInAppRef.current = false;
      router.history.back();
      return;
    }
    void navigate({
      params: { id: changesetId },
      replace: true,
      search: (prev) => {
        const next = { ...prev };
        delete next.view;
        delete next.side;
        return next;
      },
      to: "/cs/$id"
    });
  }, [changesetId, fileViewPath, navigate, router.history]);

  const conversationSearch = search.conversation ?? "";
  const conversationOpen = Boolean(conversationSearch);
  const conversationOpenedInAppRef = useRef(false);
  useEffect(() => {
    if (!conversationOpen) {
      conversationOpenedInAppRef.current = false;
    }
  }, [conversationOpen]);

  const openConversation = useCallback(
    (patchsetId: string) => {
      conversationOpenedInAppRef.current = true;
      void navigate({
        params: { id: changesetId },
        resetScroll: false,
        search: (prev) => ({
          ...prev,
          conversation: patchsetId || "1"
        }),
        to: "/cs/$id"
      });
    },
    [changesetId, navigate]
  );

  const selectConversationPatchset = useCallback(
    (patchsetId: string) => {
      void navigate({
        params: { id: changesetId },
        replace: true,
        resetScroll: false,
        search: (prev) => ({
          ...prev,
          conversation: patchsetId
        }),
        to: "/cs/$id"
      });
    },
    [changesetId, navigate]
  );

  const closeConversation = useCallback(() => {
    if (!conversationOpen) {
      return;
    }
    if (conversationOpenedInAppRef.current) {
      conversationOpenedInAppRef.current = false;
      router.history.back();
      return;
    }
    void navigate({
      params: { id: changesetId },
      replace: true,
      resetScroll: false,
      search: (prev) => {
        const next = { ...prev };
        delete next.conversation;
        return next;
      },
      to: "/cs/$id"
    });
  }, [changesetId, conversationOpen, navigate, router.history]);

  const focusDiffFile = useCallback(
    (path: string) => {
      void navigate({
        params: { id: changesetId },
        replace: true,
        resetScroll: false,
        search: (prev) => {
          const next = { ...prev, file: path };
          delete next.conversation;
          return next;
        },
        to: "/cs/$id"
      });
    },
    [changesetId, navigate]
  );

  const {
    abandonReason,
    setAbandonReason,
    actionError,
    actionBusy,
    approvePending,
    approveStackPending,
    mergePending,
    abandonPending,
    approve,
    approveStack,
    merge,
    submitAbandon,
    saveInfo
  } = useChangesetActions({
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

  const terminal = isTerminalStatus(changeset.status);
  const pathPrefix =
    authoringSlice?.account && authoringSlice?.slice
      ? `/${authoringSlice.account}/${authoringSlice.slice}/`
      : undefined;
  const viewerIdentity = {
    account: viewerAccount ?? viewerAccounts?.[0],
    subjectId: viewerSubjectId
  };
  const approvalSummary = summarizeApprovals(changeset, viewerIdentity);
  const canApprove =
    !terminal &&
    changesetPermissions.canReview &&
    !changesetPermissions.isAuthor &&
    !approvalSummary.viewerHasApproved;
  const stackEntries = stackQuery.data?.entries ?? [];
  const approvableStackIds =
    !terminal && changesetPermissions.canReview && stackEntries.length > 1
      ? stackEntries
          .map((entry) => entry.changeset)
          .filter((entryCs): entryCs is NonNullable<typeof entryCs> => {
            if (!entryCs?.id || entryCs.status !== "draft" || !entryCs.currentPatchsetId) {
              return false;
            }
            const entrySummary = summarizeApprovals(entryCs, viewerIdentity);
            return !entrySummary.viewerHasApproved;
          })
          .map((entryCs) => entryCs.id as string)
      : [];
  const showApproveStack =
    approvableStackIds.length > 1 ||
    (approvableStackIds.length === 1 && approvableStackIds[0] !== canonicalChangesetId);
  const isDiffRefreshing =
    !usesLazyFileDiffs && diffQuery.isFetching && diffQuery.isPlaceholderData;
  const readinessPatchsetId =
    (!toIsBase ? selectedToPatchsetMetadata?.id : undefined) ||
    changeset.currentPatchsetId ||
    selectedToPatchsetMetadata?.id ||
    "";
  const effectiveFromStepId = resolveEffectiveFromStepId(
    timeline,
    fromPatchset,
    selectedToPatchset
  );
  const fromStep = timeline.steps.find((step) => step.id === effectiveFromStepId);
  const toStep = timeline.steps.find((step) => step.id === selectedToPatchset);
  const originalTreeId = fromPatchset
    ? fromIsBase
      ? selectedFromPatchset?.baseTreeId
      : selectedFromPatchset?.resultTreeId
    : toIsBase
      ? patchsets[0]?.baseTreeId
      : selectedToPatchsetMetadata?.baseTreeId;
  const changedTreeId = toIsBase
    ? selectedToPatchsetMetadata?.baseTreeId
    : selectedToPatchsetMetadata?.resultTreeId;
  const originalLabel = fromPatchset
    ? fromStep?.optionLabel ||
      (fromIsBase ? "Base" : `Patchset ${selectedFromPatchset?.number ?? ""}`)
    : toIsBase
      ? fromStep?.optionLabel || "Base"
      : "Original";
  const changedLabel =
    fromPatchset || toIsBase
      ? toStep?.optionLabel ||
        (toIsBase ? "Base" : `Patchset ${selectedToPatchsetMetadata?.number ?? ""}`)
      : "Changed";
  const preferredConversationPatchset =
    (selectedToPatchsetMetadata?.conversationSummary?.turnCount ?? 0) > 0
      ? selectedToPatchsetMetadata
      : [...patchsets]
          .reverse()
          .find((ps) => (ps.conversationSummary?.turnCount ?? 0) > 0);
  const selectedConversationPatchsetId =
    conversationSearch && conversationSearch !== "1" && conversationSearch !== "true"
      ? conversationSearch
      : preferredConversationPatchset?.id ||
        selectedToPatchsetMetadata?.id ||
        changeset.currentPatchsetId ||
        "";
  const codeIntelCommitId =
    selectedToPatchsetMetadata?.baseCommitId || changeset.baseCommitId || "";
  const codeIntelPatchsetId =
    (!toIsBase ? selectedToPatchsetMetadata?.id : undefined) ||
    changeset.currentPatchsetId ||
    undefined;

  const openSymbolLocation = (target: {
    commitId?: string;
    line?: number;
    path?: string;
    startLine?: number;
  }) => {
    if (!authoringSlice?.account || !authoringSlice?.slice || !target.path) {
      return;
    }
    const line = target.line ?? target.startLine ?? 1;
    const targetCommitId = target.commitId || codeIntelCommitId;
    void navigate({
      params: {
        account: authoringSlice.account,
        slice: authoringSlice.slice
      },
      search: {
        path: target.path,
        ...(targetCommitId ? { at: targetCommitId } : {})
      },
      hash: line > 0 ? `L${line}` : undefined,
      to: "/slices/$account/$slice"
    });
  };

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

        <HeaderCard
          abandonReason={abandonReason}
          actionBusy={actionBusy}
          actionError={actionError}
          abandonPending={abandonPending}
          approvalSummary={approvalSummary}
          approvePending={approvePending}
          approveStackCount={showApproveStack ? approvableStackIds.length : 0}
          approveStackPending={approveStackPending}
          canAbandon={changesetPermissions.canAbandon}
          canApprove={canApprove}
          canComment={Boolean(isSignedIn)}
          canRequestChanges={
            !terminal && changesetPermissions.canReview && !changesetPermissions.isAuthor
          }
          canSubmit={changesetPermissions.canSubmit}
          changeset={changeset}
          conversationBadge={
            preferredConversationPatchset?.conversationSummary ? (
              <ConversationTriggerBadge
                onOpen={() =>
                  openConversation(preferredConversationPatchset.id ?? "")
                }
                patchsetNumber={numericPatchsetNumber(
                  preferredConversationPatchset
                )}
                summary={preferredConversationPatchset.conversationSummary}
              />
            ) : undefined
          }
          dependentChangesets={dependentChangesets}
          mergePending={mergePending}
          onAbandon={submitAbandon}
          onAbandonReasonChange={setAbandonReason}
          onApprove={approve}
          onApproveStack={
            showApproveStack && stackId
              ? () => approveStack(stackId, approvableStackIds)
              : undefined
          }
          onMerge={merge}
          onSaveInfo={changesetPermissions.canEditInfo ? saveInfo : undefined}
          onSubmitReview={
            isSignedIn
              ? async (input) => {
                  await submitReviewMutation.mutateAsync(input);
                }
              : undefined
          }
          patchsetCompare={
            <PatchsetComparePanel
              currentPatchsetId={changeset.currentPatchsetId}
              fromPatchset={fromPatchset}
              isRefreshing={isDiffRefreshing}
              onCompareChange={updateCompareSearch}
              patchsets={patchsets}
              toPatchset={selectedToPatchset}
            />
          }
          readiness={
            <ReadinessStrip
              approvalSummary={approvalSummary}
              canApproveCI={changesetPermissions.canReview && !terminal}
              changesRequestedCount={changeset.changesRequestedCount ?? 0}
              changesetId={canonicalChangesetId}
              ciApprovalStatus={changeset.ciApprovalStatus}
              patchsetId={readinessPatchsetId}
              pathPrefix={pathPrefix}
              signedOut={viewerSignedOut}
              terminal={terminal}
              unresolvedThreadCount={changeset.unresolvedThreadCount ?? 0}
            />
          }
          reviewPending={submitReviewMutation.isPending}
          stack={
            stackEntries.length > 1 ? (
              <StackStrip
                currentChangesetId={canonicalChangesetId}
                stack={stackQuery.data}
                viewerIdentity={viewerIdentity}
              />
            ) : undefined
          }
          terminal={terminal}
        />

        <ReviewDiscussionPanel
          canComment={Boolean(isSignedIn)}
          onCreateGeneralThread={handleCreateGeneralThread}
          onJumpToFile={focusDiffFile}
          onReplyThread={handleReplyReviewThread}
          onSetThreadStatus={handleSetThreadStatus}
          pathPrefix={pathPrefix}
          reviews={changesetReviews}
          threads={reviewThreads}
        />

        <DiffViewer
          codeIntel={
            authoringSlice?.account && authoringSlice?.slice
              ? {
                  changedTreeId,
                  changesetId: canonicalChangesetId,
                  commitId: codeIntelCommitId,
                  onOpenLocation: (loc: CodeIntelLocation) => openSymbolLocation(loc),
                  originalTreeId,
                  patchsetId: codeIntelPatchsetId,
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
          key={canonicalChangesetId}
          onFileNeeded={requestFileDiff}
          onFileRetry={retryFileDiff}
          onViewFile={openFileView}
          onViewModeChange={setDiffViewMode}
          pathPrefix={pathPrefix}
          review={
            {
              annotationsByPath,
              canComment: Boolean(isSignedIn),
              onCreateThread: handleCreateReviewThread,
              onReplyThread: handleReplyReviewThread,
              onSetThreadStatus: handleSetThreadStatus,
              threadsByPath
            } satisfies DiffReviewProps
          }
          viewedScope={canonicalChangesetId}
          viewMode={diffViewMode}
        />
        <FileVersionDrawer
          api={api}
          changedLabel={changedLabel}
          changedTreeId={changedTreeId}
          changesetId={canonicalChangesetId}
          commitId={codeIntelCommitId}
          onClose={closeFileView}
          onOpenLocation={openSymbolLocation}
          onSideChange={setFileViewSide}
          originalLabel={originalLabel}
          originalTreeId={originalTreeId}
          patchsetId={codeIntelPatchsetId}
          side={fileViewSide}
          slice={authoringSlice}
          target={fileViewTarget}
        />
        <ConversationDrawer
          api={api}
          changedPaths={changedPaths}
          changesetId={canonicalChangesetId}
          onClose={closeConversation}
          onFocusFile={focusDiffFile}
          onSelectPatchset={selectConversationPatchset}
          open={conversationOpen}
          patchsets={patchsets}
          selectedPatchsetId={selectedConversationPatchsetId}
        />
      </section>
    </MobileDetailsProvider>
  );
}

export { sortedPatchsets };
