import { QueryClientContext, useQuery } from "@tanstack/react-query";
import { Suspense, lazy, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

import type { CodeIntelLocation, DiffChangesetResponse } from "../../api/types";
import { useApi } from "../../api/useApi";
import { AppAuthContext } from "../../auth/AppAuthProvider";
import { cn } from "../../lib/cn";
import { getErrorMessage } from "../../lib/errors";
import { normalizeRepositoryPath } from "../../lib/repoPaths";
import { resolveSymbolQuery } from "../../queries/codeintel";
import { ChangedFilesTree } from "./ChangedFilesTree";

const LazySymbolPopover = lazy(() =>
  import("../source/SymbolPopover").then((mod) => ({ default: mod.SymbolPopover }))
);
import {
  type DiffCodeIntelConfig,
  type DiffSymbolSelection
} from "./DiffCodeLine";
import { DiffErrorBox, DiffFilePanel, DiffSkeleton } from "./DiffFilePanel";
import { type DiffReviewProps } from "./InlineReviewWidgets";
import { type ViewMode } from "./diffViewShared";
import { FilePickerSheet, MobileFileSwitcher } from "./FileSwitcher";
import {
  diffFileId,
  parseDiff,
  type DiffFile,
  type FileChangeKind
} from "./parseDiff";
import { isGeneratedFile } from "./reviewState";
import { useDiffViewportController } from "./useDiffViewportController";

export type { DiffCodeIntelConfig };

interface DiffViewerProps {
  codeIntel?: DiffCodeIntelConfig;
  diffResponse?: DiffChangesetResponse;
  error: unknown;
  isError: boolean;
  isLoading: boolean;
  isRefreshing?: boolean;
  focusComment?: boolean;
  focusFilePath?: string;
  focusThreadId?: string;
  fileStates?: DiffViewerFileState[];
  onFileNeeded?(path: string): void;
  onFileRetry?(path: string): void;
  onViewFile?(file: DiffFile): void;
  pathPrefix?: string;
  review?: DiffReviewProps;
  viewedScope?: string;
  viewMode?: ViewMode;
  onViewModeChange?(mode: ViewMode): void;
}

export type DiffFileLoadStatus =
  | "loaded"
  | "loading"
  | "error"
  | "pending";

export interface DiffFileStats {
  additions: number;
  binary?: boolean;
  deletions: number;
}

export interface DiffViewerFileState {
  changeKind?: FileChangeKind;
  error?: unknown;
  file?: DiffFile;
  oldPath?: string;
  path: string;
  stats?: DiffFileStats;
  status: DiffFileLoadStatus;
}

export function DiffViewer({
  codeIntel,
  diffResponse,
  error,
  isError,
  isLoading,
  isRefreshing = false,
  focusComment = false,
  focusFilePath,
  focusThreadId,
  fileStates,
  onFileNeeded,
  onFileRetry,
  onViewFile,
  pathPrefix,
  review,
  viewedScope,
  viewMode: viewModeProp,
  onViewModeChange
}: DiffViewerProps) {
  const queryClient = useContext(QueryClientContext);
  const auth = useContext(AppAuthContext);
  const canUseCodeIntel = Boolean(
    queryClient &&
      auth &&
      codeIntel?.slice?.account &&
      codeIntel?.slice?.slice
  );
  const [activeSymbol, setActiveSymbol] = useState<DiffSymbolSelection | null>(null);
  const directJumpRef = useRef<((selection: DiffSymbolSelection) => void) | null>(null);

  useEffect(() => {
    setActiveSymbol(null);
  }, [
    codeIntel?.changesetId,
    codeIntel?.patchsetId,
    codeIntel?.commitId,
    codeIntel?.changedTreeId,
    codeIntel?.originalTreeId
  ]);

  const handleSymbolClick = useCallback(
    (selection: DiffSymbolSelection) => {
      if (!canUseCodeIntel) {
        return;
      }
      if (selection.metaKey && directJumpRef.current) {
        directJumpRef.current(selection);
        return;
      }
      setActiveSymbol(selection);
    },
    [canUseCodeIntel]
  );

  const parsedFiles = useMemo(
    () =>
      parseDiff(diffResponse?.diff ?? "", diffResponse?.changedPaths ?? []),
    [diffResponse?.changedPaths, diffResponse?.diff]
  );
  const files = useMemo(
    () =>
      fileStates === undefined
        ? parsedFiles
        : fileStates.map(navigationFileForState),
    [fileStates, parsedFiles]
  );
  const fileStatesById = useMemo(
    () =>
      new Map(
        (fileStates ?? []).map((state) => [diffFileId(state.path), state])
      ),
    [fileStates]
  );

  const [ownViewMode, setOwnViewMode] = useState<ViewMode>("unified");
  const viewMode = viewModeProp ?? ownViewMode;
  const changeViewMode = onViewModeChange ?? setOwnViewMode;
  const [filePickerOpen, setFilePickerOpen] = useState(false);

  const {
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
  } = useDiffViewportController({
    files,
    diffText: diffResponse?.diff,
    focusComment,
    focusFilePath,
    focusThreadId,
    threadsByPath: review?.threadsByPath,
    viewedScope,
    onFileNeeded
  });

  const effectiveReview = useMemo<DiffReviewProps | undefined>(() => {
    if (!review) {
      return undefined;
    }
    const targetHighlight = review.highlightedThreadId ?? highlightedThreadId;
    if (!targetHighlight) {
      return review;
    }
    return {
      ...review,
      highlightedThreadId: targetHighlight
    };
  }, [highlightedThreadId, review]);

  const changedPathCount =
    fileStates?.length ?? diffResponse?.changedPaths?.length ?? 0;
  const changedCount = changedPathCount > 0 ? changedPathCount : files.length;
  const unknownStatIds = useMemo(() => {
    const ids = new Set<string>();
    for (const state of fileStates ?? []) {
      if (state.status !== "loaded" && state.stats === undefined) {
        ids.add(diffFileId(state.path));
      }
    }
    return ids;
  }, [fileStates]);
  const statsKnownCount = files.length - unknownStatIds.size;
  const totalAdditions = files.reduce((total, file) => total + file.additions, 0);
  const totalDeletions = files.reduce((total, file) => total + file.deletions, 0);
  const hasTextualDiff =
    fileStates !== undefined
      ? files.length > 0
      : (diffResponse?.diff ?? "").trim().length > 0 && files.length > 0;
  const canUseMobileFileSwitcher =
    !isLoading && hasTextualDiff && files.length > 0;

  const openFilePicker = useCallback(() => setFilePickerOpen(true), []);
  const closeFilePicker = useCallback(() => setFilePickerOpen(false), []);

  useEffect(() => {
    if (!canUseMobileFileSwitcher) {
      setFilePickerOpen(false);
    }
  }, [canUseMobileFileSwitcher]);

  return (
    <>
      <section className="mt-2.5 min-w-0 md:mt-3">
        <div className="sticky top-[var(--page-header-height,3rem)] z-20 mb-2.5 border-b border-slate-200/80 dark:border-zinc-800/80 bg-slate-50/95 dark:bg-zinc-950/95 py-1.5 backdrop-blur lg:static lg:z-auto lg:mb-3 lg:border-b-0 lg:bg-transparent dark:lg:bg-transparent lg:py-0 lg:backdrop-blur-none">
          <div className="flex items-center justify-between gap-2 md:gap-3">
            <div className="min-w-0 flex-1 lg:flex-none">
              <div className="hidden flex-wrap items-baseline gap-x-2.5 gap-y-0.5 lg:flex">
                <h2 className="truncate text-sm font-semibold tracking-normal text-zinc-950 dark:text-zinc-50">
                  Files
                </h2>
                <span className="text-xs text-slate-500 dark:text-zinc-400">
                  {isLoading ? "Loading…" : `${changedCount} changed`}
                </span>
                {isRefreshing ? (
                  <span
                    aria-live="polite"
                    className="inline-flex items-center gap-1 text-xs text-sky-700 dark:text-sky-300"
                  >
                    <span
                      aria-hidden="true"
                      className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-sky-500"
                    />
                    Updating…
                  </span>
                ) : null}
                {!isLoading && statsKnownCount > 0 ? (
                  <span
                    className="flex items-baseline gap-1.5 font-mono text-xs tabular-nums"
                    title={
                      unknownStatIds.size > 0
                        ? `Line totals reflect ${statsKnownCount} of ${files.length} files; remaining stats are loading.`
                        : undefined
                    }
                  >
                    <span className="text-emerald-700 dark:text-emerald-300">+{totalAdditions}</span>
                    <span className="text-rose-700 dark:text-rose-300">-{totalDeletions}</span>
                    {unknownStatIds.size > 0 ? (
                      <span className="font-sans text-[11px] text-slate-400 dark:text-zinc-500">
                        ({statsKnownCount}/{files.length} loaded)
                      </span>
                    ) : null}
                  </span>
                ) : null}
                {!isLoading && files.length > 1 ? (
                  <span
                    className="text-xs text-slate-500 dark:text-zinc-400"
                    title="j and k: next and previous file. v: mark the file viewed."
                  >
                    {viewedIds.size} of {files.length} viewed
                  </span>
                ) : null}
              </div>
              {canUseMobileFileSwitcher ? (
                <MobileFileSwitcher
                  activeId={currentActiveId}
                  files={files}
                  onOpenPicker={openFilePicker}
                  onSelectFile={selectFile}
                />
              ) : (
                <div className="flex min-h-8 flex-wrap items-center gap-x-2 gap-y-0.5 lg:hidden">
                  <h2 className="truncate text-sm font-semibold tracking-normal text-zinc-950 dark:text-zinc-50">
                    Files
                  </h2>
                  <span className="text-xs text-slate-500 dark:text-zinc-400">
                    {isLoading ? "Loading…" : `${changedCount} changed`}
                  </span>
                </div>
              )}
            </div>
            <div className="hidden shrink-0 items-center justify-end gap-1.5 md:flex md:gap-2">
              {!isLoading && hasTextualDiff ? (
                <ViewModeToggle value={viewMode} onChange={changeViewMode} />
              ) : null}
            </div>
          </div>
        </div>

        {isLoading ? (
          <DiffSkeleton />
        ) : isError ? (
          <DiffErrorBox message={getErrorMessage(error, "Request failed.")} />
        ) : hasTextualDiff ? (
          <div
            aria-busy={isRefreshing || undefined}
            className={cn(
              "grid grid-cols-1 gap-3 transition-opacity duration-150 lg:grid-cols-[19rem_minmax(0,1fr)] lg:gap-4",
              isRefreshing && "opacity-65"
            )}
          >
            <aside className="hidden lg:sticky lg:top-[calc(var(--page-header-height,3.25rem)+0.75rem)] lg:block lg:self-start">
              <ChangedFilesTree
                activeId={activeId}
                files={files}
                onSelect={selectFile}
                unloadedIds={unknownStatIds}
                viewedIds={viewedIds}
              />
            </aside>
            <div className="grid min-w-0 grid-cols-1 gap-2.5 md:gap-3" ref={setListRef}>
              {files.map((file) => (
                <DiffFilePanel
                  collapsed={isCollapsed(file)}
                  file={file}
                  fileState={fileStatesById.get(file.id)}
                  generated={isGeneratedFile(file)}
                  isBodyMounted={mountedDiffBodies.has(file.id)}
                  key={file.id}
                  onExpand={expandGap}
                  onRetry={onFileRetry}
                  onSymbolClick={canUseCodeIntel ? handleSymbolClick : undefined}
                  onToggleCollapsed={() => toggleCollapsed(file)}
                  onToggleViewed={() => toggleViewed(file)}
                  onViewFile={onViewFile}
                  pathPrefix={pathPrefix}
                  refCallback={(node) => {
                    setPanelRef(file.id, node);
                  }}
                  revealed={revealed}
                  review={effectiveReview}
                  viewed={viewedIds.has(file.id)}
                  viewMode={viewMode}
                />
              ))}
            </div>
          </div>
        ) : (
          <div className="rounded-lg border border-dashed border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-4 py-6 text-sm text-slate-600 dark:text-zinc-400">
            No textual changes to display.
          </div>
        )}
      </section>

      {filePickerOpen && canUseMobileFileSwitcher ? (
        <FilePickerSheet
          activeId={currentActiveId}
          files={files}
          onClose={closeFilePicker}
          onSelectFile={selectFile}
          statsKnownCount={statsKnownCount}
          totalAdditions={totalAdditions}
          totalDeletions={totalDeletions}
          unloadedIds={unknownStatIds}
          viewedIds={viewedIds}
        />
      ) : null}

      {canUseCodeIntel && codeIntel ? (
        <DiffCodeIntelController
          activeSymbol={activeSymbol}
          codeIntel={codeIntel}
          directJumpRef={directJumpRef}
          onClose={() => setActiveSymbol(null)}
          onOpenPopover={setActiveSymbol}
          pathPrefix={pathPrefix}
        />
      ) : null}
    </>
  );
}

function DiffCodeIntelController({
  activeSymbol,
  codeIntel,
  directJumpRef,
  onClose,
  onOpenPopover,
  pathPrefix
}: {
  activeSymbol: DiffSymbolSelection | null;
  codeIntel: DiffCodeIntelConfig;
  directJumpRef: React.MutableRefObject<((selection: DiffSymbolSelection) => void) | null>;
  onClose(): void;
  onOpenPopover(selection: DiffSymbolSelection): void;
  pathPrefix?: string;
}) {
  const api = useApi();
  const auth = useContext(AppAuthContext);
  const queryClient = useContext(QueryClientContext);
  const isLoaded = Boolean(auth?.isLoaded);

  const buildRequest = useCallback(
    (selection: DiffSymbolSelection) => ({
      changesetId: selection.side === "new" ? codeIntel.changesetId : undefined,
      col: selection.col,
      commitId: codeIntel.commitId,
      line: selection.line,
      patchsetId: selection.side === "new" ? codeIntel.patchsetId : undefined,
      path: normalizeRepositoryPath(selection.path),
      rootTreeId:
        selection.side === "new" ? codeIntel.changedTreeId : codeIntel.originalTreeId,
      slice: codeIntel.slice,
      symbolHint: selection.symbolHint
    }),
    [codeIntel]
  );

  const symbolQuery = useQuery({
    ...resolveSymbolQuery(
      api,
      activeSymbol
        ? buildRequest(activeSymbol)
        : { col: 1, line: 1, path: "", slice: codeIntel.slice }
    ),
    enabled: Boolean(activeSymbol && typeof window !== "undefined" && isLoaded)
  });

  const handleJump = useCallback(
    (location: CodeIntelLocation) => {
      codeIntel.onOpenLocation?.(location);
    },
    [codeIntel]
  );

  useEffect(() => {
    let active = true;
    let jumpSeq = 0;
    directJumpRef.current = (selection: DiffSymbolSelection) => {
      if (!queryClient || !isLoaded || !codeIntel.onOpenLocation) {
        onOpenPopover(selection);
        return;
      }
      const seq = ++jumpSeq;
      void queryClient
        .fetchQuery(resolveSymbolQuery(api, buildRequest(selection)))
        .then((result) => {
          if (!active || seq !== jumpSeq) {
            return;
          }
          const primary = result?.definitions?.[0];
          if (primary?.path) {
            handleJump(primary);
            return;
          }
          onOpenPopover(selection);
        })
        .catch(() => {
          if (!active || seq !== jumpSeq) {
            return;
          }
          onOpenPopover(selection);
        });
    };
    return () => {
      active = false;
      directJumpRef.current = null;
    };
  }, [api, buildRequest, codeIntel.onOpenLocation, directJumpRef, handleJump, isLoaded, onOpenPopover, queryClient]);

  if (!activeSymbol) {
    return null;
  }

  return (
    <Suspense fallback={null}>
      <LazySymbolPopover
        anchor={{
          col: activeSymbol.col,
          line: activeSymbol.line,
          rect: activeSymbol.rect,
          symbolHint: activeSymbol.symbolHint
        }}
        data={symbolQuery.data}
        error={symbolQuery.error}
        isLoading={symbolQuery.isPending}
        onClose={onClose}
        onJumpToLocation={handleJump}
        pathPrefix={pathPrefix}
      />
    </Suspense>
  );
}

function ViewModeToggle({
  onChange,
  value
}: {
  onChange(value: ViewMode): void;
  value: ViewMode;
}) {
  return (
    <div className="inline-flex h-8 w-fit overflow-hidden rounded-md border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 p-0.5 md:h-9">
      {(["unified", "split"] as const).map((mode) => (
        <button
          aria-pressed={value === mode}
          className={cn(
            "rounded px-2.5 text-xs font-medium capitalize transition md:px-3 md:text-sm",
            value === mode
              ? "bg-white dark:bg-zinc-900 text-zinc-950 dark:text-zinc-50 shadow-sm"
              : "text-slate-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-50"
          )}
          key={mode}
          onClick={() => onChange(mode)}
          type="button"
        >
          {mode}
        </button>
      ))}
    </div>
  );
}

function navigationFileForState(state: DiffViewerFileState): DiffFile {
  return {
    additions: state.file?.additions ?? state.stats?.additions ?? 0,
    changeKind: state.file?.changeKind ?? state.changeKind ?? "pending",
    deletions: state.file?.deletions ?? state.stats?.deletions ?? 0,
    id: diffFileId(state.path),
    lines: state.file?.lines ?? [],
    oldPath: state.file?.oldPath ?? state.oldPath,
    path: state.path,
    rows: state.file?.rows ?? []
  };
}
