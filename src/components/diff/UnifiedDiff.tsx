import { Fragment, useMemo, useState } from "react";

import type { CheckAnnotation, ReviewThread } from "../../api/types";
import { cn } from "../../lib/cn";
import { type RevealState } from "./collapse";
import {
  type ExpandFn,
  gapKey,
  rangeIndexes,
  unifiedSegments,
  visibleUnifiedLines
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
import { type DiffFile, type DiffLine, type DiffLineKind } from "./parseDiff";

function lineKey(side: "new" | "old", line: number) {
  return `${side}:${line}`;
}

function anchorForUnifiedLine(line: DiffLine): { line: number; side: "new" | "old" } | null {
  if (line.kind === "hunk" || line.kind === "meta") {
    return null;
  }
  if (line.kind === "del" && line.oldNumber) {
    return { side: "old", line: line.oldNumber };
  }
  if (line.newNumber) {
    return { side: "new", line: line.newNumber };
  }
  if (line.oldNumber) {
    return { side: "old", line: line.oldNumber };
  }
  return null;
}

export function UnifiedDiff({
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
  const displayLines = useMemo(
    () => visibleUnifiedLines(file.lines),
    [file.lines]
  );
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
    displayLines.forEach((line, index) => {
      const anchor = anchorForUnifiedLine(line);
      if (anchor && threadKeys.has(lineKey(anchor.side, anchor.line))) {
        pinned.add(index);
      } else if (line.kind !== "del" && line.newNumber && annotationLines.has(line.newNumber)) {
        pinned.add(index);
      }
    });
    return pinned.size > 0 ? pinned : undefined;
  }, [composer, displayLines, fileAnnotations, fileThreads]);

  const segments = useMemo(
    () => unifiedSegments(file.id, displayLines, revealed, pinnedIndexes),
    [file.id, displayLines, revealed, pinnedIndexes]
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
        const anchor = anchorForUnifiedLine(displayLines[index]);
        if (anchor) {
          visibleKeys.add(lineKey(anchor.side, anchor.line));
        }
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
  }, [displayLines, fileAnnotations, fileThreads, segments]);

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
      <div className="bg-white py-1.5 font-mono dark:bg-zinc-900">
        {segments.map((segment) =>
            segment.type === "gap" ? (
              <ExpandSeparator
                gap={segment}
                key={`gap-${segment.index}`}
                keyFor={() => gapKey(file.id, "unified", segment.index)}
                onExpand={onExpand}
              />
            ) : (
              <Fragment key={`block-${segment.start}`}>
                {rangeIndexes(segment.start, segment.end).map((index) => {
                  const line = displayLines[index];
                  const anchor = anchorForUnifiedLine(line);
                  const anchorKey = anchor ? lineKey(anchor.side, anchor.line) : "";
                  const lineThreads = anchorKey ? (threadsByLine.get(anchorKey) ?? []) : [];
                  const lineAnnotations =
                    line.kind !== "del" && line.newNumber
                      ? (annotationsByLine.get(line.newNumber) ?? [])
                      : [];
                  const composerHere =
                    Boolean(composer && anchor && composer.side === anchor.side && composer.line === anchor.line);

                  return (
                    <Fragment key={`${index}-${line.text}`}>
                      <span
                        className={cn(
                          "group grid min-h-4 grid-cols-[2.5rem_minmax(0,1fr)] px-1.5 sm:grid-cols-[3.5rem_3.5rem_minmax(0,1fr)] sm:px-4",
                          diffLineClass(line.kind)
                        )}
                      >
                        <span className="hidden select-none pr-1 text-right text-[11px] text-slate-400 dark:text-zinc-500 sm:block sm:pr-3 sm:text-xs">
                          {line.oldNumber ?? ""}
                        </span>
                        <span className="relative flex select-none items-center justify-end pr-1 text-right text-[11px] text-slate-400 dark:text-zinc-500 sm:pr-3 sm:text-xs">
                          {canComment && anchor ? (
                            <button
                              aria-label={`Comment on line ${anchor.line}`}
                              className="mr-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded bg-sky-600 text-[11px] font-bold leading-none text-white opacity-0 transition hover:bg-sky-700 focus:opacity-100 group-hover:opacity-100 sm:mr-1"
                              onClick={() =>
                                setComposer({
                                  side: anchor.side,
                                  line: anchor.line,
                                  defaultCode: line.content
                                })
                              }
                              title={`Add review comment on line ${anchor.line}`}
                              type="button"
                            >
                              +
                            </button>
                          ) : null}
                          <span>{line.newNumber ?? (line.kind === "del" ? "" : "")}</span>
                        </span>
                        <span className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">
                          {onSymbolClick && anchor ? (
                            <InteractiveDiffCodeLine
                              content={line.content}
                              lineNumber={anchor.line}
                              onSymbolClick={onSymbolClick}
                              path={anchor.side === "old" && file.oldPath ? file.oldPath : file.path}
                              prefix={
                                line.text.length >= line.content.length
                                  ? line.text.slice(0, line.text.length - line.content.length)
                                  : ""
                              }
                              side={anchor.side}
                            />
                          ) : (
                            line.text || " "
                          )}
                        </span>
                      </span>

                      {lineAnnotations.map((ann, aIdx) => (
                        <InlineAnnotationBanner
                          annotation={ann}
                          key={`ann-${index}-${aIdx}`}
                        />
                      ))}

                      {lineThreads.map((thread) => (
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

function diffLineClass(kind: DiffLineKind) {
  switch (kind) {
    case "add":
      return "bg-emerald-50 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200";
    case "del":
      return "bg-rose-50 dark:bg-rose-950/30 text-rose-900 dark:text-rose-200";
    case "hunk":
      return "bg-sky-50 dark:bg-sky-950/30 text-sky-700 dark:text-sky-300";
    case "meta":
      return "bg-slate-50 dark:bg-zinc-950 text-slate-500 dark:text-zinc-400";
    case "context":
      return "text-slate-700 dark:text-zinc-300";
  }
}
