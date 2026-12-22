import { useState, type FormEvent } from "react";
import { ModalDialog } from "../../components/ui/ModalDialog";
import { cn } from "../../lib/cn";
import { dangerButtonClass } from "./status";
import { MoreActionsMenu } from "./MoreActionsMenu";

export type ReviewVerdict = "approved" | "changes_requested" | "commented";

export function ReviewActions({
  abandonPending,
  abandonReason,
  actionBusy,
  approvePending = false,
  approveStackCount = 0,
  approveStackPending = false,
  canAbandon = true,
  canApprove = false,
  canComment = false,
  canMerge,
  canRequestChanges,
  canSubmit = true,
  mergePending,
  onAbandon,
  onAbandonReasonChange,
  onApprove,
  onApproveStack,
  onMerge,
  onSubmitReview,
  reviewPending = false,
  terminal
}: {
  abandonPending: boolean;
  abandonReason: string;
  actionBusy: boolean;
  approvePending?: boolean;
  approveStackCount?: number;
  approveStackPending?: boolean;
  canAbandon?: boolean;
  canApprove?: boolean;
  canComment?: boolean;
  canMerge: boolean;
  canRequestChanges?: boolean;
  canSubmit?: boolean;
  mergePending: boolean;
  onAbandon(event: FormEvent<HTMLFormElement>): void;
  onAbandonReasonChange(value: string): void;
  onApprove?(): void;
  onApproveStack?(): void;
  onMerge(): void;
  onSubmitReview?(input: { body: string; verdict: ReviewVerdict }): Promise<void>;
  reviewPending?: boolean;
  terminal: boolean;
}) {
  const allowRequestChanges = canRequestChanges ?? canApprove;
  const defaultVerdict: ReviewVerdict = allowRequestChanges
    ? "changes_requested"
    : canApprove
      ? "approved"
      : "commented";
  const [reviewOpen, setReviewOpen] = useState(false);
  const [verdict, setVerdict] = useState<ReviewVerdict>(defaultVerdict);
  const [reviewBody, setReviewBody] = useState("");
  const [reviewError, setReviewError] = useState("");

  const showApprove = Boolean(!terminal && canApprove && onApprove);
  const showReviewMenu = Boolean(
    !terminal && (canApprove || allowRequestChanges || canComment) && onSubmitReview
  );
  const showApproveStack = Boolean(!terminal && approveStackCount > 0 && onApproveStack);
  const showAbandon = !terminal && canAbandon;
  if (!canSubmit && !showApprove && !showReviewMenu && !showApproveStack && !showAbandon) {
    return null;
  }

  const handleReviewSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!onSubmitReview) return;
    if (verdict === "commented" && !reviewBody.trim()) {
      setReviewError("Add a summary comment.");
      return;
    }
    setReviewError("");
    try {
      await onSubmitReview({ verdict, body: reviewBody.trim() });
      setReviewBody("");
      setReviewOpen(false);
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : "Could not submit review.");
    }
  };

  return (
    <div className="relative flex flex-wrap items-center gap-1.5 sm:gap-2 lg:justify-end">
      {showApprove ? (
        <button
          className="h-8 rounded-md border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-1.5 text-xs font-semibold text-emerald-900 dark:text-emerald-200 transition hover:bg-emerald-100 dark:hover:bg-emerald-950/70 active:translate-y-px disabled:cursor-not-allowed disabled:opacity-60"
          disabled={actionBusy || reviewPending}
          onClick={onApprove}
          type="button"
        >
          {approvePending ? "Approving..." : "Approve"}
        </button>
      ) : null}

      {showReviewMenu ? (
        <>
          <button
            aria-expanded={reviewOpen}
            aria-haspopup="dialog"
            className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 hover:text-zinc-950 disabled:cursor-not-allowed disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            disabled={actionBusy || reviewPending}
            onClick={() => {
              setVerdict(defaultVerdict);
              setReviewError("");
              setReviewOpen(true);
            }}
            type="button"
          >
            <span>Review</span>
          </button>

          <ModalDialog
            closeLabel="Close"
            maxWidthClassName="max-w-md"
            onClose={() => setReviewOpen(false)}
            open={reviewOpen}
            title="Finish review"
          >
            <form className="space-y-3 p-4" onSubmit={(e) => void handleReviewSubmit(e)}>
              <textarea
                aria-label="Review summary"
                className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-sm text-zinc-950 outline-none focus:border-sky-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50 sm:text-xs"
                onChange={(e) => setReviewBody(e.target.value)}
                placeholder="Leave a review summary (Markdown supported)..."
                rows={4}
                value={reviewBody}
              />
              <div className="space-y-1.5 text-xs">
                {canApprove ? (
                  <label className="flex cursor-pointer items-start gap-2 rounded-md border border-transparent px-1.5 py-1.5 hover:bg-slate-50 dark:hover:bg-zinc-800/60">
                    <input
                      checked={verdict === "approved"}
                      className="mt-0.5 accent-emerald-600"
                      name="review-verdict"
                      onChange={() => setVerdict("approved")}
                      type="radio"
                    />
                    <span>
                      <span className="block font-medium text-emerald-800 dark:text-emerald-300">
                        Approve
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-zinc-400">
                        Approve current patchset for submission. Code review approval does not unlock CI secrets.
                      </span>
                    </span>
                  </label>
                ) : null}
                {allowRequestChanges ? (
                  <label className="flex cursor-pointer items-start gap-2 rounded-md border border-transparent px-1.5 py-1.5 hover:bg-slate-50 dark:hover:bg-zinc-800/60">
                    <input
                      checked={verdict === "changes_requested"}
                      className="mt-0.5 accent-rose-600"
                      name="review-verdict"
                      onChange={() => setVerdict("changes_requested")}
                      type="radio"
                    />
                    <span>
                      <span className="block font-medium text-rose-800 dark:text-rose-300">
                        Request changes
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-zinc-400">
                        Flag required feedback and revoke your approval
                      </span>
                    </span>
                  </label>
                ) : null}
                <label className="flex cursor-pointer items-start gap-2 rounded-md border border-transparent px-1.5 py-1.5 hover:bg-slate-50 dark:hover:bg-zinc-800/60">
                  <input
                    checked={verdict === "commented"}
                    className="mt-0.5 accent-sky-600"
                    name="review-verdict"
                    onChange={() => setVerdict("commented")}
                    type="radio"
                  />
                  <span>
                    <span className="block font-medium text-zinc-900 dark:text-zinc-100">
                      Comment
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-zinc-400">
                      General feedback without explicit approval
                    </span>
                  </span>
                </label>
              </div>
              {reviewError ? (
                <p className="text-xs text-rose-700 dark:text-rose-300">{reviewError}</p>
              ) : null}
              <div className="flex justify-end gap-2 border-t border-slate-200 pt-3 dark:border-zinc-800">
                <button
                  className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
                  disabled={reviewPending}
                  onClick={() => setReviewOpen(false)}
                  type="button"
                >
                  Cancel
                </button>
                <button
                  className={cn(
                    "rounded-md px-3 py-1.5 text-xs font-semibold text-white transition disabled:opacity-60",
                    verdict === "changes_requested"
                      ? "bg-rose-600 hover:bg-rose-700"
                      : verdict === "approved"
                        ? "bg-emerald-600 hover:bg-emerald-700"
                        : "bg-zinc-950 hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950"
                  )}
                  disabled={reviewPending}
                  type="submit"
                >
                  {reviewPending
                    ? "Submitting..."
                    : verdict === "changes_requested"
                      ? "Request changes"
                      : verdict === "approved"
                        ? "Approve"
                        : "Submit comment"}
                </button>
              </div>
            </form>
          </ModalDialog>
        </>
      ) : null}

      {canSubmit ? (
        <button
          className="h-8 rounded-md bg-zinc-950 dark:bg-zinc-100 px-3 py-2 text-xs font-medium text-white dark:text-zinc-950 transition hover:bg-zinc-800 dark:hover:bg-white active:translate-y-px disabled:cursor-not-allowed disabled:opacity-60"
          disabled={actionBusy || terminal || !canMerge}
          onClick={onMerge}
          type="button"
        >
          {mergePending ? "Submitting..." : "Submit"}
        </button>
      ) : null}

      {showAbandon || showApproveStack ? (
        <MoreActionsMenu disabled={actionBusy} label="More changeset actions">
          {showApproveStack ? (
            <button
              className="h-8 w-full rounded-md border border-emerald-300 dark:border-emerald-800 bg-white dark:bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-emerald-900 dark:text-emerald-200 transition hover:bg-emerald-50 dark:hover:bg-emerald-950/50 active:translate-y-px disabled:cursor-not-allowed disabled:opacity-60"
              disabled={actionBusy}
              onClick={onApproveStack}
              type="button"
            >
              {approveStackPending ? "Approving stack..." : `Approve stack (${approveStackCount})`}
            </button>
          ) : null}
          {showAbandon ? (
            <form className={cn("space-y-2", showApproveStack && "mt-3 border-t border-slate-200 pt-3 dark:border-zinc-800")} onSubmit={onAbandon}>
              <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400">
                Abandon changeset
                <input
                  className="mt-1 h-9 w-full rounded-md border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 text-sm text-zinc-950 dark:text-zinc-50 outline-none transition placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200 dark:focus:ring-zinc-700 disabled:cursor-not-allowed disabled:bg-slate-100 dark:disabled:bg-zinc-800"
                  disabled={actionBusy}
                  onChange={(event) => onAbandonReasonChange(event.target.value)}
                  placeholder="Optional reason"
                  value={abandonReason}
                />
              </label>
              <button
                className={cn(dangerButtonClass, "w-full justify-center")}
                disabled={actionBusy}
                type="submit"
              >
                {abandonPending ? "Abandoning..." : "Abandon"}
              </button>
            </form>
          ) : null}
        </MoreActionsMenu>
      ) : null}
    </div>
  );
}
