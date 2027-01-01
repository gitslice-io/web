import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { ReviewThread } from "../../api/types";
import type { RevealState } from "./collapse";
import { EMPTY_REVEAL, type ExpandFn } from "./diffViewShared";
import {
  adjacentFileForShortcut,
  findFocusTargetFile,
  isFilePanelCollapsed,
  nextGapReveal,
  pickTopIntersectingId,
  resolveCurrentActiveFileId,
  retainValidIds
} from "./diffViewportMath";
import { normalizeReviewPath, reviewThreadElementId } from "./InlineReviewWidgets";
import type { DiffFile } from "./parseDiff";
import { fileFingerprint, isViewed } from "./reviewState";
import { useViewedFiles } from "./useViewedFiles";

export const LAZY_DIFF_BODY_ROOT_MARGIN = "1200px 0px 1200px 0px";
export const SCROLL_SPY_ROOT_MARGIN = "-156px 0px -65% 0px";
const STICKY_ANCHOR_OFFSET_PX = 156;

interface FocusTarget {
  block: ScrollLogicalPosition;
  elementId: string;
  fileId: string;
  seq: number;
}

export interface UseDiffViewportControllerOptions {
  files: DiffFile[];
  diffText?: string;
  focusComment?: boolean;
  focusFilePath?: string;
  focusThreadId?: string;
  threadsByPath?: ReadonlyMap<string, readonly ReviewThread[]>;
  viewedScope?: string;
  onFileNeeded?: (path: string) => void;
}

const SCROLL_KEYS = new Set([
  "ArrowDown",
  "ArrowUp",
  "PageDown",
  "PageUp",
  "Home",
  "End",
  " "
]);

export function useDiffViewportController({
  files,
  diffText,
  focusComment = false,
  focusFilePath,
  focusThreadId,
  threadsByPath,
  viewedScope,
  onFileNeeded
}: UseDiffViewportControllerOptions) {
  const fileListKey = files.map((file) => file.id).join("\0");
  const fileIds = useMemo(
    () => new Set(files.map((file) => file.id)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [fileListKey]
  );
  const filePathsById = useMemo(
    () => new Map(files.map((file) => [file.id, file.path])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [fileListKey]
  );

  const [activeId, setActiveId] = useState<string | undefined>();
  const [mountedDiffBodies, setMountedDiffBodies] = useState<Set<string>>(
    () => new Set()
  );
  const { viewed, mark } = useViewedFiles(viewedScope);
  const [collapseOverride, setCollapseOverride] = useState<Record<string, boolean>>({});
  const [revealed, setRevealed] = useState<Record<string, RevealState>>({});
  const filesRef = useRef<DiffFile[]>(files);
  filesRef.current = files;
  const panelRefs = useRef<Record<string, HTMLElement | null>>({});
  const [listNode, setListNode] = useState<HTMLElement | null>(null);
  const scrollSpyObserverRef = useRef<IntersectionObserver | null>(null);
  const lazyMountObserverRef = useRef<IntersectionObserver | null>(null);
  const pinnedActiveIdRef = useRef<string | null>(null);
  const focusAppliedRef = useRef<string | null>(null);
  const threadFocusAppliedRef = useRef<string | null>(null);
  const jumpSeqRef = useRef(0);
  const pendingScrollTimerRef = useRef<number | null>(null);
  const scrollAnchorRef = useRef<{ id: string; top: number } | null>(null);
  const [focusTarget, setFocusTarget] = useState<FocusTarget | null>(null);
  const focusTargetRef = useRef<FocusTarget | null>(null);
  focusTargetRef.current = focusTarget;

  const currentActiveId = resolveCurrentActiveFileId(files, activeId);
  const firstFileId = files[0]?.id;

  const captureScrollAnchor = useCallback(() => {
    if (typeof window === "undefined") {
      return;
    }
    if (window.scrollY <= 1) {
      scrollAnchorRef.current = null;
      return;
    }
    const existing = scrollAnchorRef.current;
    if (existing) {
      const existingNode = panelRefs.current[existing.id];
      if (existingNode) {
        const rect = existingNode.getBoundingClientRect();
        if (rect.top <= STICKY_ANCHOR_OFFSET_PX && rect.bottom > STICKY_ANCHOR_OFFSET_PX) {
          scrollAnchorRef.current = { id: existing.id, top: rect.top };
          return;
        }
      }
    }
    for (const file of filesRef.current) {
      const node = panelRefs.current[file.id];
      if (!node) {
        continue;
      }
      const rect = node.getBoundingClientRect();
      if (rect.bottom > STICKY_ANCHOR_OFFSET_PX) {
        scrollAnchorRef.current = { id: file.id, top: rect.top };
        return;
      }
    }
    scrollAnchorRef.current = null;
  }, []);

  // Reset collapse state whenever a new diff loads.
  useEffect(() => {
    setRevealed({});
    setCollapseOverride({});
    scrollAnchorRef.current = null;
  }, [diffText, fileListKey]);

  const expandGap = useCallback<ExpandFn>((key, action, hiddenTotal) => {
    setRevealed((current) => ({
      ...current,
      [key]: nextGapReveal(current[key] ?? EMPTY_REVEAL, action, hiddenTotal)
    }));
  }, []);

  useEffect(() => {
    if (pinnedActiveIdRef.current && !fileIds.has(pinnedActiveIdRef.current)) {
      pinnedActiveIdRef.current = null;
      setFocusTarget(null);
    }
    if (!fileIds.size) {
      setActiveId(undefined);
      return;
    }
    setActiveId((current) =>
      current && fileIds.has(current) ? current : firstFileId
    );
  }, [fileIds, firstFileId]);

  // Release the active-file pin as soon as the user scrolls themselves, and
  // keep a viewport anchor updated so late-loading diffs above never yank scroll.
  useEffect(() => {
    const release = (event: Event) => {
      if (event.type === "keydown" && !SCROLL_KEYS.has((event as KeyboardEvent).key)) {
        return;
      }
      if (pendingScrollTimerRef.current !== null) {
        window.clearTimeout(pendingScrollTimerRef.current);
        pendingScrollTimerRef.current = null;
      }
      pinnedActiveIdRef.current = null;
      setFocusTarget(null);
      captureScrollAnchor();
    };
    const onScroll = () => {
      if (!pinnedActiveIdRef.current) {
        captureScrollAnchor();
      }
    };
    window.addEventListener("wheel", release, { passive: true });
    window.addEventListener("touchmove", release, { passive: true });
    window.addEventListener("keydown", release);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("wheel", release);
      window.removeEventListener("touchmove", release);
      window.removeEventListener("keydown", release);
      window.removeEventListener("scroll", onScroll);
    };
  }, [captureScrollAnchor]);

  useEffect(() => {
    return () => {
      if (pendingScrollTimerRef.current !== null) {
        window.clearTimeout(pendingScrollTimerRef.current);
        pendingScrollTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    setMountedDiffBodies((current) => retainValidIds(current, fileIds));
  }, [fileIds]);

  // Active-file scroll-spy observer.
  useEffect(() => {
    if (!files.length || typeof IntersectionObserver === "undefined") {
      scrollSpyObserverRef.current = null;
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (pinnedActiveIdRef.current) {
          return;
        }
        const topId = pickTopIntersectingId(
          entries.map((entry) => ({
            id: entry.target.id,
            isIntersecting: entry.isIntersecting,
            top: entry.boundingClientRect.top
          }))
        );
        if (topId) {
          setActiveId(topId);
        }
      },
      {
        root: null,
        rootMargin: SCROLL_SPY_ROOT_MARGIN,
        threshold: [0, 0.05, 0.2]
      }
    );

    scrollSpyObserverRef.current = observer;
    fileIds.forEach((id) => {
      const panel = panelRefs.current[id];
      if (panel) {
        observer.observe(panel);
      }
    });

    return () => {
      if (scrollSpyObserverRef.current === observer) {
        scrollSpyObserverRef.current = null;
      }
      observer.disconnect();
    };
  }, [fileIds, files.length]);

  // Lazy diff body mounting & per-file demand-loading observer.
  useEffect(() => {
    if (!files.length) {
      lazyMountObserverRef.current = null;
      return;
    }

    if (typeof IntersectionObserver === "undefined") {
      lazyMountObserverRef.current = null;
      setMountedDiffBodies(new Set(fileIds));
      filePathsById.forEach((path) => onFileNeeded?.(path));
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const visibleIds = entries
          .filter((entry) => entry.isIntersecting && entry.target.id)
          .map((entry) => entry.target.id);

        if (!visibleIds.length) {
          return;
        }

        visibleIds.forEach((id) => {
          const path = filePathsById.get(id);
          if (path) {
            onFileNeeded?.(path);
          }
        });

        setMountedDiffBodies((current) => {
          const next = new Set(current);
          let changed = false;
          visibleIds.forEach((id) => {
            if (!next.has(id)) {
              next.add(id);
              changed = true;
            }
          });
          return changed ? next : current;
        });
      },
      {
        root: null,
        rootMargin: LAZY_DIFF_BODY_ROOT_MARGIN,
        threshold: 0
      }
    );

    lazyMountObserverRef.current = observer;
    fileIds.forEach((id) => {
      const panel = panelRefs.current[id];
      if (panel) {
        observer.observe(panel);
      }
    });

    return () => {
      if (lazyMountObserverRef.current === observer) {
        lazyMountObserverRef.current = null;
      }
      observer.disconnect();
    };
  }, [fileIds, filePathsById, files.length, onFileNeeded]);

  const mountFileBody = useCallback((id: string) => {
    setMountedDiffBodies((current) => {
      if (current.has(id)) {
        return current;
      }
      const next = new Set(current);
      next.add(id);
      return next;
    });
  }, []);

  const selectFile = useCallback(
    (id: string, behavior: ScrollBehavior = "auto") => {
      pinnedActiveIdRef.current = id;
      scrollAnchorRef.current = null;
      setActiveId(id);
      mountFileBody(id);
      const path = filePathsById.get(id);
      if (path) {
        onFileNeeded?.(path);
      }
      const seq = ++jumpSeqRef.current;
      setFocusTarget({ block: "start", elementId: id, fileId: id, seq });
      if (pendingScrollTimerRef.current !== null) {
        window.clearTimeout(pendingScrollTimerRef.current);
      }
      pendingScrollTimerRef.current = window.setTimeout(() => {
        pendingScrollTimerRef.current = null;
        if (pinnedActiveIdRef.current !== id) {
          return;
        }
        document.getElementById(id)?.scrollIntoView({
          behavior,
          block: "start"
        });
      }, 0);
    },
    [filePathsById, mountFileBody, onFileNeeded]
  );

  const resolvedFocusFilePath = useMemo(() => {
    if (focusFilePath) {
      return focusFilePath;
    }
    if (focusThreadId && threadsByPath) {
      for (const [path, list] of threadsByPath.entries()) {
        if (list.some((th) => th.id === focusThreadId)) {
          return path;
        }
      }
    }
    return undefined;
  }, [focusFilePath, focusThreadId, threadsByPath]);

  const highlightedThreadId = useMemo(() => {
    const explicit = (focusThreadId ?? "").trim();
    if (explicit) {
      return explicit;
    }
    if (focusComment && resolvedFocusFilePath && threadsByPath) {
      const list = threadsByPath.get(normalizeReviewPath(resolvedFocusFilePath)) ?? [];
      const firstOpen = list.find((th) => th.status !== "resolved" && Boolean(th.id));
      const fallback = list.find((th) => Boolean(th.id));
      return (firstOpen ?? fallback)?.id;
    }
    return undefined;
  }, [focusComment, focusThreadId, resolvedFocusFilePath, threadsByPath]);

  const focusKey = useMemo(() => {
    if (!resolvedFocusFilePath && !focusThreadId && !focusComment) {
      return "";
    }
    return `${resolvedFocusFilePath ?? ""}\0${focusThreadId ?? ""}\0${focusComment ? "1" : ""}`;
  }, [focusComment, focusThreadId, resolvedFocusFilePath]);

  // Stabilize viewport position whenever lazy diffs expand or mount:
  // - While pinned to a selected file or deep-linked thread, keep it aligned.
  // - After manual scroll, compensate height changes above the visible anchor
  //   so late-arriving diffs never yank the reader onto another file.
  useEffect(() => {
    if (typeof ResizeObserver === "undefined") {
      return;
    }
    const targetNode = listNode ?? document.body;
    if (!targetNode) {
      return;
    }
    const handleResize = () => {
      const activeFocus = focusTargetRef.current;
      if (activeFocus && pinnedActiveIdRef.current === activeFocus.fileId) {
        document.getElementById(activeFocus.elementId)?.scrollIntoView({
          behavior: "auto",
          block: activeFocus.block
        });
        return;
      }
      const anchor = scrollAnchorRef.current;
      if (!anchor || window.scrollY <= 1) {
        return;
      }
      const anchorEl = panelRefs.current[anchor.id] ?? document.getElementById(anchor.id);
      if (!anchorEl) {
        return;
      }
      const currentTop = anchorEl.getBoundingClientRect().top;
      const drift = currentTop - anchor.top;
      if (Math.abs(drift) > 1) {
        window.scrollBy(0, drift);
        scrollAnchorRef.current = {
          id: anchor.id,
          top: anchorEl.getBoundingClientRect().top
        };
      }
    };
    const observer = new ResizeObserver(handleResize);
    observer.observe(targetNode);
    return () => {
      observer.disconnect();
    };
  }, [listNode]);

  // Re-align once on the next paint after a jump (covers closing mobile picker
  // overlays) and expire the active jump pin after surrounding diffs settle.
  useEffect(() => {
    if (!focusTarget) {
      return;
    }
    const frame = window.requestAnimationFrame(() => {
      if (
        focusTargetRef.current?.seq === focusTarget.seq &&
        pinnedActiveIdRef.current === focusTarget.fileId
      ) {
        document.getElementById(focusTarget.elementId)?.scrollIntoView({
          behavior: "auto",
          block: focusTarget.block
        });
      }
    });
    const stop = window.setTimeout(() => {
      if (focusTargetRef.current?.seq === focusTarget.seq) {
        setFocusTarget(null);
        if (pinnedActiveIdRef.current === focusTarget.fileId) {
          pinnedActiveIdRef.current = null;
          captureScrollAnchor();
        }
      }
    }, 20_000);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(stop);
    };
  }, [captureScrollAnchor, focusTarget]);

  // Honor `?file=` (and `?thread=` / `?focus=comment`) deep link once per requested target.
  useEffect(() => {
    if (!resolvedFocusFilePath || !focusKey) {
      return;
    }
    const target = findFocusTargetFile(files, resolvedFocusFilePath);
    if (!target || focusAppliedRef.current === focusKey) {
      return;
    }
    focusAppliedRef.current = focusKey;
    threadFocusAppliedRef.current = null;
    setCollapseOverride((current) =>
      current[target.id] === false ? current : { ...current, [target.id]: false }
    );
    selectFile(target.id, "auto");
  }, [files, focusKey, resolvedFocusFilePath, selectFile]);

  // Once the target inline review thread card is mounted in the DOM (including
  // after a lazy per-file diff or thread query resolves), scroll directly to it.
  useEffect(() => {
    if (!highlightedThreadId || !focusKey) {
      return;
    }
    const threadElementId = reviewThreadElementId(highlightedThreadId);
    if (!threadElementId) {
      return;
    }
    const targetFile = resolvedFocusFilePath
      ? findFocusTargetFile(files, resolvedFocusFilePath)
      : undefined;
    const threadAppliedKey = `${focusKey}\0${highlightedThreadId}`;
    if (threadFocusAppliedRef.current === threadAppliedKey) {
      return;
    }
    const el = document.getElementById(threadElementId);
    if (!el) {
      return;
    }
    threadFocusAppliedRef.current = threadAppliedKey;
    const fileId = targetFile?.id ?? pinnedActiveIdRef.current ?? "";
    if (fileId) {
      pinnedActiveIdRef.current = fileId;
      scrollAnchorRef.current = null;
      setActiveId(fileId);
      setFocusTarget({
        block: "center",
        elementId: threadElementId,
        fileId,
        seq: ++jumpSeqRef.current
      });
    }
    window.setTimeout(() => {
      document.getElementById(threadElementId)?.scrollIntoView({
        behavior: "smooth",
        block: "center"
      });
    }, 0);
  }, [
    files,
    focusKey,
    highlightedThreadId,
    mountedDiffBodies,
    resolvedFocusFilePath,
    threadsByPath
  ]);

  const viewedIds = useMemo(
    () => new Set(files.filter((file) => isViewed(file, viewed)).map((file) => file.id)),
    [files, viewed]
  );

  const isCollapsed = useCallback(
    (file: DiffFile) => isFilePanelCollapsed(file, collapseOverride, viewedIds),
    [collapseOverride, viewedIds]
  );

  const toggleCollapsed = useCallback(
    (file: DiffFile) => {
      const collapse = !isCollapsed(file);
      setCollapseOverride((current) => ({ ...current, [file.id]: collapse }));
      if (!collapse) {
        mountFileBody(file.id);
        onFileNeeded?.(file.path);
      }
    },
    [isCollapsed, mountFileBody, onFileNeeded]
  );

  const toggleViewed = useCallback(
    (file: DiffFile) => {
      if (file.lines.length === 0) {
        return;
      }
      const wasViewed = viewedIds.has(file.id);
      mark(file.path, wasViewed ? null : fileFingerprint(file));
      setCollapseOverride((current) => ({ ...current, [file.id]: !wasViewed }));
      if (wasViewed) {
        mountFileBody(file.id);
      }
    },
    [mark, mountFileBody, viewedIds]
  );

  // j and k move between files, v marks the one in view as viewed.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (target && (target.isContentEditable || /^(?:input|textarea|select)$/i.test(target.tagName))) {
        return;
      }
      if (event.key !== "j" && event.key !== "k" && event.key !== "v") {
        return;
      }
      if (event.key === "v") {
        const currentFile = files.find((file) => file.id === currentActiveId) ?? files[0];
        if (currentFile) {
          toggleViewed(currentFile);
        }
        return;
      }
      const next = adjacentFileForShortcut(files, currentActiveId, event.key);
      if (next) {
        selectFile(next.id);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [files, currentActiveId, toggleViewed, selectFile]);

  const setPanelRef = useCallback((id: string, node: HTMLElement | null) => {
    const previous = panelRefs.current[id];
    if (previous === node) {
      return;
    }
    if (previous) {
      scrollSpyObserverRef.current?.unobserve(previous);
      lazyMountObserverRef.current?.unobserve(previous);
    }
    panelRefs.current[id] = node;
    if (node) {
      scrollSpyObserverRef.current?.observe(node);
      lazyMountObserverRef.current?.observe(node);
    }
  }, []);

  const setListRef = useCallback((node: HTMLElement | null) => {
    setListNode(node);
  }, []);

  return {
    activeId,
    currentActiveId,
    highlightedThreadId,
    mountedDiffBodies,
    viewedIds,
    revealed,
    expandGap,
    isCollapsed,
    toggleCollapsed,
    toggleViewed,
    selectFile,
    setListRef,
    setPanelRef
  };
}
