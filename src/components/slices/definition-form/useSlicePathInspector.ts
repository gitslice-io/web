import { useQueries, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

import { isPathNotFoundError } from "../../../api/rpcError";
import { useApi } from "../../../api/useApi";
import { formatDepotPath, normalizeDepotPathInput } from "../../../lib/repoPaths";
import { pathExistsKey, pathSuggestKey } from "../../../queries/repository";
import { accountTargetRefQuery } from "../../../queries/slices";
import {
  filterAndSortPathSuggestions,
  isCheckableNewDirPath,
  type PathExistence
} from "./pathValidation";

export function useSlicePathInspector({
  account,
  allowNewDirs,
  includedPaths,
  pathDraft
}: {
  account?: string;
  allowNewDirs: boolean;
  includedPaths: readonly string[];
  pathDraft: string;
}) {
  const api = useApi();
  const trimmedPathDraft = pathDraft.trim();

  const latestRefQuery = useQuery(accountTargetRefQuery(api, account));
  const commitId = latestRefQuery.data?.commitId ?? "";
  const lastSlash = pathDraft.lastIndexOf("/");
  const partial = lastSlash >= 0 ? pathDraft.slice(lastSlash + 1) : pathDraft;
  const draftDirPath = lastSlash >= 0 ? pathDraft.slice(0, lastSlash) : "";
  const dirPath = draftDirPath === "" ? "/" : normalizeDepotPathInput(draftDirPath) || "/";

  const pathSuggestionsQuery = useQuery({
    enabled: Boolean(commitId),
    queryKey: pathSuggestKey(commitId, dirPath),
    queryFn: async () => {
      try {
        return await api.listDirectory({
          commitId,
          pageSize: 200,
          path: dirPath
        });
      } catch {
        return { entries: [] };
      }
    }
  });

  const pathsToCheck = useMemo(() => {
    if (!allowNewDirs || !commitId) {
      return [];
    }
    const unique = new Set<string>();
    for (const raw of includedPaths) {
      const trimmed = raw.trim();
      if (isCheckableNewDirPath(trimmed)) {
        unique.add(normalizeDepotPathInput(trimmed));
      }
    }
    if (isCheckableNewDirPath(trimmedPathDraft)) {
      unique.add(normalizeDepotPathInput(trimmedPathDraft));
    }
    return Array.from(unique);
  }, [allowNewDirs, commitId, includedPaths, trimmedPathDraft]);

  const pathExistenceQueries = useQueries({
    queries: pathsToCheck.map((targetPath) => ({
      queryKey: pathExistsKey(commitId, targetPath),
      queryFn: async (): Promise<PathExistence> => {
        try {
          const response = await api.resolvePath({ commitId, path: targetPath });
          if (response.entry?.kind === "ENTRY_KIND_FILE") {
            return "existing-file";
          }
          return "existing-dir";
        } catch (error) {
          if (isPathNotFoundError(error)) {
            return "new-dir";
          }
          return "unknown";
        }
      },
      retry: false,
      staleTime: 15_000
    }))
  });

  const pathStatusByPath = useMemo(() => {
    const map = new Map<string, PathExistence>();
    pathsToCheck.forEach((targetPath, index) => {
      const status = pathExistenceQueries[index]?.data;
      if (status) {
        map.set(targetPath, status);
      }
    });
    return map;
  }, [pathsToCheck, pathExistenceQueries]);

  const newDirPaths = useMemo(() => {
    if (!allowNewDirs) {
      return [];
    }
    const unique = new Set<string>();
    for (const raw of includedPaths) {
      const trimmed = raw.trim();
      if (!isCheckableNewDirPath(trimmed)) {
        continue;
      }
      const wirePath = normalizeDepotPathInput(trimmed);
      if (pathStatusByPath.get(wirePath) === "new-dir") {
        unique.add(formatDepotPath(wirePath));
      }
    }
    return Array.from(unique);
  }, [allowNewDirs, includedPaths, pathStatusByPath]);

  const draftIsNewDir =
    allowNewDirs &&
    isCheckableNewDirPath(trimmedPathDraft) &&
    pathStatusByPath.get(normalizeDepotPathInput(trimmedPathDraft)) === "new-dir";

  const pathSuggestions = useMemo(
    () => filterAndSortPathSuggestions(pathSuggestionsQuery.data?.entries, partial),
    [partial, pathSuggestionsQuery.data?.entries]
  );

  return {
    dirPath,
    draftIsNewDir,
    newDirPaths,
    pathStatusByPath,
    pathSuggestions
  };
}
