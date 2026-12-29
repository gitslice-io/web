import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { AnalyticsEvents, AnalyticsProps } from "../../analytics/events";
import { capture } from "../../analytics/posthog";
import type { ApiClient } from "../../api/useApi";
import { sliceDisplayName } from "../../components/slices/SlicePageParts";
import {
  decodeBase64File,
  isSliceProjectionDirectoryPath,
  normalizeRepositoryPath,
  syntheticDirectoryEntry
} from "../../components/source/sourceUtils";
import { toSliceRouteParams } from "../../lib/sliceRoutes";
import {
  sliceDirectoryQuery,
  sliceFileQuery,
  slicePathQuery,
  sliceRefKeyPrefix,
  sliceRefQuery,
  sliceRenderedFileQuery,
  sliceTargetRefQuery,
  targetRefKeyPrefix
} from "../../queries/slices";
import type { LandedPathOperation } from "./CopyMove";
import { useFolderReadme } from "./nestedReadme";

export interface UseSlicePathExplorerOptions {
  api: ApiClient;
  isLoaded: boolean;
  routeAccount: string;
  routeSlice: string;
  selectedPath: string;
  // A commit to browse at instead of the latest (?at=, from a tag).
  at?: string;
  historyOpen: boolean;
  tagsOpen: boolean;
  policyOpen: boolean;
}

export function useSlicePathExplorer({
  api,
  isLoaded,
  routeAccount,
  routeSlice,
  selectedPath,
  at = "",
  historyOpen,
  tagsOpen,
  policyOpen
}: UseSlicePathExplorerOptions) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const router = useRouter();

  const routeSliceRef = useMemo(
    () =>
      routeAccount && routeSlice
        ? { account: routeAccount, slice: routeSlice }
        : undefined,
    [routeAccount, routeSlice]
  );

  const [treeChoice, setTreeChoice] = useState<boolean | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [finderOpen, setFinderOpen] = useState(false);

  useEffect(() => {
    setDetailsOpen(false);
  }, [selectedPath]);

  const sliceQuery = useQuery({
    ...sliceRefQuery(api, routeAccount, routeSlice),
    enabled: Boolean(isLoaded && routeSliceRef)
  });

  const latestQuery = useQuery({
    ...sliceTargetRefQuery(api, routeSliceRef),
    enabled: Boolean(isLoaded && routeSliceRef && !at && !sliceQuery.isError)
  });
  // Every navigation within the page keeps the pinned commit, so browsing
  // stays at it until the viewer goes back to the latest.
  const pinned = useMemo(() => (at ? { at } : {}), [at]);

  const slice = sliceQuery.data;
  const sliceRef = slice?.ref ?? routeSliceRef;
  const sliceId = slice?.id ?? "";
  const sliceRouteParams = toSliceRouteParams(sliceRef);
  const sliceRouteKey = sliceRouteParams
    ? `${sliceRouteParams.account}/${sliceRouteParams.slice}`
    : `${routeAccount}/${routeSlice}`;
  const sliceLabel = sliceDisplayName(slice);
  const commitId = at || latestQuery.data?.commitId || slice?.headCommitId || "";
  const canFindFiles = Boolean(commitId && slice);

  // 't' opens the file finder when focus isn't inside an editable field.
  useEffect(() => {
    if (!canFindFiles) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key !== "t" ||
        event.defaultPrevented ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        event.shiftKey
      ) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.isContentEditable || /^(?:input|textarea|select)$/i.test(target.tagName))
      ) {
        return;
      }
      event.preventDefault();
      setFinderOpen(true);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [canFindFiles]);

  // Redirect old slice name to canonical slice name after a rename.
  const currentSliceName = slice?.ref?.slice ?? "";
  useEffect(() => {
    if (
      !currentSliceName ||
      !routeSlice ||
      currentSliceName === routeSlice ||
      !sliceRouteParams
    ) {
      return;
    }
    void navigate({
      params: sliceRouteParams,
      replace: true,
      search: { ...(selectedPath ? { path: selectedPath } : {}), ...pinned },
      to: "/slices/$account/$slice"
    });
  }, [currentSliceName, navigate, pinned, routeSlice, selectedPath, sliceRouteParams]);

  useEffect(() => {
    if (!sliceId) {
      return;
    }
    capture(AnalyticsEvents.sliceViewed, {
      [AnalyticsProps.sliceId]: sliceId
    });
  }, [sliceId]);

  const includedPaths = slice?.definition?.includedPaths ?? [];
  const isProjectedDirectoryPath = isSliceProjectionDirectoryPath(
    selectedPath,
    includedPaths
  );

  const pathQuery = useQuery({
    enabled: Boolean(
      commitId &&
        selectedPath &&
        !isProjectedDirectoryPath &&
        sliceRef?.account &&
        sliceRef?.slice
    ),
    ...slicePathQuery(api, sliceRef, commitId, selectedPath)
  });

  const entry = isProjectedDirectoryPath
    ? syntheticDirectoryEntry(selectedPath)
    : pathQuery.data?.entry;
  const isDirectory = entry?.kind === "ENTRY_KIND_DIRECTORY";
  const isFile = entry?.kind === "ENTRY_KIND_FILE";

  const directoryQuery = useQuery({
    enabled: Boolean(
      commitId && sliceRef?.account && sliceRef?.slice && isDirectory
    ),
    ...sliceDirectoryQuery(api, sliceRef, commitId, selectedPath, {
      allowMissingDirectory: isProjectedDirectoryPath
    })
  });

  const folderEntries =
    isDirectory && !directoryQuery.isPending && !directoryQuery.error
      ? (directoryQuery.data ?? [])
      : [];
  const { loading: readmeLoading, readme: folderReadme } = useFolderReadme(
    commitId,
    sliceRef,
    folderEntries
  );

  const folderKnown =
    entry !== undefined &&
    (!isDirectory || (!directoryQuery.isPending && !readmeLoading));
  const guessedRootReadmePath =
    !selectedPath && includedPaths.length === 1
      ? `${normalizeRepositoryPath(includedPaths[0]).replace(/\/$/, "")}/README.md`
      : "";
  useEffect(() => {
    if (
      !guessedRootReadmePath ||
      folderKnown ||
      !commitId ||
      !sliceRef?.account ||
      !sliceRef?.slice
    ) {
      return;
    }
    void queryClient.prefetchQuery({
      ...sliceRenderedFileQuery(api, sliceRef, commitId, guessedRootReadmePath),
      staleTime: Number.POSITIVE_INFINITY
    });
  }, [api, commitId, folderKnown, guessedRootReadmePath, queryClient, sliceRef]);
  const readmeShown = isDirectory && Boolean(folderReadme);
  const lastReadmeShown = useRef<boolean | null>(null);
  if (folderKnown) {
    lastReadmeShown.current = readmeShown;
  }
  const foldTree = folderKnown ? readmeShown : (lastReadmeShown.current ?? true);
  const readmeExpected = folderKnown
    ? readmeShown
    : (lastReadmeShown.current ?? false);
  const showTree = treeChoice ?? !foldTree;

  const looksLikeFileWithExt = /[^/]\.[^/]+$/.test(selectedPath);
  const fileQuery = useQuery({
    enabled: Boolean(
      commitId &&
        selectedPath &&
        !isDirectory &&
        !isProjectedDirectoryPath &&
        sliceRef?.account &&
        sliceRef?.slice &&
        (isFile || (pathQuery.isPending && looksLikeFileWithExt))
    ),
    ...sliceFileQuery(api, sliceRef, commitId, selectedPath)
  });

  const selectPath = useCallback(
    (path: string) => {
      if (!sliceRouteParams) {
        return;
      }
      void navigate({
        params: sliceRouteParams,
        search: { ...(path ? { path } : {}), ...pinned },
        to: "/slices/$account/$slice"
      });
    },
    [navigate, pinned, sliceRouteParams]
  );

  const selectLocation = useCallback(
    (target: { commitId?: string; line: number; path: string }) => {
      if (!sliceRouteParams) {
        return;
      }
      const nextAt =
        at || (target.commitId && target.commitId !== commitId ? target.commitId : "");
      void navigate({
        params: sliceRouteParams,
        search: {
          ...(target.path ? { path: target.path } : {}),
          ...(nextAt ? { at: nextAt } : {})
        },
        hash: target.line > 0 ? `L${target.line}` : undefined,
        to: "/slices/$account/$slice"
      });
    },
    [at, commitId, navigate, sliceRouteParams]
  );

  const setBlame = useCallback(
    (on: boolean, blameAt: string) => {
      if (!sliceRouteParams) {
        return;
      }
      void navigate({
        params: sliceRouteParams,
        replace: true,
        resetScroll: false,
        search: {
          ...(selectedPath ? { path: selectedPath } : {}),
          ...(on ? { blame: true as const } : {}),
          ...(on && blameAt ? { blameAt } : {}),
          ...pinned
        },
        to: "/slices/$account/$slice"
      });
    },
    [navigate, pinned, selectedPath, sliceRouteParams]
  );

  const drawerOpenedInApp = useRef({
    history: false,
    policy: false,
    tags: false
  });

  useEffect(() => {
    if (!historyOpen) {
      drawerOpenedInApp.current.history = false;
    }
  }, [historyOpen]);

  useEffect(() => {
    if (!policyOpen) {
      drawerOpenedInApp.current.policy = false;
    }
  }, [policyOpen]);

  useEffect(() => {
    if (!tagsOpen) {
      drawerOpenedInApp.current.tags = false;
    }
  }, [tagsOpen]);

  const closeDrawer = useCallback(
    (drawer: "history" | "policy" | "tags", isOpen: boolean) => {
      if (!isOpen) {
        return;
      }
      if (drawerOpenedInApp.current[drawer]) {
        drawerOpenedInApp.current[drawer] = false;
        router.history.back();
        return;
      }
      if (!sliceRouteParams) {
        return;
      }
      void navigate({
        params: sliceRouteParams,
        replace: true,
        search: (prev) => ({
          ...(typeof prev.path === "string" && prev.path ? { path: prev.path } : {}),
          ...(typeof prev.at === "string" && prev.at ? { at: prev.at } : {}),
          ...(prev.view === "workflows" || prev.view === "access" ? { view: prev.view } : {}),
          ...(typeof prev.folder === "string" ? { folder: prev.folder } : {}),
          ...(drawer !== "history" && prev.history ? { history: true as const } : {}),
          ...(drawer !== "tags" && prev.tags ? { tags: true as const } : {}),
          ...(drawer !== "policy" && prev.policy ? { policy: true as const } : {}),
          ...(prev.blame ? { blame: true as const } : {}),
          ...(typeof prev.blameAt === "string" ? { blameAt: prev.blameAt } : {})
        }),
        to: "/slices/$account/$slice"
      });
    },
    [navigate, router.history, sliceRouteParams]
  );

  const openHistory = useCallback(() => {
    if (!sliceRouteParams) {
      return;
    }
    drawerOpenedInApp.current.history = true;
    void navigate({
      params: sliceRouteParams,
      search: {
        ...(selectedPath ? { path: selectedPath } : {}),
        history: true,
        ...pinned
      },
      to: "/slices/$account/$slice"
    });
  }, [navigate, pinned, selectedPath, sliceRouteParams]);

  const openPolicy = useCallback(() => {
    if (!sliceRouteParams) {
      return;
    }
    drawerOpenedInApp.current.policy = true;
    void navigate({
      params: sliceRouteParams,
      search: {
        ...(selectedPath ? { path: selectedPath } : {}),
        policy: true,
        ...pinned
      },
      to: "/slices/$account/$slice"
    });
  }, [navigate, pinned, selectedPath, sliceRouteParams]);

  const closePolicy = useCallback(() => {
    closeDrawer("policy", policyOpen);
  }, [closeDrawer, policyOpen]);

  const closeHistory = useCallback(() => {
    closeDrawer("history", historyOpen);
  }, [closeDrawer, historyOpen]);

  const closeTags = useCallback(() => {
    closeDrawer("tags", tagsOpen);
  }, [closeDrawer, tagsOpen]);

  const openLandedPath = useCallback(
    async (landed: LandedPathOperation) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: targetRefKeyPrefix }),
        queryClient.invalidateQueries({ queryKey: sliceRefKeyPrefix })
      ]);
      const params = toSliceRouteParams(landed.slice);
      if (!params) {
        return;
      }
      await navigate({
        params,
        search: { path: landed.path },
        to: "/slices/$account/$slice"
      });
    },
    [navigate, queryClient]
  );

  const phoneTreeBar = readmeExpected || (!selectedPath && treeChoice !== null);
  const treePanelVisibility = phoneTreeBar
    ? showTree
      ? "block"
      : "hidden"
    : selectedPath
      ? showTree
        ? "hidden lg:block"
        : "hidden"
      : showTree
        ? "block"
        : "hidden";
  const workspaceVisibility = phoneTreeBar
    ? "block max-lg:order-3"
    : selectedPath
      ? "block"
      : "block max-lg:order-first";

  const projectedRoots = includedPaths
    .map((includedPath) => includedPath.replace(/^\/+|\/+$/g, ""))
    .filter(Boolean);
  const createDirectory =
    selectedPath || (projectedRoots.length === 1 ? projectedRoots[0] : "");

  return {
    queries: {
      sliceQuery,
      latestQuery,
      pathQuery,
      directoryQuery,
      fileQuery
    },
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
      currentEntries: directoryQuery.data ?? [],
      fileContent: decodeBase64File(fileQuery.data?.data),
      fileData: fileQuery.data?.data ?? "",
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
    actions: {
      selectLocation,
      selectPath,
      setBlame,
      openLandedPath
    }
  };
}
