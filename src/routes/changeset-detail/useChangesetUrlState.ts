import { useNavigate, useRouter } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { SliceRef } from "../../api/types";
import { type ViewMode } from "../../components/diff/diffViewShared";
import { type DiffFile, type FileChangeKind } from "../../components/diff/parseDiff";
import type { ChangesetDetailSearch } from "../searchSchemas";
import { samePath } from "./diffFiles";
import {
  fileVersionSides,
  type FileVersionSide,
  type FileVersionTarget
} from "./fileVersionTypes";

export interface UseChangesetUrlStateOptions {
  authoringSlice?: SliceRef;
  changedPaths: string[];
  changesetId: string;
  codeIntelCommitId: string;
  fileMetadataByPath: Map<string, { changeKind?: FileChangeKind; oldPath?: string }>;
  search: ChangesetDetailSearch;
}

export function useChangesetUrlState({
  authoringSlice,
  changedPaths,
  changesetId,
  codeIntelCommitId,
  fileMetadataByPath,
  search
}: UseChangesetUrlStateOptions) {
  const navigate = useNavigate({ from: "/cs/$id" });
  const router = useRouter();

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
        resetScroll: false,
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
      resetScroll: false,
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
    (path: string, threadId?: string) => {
      void navigate({
        params: { id: changesetId },
        replace: true,
        resetScroll: false,
        search: (prev) => {
          const next = { ...prev, file: path };
          if (threadId) {
            next.thread = threadId;
          } else {
            delete next.thread;
          }
          delete next.focus;
          delete next.tab;
          delete next.conversation;
          return next;
        },
        to: "/cs/$id"
      });
    },
    [changesetId, navigate]
  );

  const openSymbolLocation = useCallback(
    (target: {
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
    },
    [authoringSlice?.account, authoringSlice?.slice, codeIntelCommitId, navigate]
  );

  return {
    closeConversation,
    closeFileView,
    conversationOpen,
    conversationSearch,
    diffViewMode,
    fileViewSide,
    fileViewTarget,
    focusDiffFile,
    openConversation,
    openFileView,
    openSymbolLocation,
    selectConversationPatchset,
    setDiffViewMode,
    setFileViewSide,
    updateCompareSearch
  };
}
