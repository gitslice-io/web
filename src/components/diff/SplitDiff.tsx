import { Fragment, useMemo, useState } from "react";

import type { CheckAnnotation, ReviewThread } from "../../api/types";
import { cn } from "../../lib/cn";
import { type RevealState } from "./collapse";
import {
  type ExpandFn,
  gapKey,
  rangeIndexes,
  splitSegments
} from "./diffViewShared";
import { ExpandSeparator } from "./ExpandSeparator";
import {
  InlineAnnotationBanner,
  InlineCommentComposer,
  InlineThreadCard,
  normalizeReviewPath,
  type DiffReviewProps
} from "./InlineReviewWidgets";
import {
  InteractiveDiffCodeLine,
  type DiffSymbolSelection
} from "./DiffCodeLine";
import { type DiffFile, type DiffLine, type DiffRow } from "./parseDiff";

function lineKey(side: "new" | "old", line: number) {
  return `${side}:${line}`;
}

export function SplitDiff({
  file,
  onExpand,
  onSymbolClick,
  revealed,
  review
}: {
  file: DiffFile;
  onExpand: ExpandFn;
  onSymbolClick?(selection: DiffSymbolSelection): void;
  revealed: Record<string, RevealState>;
  review?: DiffReviewProps;
}) {
  const rows = file.rows;
  const [composer, setComposer] = useState<{
    defaultCode: string;
    line: number;
    side: "new" | "old";
  } | null>(null);

  const canonicalPath = normalizeReviewPath(file.path);
  const fileThreads = review?.threadsByPath?.get(canonicalPath) ?? [];
  const fileAnnotations = review?.annotationsByPath?.get(canonicalPath) ?? [];

  const pinnedIndexes = useMemo(() => {
    if (fileThreads.length === 0 && fileAnnotations.length === 0 && !composer) {
      return undefined;
    }
    const threadKeys = new Set<string>();
    for (const th of fileThreads) {
      const side = th.side === "old" ? "old" : "new";
      const anchorLine = th.endLine || th.startLine || 0;
      if (anchorLine > 0) {
        threadKeys.add(lineKey(side, anchorLine));
      }
    }
    if (composer) {
      threadKeys.add(lineKey(composer.side, composer.line));
    }
    const annotationLines = new Set<number>();
    for (const ann of fileAnnotations) {
      const lineNum = ann.endLine || ann.startLine || 0;
      if (lineNum > 0) {
        annotationLines.add(lineNum);
      }
    }
    const pinned = new Set<number>();
    rows.forEach((row, index) => {
      if (
        (row.left?.oldNumber && threadKeys.has(lineKey("old", row.left.oldNumber))) ||
        (row.right?.newNumber &&
          (threadKeys.has(lineKey("new", row.right.newNumber)) ||
            annotationLines.has(row.right.newNumber)))
      ) {
        pinned.add(index);
      }
    });
    return pinned.size > 0 ? pinned : undefined;
  }, [composer, fileAnnotations, fileThreads, rows]);

  const segments = useMemo(
    () => splitSegments(file.id, rows, revealed, pinnedIndexes),
    [file.id, rows, revealed, pinnedIndexes]
  );

  const { annotationsByLine, orphanThreads, threadsByLine } = useMemo(() => {
    const tMap = new Map<string, ReviewThread[]>();
    const aMap = new Map<number, CheckAnnotation[]>();
    const visibleKeys = new Set<string>();
    for (const segment of segments) {
      if (segment.type !== "block") {
        continue;
      }
      for (let index = segment.start; index <= segment.end; index += 1) {
        const row = rows[index];
        if (row.left?.oldNumber) visibleKeys.add(lineKey("old", row.left.oldNumber));
        if (row.right?.newNumber) visibleKeys.add(lineKey("new", row.right.newNumber));
      }
    }
    const orphans: ReviewThread[] = [];
    for (const th of fileThreads) {
      const side = th.side === "old" ? "old" : "new";
      const anchorLine = th.endLine || th.startLine || 0;
      const key = lineKey(side, anchorLine);
      if (anchorLine > 0 && visibleKeys.has(key)) {
        const list = tMap.get(key) ?? [];
        list.push(th);
        tMap.set(key, list);
      } else {
        orphans.push(th);
      }
    }
    for (const ann of fileAnnotations) {
      const lineNum = ann.endLine || ann.startLine || 0;
      if (lineNum > 0) {
        const list = aMap.get(lineNum) ?? [];
        list.push(ann);
        aMap.set(lineNum, list);
      }
    }
    return { threadsByLine: tMap, annotationsByLine: aMap, orphanThreads: orphans };
  }, [fileAnnotations, fileThreads, rows, segments]);

  if (rows.length === 0) {
    return (
      <div className="bg-white dark:bg-zinc-900 px-4 py-5 text-sm text-slate-500 dark:text-zinc-400">
        No line changes in this file.
      </div>
    );
  }

  const canComment = Boolean(review?.canComment && review?.onCreateThread);

  return (
    <div className="bg-white dark:bg-zinc-900 text-xs leading-4 md:text-[13px]">
      {orphanThreads.length > 0 ? (
        <div className="border-b border-slate-100 py-1 dark:border-zinc-800">
          {orphanThreads.map((thread) => (
            <InlineThreadCard
              canComment={review?.canComment}
              highlighted={Boolean(review?.highlightedThreadId && thread.id === review.highlightedThreadId)}
              key={thread.id}
              onReply={review?.onReplyThread}
              onSetStatus={review?.onSetThreadStatus}
              thread={thread}
            />
          ))}
        </div>
      ) : null}
      <div className="grid grid-cols-[2.5rem_minmax(0,1fr)_2.5rem_minmax(0,1fr)] py-1.5 sm:grid-cols-[3.5rem_minmax(0,1fr)_3.5rem_minmax(0,1fr)]">
        {segments.map((segment) =>
          segment.type === "gap" ? (
            <ExpandSeparator
              className="col-span-full"
              gap={segment}
              key={`gap-${segment.index}`}
              keyFor={() => gapKey(file.id, "split", segment.index)}
              onExpand={onExpand}
            />
          ) : (
            <Fragment key={`block-${segment.start}`}>
              {rangeIndexes(segment.start, segment.end).map((index) => {
                const row = rows[index];
                const leftThreads = row.left?.oldNumber
                  ? (threadsByLine.get(lineKey("old", row.left.oldNumber)) ?? [])
                  : [];
                const rightThreads = row.right?.newNumber
                  ? (threadsByLine.get(lineKey("new", row.right.newNumber)) ?? [])
                  : [];
                const rowThreads = [...leftThreads, ...rightThreads];
                const rowAnnotations = row.right?.newNumber
                  ? (annotationsByLine.get(row.right.newNumber) ?? [])
                  : [];
                const composerHere = Boolean(
                  composer &&
                    ((composer.side === "old" && row.left?.oldNumber === composer.line) ||
                      (composer.side === "new" && row.right?.newNumber === composer.line))
                );

                return (
                  <Fragment key={index}>
                    <SplitRow
                      canComment={canComment}
                      newPath={file.path}
                      oldPath={file.oldPath ?? file.path}
                      onStartComment={(side, line, defaultCode) =>
                        setComposer({ side, line, defaultCode })
                      }
                      onSymbolClick={onSymbolClick}
                      row={row}
                    />
                    {rowAnnotations.length > 0 || rowThreads.length > 0 || composerHere ? (
                      <div className="col-span-full border-t border-slate-100 bg-slate-50/40 py-0.5 dark:border-zinc-800 dark:bg-zinc-950/40">
                        {rowAnnotations.map((ann, aIdx) => (
                          <InlineAnnotationBanner
                            annotation={ann}
                            key={`ann-${index}-${aIdx}`}
                          />
                        ))}
                        {rowThreads.map((thread) => (
                          <InlineThreadCard
                            canComment={review?.canComment}
                            highlighted={Boolean(review?.highlightedThreadId && thread.id === review.highlightedThreadId)}
                            key={thread.id}
                            onReply={review?.onReplyThread}
                            onSetStatus={review?.onSetThreadStatus}
                            thread={thread}
                          />
                        ))}
                        {composerHere && composer && review?.onCreateThread ? (
                          <InlineCommentComposer
                            defaultCode={composer.defaultCode}
                            line={composer.line}
                            onCancel={() => setComposer(null)}
                            onSubmit={async ({ body, suggestion }) => {
                              await review.onCreateThread!({
                                path: canonicalPath,
                                side: composer.side,
                                startLine: composer.line,
                                endLine: composer.line,
                                body,
                                suggestion
                              });
                            }}
                            path={canonicalPath}
                            side={composer.side}
                          />
                        ) : null}
                      </div>
                    ) : null}
                  </Fragment>
                );
              })}
            </Fragment>
          )
        )}
      </div>
    </div>
  );
}

function SplitRow({
  canComment,
  newPath,
  oldPath,
  onStartComment,
  onSymbolClick,
  row
}: {
  canComment: boolean;
  newPath: string;
  oldPath: string;
  onStartComment(side: "new" | "old", line: number, defaultCode: string): void;
  onSymbolClick?(selection: DiffSymbolSelection): void;
  row: DiffRow;
}) {
  if (row.kind === "hunk" || row.kind === "meta") {
    return (
      <div
        className={cn(
          "col-span-full whitespace-pre-wrap border-t border-slate-100 px-4 py-0.5 font-mono [overflow-wrap:anywhere] dark:border-zinc-800",
          row.kind === "hunk" && row.hunkText?.startsWith("@@")
            ? "bg-sky-50 dark:bg-sky-950/30 text-sky-700 dark:text-sky-300"
            : "bg-slate-50 dark:bg-zinc-950 text-slate-500 dark:text-zinc-400"
        )}
      >
        {row.hunkText}
      </div>
    );
  }

  return (
    <>
      <SplitCell
        canComment={canComment}
        line={row.left}
        onStartComment={onStartComment}
        onSymbolClick={onSymbolClick}
        path={oldPath}
        side="old"
        tone={row.kind === "del" || row.kind === "replace" ? "del" : "context"}
      />
      <SplitCell
        canComment={canComment}
        line={row.right}
        onStartComment={onStartComment}
        onSymbolClick={onSymbolClick}
        path={newPath}
        side="new"
        tone={row.kind === "add" || row.kind === "replace" ? "add" : "context"}
      />
    </>
  );
}

function SplitCell({
  canComment,
  line,
  onStartComment,
  onSymbolClick,
  path,
  side,
  tone
}: {
  canComment: boolean;
  line?: DiffLine;
  onStartComment(side: "new" | "old", line: number, defaultCode: string): void;
  onSymbolClick?(selection: DiffSymbolSelection): void;
  path: string;
  side: "new" | "old";
  tone: "add" | "context" | "del";
}) {
  const rowBorder = "border-t border-slate-100 dark:border-zinc-800";

  if (!line) {
    return (
      <div className={cn("col-span-2 min-h-4 bg-slate-50/80 dark:bg-zinc-950/80", rowBorder)} />
    );
  }

  const lineNumber = side === "new" ? line.newNumber : line.oldNumber;
  const toneClass = cn(
    rowBorder,
    tone === "add" && "bg-emerald-50 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200",
    tone === "del" && "bg-rose-50 dark:bg-rose-950/30 text-rose-900 dark:text-rose-200",
    tone === "context" && "text-slate-700 dark:text-zinc-300"
  );

  return (
    <>
      <span
        className={cn(
          "group/gutter flex min-h-4 select-none items-start justify-end pl-1 pr-1 text-right text-[11px] text-slate-400 dark:text-zinc-500 sm:pl-2 sm:pr-3 sm:text-xs",
          toneClass
        )}
      >
        {canComment && lineNumber ? (
          <button
            aria-label={`Comment on ${side} line ${lineNumber}`}
            className="mr-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded bg-sky-600 text-[11px] font-bold leading-none text-white opacity-0 transition hover:bg-sky-700 focus:opacity-100 group-hover/gutter:opacity-100"
            onClick={() => onStartComment(side, lineNumber, line.content)}
            title={`Add review comment on line ${lineNumber}`}
            type="button"
          >
            +
          </button>
        ) : null}
        <span>{lineNumber}</span>
      </span>
      <span
        className={cn(
          "min-h-4 min-w-0 whitespace-pre-wrap pr-2 font-mono [overflow-wrap:anywhere] sm:pr-4",
          toneClass
        )}
      >
        {onSymbolClick && lineNumber ? (
          <InteractiveDiffCodeLine
            content={line.content}
            lineNumber={lineNumber}
            onSymbolClick={onSymbolClick}
            path={path}
            side={side}
          />
        ) : (
          line.content || " "
        )}
      </span>
    </>
  );
}
