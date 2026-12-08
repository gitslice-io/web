import { QueryClientContext, useQuery } from "@tanstack/react-query";
import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode
} from "react";

import type {
  CodeIntelLocation,
  GetFileCodeIntelResponse,
  SliceRef
} from "../../api/types";
import { useApi } from "../../api/useApi";
import { AppAuthContext } from "../../auth/AppAuthProvider";
import { cn } from "../../lib/cn";
import { projectRoot } from "../../lib/repoLinks";
import { normalizeRepositoryPath } from "../../lib/repoPaths";
import { fileCodeIntelQuery, resolveSymbolQuery } from "../../queries/codeintel";
import { sliceBlameQuery } from "../../queries/slices";
import { useMobileDetailsClass } from "../MobileDetails";
import { languageFromPath, previewKindFromPath, type PreviewKind } from "./sourceUtils";
import { highlightToHtml } from "./highlight";
import { BlameView } from "./BlameView";
import { codeLineCount } from "./blame";
import {
  annotateHighlightedHtmlWithOccurrences,
  detectClickedSymbolInCode,
  indexOccurrencesByLine,
  type ClickedCodeSymbol
} from "./codeIntelTokens";
import { DiagramViewer } from "./DiagramViewer";
import { JsonLinesViewer } from "./JsonLinesViewer";
import { JsonViewer } from "./JsonViewer";
import { LogViewer } from "./LogViewer";
import { MarkdownViewer } from "./MarkdownViewer";
import { NotebookViewer } from "./NotebookViewer";
import { StructuredViewer } from "./StructuredViewer";
import { precisionBadgeMeta, SymbolPopover, type SymbolPopoverAnchor } from "./SymbolPopover";
import { TableViewer } from "./TableViewer";
import { useRepoImageLoader } from "./useRepoImageLoader";

// BlameControl lets the page own the blame state, so it can live in the URL: a
// reload, or the back button after opening a commit from the blame, comes back
// to the same view. Without it the viewer keeps the state itself and shows its
// own Blame button.
export interface BlameControl {
  on: boolean;
  // The selected change, as the short id the URL carries; empty for none.
  at: string;
  onChange(on: boolean, at: string): void;
}

export interface SourceCodeLocationTarget {
  commitId?: string;
  line: number;
  path: string;
}

interface SourceCodeViewerProps {
  blame?: BlameControl;
  code: string;
  fill?: boolean;
  // Omit the path string in the viewer bar when an outer header already shows it.
  hidePath?: boolean;
  path: string;
  // Where the file is in the repository, so a markdown file's relative links
  // open inside the app, its relative images load from the repository, and
  // semantic symbol navigation resolves against the right slice & commit.
  repo?: {
    changesetId?: string;
    commitId: string;
    includedPaths?: string[];
    patchsetId?: string;
    rootTreeId?: string;
    slice?: SliceRef;
    onOpenLocation?(target: SourceCodeLocationTarget): void;
    onOpenPath(path: string): void;
  };
}

interface HighlightState {
  html: string;
  isLoading: boolean;
  error: string;
}

type ViewMode = "preview" | "raw";

function readSelectedLineFromHash(maxLines: number): number | null {
  if (typeof window === "undefined") {
    return null;
  }
  const match = /^#L(\d+)$/.exec(window.location.hash);
  if (!match) {
    return null;
  }
  const parsed = Number(match[1]);
  return parsed >= 1 && parsed <= maxLines ? parsed : null;
}

// Update the address bar hash while preserving TanStack Router's history state
// (__TSR_index / __TSR_key) and bypassing its monkey-patched
// window.history.replaceState, which would otherwise trigger a full router.load()
// document-shell re-render and scroll restoration jump.
function replaceHashSilently(nextUrl: string) {
  if (typeof window === "undefined") {
    return;
  }
  const nativeReplaceState =
    typeof History !== "undefined" ? History.prototype.replaceState : undefined;
  if (typeof nativeReplaceState === "function") {
    nativeReplaceState.call(window.history, window.history.state, "", nextUrl);
    return;
  }
  window.history.replaceState(window.history.state, "", nextUrl);
}

export function SourceCodeViewer({
  blame: blameControl,
  code,
  fill = false,
  hidePath = false,
  path,
  repo
}: SourceCodeViewerProps) {
  const queryClient = useContext(QueryClientContext);
  const auth = useContext(AppAuthContext);
  const language = useMemo(() => languageFromPath(path), [path]);
  const previewKind = useMemo(() => previewKindFromPath(path), [path]);
  const lineCount = useMemo(() => (code ? code.split(/\r\n|\r|\n/).length : 0), [code]);
  const numberedLineCount = useMemo(() => codeLineCount(code), [code]);
  const [viewMode, setViewMode] = useState<ViewMode>("preview");
  const [selectedLine, setSelectedLine] = useState<number | null>(null);
  const shouldScrollToSelectedRef = useRef(false);
  // Blame shows each line with who last changed it. It reads the file through
  // a slice, so only a file viewed in one has it; viewing it needs the raw
  // lines, not a preview.
  const [localBlame, setLocalBlame] = useState(false);
  const showBlame = blameControl ? blameControl.on : localBlame;
  const canBlame = Boolean(repo?.slice?.account && repo?.slice?.slice);
  const blaming = showBlame && canBlame;
  const [highlight, setHighlight] = useState<HighlightState>({
    html: "",
    isLoading: true,
    error: ""
  });
  const shouldRenderRaw = !previewKind || viewMode === "raw" || blaming;
  // On a phone with the page's details folded, only the Preview/Raw switch
  // stays; with nothing to switch, the bar goes too.
  const foldedOnPhone = useMobileDetailsClass();

  const canUseCodeIntel = Boolean(
    queryClient &&
      auth &&
      shouldRenderRaw &&
      !blaming &&
      path &&
      code.length <= 512_000 &&
      repo?.slice?.account &&
      repo?.slice?.slice &&
      (repo.commitId || repo.rootTreeId || repo.changesetId)
  );
  const [fileCodeIntel, setFileCodeIntel] = useState<GetFileCodeIntelResponse | null>(null);
  const [popoverAnchor, setPopoverAnchor] = useState<SymbolPopoverAnchor | null>(null);
  const directJumpRequestRef = useRef<((clicked: ClickedCodeSymbol) => void) | null>(null);

  useEffect(() => {
    setPopoverAnchor(null);
    setFileCodeIntel(null);
  }, [path, repo?.commitId, repo?.changesetId, repo?.patchsetId, repo?.rootTreeId]);

  const occurrencesByLine = useMemo(
    () => indexOccurrencesByLine(fileCodeIntel?.occurrences),
    [fileCodeIntel?.occurrences]
  );

  const displayHtml = useMemo(
    () =>
      highlight.html && fileCodeIntel?.occurrences?.length
        ? annotateHighlightedHtmlWithOccurrences(highlight.html, fileCodeIntel.occurrences)
        : highlight.html,
    [highlight.html, fileCodeIntel?.occurrences]
  );

  useEffect(() => {
    const hashLine = readSelectedLineFromHash(numberedLineCount);
    shouldScrollToSelectedRef.current = hashLine !== null;
    setSelectedLine(hashLine);
    if (hashLine !== null && previewKind) {
      setViewMode("raw");
    }
  }, [path, numberedLineCount, previewKind]);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    const onHashChange = () => {
      const hashLine = readSelectedLineFromHash(numberedLineCount);
      if (hashLine !== null) {
        shouldScrollToSelectedRef.current = true;
        setSelectedLine(hashLine);
        if (previewKind) {
          setViewMode("raw");
        }
      }
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, [numberedLineCount, previewKind]);

  useEffect(() => {
    if (
      !shouldScrollToSelectedRef.current ||
      selectedLine === null ||
      !shouldRenderRaw ||
      typeof document === "undefined"
    ) {
      return;
    }
    shouldScrollToSelectedRef.current = false;
    const el = document.getElementById(`L${selectedLine}`);
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ block: "center" });
    }
  }, [selectedLine, shouldRenderRaw, path]);

  function selectLine(lineNumber: number) {
    const next = selectedLine === lineNumber ? null : lineNumber;
    shouldScrollToSelectedRef.current = false;
    setSelectedLine(next);
    if (typeof window !== "undefined") {
      const nextUrl = next
        ? `${window.location.pathname}${window.location.search}#L${next}`
        : `${window.location.pathname}${window.location.search}`;
      replaceHashSilently(nextUrl);
    }
  }

  const jumpToLine = useCallback((lineNumber: number) => {
    const clamped = Math.max(1, Math.min(numberedLineCount || lineNumber, lineNumber));
    shouldScrollToSelectedRef.current = true;
    setSelectedLine(clamped);
    if (typeof window !== "undefined") {
      const nextUrl = `${window.location.pathname}${window.location.search}#L${clamped}`;
      replaceHashSilently(nextUrl);
    }
    if (typeof document !== "undefined") {
      const el = document.getElementById(`L${clamped}`);
      if (el && typeof el.scrollIntoView === "function") {
        el.scrollIntoView({ block: "center" });
      }
    }
  }, [numberedLineCount]);

  const handleJumpToLocation = useCallback(
    (location: CodeIntelLocation) => {
      const targetLine = location.startLine ?? 1;
      const targetPath = location.path ?? "";
      if (!targetPath) {
        return;
      }
      if (normalizeRepositoryPath(targetPath) === normalizeRepositoryPath(path)) {
        jumpToLine(targetLine);
        return;
      }
      if (repo?.onOpenLocation) {
        repo.onOpenLocation({
          commitId: location.commitId || repo.commitId,
          line: targetLine,
          path: targetPath
        });
        return;
      }
      repo?.onOpenPath(targetPath);
    },
    [jumpToLine, path, repo]
  );

  const handleCodeClick = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>) => {
      if (!canUseCodeIntel || event.defaultPrevented || event.button !== 0 || event.altKey || event.shiftKey) {
        return;
      }
      const clicked = detectClickedSymbolInCode(
        {
          clientX: event.clientX,
          clientY: event.clientY,
          target: event.target
        },
        code,
        occurrencesByLine
      );
      if (!clicked) {
        return;
      }
      if (event.metaKey || event.ctrlKey) {
        event.preventDefault();
        if (directJumpRequestRef.current) {
          directJumpRequestRef.current(clicked);
          return;
        }
      }
      setPopoverAnchor(clicked);
    },
    [canUseCodeIntel, code, occurrencesByLine]
  );

  useEffect(() => {
    let active = true;

    async function highlightCode() {
      if (!shouldRenderRaw) {
        setHighlight({ html: "", isLoading: false, error: "" });
        return;
      }

      setHighlight({ html: "", isLoading: true, error: "" });
      try {
        const html = await highlightToHtml(code, language);
        if (active) {
          setHighlight({ html, isLoading: false, error: "" });
        }
      } catch (error) {
        if (active) {
          setHighlight({
            html: "",
            isLoading: false,
            error: error instanceof Error ? error.message : "Unable to load syntax highlighting"
          });
        }
      }
    }

    highlightCode();

    return () => {
      active = false;
    };
  }, [code, language, shouldRenderRaw]);

  const codeBody: ReactNode = displayHtml ? (
    <div
      className="[&_code]:block [&_code]:min-w-max [&_code]:px-4 [&_code]:py-4 [&_pre]:m-0 [&_pre]:overflow-visible [&_pre]:!bg-white dark:bg-zinc-900 [&_pre]:text-sm [&_pre]:leading-6"
      dangerouslySetInnerHTML={{ __html: displayHtml }}
      onClick={canUseCodeIntel ? handleCodeClick : undefined}
    />
  ) : (
    // Show the raw text immediately so file content never waits on the
    // Shiki core load or a (potentially large) grammar-chunk download.
    // Highlighting is layered in by swapping to the rendered HTML once it
    // resolves; the plain <pre> matches its sizing to avoid layout shift.
    <pre className="min-w-max overflow-visible bg-white dark:bg-zinc-900 p-4 text-sm leading-6 text-zinc-900 dark:text-zinc-100">
      <code>{code}</code>
    </pre>
  );

  const numberedCodeBody: ReactNode =
    numberedLineCount > 0 ? (
      <div className="flex min-w-max">
        <div
          aria-label="Line numbers"
          className="sticky left-0 z-10 shrink-0 select-none border-r border-slate-200 bg-slate-50/95 py-4 text-right font-mono text-xs leading-6 text-slate-400 dark:border-zinc-800 dark:bg-zinc-950/95 dark:text-zinc-500"
        >
          {Array.from({ length: numberedLineCount }, (_, index) => {
            const lineNumber = index + 1;
            const active = selectedLine === lineNumber;
            return (
              <button
                aria-current={active ? "location" : undefined}
                className={cn(
                  "block h-6 w-full min-w-[3rem] px-3 text-right tabular-nums transition hover:text-zinc-950 dark:hover:text-zinc-100",
                  active && "bg-amber-100/80 font-semibold text-amber-900 dark:bg-amber-900/35 dark:text-amber-200"
                )}
                id={`L${lineNumber}`}
                key={lineNumber}
                onClick={() => selectLine(lineNumber)}
                type="button"
              >
                {lineNumber}
              </button>
            );
          })}
        </div>
        <div className="relative min-w-0 flex-1">
          {codeBody}
          {selectedLine !== null ? (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 border-l-2 border-amber-500 bg-amber-300/20 dark:border-amber-400 dark:bg-amber-400/15"
              style={{ height: 24, top: 16 + (selectedLine - 1) * 24 }}
            />
          ) : null}
        </div>
      </div>
    ) : (
      codeBody
    );

  const filePrecisionBadge =
    fileCodeIntel?.precision === "precise" || fileCodeIntel?.precision === "precise_mapped"
      ? precisionBadgeMeta(fileCodeIntel.precision)
      : null;

  return (
    <div className="overflow-hidden rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
      <div
        className={cn(
          "flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 px-4 py-3 text-xs text-slate-500 dark:text-zinc-400",
          hidePath && "justify-end py-2",
          foldedOnPhone && (previewKind ? "max-lg:justify-end max-lg:py-2" : foldedOnPhone)
        )}
      >
        {/* A page that owns the blame state shows the path above already. */}
        {!hidePath ? (
          <div className={cn("min-w-0 truncate font-mono text-slate-600 dark:text-zinc-400", foldedOnPhone, blameControl && "max-sm:hidden")}>{path}</div>
        ) : null}
        <div className="flex flex-wrap items-center justify-end gap-3">
          {previewKind && !blaming ? (
            <ViewModeToggle onChange={setViewMode} value={viewMode} />
          ) : null}
          {canBlame && !blameControl && repo?.slice ? (
            <BlameToggle commitId={repo.commitId} onChange={setLocalBlame} path={path} slice={repo.slice} value={blaming} />
          ) : null}
          <div className={cn("flex items-center gap-3", foldedOnPhone)}>
            {filePrecisionBadge ? (
              <span
                className={cn(
                  "inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold",
                  filePrecisionBadge.className
                )}
                title={`${filePrecisionBadge.title} — click any symbol for hover & references, or Cmd/Ctrl+Click to jump`}
              >
                {filePrecisionBadge.label}
              </span>
            ) : null}
            {shouldRenderRaw && highlight.isLoading && code ? (
              <span className="text-slate-400 dark:text-zinc-500">highlighting…</span>
            ) : null}
            <span>{language}</span>
            <span>{lineCount} lines</span>
          </div>
        </div>
      </div>
      {blaming && repo?.slice ? (
        <BlameView
          code={code}
          fill={fill}
          path={path}
          repo={{ commitId: repo.commitId, slice: repo.slice }}
          selection={blameControl ? { at: blameControl.at, onChange: (at) => blameControl.onChange(true, at) } : undefined}
        >
          {codeBody}
        </BlameView>
      ) : (
        <div className={fill ? "overflow-x-auto" : "max-h-[82dvh] overflow-auto"}>
          {previewKind && viewMode === "preview" ? (
            <Preview code={code} kind={previewKind} path={path} repo={repo} />
          ) : (
            numberedCodeBody
          )}
        </div>
      )}
      {highlight.error ? (
        <div className="border-t border-slate-200 dark:border-zinc-800 px-4 py-3 text-xs text-amber-700 dark:text-amber-300">
          Syntax highlighting unavailable: {highlight.error}
        </div>
      ) : null}
      {canUseCodeIntel && repo?.slice ? (
        <SourceCodeIntelController
          anchor={popoverAnchor}
          changesetId={repo.changesetId}
          commitId={repo.commitId}
          directJumpRef={directJumpRequestRef}
          onClosePopover={() => setPopoverAnchor(null)}
          onFileIntelChange={setFileCodeIntel}
          onJumpToLocation={handleJumpToLocation}
          onOpenPopover={setPopoverAnchor}
          patchsetId={repo.patchsetId}
          path={path}
          rootTreeId={repo.rootTreeId}
          slice={repo.slice}
        />
      ) : null}
    </div>
  );
}

function SourceCodeIntelController({
  anchor,
  changesetId,
  commitId,
  directJumpRef,
  onClosePopover,
  onFileIntelChange,
  onJumpToLocation,
  onOpenPopover,
  patchsetId,
  path,
  rootTreeId,
  slice
}: {
  anchor: SymbolPopoverAnchor | null;
  changesetId?: string;
  commitId: string;
  directJumpRef: React.MutableRefObject<((clicked: ClickedCodeSymbol) => void) | null>;
  onClosePopover(): void;
  onFileIntelChange(data: GetFileCodeIntelResponse | null): void;
  onJumpToLocation(location: CodeIntelLocation): void;
  onOpenPopover(anchor: SymbolPopoverAnchor): void;
  patchsetId?: string;
  path: string;
  rootTreeId?: string;
  slice: SliceRef;
}) {
  const api = useApi();
  const auth = useContext(AppAuthContext);
  const queryClient = useContext(QueryClientContext);
  const isLoaded = Boolean(auth?.isLoaded);

  const fileIntelQuery = useQuery({
    ...fileCodeIntelQuery(api, {
      changesetId,
      commitId,
      patchsetId,
      path,
      rootTreeId,
      slice
    }),
    enabled: Boolean(typeof window !== "undefined" && isLoaded && path && slice.account && slice.slice)
  });

  useEffect(() => {
    onFileIntelChange(fileIntelQuery.data ?? null);
  }, [fileIntelQuery.data, onFileIntelChange]);

  const symbolQuery = useQuery({
    ...resolveSymbolQuery(api, {
      changesetId,
      col: anchor?.col ?? 1,
      commitId,
      line: anchor?.line ?? 1,
      patchsetId,
      path,
      rootTreeId,
      slice,
      symbolHint: anchor?.symbolHint
    }),
    enabled: Boolean(anchor && typeof window !== "undefined" && isLoaded)
  });

  useEffect(() => {
    directJumpRef.current = (clicked: ClickedCodeSymbol) => {
      if (!queryClient || !isLoaded) {
        onOpenPopover(clicked);
        return;
      }
      void queryClient
        .fetchQuery(
          resolveSymbolQuery(api, {
            changesetId,
            col: clicked.col,
            commitId,
            line: clicked.line,
            patchsetId,
            path,
            rootTreeId,
            slice,
            symbolHint: clicked.symbolHint
          })
        )
        .then((result) => {
          const primary = result?.definitions?.[0];
          if (primary?.path) {
            onJumpToLocation(primary);
            return;
          }
          onOpenPopover(clicked);
        })
        .catch(() => {
          onOpenPopover(clicked);
        });
    };
    return () => {
      directJumpRef.current = null;
    };
  }, [
    api,
    changesetId,
    commitId,
    directJumpRef,
    isLoaded,
    onJumpToLocation,
    onOpenPopover,
    patchsetId,
    path,
    queryClient,
    rootTreeId,
    slice
  ]);

  const pathPrefix =
    slice.account && slice.slice ? `/${slice.account}/${slice.slice}/` : undefined;

  return (
    <SymbolPopover
      anchor={anchor}
      data={symbolQuery.data}
      error={symbolQuery.error}
      isLoading={symbolQuery.isPending}
      onClose={onClosePopover}
      onJumpToLocation={onJumpToLocation}
      pathPrefix={pathPrefix}
    />
  );
}

function Preview({ code, kind, path, repo }: { code: string; kind: PreviewKind; path: string; repo: SourceCodeViewerProps["repo"] }) {
  switch (kind) {
    case "markdown":
      return <RepoMarkdown code={code} path={path} repo={repo} />;
    case "table":
      return <TableViewer path={path} source={code} />;
    case "json":
      return <JsonViewer source={code} />;
    case "jsonl":
      return <JsonLinesViewer source={code} />;
    case "structured":
      return <StructuredViewer format={path.toLowerCase().endsWith(".toml") ? "toml" : "yaml"} source={code} />;
    case "notebook":
      return <NotebookViewer source={code} />;
    case "diagram":
      return <DiagramViewer path={path} source={code} />;
    case "log":
      return <LogViewer source={code} />;
  }
}

function ViewModeToggle({
  onChange,
  value
}: {
  onChange(value: ViewMode): void;
  value: ViewMode;
}) {
  return (
    <div className="inline-flex h-8 w-fit overflow-hidden rounded-md border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 p-0.5">
      {(["preview", "raw"] as const).map((mode) => (
        <button
          aria-pressed={value === mode}
          className={cn(
            "rounded px-2.5 text-xs font-medium capitalize transition",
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

// RepoMarkdown is a markdown file shown from the repository: its relative
// links open inside the app and its relative images load from the repository.
function RepoMarkdown({ code, path, repo }: { code: string; path: string; repo: SourceCodeViewerProps["repo"] }) {
  const loadImage = useRepoImageLoader(repo?.commitId ?? "", repo?.slice);
  if (!repo) {
    return <MarkdownViewer source={code} />;
  }
  const directory = path.slice(0, path.lastIndexOf("/"));
  return <MarkdownViewer links={{ directory, loadImage, onOpenPath: repo.onOpenPath, root: projectRoot(repo.includedPaths, path) }} source={code} />;
}

function BlameToggle({
  commitId,
  onChange,
  path,
  slice,
  value
}: {
  commitId: string;
  onChange(value: boolean): void;
  path: string;
  slice: SliceRef;
  value: boolean;
}) {
  const api = useApi();
  const queryClient = useContext(QueryClientContext);
  const prefetch =
    !value && queryClient && commitId
      ? () => {
          void queryClient.prefetchQuery(sliceBlameQuery(api, slice, commitId, path));
        }
      : undefined;

  return (
    <button
      aria-pressed={value}
      className={cn(
        "h-8 rounded-md border px-2.5 text-xs font-medium transition",
        value
          ? "border-slate-300 dark:border-zinc-600 bg-white dark:bg-zinc-900 text-zinc-950 dark:text-zinc-50 shadow-sm"
          : "border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 text-slate-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-50"
      )}
      onClick={() => onChange(!value)}
      onFocus={prefetch}
      onMouseEnter={prefetch}
      type="button"
    >
      Blame
    </button>
  );
}
