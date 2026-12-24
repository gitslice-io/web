import { queryOptions, type QueryClient } from "@tanstack/react-query";

import { isNotFoundError, isPathNotFoundError } from "../api/rpcError";
import type { ListDirectoryResponse, Slice, SliceGitMirror, SliceRef, TreeEntry } from "../api/types";
import type { ApiClient } from "../api/useApi";
import { GLOBAL_REF_NAME } from "../lib/globalRef";

// Slice source and settings data. The slice page, the folder navigator, the
// README/blame views, settings panels, and SSR route loaders read these through
// the same options so cache keys and shapes stay consistent.

function refParts(ref: SliceRef | undefined) {
  return [ref?.account ?? "", ref?.slice ?? ""] as const;
}

export const slicesKeyPrefix = ["slices"] as const;
export const slicesListKey = (account: string) => [...slicesKeyPrefix, account] as const;
export const sliceRefKeyPrefix = ["sliceRef"] as const;
export const sliceRefKey = (account: string, slice: string) => [...sliceRefKeyPrefix, account, slice] as const;
export const targetRefKeyPrefix = ["targetRef"] as const;
export const globalRefKey = [...targetRefKeyPrefix, "ref", GLOBAL_REF_NAME] as const;
export const sliceTargetRefKey = (slice: SliceRef | undefined) =>
  slice?.account && slice?.slice
    ? ([...targetRefKeyPrefix, "slice", slice.account, slice.slice] as const)
    : globalRefKey;
export const accountTargetRefKey = (account: string | undefined) => {
  const clean = account?.trim() ?? "";
  return clean ? ([...targetRefKeyPrefix, "account", clean] as const) : globalRefKey;
};
export const sliceGitMirrorKey = (ref: SliceRef) => ["sliceGitMirror", ...refParts(ref)] as const;

// Warm individual sliceRef cache entries from a list response (AccountPage,
// SlicesList, SharedSlices) so opening a slice skips the blocking ResolveSlice
// loading state while still revalidating in the background after staleTime.
export function seedSliceCache(
  queryClient: QueryClient,
  slices: readonly (Slice | undefined)[],
  updatedAt?: number
): void {
  const stamp = updatedAt && updatedAt > 0 ? updatedAt : Date.now();
  for (const slice of slices) {
    const account = slice?.ref?.account?.trim();
    const name = slice?.ref?.slice?.trim();
    if (!slice || !account || !name) {
      continue;
    }
    const key = sliceRefKey(account, name);
    const existing = queryClient.getQueryState(key);
    if (existing && existing.dataUpdatedAt >= stamp && !existing.isInvalidated) {
      continue;
    }
    queryClient.setQueryData(key, slice, { updatedAt: stamp });
  }
}

export function slicePathQueryKey(ref: SliceRef | undefined, commitId: string, path: string) {
  return ["slicePath", ...refParts(ref), commitId, path] as const;
}

export function sliceDirectoryQueryKey(ref: SliceRef | undefined, commitId: string, path: string) {
  return ["sliceDirectory", ...refParts(ref), commitId, path] as const;
}

export function sliceFileQueryKey(ref: SliceRef | undefined, commitId: string, path: string) {
  return ["sliceFile", ...refParts(ref), commitId, path] as const;
}

export function sliceRenderedFileQueryKey(ref: SliceRef | undefined, commitId: string, path: string) {
  return ["sliceRenderedFile", ...refParts(ref), commitId, path] as const;
}

export function sliceBlameQueryKey(ref: SliceRef | undefined, commitId: string, path: string) {
  return ["blame", ...refParts(ref), commitId, path] as const;
}

// A slice, by the name it is opened under (a renamed slice opens under its
// old name too).
export function sliceRefQuery(api: Pick<ApiClient, "resolveSlice">, account: string, slice: string) {
  return queryOptions({
    queryKey: sliceRefKey(account, slice),
    queryFn: () => api.resolveSlice({ ref: { account, slice } }),
    staleTime: 60_000
  });
}

// The latest commit for a slice's canonical ref (per-account refs/accounts/<account>/main
// or legacy refs/global/main).
export function sliceTargetRefQuery(
  api: Pick<ApiClient, "getRef">,
  slice: SliceRef | undefined
) {
  return queryOptions({
    queryKey: sliceTargetRefKey(slice),
    queryFn: async () => {
      const ref = await api.getRef(
        slice?.account && slice?.slice ? { slice } : { refName: GLOBAL_REF_NAME }
      );
      if (!ref.commitId) {
        throw new Error("Latest slice state did not return a commit id.");
      }
      return ref;
    }
  });
}

// The latest commit for an account's canonical ref (used when browsing/creating paths
// before a slice exists).
export function accountTargetRefQuery(
  api: Pick<ApiClient, "getRef">,
  account: string | undefined
) {
  const clean = account?.trim() ?? "";
  return queryOptions({
    queryKey: accountTargetRefKey(clean),
    queryFn: async () => {
      const ref = await api.getRef(clean ? { account: clean } : { refName: GLOBAL_REF_NAME });
      if (!ref.commitId) {
        throw new Error("Latest repository state did not return a commit id.");
      }
      return ref;
    }
  });
}

// The latest global state, kept for callers explicitly targeting refs/global/main.
export function globalRefQuery(api: Pick<ApiClient, "getRef">) {
  return queryOptions({
    queryKey: globalRefKey,
    queryFn: async () => {
      const ref = await api.getRef({ refName: GLOBAL_REF_NAME });
      if (!ref.commitId) {
        throw new Error("Latest global state did not return a commit id.");
      }
      return ref;
    }
  });
}

export function slicePathQuery(
  api: Pick<ApiClient, "resolvePath">,
  ref: SliceRef | undefined,
  commitId: string,
  path: string
) {
  return queryOptions({
    queryKey: slicePathQueryKey(ref, commitId, path),
    queryFn: () => api.resolvePath({ commitId, path, slice: ref }),
    // Path resolution is immutable for a given (slice, commitId, path).
    staleTime: Number.POSITIVE_INFINITY
  });
}

export async function listDirectoryAll(
  api: Pick<ApiClient, "listDirectory">,
  request: {
    allowMissingDirectory?: boolean;
    commitId: string;
    path: string;
    slice?: SliceRef;
  }
): Promise<TreeEntry[]> {
  const entries: TreeEntry[] = [];
  let cursor = "";

  do {
    let page: ListDirectoryResponse;
    try {
      page = await api.listDirectory({
        commitId: request.commitId,
        cursor,
        pageSize: 500,
        path: request.path,
        slice: request.slice
      });
    } catch (error) {
      if (request.allowMissingDirectory && isPathNotFoundError(error)) {
        return [];
      }
      throw error;
    }
    entries.push(...(page.entries ?? []));
    cursor = page.nextCursor ?? "";
  } while (cursor);

  return entries;
}

export function sliceDirectoryQuery(
  api: Pick<ApiClient, "listDirectory">,
  ref: SliceRef | undefined,
  commitId: string,
  path: string,
  options: { allowMissingDirectory?: boolean } = {}
) {
  return queryOptions({
    queryKey: sliceDirectoryQueryKey(ref, commitId, path),
    queryFn: () =>
      listDirectoryAll(api, {
        allowMissingDirectory: options.allowMissingDirectory,
        commitId,
        path,
        slice: ref
      }),
    // Directory listings are immutable for a given (slice, commitId, path).
    staleTime: Number.POSITIVE_INFINITY
  });
}

export function sliceFileQuery(
  api: Pick<ApiClient, "readFile">,
  ref: SliceRef | undefined,
  commitId: string,
  path: string
) {
  return queryOptions({
    queryKey: sliceFileQueryKey(ref, commitId, path),
    queryFn: () => api.readFile({ commitId, path, slice: ref }),
    // File bytes are immutable for a given (slice, commitId, path).
    staleTime: Number.POSITIVE_INFINITY
  });
}

// A Markdown file as the server renders it, safe to show as HTML.
export function sliceRenderedFileQuery(
  api: Pick<ApiClient, "renderFile">,
  ref: SliceRef | undefined,
  commitId: string,
  path: string
) {
  return queryOptions({
    queryKey: sliceRenderedFileQueryKey(ref, commitId, path),
    queryFn: () => api.renderFile({ commitId, path, slice: ref }),
    // Rendered Markdown is immutable for a given (slice, commitId, path).
    staleTime: Number.POSITIVE_INFINITY
  });
}

export function sliceBlameQuery(
  api: Pick<ApiClient, "blameFile">,
  ref: SliceRef,
  commitId: string,
  path: string
) {
  return queryOptions({
    queryKey: sliceBlameQueryKey(ref, commitId, path),
    queryFn: ({ signal }) => api.blameFile({ path, slice: ref }, signal),
    // Blame output is immutable for a given (slice, commitId, path), so keep
    // cached/prefetched results fresh until commitId changes.
    staleTime: Infinity
  });
}

export function sliceGitMirrorQuery(
  api: Pick<ApiClient, "getSliceGitMirror">,
  slice: SliceRef
) {
  return queryOptions({
    queryKey: sliceGitMirrorKey(slice),
    queryFn: async (): Promise<SliceGitMirror | null> => {
      try {
        return await api.getSliceGitMirror({ slice });
      } catch (error) {
        if (isNotFoundError(error)) {
          return null;
        }
        throw error;
      }
    }
  });
}
