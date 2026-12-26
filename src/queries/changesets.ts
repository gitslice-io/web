import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";

import type { ListChangesetsResponse, SliceRef } from "../api/types";
import type { ApiClient } from "../api/useApi";
import {
  changesetsListRequest,
  isAllAccessibleTarget,
  type ChangesetsListTarget,
  type StatusTab
} from "../lib/changesetFilters";

export const changesetsListKeyPrefix = (slice: SliceRef) =>
  ["changesets", slice.account ?? "", slice.slice ?? ""] as const;

export const accountChangesetsListKeyPrefix = (account: string) =>
  ["changesets", account.trim(), ""] as const;

export const allChangesetsListKeyPrefix = ["changesets", "", ""] as const;

export interface DependentChangeset {
  id: string;
  title: string;
}

export const changesetKeyPrefix = ["changeset"] as const;
export const changesetKey = (changesetId: string) => ["changeset", changesetId] as const;
export const stackKey = (stackId: string) => ["stack", stackId] as const;
export const changesetFileDiffKey = (
  changesetId: string,
  fromPatchset: string,
  toPatchset: string,
  path: string
) => ["changesetFileDiff", changesetId, fromPatchset, toPatchset, path] as const;
export const changesetFileDiffBatchKey = (
  changesetId: string,
  fromPatchset: string,
  toPatchset: string,
  paths: readonly string[]
) => ["changesetFileDiffBatch", changesetId, fromPatchset, toPatchset, ...paths] as const;
export const patchsetConversationKey = (changesetId: string, patchsetId: string) =>
  ["patchsetConversation", changesetId, patchsetId] as const;
export const reviewThreadsKeyPrefix = ["changesetReviewThreads"] as const;
export const reviewThreadsKey = (changesetId: string) =>
  [...reviewThreadsKeyPrefix, changesetId] as const;
export const changesetReviewsKeyPrefix = ["changesetReviews"] as const;
export const changesetReviewsKey = (changesetId: string) =>
  [...changesetReviewsKeyPrefix, changesetId] as const;

export function changesetQuery(api: Pick<ApiClient, "getChangeset">, changesetId: string) {
  return queryOptions({
    queryKey: changesetKey(changesetId),
    queryFn: () => api.getChangeset({ changesetId })
  });
}

export function reviewThreadsQuery(api: Pick<ApiClient, "listReviewThreads">, changesetId: string) {
  return queryOptions({
    queryKey: reviewThreadsKey(changesetId),
    queryFn: async () => (await api.listReviewThreads({ changesetId })).threads ?? []
  });
}

export function changesetReviewsQuery(api: Pick<ApiClient, "listChangesetReviews">, changesetId: string) {
  return queryOptions({
    queryKey: changesetReviewsKey(changesetId),
    queryFn: async () => (await api.listChangesetReviews({ changesetId })).reviews ?? []
  });
}

export function stackQuery(api: Pick<ApiClient, "getStack">, stackId: string) {
  return queryOptions({
    queryKey: stackKey(stackId),
    queryFn: () => api.getStack({ stackId })
  });
}

// One comparison of a changeset's patchsets (from the recorded base when
// fromPatchset is empty), as the unified diff text. Patchset snapshots and
// their recorded bases are immutable, so fetched diffs stay fresh indefinitely.
export function changesetDiffQuery(
  api: Pick<ApiClient, "diffChangeset">,
  changesetId: string,
  fromPatchset: string,
  toPatchset: string
) {
  return queryOptions({
    queryKey: ["changesetDiff", changesetId, fromPatchset, toPatchset] as const,
    queryFn: ({ signal }) =>
      api.diffChangeset(
        {
          changesetId,
          fromPatchset: fromPatchset || undefined,
          toPatchset: toPatchset || undefined
        },
        signal
      ),
    staleTime: Infinity
  });
}

// Per-file line stats and change kinds for a patchset comparison without
// fetching unified diff bodies. Used for large changesets that load file diffs
// lazily.
export function changesetDiffStatsQuery(
  api: Pick<ApiClient, "diffChangeset">,
  changesetId: string,
  fromPatchset: string,
  toPatchset: string
) {
  return queryOptions({
    queryKey: ["changesetDiffStats", changesetId, fromPatchset, toPatchset] as const,
    queryFn: ({ signal }) =>
      api.diffChangeset(
        {
          changesetId,
          fromPatchset: fromPatchset || undefined,
          statsOnly: true,
          toPatchset: toPatchset || undefined
        },
        signal
      ),
    staleTime: Infinity
  });
}

// Scoped coding-agent conversation slice attached to a single patchset.
// Lazy-fetched when the reviewer opens the Agent Context drawer.
export function patchsetConversationQuery(
  api: Pick<ApiClient, "getPatchsetConversation">,
  changesetId: string,
  patchsetId: string
) {
  return queryOptions({
    queryKey: patchsetConversationKey(changesetId, patchsetId),
    queryFn: ({ signal }) =>
      api.getPatchsetConversation(
        {
          changesetId,
          patchsetId: patchsetId || undefined
        },
        signal
      ),
    staleTime: Infinity
  });
}

// The changesets stacked directly on one: the slice's recent changesets whose
// parent it is. Only their ids and titles are kept. The list it is read from
// is 200 changesets with their paths and descriptions (about 400 KB); cached
// whole, the server render put all of it into every changeset page's HTML to
// show what is usually no rows at all.
export function dependentChangesetsQuery(
  api: Pick<ApiClient, "listChangesets">,
  authoringSlice: SliceRef | undefined,
  changesetId: string
) {
  return queryOptions({
    queryKey: ["changesetDependents", authoringSlice?.account ?? "", authoringSlice?.slice ?? "", changesetId] as const,
    queryFn: async (): Promise<DependentChangeset[]> => {
      const listed = await api.listChangesets({ authoringSlice, limit: 200, summary: true });
      return (listed.changesets ?? [])
        .filter((candidate) => candidate.parentChangesetId === changesetId && candidate.id)
        .map((candidate) => ({ id: candidate.id as string, title: candidate.title ?? "" }));
    }
  });
}

// The slice's or account's changesets list, one status group at a time, page after page.
// Shared by the page and the server render that prefetches its first page.
export function changesetsListQuery(
  api: Pick<ApiClient, "listChangesets">,
  target: ChangesetsListTarget,
  tab: StatusTab,
  typed: string,
  author = ""
) {
  const normalizedAuthor = author.trim().replace(/^@/, "").toLowerCase();
  const prefix = isAllAccessibleTarget(target)
    ? allChangesetsListKeyPrefix
    : target.slice
      ? changesetsListKeyPrefix({ account: target.account, slice: target.slice })
      : accountChangesetsListKeyPrefix(target.account ?? "");
  return infiniteQueryOptions({
    queryKey: [
      ...prefix,
      tab,
      typed.trim(),
      ...(normalizedAuthor ? [normalizedAuthor] : [])
    ] as const,
    initialPageParam: "",
    queryFn: ({ pageParam }): Promise<ListChangesetsResponse> =>
      api.listChangesets(changesetsListRequest(target, tab, typed, pageParam, normalizedAuthor)),
    getNextPageParam: (last: ListChangesetsResponse) => last.nextPageToken || undefined
  });
}
