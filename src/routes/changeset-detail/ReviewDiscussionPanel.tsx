import { useEffect, useRef, useState, type FormEvent } from "react";

import type { ChangesetReview, ReviewThread } from "../../api/types";
import { AuthorLabel } from "../../components/AccountAvatar";
import { ActorModelBadge } from "../../components/changesets/ChangesetMetaLine";
import { useWatchScope } from "../../components/LiveEventsProvider";
import {
  formatThreadForAgent,
  InlineThreadCard,
  reviewThreadElementId,
  severityBadgeMeta,
  type ReviewThreadStatusValue
} from "../../components/diff/InlineReviewWidgets";
import { diffFileId } from "../../components/diff/parseDiff";
import { MarkdownViewer } from "../../components/source/MarkdownViewer";
import { Button } from "../../components/ui/Button";
import { Textarea } from "../../components/ui/Textarea";
import { cn } from "../../lib/cn";
import { formatFullTime, formatRelativeTime } from "../../lib/time";

export function ReviewDiscussionPanel({
  canComment,
  changesetId,
  focusThreadId,
  onCreateGeneralThread,
  onJumpToFile,
  onReplyThread,
  onSetThreadStatus,
  pathPrefix,
  reviews,
  threads
}: {
  canComment: boolean;
  changesetId?: string;
  focusThreadId?: string;
  onCreateGeneralThread(body: string): Promise<void>;
  onJumpToFile?(path: string, threadId?: string): void;
  onReplyThread(input: { body: string; suggestion?: string; threadId: string }): Promise<void>;
  onSetThreadStatus(input: { status: ReviewThreadStatusValue; threadId: string }): Promise<void>;
  pathPrefix?: string;
  reviews: readonly ChangesetReview[];
  threads: readonly ReviewThread[];
}) {
  useWatchScope({
    changesetIds: changesetId ? [changesetId] : [],
    enabled: Boolean(changesetId)
  });
  const [composerOpen, setComposerOpen] = useState(false);
  const [draftBody, setDraftBody] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [copiedAll, setCopiedAll] = useState(false);

  const generalThreads = threads.filter((t) => !(t.path ?? "").trim());
  const inlineThreads = threads.filter((t) => Boolean((t.path ?? "").trim()));
  const openInlineThreads = inlineThreads.filter((t) => t.status !== "resolved");
  const allOpenThreads = threads.filter((t) => t.status !== "resolved");
  const hasContent = reviews.length > 0 || threads.length > 0;
  const hasFocusedGeneralThread = Boolean(
    focusThreadId && generalThreads.some((t) => t.id === focusThreadId)
  );
  const hasAttentionItems =
    allOpenThreads.length > 0 ||
    hasFocusedGeneralThread ||
    reviews.some((r) => r.verdict === "changes_requested");
  const userToggledRef = useRef(false);
  const [detailsOpen, setDetailsOpen] = useState(() => hasAttentionItems);

  useEffect(() => {
    if (!userToggledRef.current && hasAttentionItems) {
      setDetailsOpen(true);
    }
  }, [hasAttentionItems]);

  useEffect(() => {
    if (!hasFocusedGeneralThread || !focusThreadId) {
      return;
    }
    setDetailsOpen(true);
    const elementId = reviewThreadElementId(focusThreadId);
    if (!elementId) {
      return;
    }
    window.setTimeout(() => {
      document.getElementById(elementId)?.scrollIntoView({
        behavior: "smooth",
        block: "center"
      });
    }, 0);
  }, [focusThreadId, hasFocusedGeneralThread]);

  if (!hasContent && !canComment) {
    return null;
  }

  const stripPrefix = (p: string) => {
    if (pathPrefix && p.startsWith(pathPrefix)) {
      return p.slice(pathPrefix.length).replace(/^\/+/, "");
    }
    return p.replace(/^\/+/, "");
  };

  const handleCreateGeneral = async (event: FormEvent) => {
    event.preventDefault();
    if (!draftBody.trim()) return;
    setSubmitting(true);
    setError("");
    try {
      await onCreateGeneralThread(draftBody.trim());
      setDraftBody("");
      setComposerOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not post comment.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyAllForAgent = () => {
    const prompt = [
      `Address these ${allOpenThreads.length} unresolved review thread${allOpenThreads.length === 1 ? "" : "s"}:`,
      ...allOpenThreads.map(formatThreadForAgent)
    ].join("\n\n");
    void navigator.clipboard?.writeText(prompt).then(() => {
      setCopiedAll(true);
      window.setTimeout(() => setCopiedAll(false), 1800);
    });
  };

  if (!hasContent) {
    return (
      <div className="mt-3 mb-3 rounded-lg border border-slate-200 bg-white px-3 py-2 shadow-xs dark:border-zinc-800 dark:bg-zinc-900 md:mt-4 md:mb-4 md:px-4">
        {composerOpen ? (
          <form className="space-y-2" onSubmit={(e) => void handleCreateGeneral(e)}>
            <Textarea
              aria-label="Start a discussion"
              autoFocus
              className="w-full"
              onChange={(e) => setDraftBody(e.target.value)}
              placeholder="Write a comment on this changeset (Markdown supported)..."
              rows={2}
              value={draftBody}
            />
            {error ? <p className="text-xs text-rose-700 dark:text-rose-300">{error}</p> : null}
            <div className="flex justify-end gap-2">
              <Button
                disabled={submitting}
                onClick={() => {
                  setComposerOpen(false);
                  setDraftBody("");
                }}
                size="xs"
                variant="secondary"
              >
                Cancel
              </Button>
              <Button
                disabled={submitting || !draftBody.trim()}
                size="xs"
                type="submit"
                variant="primary"
              >
                {submitting ? "Posting..." : "Comment"}
              </Button>
            </div>
          </form>
        ) : (
          <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-zinc-400">
            <span>Tip: click <span className="rounded bg-slate-100 px-1 font-mono text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">+</span> on any diff line for an inline comment, or add a general comment.</span>
            <button
              className="shrink-0 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-100 hover:text-zinc-950 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
              onClick={() => setComposerOpen(true)}
              type="button"
            >
              Add comment
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <details
      className="group mt-3 mb-3 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xs dark:border-zinc-800 dark:bg-zinc-900 md:mt-4 md:mb-4"
      onToggle={(event) => {
        userToggledRef.current = true;
        setDetailsOpen(event.currentTarget.open);
      }}
      open={detailsOpen || composerOpen}
    >
      <summary className="flex cursor-pointer list-none select-none flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs transition hover:bg-slate-50/80 dark:hover:bg-zinc-800/40 md:px-5 [&::-webkit-details-marker]:hidden">
        <div className="flex flex-wrap items-center gap-2">
          <svg
            aria-hidden="true"
            className="h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-150 group-open:rotate-90 motion-reduce:transition-none dark:text-zinc-500"
            fill="none"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="2.2"
            viewBox="0 0 16 16"
          >
            <path d="m6 4 4 4-4 4" />
          </svg>
          <span className="font-semibold text-zinc-950 dark:text-zinc-50">
            Discussion &amp; reviews
          </span>
          {allOpenThreads.length > 0 ? (
            <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/45 dark:text-amber-200">
              {allOpenThreads.length} unresolved
            </span>
          ) : null}
          {reviews.length > 0 ? (
            <span className="text-slate-500 dark:text-zinc-400">
              {reviews.length} {reviews.length === 1 ? "review" : "reviews"}
            </span>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          {allOpenThreads.length > 0 ? (
            <button
              className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                handleCopyAllForAgent();
              }}
              title="Copy all unresolved threads as a structured prompt for a coding agent"
              type="button"
            >
              {copiedAll ? "Copied for agent" : "Copy unresolved for agent"}
            </button>
          ) : null}
          {canComment && !composerOpen ? (
            <button
              className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setDetailsOpen(true);
                setComposerOpen(true);
              }}
              type="button"
            >
              Add comment
            </button>
          ) : null}
        </div>
      </summary>

      <div className="space-y-3 border-t border-slate-100 px-3 py-3 dark:border-zinc-800 md:px-5">
        {reviews.length > 0 ? (
          <div className="space-y-2">
            {reviews.map((rev) => {
              const name = rev.username || rev.subjectId || "reviewer";
              const isCR = rev.verdict === "changes_requested";
              const isApp = rev.verdict === "approved";
              return (
                <div
                  className={cn(
                    "rounded-md border px-3 py-2 text-xs",
                    isCR
                      ? "border-rose-200 bg-rose-50/70 dark:border-rose-900/60 dark:bg-rose-950/30"
                      : isApp
                        ? "border-emerald-200 bg-emerald-50/60 dark:border-emerald-900/60 dark:bg-emerald-950/25"
                        : "border-slate-200 bg-slate-50/60 dark:border-zinc-800 dark:bg-zinc-950/50"
                  )}
                  key={rev.id}
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <AuthorLabel className="font-semibold text-zinc-950 dark:text-zinc-50" name={name} />
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-[10px] font-semibold",
                        isCR
                          ? "bg-rose-100 text-rose-900 dark:bg-rose-900/60 dark:text-rose-200"
                          : isApp
                            ? "bg-emerald-100 text-emerald-900 dark:bg-emerald-900/60 dark:text-emerald-200"
                            : "bg-slate-200/80 text-slate-700 dark:bg-zinc-800 dark:text-zinc-300"
                      )}
                    >
                      {isCR ? "Requested changes" : isApp ? "Approved" : "Commented"}
                    </span>
                    <ActorModelBadge attribution={rev.attribution} />
                    {rev.createdAt ? (
                      <time
                        className="text-slate-500 dark:text-zinc-400"
                        dateTime={rev.createdAt}
                        title={formatFullTime(rev.createdAt)}
                      >
                        {formatRelativeTime(rev.createdAt)}
                      </time>
                    ) : null}
                  </div>
                  {rev.body ? (
                    <div className="mt-1.5 text-sm leading-6 text-zinc-800 dark:text-zinc-200">
                      <MarkdownViewer source={rev.body} variant="compact" />
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        ) : null}

        {openInlineThreads.length > 0 ? (
          <div className="space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-zinc-400">
              Unresolved inline comments
            </p>
            <div className="flex flex-wrap gap-1.5">
              {openInlineThreads.map((th) => {
                const displayPath = stripPrefix(th.path ?? "");
                const firstBody = th.comments?.[0]?.body ?? "";
                const sevMeta = severityBadgeMeta(th.severity);
                return (
                  <button
                    className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-amber-200/90 bg-amber-50/70 px-2.5 py-1 text-left text-xs text-amber-950 transition hover:bg-amber-100/70 dark:border-amber-900/60 dark:bg-amber-950/35 dark:text-amber-100 dark:hover:bg-amber-950/60"
                    key={th.id}
                    onClick={() => {
                      if (th.path) {
                        onJumpToFile?.(th.path, th.id);
                        const targetEl =
                          (th.id ? document.getElementById(reviewThreadElementId(th.id) ?? "") : null) ??
                          document.getElementById(diffFileId(th.path));
                        targetEl?.scrollIntoView({ behavior: "smooth", block: "center" });
                      }
                    }}
                    title={firstBody}
                    type="button"
                  >
                    {sevMeta ? (
                      <span className={cn("rounded px-1 py-px text-[10px] font-semibold", sevMeta.className)}>
                        {sevMeta.label}
                      </span>
                    ) : null}
                    <span className="font-mono font-medium">
                      {displayPath}:{th.startLine || 1}
                    </span>
                    {firstBody ? (
                      <span className="truncate max-w-[14rem] text-amber-800/80 dark:text-amber-200/80">
                        — {firstBody}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {generalThreads.length > 0 ? (
          <div className="-mx-2 space-y-2 sm:-mx-4">
            {generalThreads.map((thread) => (
              <InlineThreadCard
                canComment={canComment}
                highlighted={Boolean(focusThreadId && thread.id === focusThreadId)}
                key={thread.id}
                onReply={onReplyThread}
                onSetStatus={onSetThreadStatus}
                thread={thread}
              />
            ))}
          </div>
        ) : null}

        {canComment && composerOpen ? (
          <form className="space-y-2 pt-1" onSubmit={(e) => void handleCreateGeneral(e)}>
            <Textarea
              aria-label="New general comment"
              autoFocus
              className="w-full"
              onChange={(e) => setDraftBody(e.target.value)}
              placeholder="Write a comment on this changeset (Markdown supported)..."
              rows={2}
              value={draftBody}
            />
            {error ? <p className="text-xs text-rose-700 dark:text-rose-300">{error}</p> : null}
            <div className="flex justify-end gap-2">
              <Button
                disabled={submitting}
                onClick={() => {
                  setComposerOpen(false);
                  setDraftBody("");
                }}
                size="xs"
                variant="secondary"
              >
                Cancel
              </Button>
              <Button
                disabled={submitting || !draftBody.trim()}
                size="xs"
                type="submit"
                variant="primary"
              >
                {submitting ? "Posting..." : "Comment"}
              </Button>
            </div>
          </form>
        ) : null}
      </div>
    </details>
  );
}
