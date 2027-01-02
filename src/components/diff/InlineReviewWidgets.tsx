import { useEffect, useState, type FormEvent } from "react";

import type { CheckAnnotation, ReviewThread } from "../../api/types";
import { AuthorLabel } from "../AccountAvatar";
import { ActorModelBadge } from "../changesets/ChangesetMetaLine";
import { MarkdownViewer } from "../source/MarkdownViewer";
import { cn } from "../../lib/cn";
import { formatFullTime, formatRelativeTime } from "../../lib/time";

export type ReviewThreadStatusValue = "open" | "addressed" | "resolved";

export function severityBadgeMeta(severity?: string): { label: string; className: string } | null {
  const s = (severity ?? "").trim().toLowerCase();
  switch (s) {
    case "p0":
      return {
        label: "P0",
        className:
          "border border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200"
      };
    case "p1":
      return {
        label: "P1",
        className:
          "border border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200"
      };
    case "p2":
      return {
        label: "P2",
        className:
          "border border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-200"
      };
    case "p3":
      return {
        label: "P3",
        className:
          "border border-slate-200 bg-slate-100 text-slate-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
      };
    case "nit":
      return {
        label: "Nit",
        className:
          "border border-slate-200 bg-slate-50 text-slate-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-400"
      };
    default:
      return null;
  }
}

export interface DiffReviewProps {
  annotationsByPath?: ReadonlyMap<string, readonly CheckAnnotation[]>;
  canComment?: boolean;
  highlightedThreadId?: string;
  onCreateThread?: (input: {
    body: string;
    endLine: number;
    path: string;
    side: "new" | "old";
    startLine: number;
    suggestion?: string;
  }) => Promise<void>;
  onReplyThread?: (input: { body: string; suggestion?: string; threadId: string }) => Promise<void>;
  onSetThreadStatus?: (input: { status: ReviewThreadStatusValue; threadId: string }) => Promise<void>;
  threadsByPath?: ReadonlyMap<string, readonly ReviewThread[]>;
}

export function reviewThreadElementId(threadId?: string): string | undefined {
  const cleaned = (threadId ?? "").trim();
  return cleaned ? `review-thread-${cleaned}` : undefined;
}

export function normalizeReviewPath(path?: string): string {
  const cleaned = (path ?? "").trim();
  if (!cleaned) return "";
  return cleaned.startsWith("/") ? cleaned : `/${cleaned}`;
}

export function formatThreadForAgent(thread: ReviewThread): string {
  const loc = thread.path
    ? `${thread.path}:${thread.startLine || 1}${thread.endLine && thread.endLine !== thread.startLine ? `-${thread.endLine}` : ""} (${thread.side || "new"})`
    : "General changeset comment";
  const lines = [`- ${loc}`];
  for (const comment of thread.comments ?? []) {
    const author = comment.authorUsername || comment.authorSubjectId || "reviewer";
    if (comment.body) {
      lines.push(`  @${author}: ${comment.body}`);
    }
    if (comment.suggestion) {
      lines.push(`  Suggested replacement:\n  \`\`\`\n  ${comment.suggestion.replace(/\n/g, "\n  ")}\n  \`\`\``);
    }
  }
  return lines.join("\n");
}

export function InlineAnnotationBanner({ annotation }: { annotation: CheckAnnotation }) {
  const level = (annotation.level || "notice").toLowerCase();
  const isFailure = level === "failure" || level === "error";
  const isWarning = level === "warning";
  const toneClass = isFailure
    ? "border-rose-200 bg-rose-50/90 text-rose-900 dark:border-rose-900/70 dark:bg-rose-950/50 dark:text-rose-200"
    : isWarning
      ? "border-amber-200 bg-amber-50/90 text-amber-900 dark:border-amber-900/70 dark:bg-amber-950/50 dark:text-amber-200"
      : "border-sky-200 bg-sky-50/90 text-sky-900 dark:border-sky-900/70 dark:bg-sky-950/50 dark:text-sky-200";
  const badgeLabel = isFailure ? "CI failure" : isWarning ? "CI warning" : "CI notice";
  const lineRange =
    annotation.startLine && annotation.endLine && annotation.endLine !== annotation.startLine
      ? `L${annotation.startLine}–${annotation.endLine}`
      : annotation.startLine
        ? `L${annotation.startLine}`
        : "";

  return (
    <div
      className={cn(
        "mx-2 my-1.5 flex items-start gap-2 rounded-md border px-3 py-2 font-sans text-xs leading-5 whitespace-normal sm:mx-4",
        toneClass
      )}
    >
      <span className="shrink-0 rounded bg-black/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide dark:bg-white/10">
        {badgeLabel}
        {lineRange ? ` · ${lineRange}` : ""}
      </span>
      <span className="min-w-0 flex-1 whitespace-pre-wrap [overflow-wrap:anywhere]">
        {annotation.message}
      </span>
    </div>
  );
}

export function InlineCommentComposer({
  defaultCode = "",
  line,
  onCancel,
  onSubmit,
  path,
  side
}: {
  defaultCode?: string;
  line: number;
  onCancel(): void;
  onSubmit(input: { body: string; suggestion?: string }): Promise<void>;
  path: string;
  side: "new" | "old";
}) {
  const [body, setBody] = useState("");
  const [showSuggestion, setShowSuggestion] = useState(false);
  const [suggestion, setSuggestion] = useState(defaultCode);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!body.trim() && !(showSuggestion && suggestion.trim())) {
      setError("Write a comment or suggested change.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      await onSubmit({
        body: body.trim(),
        suggestion: showSuggestion ? suggestion : undefined
      });
      onCancel();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save comment.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      className="mx-2 my-2 rounded-lg border border-sky-200 bg-white p-3 font-sans whitespace-normal shadow-sm dark:border-sky-900/70 dark:bg-zinc-900 sm:mx-4"
      onSubmit={(e) => void handleSubmit(e)}
    >
      <div className="mb-2 flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-zinc-400">
        <span>
          Comment on <span className="font-mono text-zinc-800 dark:text-zinc-200">{path.split("/").pop()}</span>{" "}
          <span className="font-mono">L{line}</span> ({side === "old" ? "original" : "changed"})
        </span>
        <button
          className="text-xs font-medium text-sky-700 hover:underline dark:text-sky-300"
          onClick={() => {
            setShowSuggestion((prev) => !prev);
            if (!showSuggestion && !suggestion && defaultCode) {
              setSuggestion(defaultCode);
            }
          }}
          type="button"
        >
          {showSuggestion ? "Remove suggestion" : "+ Suggest change"}
        </button>
      </div>
      <textarea
        aria-label="Review comment"
        autoFocus
        className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-sm text-zinc-950 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-200 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50 dark:focus:ring-sky-900/50"
        onChange={(e) => setBody(e.target.value)}
        placeholder="Leave a review comment (Markdown supported)..."
        rows={2}
        value={body}
      />
      {showSuggestion ? (
        <div className="mt-2">
          <label className="block text-[11px] font-medium text-slate-600 dark:text-zinc-400">
            Suggested replacement
            <textarea
              aria-label="Suggested code"
              className="mt-1 w-full rounded-md border border-emerald-300 bg-emerald-50/40 px-2.5 py-1.5 font-mono text-xs text-zinc-950 outline-none focus:border-emerald-500 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-zinc-50"
              onChange={(e) => setSuggestion(e.target.value)}
              rows={Math.max(2, Math.min(8, suggestion.split("\n").length))}
              value={suggestion}
            />
          </label>
        </div>
      ) : null}
      {error ? (
        <p className="mt-1.5 text-xs text-rose-700 dark:text-rose-300">{error}</p>
      ) : null}
      <div className="mt-2 flex items-center justify-end gap-2">
        <button
          className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
          disabled={submitting}
          onClick={onCancel}
          type="button"
        >
          Cancel
        </button>
        <button
          className="rounded-md bg-zinc-950 px-3 py-1 text-xs font-semibold text-white hover:bg-zinc-800 disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white"
          disabled={submitting}
          type="submit"
        >
          {submitting ? "Posting..." : "Comment"}
        </button>
      </div>
    </form>
  );
}

export function InlineThreadCard({
  canComment = false,
  highlighted = false,
  onReply,
  onSetStatus,
  thread
}: {
  canComment?: boolean;
  highlighted?: boolean;
  onReply?: (input: { body: string; suggestion?: string; threadId: string }) => Promise<void>;
  onSetStatus?: (input: { status: ReviewThreadStatusValue; threadId: string }) => Promise<void>;
  thread: ReviewThread;
}) {
  const isResolved = thread.status === "resolved";
  const isAddressed = thread.status === "addressed";
  const severityMeta = severityBadgeMeta(thread.severity);
  const [expanded, setExpanded] = useState(!isResolved || highlighted);
  const [replyOpen, setReplyOpen] = useState(false);
  const [replyBody, setReplyBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copiedRepro, setCopiedRepro] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (highlighted) {
      setExpanded(true);
    }
  }, [highlighted]);

  const threadId = thread.id ?? "";
  const elementId = reviewThreadElementId(threadId);
  const comments = thread.comments ?? [];

  const handleReply = async (event: FormEvent) => {
    event.preventDefault();
    if (!onReply || !threadId || !replyBody.trim()) return;
    setBusy(true);
    setError("");
    try {
      await onReply({ threadId, body: replyBody.trim() });
      setReplyBody("");
      setReplyOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to reply.");
    } finally {
      setBusy(false);
    }
  };

  const handleChangeStatus = async (nextStatus: ReviewThreadStatusValue) => {
    if (!onSetStatus || !threadId) return;
    setBusy(true);
    setError("");
    try {
      await onSetStatus({ threadId, status: nextStatus });
      if (nextStatus === "resolved") {
        setExpanded(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update thread.");
    } finally {
      setBusy(false);
    }
  };

  const handleCopyForAgent = () => {
    const prompt = `Address this review thread:\n${formatThreadForAgent(thread)}`;
    void navigator.clipboard?.writeText(prompt).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    });
  };

  const handleCopyRepro = () => {
    if (!thread.reproPatch) return;
    void navigator.clipboard?.writeText(thread.reproPatch).then(() => {
      setCopiedRepro(true);
      window.setTimeout(() => setCopiedRepro(false), 1800);
    });
  };

  if (isResolved && !expanded) {
    return (
      <div
        className="mx-2 my-1.5 flex scroll-mt-32 items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50/90 px-3 py-1.5 font-sans text-xs whitespace-normal text-slate-600 dark:border-zinc-800 dark:bg-zinc-950/80 dark:text-zinc-400 sm:mx-4"
        data-review-thread-id={threadId || undefined}
        id={elementId}
      >
        <span className="inline-flex min-w-0 items-center gap-1.5 truncate">
          {severityMeta ? (
            <span className={cn("rounded px-1.5 py-px text-[10px] font-semibold", severityMeta.className)}>
              {severityMeta.label}
            </span>
          ) : null}
          <span className="truncate">
            Resolved{thread.resolvedByUsername ? ` by ${thread.resolvedByUsername}` : ""} ·{" "}
            {comments.length} {comments.length === 1 ? "comment" : "comments"}
          </span>
        </span>
        <div className="flex shrink-0 items-center gap-2">
          <button
            className="font-medium text-sky-700 hover:underline dark:text-sky-300"
            onClick={() => setExpanded(true)}
            type="button"
          >
            Show
          </button>
          {canComment && onSetStatus ? (
            <button
              className="font-medium text-slate-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-100"
              disabled={busy}
              onClick={() => void handleChangeStatus("open")}
              type="button"
            >
              Reopen
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div
      className={cn(
        "mx-2 my-2 scroll-mt-32 overflow-hidden rounded-lg border bg-white font-sans whitespace-normal shadow-xs dark:bg-zinc-900 sm:mx-4",
        highlighted
          ? "border-sky-400 ring-2 ring-sky-500/35 dark:border-sky-500 dark:ring-sky-400/35"
          : isResolved
            ? "border-slate-200 dark:border-zinc-800"
            : isAddressed
              ? "border-sky-200/90 dark:border-sky-900/60"
              : "border-amber-200/90 dark:border-amber-900/60"
      )}
      data-highlighted={highlighted ? "true" : undefined}
      data-review-thread-id={threadId || undefined}
      id={elementId}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/80 px-3 py-1.5 text-xs dark:border-zinc-800 dark:bg-zinc-950/70">
        <div className="flex flex-wrap items-center gap-1.5">
          {thread.startLine ? (
            <span className="rounded bg-slate-200/70 px-1.5 py-0.5 font-mono text-[11px] text-slate-700 dark:bg-zinc-800 dark:text-zinc-300">
              L{thread.startLine}
              {thread.endLine && thread.endLine !== thread.startLine ? `–${thread.endLine}` : ""}
            </span>
          ) : null}
          {severityMeta ? (
            <span className={cn("rounded px-1.5 py-0.5 text-[10px] font-semibold", severityMeta.className)}>
              {severityMeta.label}
            </span>
          ) : null}
          <span
            className={cn(
              "rounded-full px-2 py-0.5 text-[10px] font-semibold",
              isResolved
                ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
                : isAddressed
                  ? "bg-sky-50 text-sky-800 dark:bg-sky-950/50 dark:text-sky-200"
                  : "bg-amber-50 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200"
            )}
            title={
              isAddressed && thread.addressedInPatchsetId
                ? `Addressed in patchset ${thread.addressedInPatchsetId}`
                : undefined
            }
          >
            {isResolved ? "Resolved" : isAddressed ? "Addressed" : "Open"}
          </span>
          {(thread.reopenCount ?? 0) > 0 ? (
            <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-medium text-rose-800 dark:bg-rose-950/50 dark:text-rose-200">
              Reopened ×{thread.reopenCount}
            </span>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!isResolved ? (
            <button
              className="text-[11px] font-medium text-slate-500 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-100"
              onClick={handleCopyForAgent}
              title="Copy structured prompt for a coding agent"
              type="button"
            >
              {copied ? "Copied" : "Copy for agent"}
            </button>
          ) : (
            <button
              className="text-[11px] font-medium text-slate-500 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-100"
              onClick={() => setExpanded(false)}
              type="button"
            >
              Hide
            </button>
          )}
          {canComment && onSetStatus && !isResolved && !isAddressed ? (
            <button
              className="rounded border border-sky-200 bg-sky-50/80 px-2 py-0.5 text-[11px] font-medium text-sky-900 hover:bg-sky-100 dark:border-sky-900/60 dark:bg-sky-950/40 dark:text-sky-200 dark:hover:bg-sky-950/70"
              disabled={busy}
              onClick={() => void handleChangeStatus("addressed")}
              type="button"
            >
              Mark addressed
            </button>
          ) : null}
          {canComment && onSetStatus ? (
            <button
              className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
              disabled={busy}
              onClick={() => void handleChangeStatus(isResolved ? "open" : "resolved")}
              type="button"
            >
              {isResolved ? "Reopen" : "Resolve"}
            </button>
          ) : null}
        </div>
      </div>

      <div className="divide-y divide-slate-100 dark:divide-zinc-800/80">
        {comments.map((comment) => {
          const author = comment.authorUsername || comment.authorSubjectId || "unknown";
          const relTime = comment.createdAt ? formatRelativeTime(comment.createdAt) : "";
          return (
            <div className="min-w-0 px-3 py-2.5 text-sm" key={comment.id}>
              <div className="mb-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-zinc-400">
                <AuthorLabel
                  className="font-semibold text-zinc-900 dark:text-zinc-100"
                  name={author}
                />
                <ActorModelBadge attribution={comment.attribution} />
                {relTime ? (
                  <time
                    dateTime={comment.createdAt}
                    title={formatFullTime(comment.createdAt)}
                  >
                    {relTime}
                  </time>
                ) : null}
              </div>
              {comment.body ? (
                <div className="min-w-0 text-sm leading-6 text-zinc-800 [overflow-wrap:anywhere] dark:text-zinc-200">
                  <MarkdownViewer
                    source={comment.body}
                    variant="compact"
                    wrapperClassName="min-w-0 [&_.prose>:first-child]:mt-0 [&_.prose>:last-child]:mb-0"
                  />
                </div>
              ) : null}
              {comment.suggestion ? (
                <div className="mt-2 overflow-hidden rounded-md border border-emerald-200 bg-emerald-50/40 dark:border-emerald-900/70 dark:bg-emerald-950/30">
                  <div className="border-b border-emerald-200/80 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-200">
                    Suggested change
                  </div>
                  <pre className="overflow-x-auto px-2.5 py-1.5 font-mono text-xs text-emerald-950 dark:text-emerald-100">
                    <code>{comment.suggestion}</code>
                  </pre>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

      {thread.reproPatch ? (
        <details className="border-t border-slate-100 bg-slate-50/60 px-3 py-2 text-xs dark:border-zinc-800 dark:bg-zinc-950/60">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 font-medium text-slate-700 dark:text-zinc-300 [&::-webkit-details-marker]:hidden">
            <span>Repro patch attached</span>
            <span className="flex items-center gap-2">
              {threadId ? (
                <code className="hidden rounded bg-slate-200/70 px-1.5 py-0.5 font-mono text-[10px] text-slate-700 sm:inline dark:bg-zinc-800 dark:text-zinc-300">
                  gs cs apply-repro {threadId}
                </code>
              ) : null}
              <button
                className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  handleCopyRepro();
                }}
                type="button"
              >
                {copiedRepro ? "Copied" : "Copy patch"}
              </button>
            </span>
          </summary>
          <pre className="mt-2 max-h-64 overflow-auto rounded-md border border-slate-200 bg-white p-2 font-mono text-[11px] leading-5 text-zinc-800 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200">
            <code>{thread.reproPatch}</code>
          </pre>
        </details>
      ) : null}

      {error ? (
        <p className="px-3 py-1.5 text-xs text-rose-700 dark:text-rose-300">{error}</p>
      ) : null}

      {canComment && onReply ? (
        <div className="border-t border-slate-100 bg-slate-50/50 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-950/50">
          {replyOpen ? (
            <form className="space-y-2" onSubmit={(e) => void handleReply(e)}>
              <textarea
                aria-label="Reply to thread"
                autoFocus
                className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-zinc-950 outline-none focus:border-sky-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-50"
                onChange={(e) => setReplyBody(e.target.value)}
                placeholder="Write a reply..."
                rows={2}
                value={replyBody}
              />
              <div className="flex justify-end gap-2">
                <button
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
                  disabled={busy}
                  onClick={() => {
                    setReplyOpen(false);
                    setReplyBody("");
                  }}
                  type="button"
                >
                  Cancel
                </button>
                <button
                  className="rounded-md bg-zinc-950 px-2.5 py-1 text-xs font-semibold text-white hover:bg-zinc-800 disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-950"
                  disabled={busy || !replyBody.trim()}
                  type="submit"
                >
                  {busy ? "Replying..." : "Reply"}
                </button>
              </div>
            </form>
          ) : (
            <button
              className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-left text-xs text-slate-500 transition hover:border-slate-300 hover:text-zinc-800 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:border-zinc-700 dark:hover:text-zinc-200"
              onClick={() => setReplyOpen(true)}
              type="button"
            >
              Reply…
            </button>
          )}
        </div>
      ) : null}
    </div>
  );
}
