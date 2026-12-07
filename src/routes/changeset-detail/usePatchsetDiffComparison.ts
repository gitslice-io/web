import { keepPreviousData, useQueries, useQuery } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";

import type { Changeset, Patchset } from "../../api/types";
import type { ApiClient } from "../../api/useApi";
import type { DiffViewerFileState } from "../../components/diff/DiffViewer";
import type { FileChangeKind } from "../../components/diff/parseDiff";
import {
  changesetDiffQuery,
  changesetDiffStatsQuery,
  changesetFileDiffKey
} from "../../queries/changesets";
import {
  changedPathsForDiff,
  diffFileForResponse,
  fileMetadataForPath
} from "./diffFiles";
import {
  buildPatchsetTimeline,
  FULL_DIFF_PATH_LIMIT,
  parseDiffEndpointSelector,
  sortedPatchsets
} from "../../lib/patchsets";

export { FULL_DIFF_PATH_LIMIT };
export const EAGER_FILE_DIFF_COUNT = 10;

export interface UsePatchsetDiffComparisonOptions {
  api: ApiClient;
  changeset: Changeset | undefined;
  canonicalChangesetId: string;
  fromSearch?: string;
  toSearch?: string;
  focusFilePath?: string;
}

export function usePatchsetDiffComparison({
  api,
  changeset,
  canonicalChangesetId,
  fromSearch,
  toSearch,
  focusFilePath
}: UsePatchsetDiffComparisonOptions) {
  const patchsets: Patchset[] = useMemo(() => sortedPatchsets(changeset), [changeset]);
  const patchsetIds = useMemo(
    () =>
      new Set(
        patchsets
          .map((patchset) => patchset.id)
          .filter((id): id is string => Boolean(id))
      ),
    [patchsets]
  );

  const timeline = useMemo(() => buildPatchsetTimeline(patchsets), [patchsets]);
  const defaultToPatchset =
    changeset?.currentPatchsetId || patchsets[patchsets.length - 1]?.id || "";
  const parsedFrom = parseDiffEndpointSelector(fromSearch, patchsetIds);
  const parsedTo = parseDiffEndpointSelector(toSearch, patchsetIds);
  const fromPatchset = parsedFrom?.raw ?? "";
  const selectedToPatchset = parsedTo?.raw ?? defaultToPatchset;
  const fromIsBase = Boolean(parsedFrom?.isBase);
  const toIsBase = Boolean(parsedTo?.isBase);

  const selectedFromPatchset = useMemo(
    () =>
      parsedFrom
        ? patchsets.find((patchset) => patchset.id === parsedFrom.patchsetId)
        : toIsBase
          ? patchsets[0]
          : undefined,
    [parsedFrom, patchsets, toIsBase]
  );
  const selectedToPatchsetMetadata = useMemo(
    () =>
      patchsets.find(
        (patchset) => patchset.id === (parsedTo?.patchsetId ?? defaultToPatchset)
      ),
    [defaultToPatchset, parsedTo, patchsets]
  );

  const changedPaths = useMemo(
    () => changedPathsForDiff(selectedFromPatchset, selectedToPatchsetMetadata),
    [selectedFromPatchset, selectedToPatchsetMetadata]
  );
  const changedPathSet = useMemo(() => new Set(changedPaths), [changedPaths]);

  const fileMetadataByPath = useMemo(
    () =>
      new Map(
        changedPaths.map((path) => [
          path,
          fileMetadataForPath(path, selectedFromPatchset, selectedToPatchsetMetadata)
        ])
      ),
    [changedPaths, selectedFromPatchset, selectedToPatchsetMetadata]
  );

  const usesLazyFileDiffs = changedPaths.length > FULL_DIFF_PATH_LIMIT;
  const comparisonKey = `${canonicalChangesetId}\0${fromPatchset}\0${selectedToPatchset}`;

  const [requestedFilePaths, setRequestedFilePaths] = useState<{
    comparisonKey: string;
    paths: Set<string>;
  }>(() => ({ comparisonKey: "", paths: new Set() }));

  const demandedFilePaths =
    requestedFilePaths.comparisonKey === comparisonKey
      ? requestedFilePaths.paths
      : undefined;

  const requestFileDiff = useCallback(
    (path: string) => {
      if (!usesLazyFileDiffs || !changedPathSet.has(path)) {
        return;
      }
      setRequestedFilePaths((current) => {
        const currentPaths =
          current.comparisonKey === comparisonKey
            ? current.paths
            : new Set<string>();
        if (currentPaths.has(path)) {
          return current;
        }
        const nextPaths = new Set(currentPaths);
        nextPaths.add(path);
        return { comparisonKey, paths: nextPaths };
      });
    },
    [changedPathSet, comparisonKey, usesLazyFileDiffs]
  );

  const diffQuery = useQuery({
    enabled: Boolean(changeset && canonicalChangesetId && !usesLazyFileDiffs),
    placeholderData: keepPreviousData,
    ...changesetDiffQuery(api, canonicalChangesetId, fromPatchset, selectedToPatchset)
  });

  const diffStatsQuery = useQuery({
    enabled: Boolean(changeset && canonicalChangesetId && usesLazyFileDiffs),
    placeholderData: keepPreviousData,
    retry: false,
    ...changesetDiffStatsQuery(api, canonicalChangesetId, fromPatchset, selectedToPatchset)
  });

  const statsByPath = useMemo(() => {
    const map = new Map<
      string,
      {
        additions: number;
        binary: boolean;
        changeKind?: FileChangeKind;
        deletions: number;
        oldPath?: string;
      }
    >();
    for (const stat of diffStatsQuery.data?.fileStats ?? []) {
      if (!stat.path) {
        continue;
      }
      map.set(stat.path, {
        additions: stat.additions ?? 0,
        binary: Boolean(stat.binary),
        changeKind: parseStatChangeKind(stat.changeKind),
        deletions: stat.deletions ?? 0,
        oldPath: stat.oldPath || undefined
      });
    }
    return map;
  }, [diffStatsQuery.data?.fileStats]);

  const fileDiffQueries = useQueries({
    queries: usesLazyFileDiffs
      ? changedPaths.map((path, index) => ({
          enabled: Boolean(
            canonicalChangesetId &&
              (index < EAGER_FILE_DIFF_COUNT ||
                demandedFilePaths?.has(path) ||
                focusFilePath === path)
          ),
          queryKey: changesetFileDiffKey(
            canonicalChangesetId,
            fromPatchset,
            selectedToPatchset,
            path
          ),
          queryFn: async () => {
            const response = await api.diffChangeset({
              changesetId: canonicalChangesetId,
              fromPatchset: fromPatchset || undefined,
              paths: [path],
              toPatchset: selectedToPatchset || undefined
            });
            return {
              file: diffFileForResponse(
                path,
                fileMetadataByPath.get(path)?.changeKind,
                response.diff
              )
            };
          },
          retry: false,
          staleTime: Infinity
        }))
      : []
  });

  const fileStates = useMemo<DiffViewerFileState[] | undefined>(() => {
    if (!usesLazyFileDiffs) {
      return undefined;
    }

    return changedPaths.map((path, index) => {
      const query = fileDiffQueries[index];
      const metadata = fileMetadataByPath.get(path) ?? {};
      const stat = statsByPath.get(path);
      const mergedMetadata = {
        ...metadata,
        ...(stat?.changeKind ? { changeKind: stat.changeKind } : {}),
        ...(stat?.oldPath ? { oldPath: stat.oldPath } : {}),
        ...(stat
          ? {
              stats: {
                additions: stat.additions,
                binary: stat.binary,
                deletions: stat.deletions
              }
            }
          : {})
      };

      if (query?.data) {
        return {
          ...mergedMetadata,
          file: query.data.file,
          path,
          status: "loaded"
        };
      }
      if (query?.isError) {
        return {
          ...mergedMetadata,
          error: query.error,
          path,
          status: "error"
        };
      }
      if (query?.isFetching) {
        return { ...mergedMetadata, path, status: "loading" };
      }
      return { ...mergedMetadata, path, status: "pending" };
    });
  }, [changedPaths, fileMetadataByPath, fileDiffQueries, statsByPath, usesLazyFileDiffs]);

  const retryFileDiff = useCallback(
    (path: string) => {
      requestFileDiff(path);
      const index = changedPaths.indexOf(path);
      if (index >= 0) {
        void fileDiffQueries[index]?.refetch();
      }
    },
    [changedPaths, fileDiffQueries, requestFileDiff]
  );

  return {
    patchsets,
    timeline,
    defaultToPatchset,
    fromPatchset,
    fromIsBase,
    toIsBase,
    selectedToPatchset,
    selectedFromPatchset,
    selectedToPatchsetMetadata,
    changedPaths,
    fileMetadataByPath,
    usesLazyFileDiffs,
    comparisonKey,
    diffQuery,
    fileStates,
    requestFileDiff,
    retryFileDiff
  };
}

function parseStatChangeKind(kind: string | undefined): FileChangeKind | undefined {
  switch (kind) {
    case "added":
    case "deleted":
    case "modified":
    case "renamed":
      return kind;
    default:
      return undefined;
  }
}
