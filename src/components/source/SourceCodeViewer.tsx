import { QueryClientContext } from "@tanstack/react-query";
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

import type { CodeIntelLocation, GetFileCodeIntelResponse } from "../../api/types";
import { AppAuthContext } from "../../auth/AppAuthProvider";
import { cn } from "../../lib/cn";
import { normalizeRepositoryPath } from "../../lib/repoPaths";
import { useMobileDetailsClass } from "../MobileDetails";
import { codeLineCount } from "./blame";
import { BlameView } from "./BlameView";
import {
  annotateHighlightedHtmlWithOccurrences,
  detectClickedSymbolInCode,
  indexOccurrencesByLine,
  type ClickedCodeSymbol
} from "./codeIntelTokens";
import { NumberedCodeView } from "./NumberedCodeView";
import { SourceCodeIntelController } from "./SourceCodeIntelController";
import {
  SourcePreview,
  type SourceCodeLocationTarget,
  type SourceCodeRepoContext
} from "./SourcePreview";
import { languageFromPath, previewKindFromPath } from "./sourceUtils";
import { SourceViewerToolbar, type SourceViewMode } from "./SourceViewerToolbar";
import { precisionBadgeMeta, type SymbolPopoverAnchor } from "./SymbolPopover";
import { useLineHashSelection, useSyntaxHighlight } from "./useSourceCodeState";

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

export type { SourceCodeLocationTarget };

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
  className?: string;
  repo?: SourceCodeRepoContext;
}

export function SourceCodeViewer({
  blame: blameControl,
  className,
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
  const [viewMode, setViewMode] = useState<SourceViewMode>("preview");
  // Blame shows each line with who last changed it. It reads the file through
  // a slice, so only a file viewed in one has it; viewing it needs the raw
  // lines, not a preview.
  const [localBlame, setLocalBlame] = useState(false);
  const showBlame = blameControl ? blameControl.on : localBlame;
  const canBlame = Boolean(repo?.slice?.account && repo?.slice?.slice);
  const blaming = showBlame && canBlame;
  const shouldRenderRaw = !previewKind || viewMode === "raw" || blaming;
  // On a phone with the page's details folded, only the Preview/Raw switch
  // stays; with nothing to switch, the bar goes too.
  const foldedOnPhone = useMobileDetailsClass();

  useEffect(() => {
    setLocalBlame(false);
    const hasLineHash =
      typeof window !== "undefined" && /^#L\d+$/.test(window.location.hash);
    if (!hasLineHash) {
      setViewMode("preview");
    }
  }, [path]);

  const { jumpToLine, selectLine, selectedLine } = useLineHashSelection({
    numberedLineCount,
    path,
    previewKind,
    setViewMode,
    shouldRenderRaw
  });

  const highlight = useSyntaxHighlight({
    code,
    language,
    shouldRenderRaw
  });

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
      if (
        !canUseCodeIntel ||
        event.defaultPrevented ||
        event.button !== 0 ||
        event.altKey ||
        event.shiftKey
      ) {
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

  const codeBody: ReactNode = displayHtml ? (
    <div
      className="[&_code]:block [&_code]:min-w-max [&_code]:px-2.5 [&_code]:py-4 sm:[&_code]:px-4 [&_pre]:m-0 [&_pre]:overflow-visible [&_pre]:!bg-white dark:bg-zinc-900 [&_pre]:text-sm [&_pre]:leading-6"
      dangerouslySetInnerHTML={{ __html: displayHtml }}
      onClick={canUseCodeIntel ? handleCodeClick : undefined}
    />
  ) : (
    // Show the raw text immediately so file content never waits on the
    // Shiki core load or a (potentially large) grammar-chunk download.
    // Highlighting is layered in by swapping to the rendered HTML once it
    // resolves; the plain <pre> matches its sizing to avoid layout shift.
    <pre className="min-w-max overflow-visible bg-white dark:bg-zinc-900 px-2.5 py-4 sm:px-4 text-sm leading-6 text-zinc-900 dark:text-zinc-100">
      <code>{code}</code>
    </pre>
  );

  const filePrecisionBadge =
    fileCodeIntel?.precision === "precise" || fileCodeIntel?.precision === "precise_mapped"
      ? precisionBadgeMeta(fileCodeIntel.precision)
      : null;

  return (
    <div
      className={cn(
        "overflow-hidden rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900",
        className
      )}
    >
      <SourceViewerToolbar
        blameControlled={Boolean(blameControl)}
        blaming={blaming}
        canBlame={canBlame}
        commitId={repo?.commitId}
        filePrecisionBadge={filePrecisionBadge}
        foldedOnPhone={foldedOnPhone}
        hasCode={Boolean(code)}
        hidePath={hidePath}
        isHighlighting={highlight.isLoading}
        language={language}
        lineCount={lineCount}
        onLocalBlameChange={setLocalBlame}
        onViewModeChange={setViewMode}
        path={path}
        previewKind={previewKind}
        shouldRenderRaw={shouldRenderRaw}
        slice={repo?.slice}
        viewMode={viewMode}
      />
      {blaming && repo?.slice ? (
        <BlameView
          code={code}
          fill={fill}
          path={path}
          repo={{ commitId: repo.commitId, slice: repo.slice }}
          selection={
            blameControl
              ? { at: blameControl.at, onChange: (at) => blameControl.onChange(true, at) }
              : undefined
          }
        >
          {codeBody}
        </BlameView>
      ) : (
        <div className={fill ? "overflow-x-auto" : "max-h-[82dvh] overflow-auto"}>
          {previewKind && viewMode === "preview" ? (
            <SourcePreview code={code} kind={previewKind} path={path} repo={repo} />
          ) : (
            <NumberedCodeView
              codeBody={codeBody}
              numberedLineCount={numberedLineCount}
              onSelectLine={selectLine}
              selectedLine={selectedLine}
            />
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
