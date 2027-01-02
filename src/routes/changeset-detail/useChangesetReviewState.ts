import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";

import type { CheckAnnotation, ReviewThread } from "../../api/types";
import type { ApiClient } from "../../api/useApi";
import { normalizeReviewPath } from "../../components/diff/InlineReviewWidgets";
import {
  changesetKey,
  changesetReviewsKey,
  changesetReviewsQuery,
  reviewThreadsKey,
  reviewThreadsQuery
} from "../../queries/changesets";
import { usePatchsetChecksAndRuns } from "../../queries/checks";
import type { ReviewVerdict } from "./ReviewActions";

export interface UseChangesetReviewStateOptions {
  api: ApiClient;
  canonicalChangesetId: string;
  resolvedChangesetId?: string;
  changesetId: string;
  currentPatchsetId?: string;
  selectedToPatchsetId?: string;
  isLoaded: boolean;
  isSignedIn: boolean;
}

export function useChangesetReviewState({
  api,
  canonicalChangesetId,
  resolvedChangesetId,
  changesetId,
  currentPatchsetId,
  selectedToPatchsetId,
  isLoaded,
  isSignedIn
}: UseChangesetReviewStateOptions) {
  const queryClient = useQueryClient();
  const reviewQueryChangesetId = resolvedChangesetId ?? canonicalChangesetId;

  const reviewThreadsQ = useQuery({
    ...reviewThreadsQuery(api, reviewQueryChangesetId),
    enabled: Boolean(isLoaded && reviewQueryChangesetId)
  });

  const changesetReviewsQ = useQuery({
    ...changesetReviewsQuery(api, reviewQueryChangesetId),
    enabled: Boolean(isLoaded && reviewQueryChangesetId)
  });

  // Always match the viewed patchset (`selectedToPatchsetId`) first so inline
  // diff annotations stay aligned with ChangesetChecksPanel & ReadinessStrip.
  const activeCheckPatchsetId = selectedToPatchsetId || currentPatchsetId || "";
  const { annotations } = usePatchsetChecksAndRuns({
    api,
    changesetId: reviewQueryChangesetId,
    patchsetId: activeCheckPatchsetId,
    enabled: Boolean(
      isLoaded &&
        isSignedIn &&
        reviewQueryChangesetId &&
        activeCheckPatchsetId &&
        typeof api.listChecks === "function"
    )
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
    for (const ann of annotations) {
      const p = normalizeReviewPath(ann.path);
      if (!p) continue;
      const list = map.get(p) ?? [];
      list.push(ann);
      map.set(p, list);
    }
    return map;
  }, [annotations]);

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
        patchsetId: selectedToPatchsetId || currentPatchsetId || undefined,
        path: input.path,
        side: input.side,
        startLine: input.startLine,
        endLine: input.endLine,
        body: input.body,
        suggestion: input.suggestion
      });
      await invalidateReviewState();
    },
    [api, canonicalChangesetId, currentPatchsetId, invalidateReviewState, selectedToPatchsetId]
  );

  const handleCreateGeneralThread = useCallback(
    async (body: string) => {
      await api.createReviewThread({
        changesetId: canonicalChangesetId,
        patchsetId: currentPatchsetId || undefined,
        body
      });
      await invalidateReviewState();
    },
    [api, canonicalChangesetId, currentPatchsetId, invalidateReviewState]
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
    async (input: { status: "open" | "addressed" | "resolved"; threadId: string }) => {
      await api.setReviewThreadStatus({
        changesetId: canonicalChangesetId,
        threadId: input.threadId,
        status: input.status,
        ...(input.status === "addressed" && currentPatchsetId
          ? { addressedInPatchsetId: currentPatchsetId }
          : {})
      });
      await invalidateReviewState();
    },
    [api, canonicalChangesetId, currentPatchsetId, invalidateReviewState]
  );

  const startReviewLoopMutation = useMutation({
    mutationFn: async (input?: { maxRounds?: number; severityGate?: string }) => {
      if (typeof api.startReviewLoop !== "function") {
        throw new Error("Review loops are not supported by this server.");
      }
      return api.startReviewLoop({
        changesetId: canonicalChangesetId,
        maxRounds: input?.maxRounds ?? 5,
        severityGate: input?.severityGate ?? "p1"
      });
    },
    onSuccess: invalidateReviewState
  });

  const pauseReviewLoopMutation = useMutation({
    mutationFn: async (reason?: string) => {
      if (typeof api.pauseReviewLoop !== "function") {
        throw new Error("Review loops are not supported by this server.");
      }
      return api.pauseReviewLoop({
        changesetId: canonicalChangesetId,
        reason: reason ?? "human_takeover"
      });
    },
    onSuccess: invalidateReviewState
  });

  const resumeReviewLoopMutation = useMutation({
    mutationFn: async (addRounds?: number) => {
      if (typeof api.resumeReviewLoop !== "function") {
        throw new Error("Review loops are not supported by this server.");
      }
      return api.resumeReviewLoop({
        changesetId: canonicalChangesetId,
        addRounds: addRounds ?? 3
      });
    },
    onSuccess: invalidateReviewState
  });

  const loopBusy =
    startReviewLoopMutation.isPending ||
    pauseReviewLoopMutation.isPending ||
    resumeReviewLoopMutation.isPending;
  const loopError =
    startReviewLoopMutation.error ??
    pauseReviewLoopMutation.error ??
    resumeReviewLoopMutation.error;

  return {
    annotationsByPath,
    changesetReviews,
    discussionLoaded: !reviewThreadsQ.isPending && !changesetReviewsQ.isPending,
    handleCreateGeneralThread,
    handleCreateReviewThread,
    handleReplyReviewThread,
    handleSetThreadStatus,
    loopBusy,
    loopError,
    pauseReviewLoop: pauseReviewLoopMutation.mutateAsync,
    resumeReviewLoop: resumeReviewLoopMutation.mutateAsync,
    reviewPending: submitReviewMutation.isPending,
    reviewThreads,
    startReviewLoop: startReviewLoopMutation.mutateAsync,
    submitReview: submitReviewMutation.mutateAsync,
    threadsByPath
  };
}
