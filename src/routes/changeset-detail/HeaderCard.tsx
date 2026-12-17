import { Suspense, lazy, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";

import type { Changeset } from "../../api/types";
import { safeDetailsUrl } from "../../lib/checkStatus";
import { cn } from "../../lib/cn";
import { useMobileDetails } from "../../components/MobileDetails";
import { shortChangesetId, shortHash } from "../../lib/objectId";
import { displaySubmitBlockedReason } from "../stackPageUtils";
import { ChangesetMetaLine } from "../../components/changesets/ChangesetMetaLine";
import { StatusBadge } from "../../components/changesets/StatusBadge";
import { isMergeableStatus, isPublishing } from "./status";
import { ApprovalStatusBadge } from "./ApprovalStatusBadge";
import type { ApprovalSummary } from "./approvalSummary";
import { CopyLinkButton } from "./CopyLinkButton";
import { ErrorBox } from "./ErrorBox";
import { MarkdownViewer } from "../../components/source/MarkdownViewer";
import { Button } from "../../components/ui/Button";
import { ReviewActions, type ReviewVerdict } from "./ReviewActions";
import { changesetLabel } from "./status";

const LazyInfoEditor = lazy(() =>
  import("./InfoEditor").then((mod) => ({ default: mod.InfoEditor }))
);

export function HeaderCard({
  abandonPending,
  abandonReason,
  actionBusy,
  actionError,
  approvalSummary,
  approvePending = false,
  approveStackCount = 0,
  approveStackPending = false,
  canAbandon,
  canApprove = false,
  canComment = false,
  canRequestChanges,
  canSubmit,
  changeset,
  conversationBadge,
  dependentChangesets,
  canUseReviewActions = false,
  mergePending,
  onAbandon,
  onAbandonReasonChange,
  onApprove,
  onApproveStack,
  onMerge,
  onSaveInfo,
  onSubmitReview,
  patchsetCompare,
  readiness,
  reviewPending = false,
  stack,
  terminal
}: {
  abandonPending: boolean;
  abandonReason: string;
  actionBusy: boolean;
  actionError: string;
  approvalSummary?: ApprovalSummary;
  approvePending?: boolean;
  approveStackCount?: number;
  approveStackPending?: boolean;
  canAbandon?: boolean;
  canApprove?: boolean;
  canComment?: boolean;
  canRequestChanges?: boolean;
  canSubmit?: boolean;
  changeset: Changeset;
  conversationBadge?: ReactNode;
  dependentChangesets: { id: string; title: string }[];
  canUseReviewActions?: boolean;
  mergePending: boolean;
  onAbandon(event: FormEvent<HTMLFormElement>): void;
  onAbandonReasonChange(value: string): void;
  onApprove?(): void;
  onApproveStack?(): void;
  onMerge(): void;
  // Present when the viewer may edit the title and description.
  onSaveInfo?(title: string, description: string): Promise<void>;
  onSubmitReview?(input: { body: string; verdict: ReviewVerdict }): Promise<void>;
  patchsetCompare?: ReactNode;
  readiness?: ReactNode;
  reviewPending?: boolean;
  stack?: ReactNode;
  terminal: boolean;
}) {
  const allowSubmit = canSubmit ?? canUseReviewActions;
  const allowAbandon = canAbandon ?? canUseReviewActions;
  const showActions =
    !terminal &&
    (allowSubmit ||
      allowAbandon ||
      Boolean((canApprove || canRequestChanges || canComment) && onSubmitReview) ||
      Boolean(canApprove && onApprove) ||
      Boolean(approveStackCount > 0 && onApproveStack));
  // On phones the page folds its details; outside such a page the card keeps
  // its own toggle for the description.
  const pageDetails = useMobileDetails();
  const [localDetails, setLocalDetails] = useState(false);
  const showDetails = pageDetails ? pageDetails.open : localDetails;
  const toggleDetails = pageDetails
    ? pageDetails.toggle
    : () => setLocalDetails((value) => !value);
  const folded = showDetails ? "" : "max-lg:hidden";
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    setEditing(false);
  }, [changeset.id]);
  const canEditInfo =
    Boolean(onSaveInfo) && (changeset.status || "draft").toLowerCase() === "draft";
  const publishing = isPublishing(changeset.status);
  const hasExpandableContent = Boolean(
    pageDetails || changeset.description || changeset.baseCommitId
  );

  return (
    <div className="rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-sm shadow-slate-200/50 dark:shadow-black/50">
      <div className="px-3 py-2.5 md:px-5 md:py-3">
        {publishing ? (
          <div className="mb-2.5 flex items-center gap-2 rounded-md border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 px-2.5 py-1.5 text-xs font-medium text-amber-900 dark:text-amber-200 md:mb-3 md:px-3 md:py-2 md:text-sm">
            <span
              aria-hidden="true"
              className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-amber-500"
            />
            Submitting changeset…
          </div>
        ) : null}
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-start lg:justify-between lg:gap-3">
          <div className="min-w-0">
            {editing && canEditInfo && onSaveInfo ? (
              <Suspense fallback={null}>
                <LazyInfoEditor
                  description={changeset.description || ""}
                  key={changeset.id || ""}
                  onCancel={() => setEditing(false)}
                  onSave={async (title, description) => {
                    await onSaveInfo(title, description);
                    setEditing(false);
                  }}
                  title={changeset.title || ""}
                />
              </Suspense>
            ) : null}
            <div className={cn("grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2 md:gap-3 lg:items-center", editing && "hidden")}>
              <h1
                className={cn(
                  "text-base font-semibold tracking-normal text-zinc-950 dark:text-zinc-50 sm:text-lg md:text-xl lg:truncate",
                  // On phones, show up to 2 lines when collapsed and the full title when expanded.
                  showDetails
                    ? "max-lg:whitespace-normal max-lg:break-words"
                    : "max-lg:line-clamp-2 max-lg:break-words"
                )}
                title={changeset.title || "Untitled changeset"}
              >
                {changeset.title || "Untitled changeset"}
              </h1>
              {canEditInfo ? (
                <Button
                  className={cn(
                    "shrink-0 bg-transparent text-slate-600 dark:text-zinc-400 hover:border-slate-300 dark:hover:border-zinc-700 hover:bg-transparent hover:text-zinc-950 dark:hover:text-zinc-50",
                    !showDetails && "max-lg:hidden"
                  )}
                  onClick={() => {
                    setLocalDetails(true);
                    setEditing(true);
                  }}
                  size="sm"
                  variant="secondary"
                >
                  Edit
                </Button>
              ) : null}
              {hasExpandableContent ? (
                <Button
                  aria-expanded={showDetails}
                  aria-label={showDetails ? "Hide details" : "Show details"}
                  className="shrink-0 bg-transparent text-slate-600 dark:text-zinc-400 hover:border-slate-300 dark:hover:border-zinc-700 hover:bg-transparent hover:text-zinc-950 dark:hover:text-zinc-50 lg:hidden"
                  onClick={toggleDetails}
                  size="sm"
                  variant="secondary"
                >
                  {showDetails ? "Hide" : "Details"}
                </Button>
              ) : null}
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-slate-600 dark:text-zinc-400 md:mt-2 md:gap-x-2 md:gap-y-1.5">
              <span
                className={cn(
                  "max-w-[12rem] truncate rounded bg-slate-100 dark:bg-zinc-800 px-1.5 py-0.5 font-mono text-slate-700 dark:text-zinc-300 md:px-2 md:py-1",
                  folded
                )}
                title={changesetLabel(changeset)}
              >
                {changesetLabel(changeset)}
              </span>
              <StatusBadge status={changeset.status} />
              {conversationBadge}
              {(() => {
                const externalPr = changeset.externalPr;
                if (!externalPr || (!externalPr.number && !externalPr.url)) {
                  return null;
                }
                const safePrUrl = safeDetailsUrl(externalPr.url);
                if (!safePrUrl) {
                  return (
                    <span className="inline-flex items-center gap-1.5 rounded border border-slate-200 bg-white px-1.5 py-0.5 font-medium text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 md:px-2 md:py-1">
                      GitHub PR{externalPr.number ? ` #${externalPr.number}` : ""} ({externalPr.state || "open"})
                    </span>
                  );
                }
                return (
                  <a
                    className="inline-flex items-center gap-1.5 rounded border border-slate-200 bg-white px-1.5 py-0.5 font-medium text-zinc-800 transition hover:border-slate-300 hover:text-zinc-950 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:border-zinc-600 dark:hover:text-zinc-50 md:px-2 md:py-1"
                    href={safePrUrl}
                    rel="noopener noreferrer"
                    target="_blank"
                    title={`GitHub Pull Request #${externalPr.number || ""} (${externalPr.state || "open"})`}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        "inline-block size-1.5 rounded-full",
                        externalPr.state === "merged"
                          ? "bg-purple-500"
                          : externalPr.state === "closed"
                            ? "bg-rose-500"
                            : "bg-emerald-500"
                      )}
                    />
                    <span>
                      GitHub PR{externalPr.number ? ` #${externalPr.number}` : ""}
                    </span>
                    <span className="text-slate-500 dark:text-zinc-400">
                      ({externalPr.state || "open"})
                    </span>
                  </a>
                );
              })()}
              {approvalSummary && !terminal && !readiness ? (
                <ApprovalStatusBadge
                  className={
                    approvalSummary.badgeTone === "none" ? folded : undefined
                  }
                  summary={approvalSummary}
                />
              ) : null}
              {changeset.parentChangesetId ? (
                <Link
                  className={cn("inline-flex max-w-[12rem] items-center gap-1 truncate rounded border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-1.5 py-0.5 font-medium text-slate-600 dark:text-zinc-400 transition hover:border-slate-300 dark:hover:border-zinc-700 hover:text-zinc-950 dark:hover:text-zinc-50 md:max-w-[14rem] md:px-2 md:py-1", folded)}
                  params={{
                    id:
                      shortChangesetId(changeset.parentChangesetId) ||
                      changeset.parentChangesetId
                  }}
                  title={`Base changeset ${changeset.parentChangesetId}`}
                  to="/cs/$id"
                >
                  <span className="shrink-0">Base changeset</span>
                  <span className="truncate font-mono">
                    {shortChangesetId(changeset.parentChangesetId) ||
                      changeset.parentChangesetId}
                  </span>
                </Link>
              ) : null}
              {dependentChangesets.map((dependent) => (
                <Link
                  className={cn("inline-flex max-w-[12rem] items-center gap-1 truncate rounded border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-1.5 py-0.5 font-medium text-slate-600 dark:text-zinc-400 transition hover:border-slate-300 dark:hover:border-zinc-700 hover:text-zinc-950 dark:hover:text-zinc-50 md:max-w-[14rem] md:px-2 md:py-1", folded)}
                  key={dependent.id}
                  params={{ id: shortChangesetId(dependent.id) || dependent.id }}
                  title={
                    dependent.title
                      ? `Dependent changeset ${dependent.id} — ${dependent.title}`
                      : `Dependent changeset ${dependent.id}`
                  }
                  to="/cs/$id"
                >
                  <span className="shrink-0">Dependent</span>
                  <span className="truncate font-mono">
                    {shortChangesetId(dependent.id) || dependent.id}
                  </span>
                </Link>
              ))}
              <span className={cn("contents", folded)}>
                <CopyLinkButton changesetId={changeset.id || ""} />
                <ChangesetMetaLine changeset={changeset} />
              </span>
            </div>
            <div className={cn("lg:block", showDetails ? "block" : "hidden")}>
              {changeset.description && !editing ? (
                <div className="mt-3 max-w-3xl text-sm leading-6 text-slate-700 dark:text-zinc-300 md:mt-4">
                  <MarkdownViewer source={changeset.description} />
                </div>
              ) : null}
              {canEditInfo && !changeset.description && !editing ? (
                <button
                  className="mt-3 text-xs font-medium text-slate-500 dark:text-zinc-400 underline-offset-2 hover:underline md:mt-4"
                  onClick={() => setEditing(true)}
                  type="button"
                >
                  Add a description
                </button>
              ) : null}
              {changeset.baseCommitId ? (
                <p
                  className="mt-3 font-mono text-xs text-slate-500 dark:text-zinc-400 md:mt-4"
                  title={changeset.baseCommitId}
                >
                  base {shortHash(changeset.baseCommitId)}
                </p>
              ) : null}
            </div>
          </div>

          {showActions ? (
            <div className="w-full shrink-0 lg:w-auto">
              <ReviewActions
                abandonPending={abandonPending}
                abandonReason={abandonReason}
                actionBusy={actionBusy}
                approvePending={approvePending}
                approveStackCount={approveStackCount}
                approveStackPending={approveStackPending}
                canAbandon={allowAbandon}
                canApprove={canApprove}
                canComment={canComment}
                canRequestChanges={canRequestChanges}
                canMerge={
                  Boolean(changeset.currentPatchsetId) &&
                  isMergeableStatus(changeset.status)
                }
                canSubmit={allowSubmit}
                key={changeset.id || ""}
                mergePending={mergePending}
                onAbandon={onAbandon}
                onAbandonReasonChange={onAbandonReasonChange}
                onApprove={onApprove}
                onApproveStack={onApproveStack}
                onMerge={onMerge}
                onSubmitReview={onSubmitReview}
                reviewPending={reviewPending}
                terminal={terminal}
              />
            </div>
          ) : null}
        </div>

        {changeset.submitBlockedReason ? (
          <div className="mt-2.5 rounded-md border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 px-3 py-2 text-xs text-amber-900 dark:text-amber-200 md:mt-3 md:text-sm">
            {displaySubmitBlockedReason(changeset.submitBlockedReason)}
          </div>
        ) : null}
        {actionError ? (
          <ErrorBox className="mt-4 md:mt-5" message={actionError} />
        ) : null}
      </div>
      {stack}
      {readiness}
      {patchsetCompare ? (
        <div className={cn("border-t border-slate-100 dark:border-zinc-800 px-3 py-2 md:px-5 md:py-2.5", folded)}>
          {patchsetCompare}
        </div>
      ) : null}
    </div>
  );
}