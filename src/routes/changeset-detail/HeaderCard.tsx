import { Suspense, lazy, useEffect, useId, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";

import type { Changeset, ChangesetLinkedIssue } from "../../api/types";
import { safeDetailsUrl } from "../../lib/checkStatus";
import { cn } from "../../lib/cn";
import { shortChangesetId, shortHash } from "../../lib/objectId";
import { formatDateTime, formatRelativeTime } from "../../lib/time";
import { displaySubmitBlockedReason } from "../stackPageUtils";
import { ChangesetMetaLine } from "../../components/changesets/ChangesetMetaLine";
import { StatusBadge } from "../../components/changesets/StatusBadge";
import { CopyButton } from "../../components/ui/CopyButton";
import { isMergeableStatus, isPublishing } from "./status";
import { ApprovalStatusBadge } from "./ApprovalStatusBadge";
import type { ApprovalSummary } from "./approvalSummary";
import { ChangesetDescription } from "./ChangesetDescription";
import { ErrorBox } from "./ErrorBox";
import { HeaderOptionsMenu } from "./HeaderOptionsMenu";
import { ReviewActions, type ReviewVerdict } from "./ReviewActions";
import { changesetLabel } from "./status";

const LINK_CHIP_CLASS =
  "inline-flex max-w-[12rem] items-center gap-1 truncate rounded border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-1.5 py-0.5 font-medium text-slate-600 dark:text-zinc-400 transition hover:border-slate-300 dark:hover:border-zinc-700 hover:text-zinc-950 dark:hover:text-zinc-50 md:max-w-[14rem]";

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
  onDismissActionError,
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
  onDismissActionError?(): void;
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
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    setEditing(false);
  }, [changeset.id]);
  const canEditInfo =
    Boolean(onSaveInfo) && (changeset.status || "draft").toLowerCase() === "draft";
  const publishing = isPublishing(changeset.status);
  const idLabel = changesetLabel(changeset);
  const shareId = shortChangesetId(changeset.id || "");
  const shareUrl = shareId
    ? typeof window !== "undefined"
      ? `${window.location.origin}/cs/${shareId}`
      : `/cs/${shareId}`
    : undefined;
  const baseCommit = changeset.baseCommitId
    ? { full: changeset.baseCommitId, short: shortHash(changeset.baseCommitId) }
    : undefined;
  const activityAt = changeset.updatedAt || changeset.createdAt || "";
  const externalPr = changeset.externalPr;

  return (
    <div className="rounded-lg border border-slate-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
      <div className="px-3 py-2.5 md:px-4 md:py-3">
        {publishing ? (
          <div className="mb-2 flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
            <span
              aria-hidden="true"
              className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-amber-500"
            />
            Submitting changeset…
          </div>
        ) : null}
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-start lg:justify-between lg:gap-4">
          <div className="min-w-0 flex-1">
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
            <div className={cn("flex items-start gap-2", editing && "hidden")}>
              <h1
                className="min-w-0 flex-1 break-words text-base font-semibold leading-snug tracking-tight text-zinc-950 dark:text-zinc-50 sm:text-lg"
                title={changeset.title || "Untitled changeset"}
              >
                {changeset.title || "Untitled changeset"}
              </h1>
              <div className="-mr-1 -mt-0.5 shrink-0">
                <HeaderOptionsMenu
                  baseCommit={baseCommit}
                  changesetId={idLabel}
                  onEdit={canEditInfo ? () => setEditing(true) : undefined}
                  shareUrl={shareUrl}
                />
              </div>
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-zinc-400">
              <StatusBadge status={changeset.status} />
              {conversationBadge}
              {externalPr && (externalPr.number || externalPr.url) ? (
                <ExternalPrChip externalPr={externalPr} />
              ) : null}
              {approvalSummary && !terminal && !readiness ? (
                <ApprovalStatusBadge
                  className={approvalSummary.badgeTone === "none" ? "max-lg:hidden" : undefined}
                  summary={approvalSummary}
                />
              ) : null}
              {idLabel ? (
                <CopyButton
                  ariaLabel={`Copy changeset ID ${idLabel}`}
                  className="inline-flex items-center gap-1 rounded px-0.5 font-mono text-slate-600 transition hover:text-zinc-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:text-zinc-300 dark:hover:text-zinc-50"
                  copiedAnnouncement="Changeset ID copied"
                  resetMs={1500}
                  title="Copy changeset ID"
                  value={idLabel}
                  variant="unstyled"
                >
                  {(status) => (
                    <>
                      <span>{idLabel}</span>
                      <CopyGlyph copied={status === "copied"} />
                    </>
                  )}
                </CopyButton>
              ) : null}
              <ChangesetMetaLine changeset={changeset} />
              {activityAt ? (
                <time dateTime={activityAt} title={formatDateTime(activityAt)}>
                  {formatRelativeTime(activityAt)}
                </time>
              ) : null}
              {changeset.parentChangesetId ? (
                <Link
                  className={LINK_CHIP_CLASS}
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
                  className={LINK_CHIP_CLASS}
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
            </div>
            {changeset.description && !editing ? (
              <ChangesetDescription source={changeset.description} />
            ) : null}
            {canEditInfo && !changeset.description && !editing ? (
              <button
                className="mt-1.5 text-xs font-medium text-slate-500 underline-offset-2 hover:text-zinc-900 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:text-zinc-400 dark:hover:text-zinc-100"
                onClick={() => setEditing(true)}
                type="button"
              >
                Add a description
              </button>
            ) : null}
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

        {changeset.linkedIssues && changeset.linkedIssues.length > 0 ? (
          <LinkedIssuesStrip
            authoringSlice={changeset.authoringSlice}
            issues={changeset.linkedIssues}
          />
        ) : null}

        {changeset.submitBlockedReason ? (
          <div className="mt-2 flex items-center gap-2 rounded-md border border-amber-200/80 bg-amber-50/80 px-2.5 py-1.5 text-xs font-medium text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
            <span
              aria-hidden="true"
              className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500"
            />
            <span>{displaySubmitBlockedReason(changeset.submitBlockedReason)}</span>
          </div>
        ) : null}
        {actionError ? (
          <ErrorBox className="mt-2.5" message={actionError} onDismiss={onDismissActionError} />
        ) : null}
      </div>
      {stack}
      {readiness}
      {patchsetCompare ? (
        <div className="border-t border-slate-100 px-3 py-1.5 dark:border-zinc-800 md:px-4 md:py-2">
          {patchsetCompare}
        </div>
      ) : null}
    </div>
  );
}

function LinkedIssuesStrip({
  authoringSlice,
  issues
}: {
  authoringSlice?: Changeset["authoringSlice"];
  issues: ChangesetLinkedIssue[];
}) {
  const headingId = useId();
  return (
    <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2 dark:border-zinc-800/80">
      <span
        className="text-xs font-medium text-slate-500 dark:text-zinc-400"
        id={headingId}
      >
        Linked issues
      </span>
      <ul
        aria-labelledby={headingId}
        className="flex flex-wrap items-center gap-1.5"
        role="list"
      >
        {issues.map((issue, index) => {
          const account = issue.slice?.account || authoringSlice?.account || "";
          const slice = issue.slice?.slice || authoringSlice?.slice || "";
          const number = issue.number ? String(issue.number) : "";
          const sameSlice =
            !authoringSlice?.account ||
            !authoringSlice?.slice ||
            (account === authoringSlice.account && slice === authoringSlice.slice);
          const refLabel = sameSlice
            ? `#${number}`
            : `${account}/${slice}#${number}`;
          const isClosed = (issue.status || "").toLowerCase() === "closed";
          const statusLabel = isClosed ? "closed" : "open";
          const isFixes = (issue.relation || "").toLowerCase() === "fixes";
          const title = issue.title || "";
          const tooltip = [
            isFixes ? "Fixes" : "",
            refLabel,
            title ? `— ${title}` : "",
            `(${statusLabel})`
          ]
            .filter(Boolean)
            .join(" ");
          const chipClass =
            "inline-flex min-h-6 max-w-full items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50/70 px-2 py-0.5 text-xs text-zinc-700 transition hover:border-slate-300 hover:bg-white hover:text-zinc-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-1 dark:border-zinc-800 dark:bg-zinc-950/50 dark:text-zinc-300 dark:hover:border-zinc-700 dark:hover:bg-zinc-900 dark:hover:text-zinc-50 dark:focus-visible:ring-offset-zinc-900";
          const content = (
            <>
              <span
                aria-hidden="true"
                className={cn(
                  "inline-block size-1.5 shrink-0 rounded-full",
                  isClosed ? "bg-violet-500" : "bg-emerald-500"
                )}
              />
              {isFixes ? (
                <span
                  className={cn(
                    "shrink-0 rounded px-1 py-px text-[10px] font-semibold uppercase tracking-wide",
                    isClosed
                      ? "bg-violet-100 text-violet-800 dark:bg-violet-950/60 dark:text-violet-300"
                      : "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                  )}
                >
                  Fixes
                </span>
              ) : null}
              <span className="shrink-0 font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                {refLabel}
              </span>
              {title ? (
                <span className="max-w-[13rem] truncate sm:max-w-[20rem]">
                  {title}
                </span>
              ) : null}
              <span className="shrink-0 text-[11px] text-slate-500 dark:text-zinc-400">
                {statusLabel}
              </span>
            </>
          );
          const key = issue.issueId || `${account}/${slice}#${number}-${index}`;
          return (
            <li className="min-w-0 max-w-full" key={key}>
              {account && slice && number ? (
                <Link
                  className={chipClass}
                  params={{ account, number, slice }}
                  title={tooltip}
                  to="/slices/$account/$slice/issues/$number"
                >
                  {content}
                </Link>
              ) : (
                <span className={chipClass} title={tooltip}>
                  {content}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

type ExternalPr = NonNullable<Changeset["externalPr"]>;

function ExternalPrChip({ externalPr }: { externalPr: ExternalPr }) {
  const label = `GitHub PR${externalPr.number ? ` #${externalPr.number}` : ""}`;
  const state = externalPr.state || "open";
  const safePrUrl = safeDetailsUrl(externalPr.url);
  const chipClass =
    "inline-flex items-center gap-1.5 rounded border border-slate-200 bg-white px-1.5 py-0.5 font-medium text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300";
  if (!safePrUrl) {
    return (
      <span className={chipClass}>
        {label} ({state})
      </span>
    );
  }
  return (
    <a
      className={cn(chipClass, "transition hover:border-slate-300 hover:text-zinc-950 dark:hover:border-zinc-600 dark:hover:text-zinc-50")}
      href={safePrUrl}
      rel="noopener noreferrer"
      target="_blank"
      title={`GitHub Pull Request #${externalPr.number || ""} (${state})`}
    >
      <span
        aria-hidden="true"
        className={cn(
          "inline-block size-1.5 rounded-full",
          state === "merged" ? "bg-purple-500" : state === "closed" ? "bg-rose-500" : "bg-emerald-500"
        )}
      />
      <span>{label}</span>
      <span className="text-slate-500 dark:text-zinc-400">({state})</span>
    </a>
  );
}

function CopyGlyph({ copied }: { copied: boolean }) {
  return copied ? (
    <svg
      aria-hidden="true"
      className="size-3 text-emerald-600 dark:text-emerald-400"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2.25"
      viewBox="0 0 24 24"
    >
      <polyline points="20 6 9 17 4 12" />
    </svg>
  ) : (
    <svg
      aria-hidden="true"
      className="size-3 opacity-60"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      viewBox="0 0 24 24"
    >
      <rect height="13" rx="2" width="13" x="9" y="9" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </svg>
  );
}
