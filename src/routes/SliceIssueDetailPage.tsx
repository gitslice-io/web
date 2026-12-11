import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "@tanstack/react-router";
import { useEffect, useMemo, useState, type FormEvent } from "react";

import { useApi } from "../api/useApi";
import { useAppAuth } from "../auth/AppAuthProvider";
import { AuthorLabel } from "../components/AccountAvatar";
import { Breadcrumb } from "../components/Breadcrumb";
import { StatusBadge } from "../components/changesets/StatusBadge";
import { PageHeader } from "../components/PageHeader";
import { SliceNavBar } from "../components/slices/SliceNavBar";
import {
  SliceLoadingBlock,
  SliceNotice,
  getErrorMessage
} from "../components/slices/SlicePageParts";
import { MarkdownViewer } from "../components/source/MarkdownViewer";
import { Button } from "../components/ui/Button";
import { Input } from "../components/ui/Input";
import { cn } from "../lib/cn";
import { useSlicePermissions } from "../lib/permissions";
import { sliceBreadcrumbItems } from "../lib/sliceRoutes";
import { formatFullTime, formatRelativeTime } from "../lib/time";
import {
  issueCommentsKey,
  issueCommentsQuery,
  issueDetailQuery,
  issueKey,
  issuesSliceKeyPrefix
} from "../queries/issues";
import { sliceRefQuery } from "../queries/slices";
import { useSelection } from "../state/selection";
import { labelToneClass } from "./SliceIssuesPage";

export function SliceIssueDetailPage() {
  const api = useApi();
  const queryClient = useQueryClient();
  const { isLoaded, isSignedIn } = useAppAuth();
  const { accounts: viewerAccounts } = useSelection();
  const params = useParams({ from: "/publicApp/slices/$account/$slice/issues/$number" });
  const account = params.account ?? "";
  const slice = params.slice ?? "";
  const rawNumber = params.number ?? "";
  const issueNumber = /^\d+$/.test(rawNumber) ? Number(rawNumber) : Number.NaN;
  const validIssueNumber = Number.isSafeInteger(issueNumber) && issueNumber > 0;
  const sliceRef = useMemo(() => ({ account, slice }), [account, slice]);

  const [commentBody, setCommentBody] = useState("");
  const [commentError, setCommentError] = useState("");
  const [updateError, setUpdateError] = useState("");
  const [editingMeta, setEditingMeta] = useState(false);
  const [labelsInput, setLabelsInput] = useState("");
  const [assigneesInput, setAssigneesInput] = useState("");

  useEffect(() => {
    setCommentBody("");
    setCommentError("");
    setUpdateError("");
    setEditingMeta(false);
    setLabelsInput("");
    setAssigneesInput("");
  }, [account, slice, rawNumber]);

  const sliceQ = useQuery({
    ...sliceRefQuery(api, account, slice),
    enabled: Boolean(isLoaded && account && slice)
  });
  const slicePermissions = useSlicePermissions(sliceQ.data ?? sliceRef);
  const issueQ = useQuery({
    ...issueDetailQuery(api, account, slice, validIssueNumber ? issueNumber : 0),
    enabled: Boolean(isLoaded && account && slice && validIssueNumber)
  });
  const commentsQ = useQuery({
    ...issueCommentsQuery(api, account, slice, validIssueNumber ? issueNumber : 0),
    enabled: Boolean(isLoaded && account && slice && validIssueNumber)
  });

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: issueKey(account, slice, issueNumber) }),
      queryClient.invalidateQueries({ queryKey: issueCommentsKey(account, slice, issueNumber) }),
      queryClient.invalidateQueries({ queryKey: issuesSliceKeyPrefix(account, slice) })
    ]);
  };

  const commentMutation = useMutation({
    mutationFn: () =>
      api.createIssueComment({
        slice: sliceRef,
        number: String(issueNumber),
        body: commentBody.trim()
      }),
    onError: (err) => setCommentError(getErrorMessage(err)),
    onSuccess: async () => {
      setCommentBody("");
      setCommentError("");
      await invalidate();
    }
  });

  const updateMutation = useMutation({
    mutationFn: (patch: {
      assignees?: string[];
      labels?: string[];
      status?: "open" | "closed";
      updateAssignees?: boolean;
      updateLabels?: boolean;
    }) =>
      api.updateIssue({
        slice: sliceRef,
        number: String(issueNumber),
        status: patch.status,
        updateLabels: patch.updateLabels,
        labels: patch.labels,
        updateAssignees: patch.updateAssignees,
        assignees: patch.assignees
      }),
    onMutate: () => setUpdateError(""),
    onError: (err) => setUpdateError(getErrorMessage(err)),
    onSuccess: async () => {
      setUpdateError("");
      setEditingMeta(false);
      await invalidate();
    }
  });

  const issue = issueQ.data;
  const comments = commentsQ.data ?? [];
  const sliceCrumbs = sliceBreadcrumbItems(sliceRef, viewerAccounts);

  const canModifyIssue = Boolean(
    isSignedIn &&
      issue &&
      (slicePermissions.canReview ||
        viewerAccounts.some(
          (acc) => acc.toLowerCase() === (issue.authorUsername ?? "").toLowerCase()
        ))
  );

  const handleCommentSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!commentBody.trim()) return;
    setCommentError("");
    commentMutation.mutate();
  };

  const issueNumberLabel = validIssueNumber ? `#${issueNumber}` : rawNumber || "#";

  return (
    <section className="mx-auto w-full max-w-[100rem]">
      <PageHeader
        breadcrumb={
          <Breadcrumb
            items={[
              { label: "Home", to: "/" },
              ...sliceCrumbs,
              { label: "Issues", to: "/slices/$account/$slice/issues", params: { account, slice } },
              { label: issueNumberLabel }
            ]}
          />
        }
        title={
          <h1 className="truncate text-base font-semibold tracking-normal text-zinc-950 dark:text-zinc-50 sm:text-lg">
            {issue ? `${issue.title} #${issue.number}` : `Issue ${issueNumberLabel}`}
          </h1>
        }
      />

      <SliceNavBar
        account={account}
        active="issues"
        showSettings={slicePermissions.canAdmin}
        slice={slice}
      />

      {!validIssueNumber ? (
        <SliceNotice title="Invalid issue number" tone="error">
          Issue numbers must be positive integers.
        </SliceNotice>
      ) : !isLoaded || issueQ.isPending ? (
        <SliceLoadingBlock />
      ) : issueQ.isError || !issue ? (
        <SliceNotice title="Could not load issue" tone="error">
          {issueQ.error ? getErrorMessage(issueQ.error) : "Issue not found."}
        </SliceNotice>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_18rem]">
          <div className="min-w-0 space-y-4">
            {/* Issue header + description card */}
            <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-xs dark:border-zinc-800 dark:bg-zinc-900 sm:p-5">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold",
                    issue.status === "closed"
                      ? "border-violet-200 bg-violet-50 text-violet-800 dark:border-violet-900/60 dark:bg-violet-950/50 dark:text-violet-300"
                      : "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300"
                  )}
                >
                  <span
                    className={cn(
                      "h-1.5 w-1.5 rounded-full",
                      issue.status === "closed" ? "bg-violet-500" : "bg-emerald-500"
                    )}
                  />
                  {issue.status === "closed" ? "Closed" : "Open"}
                </span>
                <span className="font-mono text-xs text-slate-400 dark:text-zinc-500">
                  #{issue.number}
                </span>
                <span className="inline-flex items-center gap-1 text-xs text-slate-500 dark:text-zinc-400">
                  <span>opened by</span>
                  <AuthorLabel
                    className="font-semibold text-zinc-900 dark:text-zinc-100"
                    name={issue.authorUsername || issue.authorSubjectId || "unknown"}
                  />
                </span>
                {issue.createdAt ? (
                  <time
                    className="text-xs text-slate-500 dark:text-zinc-400"
                    dateTime={issue.createdAt}
                    title={formatFullTime(issue.createdAt)}
                  >
                    {formatRelativeTime(issue.createdAt)}
                  </time>
                ) : null}
              </div>

              <h2 className="mt-2.5 text-lg font-semibold text-zinc-950 dark:text-zinc-50">
                {issue.title}
              </h2>

              {issue.status === "closed" && issue.closedByChangesetId ? (
                <div className="mt-3 flex flex-wrap items-center gap-1.5 rounded-md border border-violet-200/80 bg-violet-50/70 px-3 py-2 text-xs text-violet-900 dark:border-violet-900/60 dark:bg-violet-950/35 dark:text-violet-200">
                  <span>Closed automatically by changeset</span>
                  <Link
                    className="font-mono font-semibold underline underline-offset-2"
                    params={{ id: issue.closedByChangesetHandle || issue.closedByChangesetId }}
                    to="/cs/$id"
                  >
                    {issue.closedByChangesetHandle || issue.closedByChangesetId}
                  </Link>
                </div>
              ) : null}

              <div className="mt-4 border-t border-slate-100 pt-4 text-sm leading-6 text-zinc-800 dark:border-zinc-800 dark:text-zinc-200">
                {issue.body ? (
                  <MarkdownViewer source={issue.body} />
                ) : (
                  <p className="italic text-slate-400 dark:text-zinc-500">No description provided.</p>
                )}
              </div>
            </div>

            {/* Discussion comments */}
            {comments.length > 0 ? (
              <div className="space-y-3">
                {comments.map((comment) => (
                  <div
                    className="rounded-lg border border-slate-200 bg-white p-4 shadow-2xs dark:border-zinc-800 dark:bg-zinc-900"
                    key={comment.id}
                  >
                    <div className="mb-2 flex items-center gap-2 text-xs text-slate-500 dark:text-zinc-400">
                      <AuthorLabel
                        className="font-semibold text-zinc-900 dark:text-zinc-100"
                        name={comment.authorUsername || comment.authorSubjectId || "unknown"}
                      />
                      {comment.createdAt ? (
                        <time
                          dateTime={comment.createdAt}
                          title={formatFullTime(comment.createdAt)}
                        >
                          {formatRelativeTime(comment.createdAt)}
                        </time>
                      ) : null}
                    </div>
                    <div className="text-sm leading-6 text-zinc-800 dark:text-zinc-200">
                      <MarkdownViewer source={comment.body} variant="compact" />
                    </div>
                  </div>
                ))}
              </div>
            ) : null}

            {/* Comment & Close/Reopen box */}
            {isSignedIn ? (
              <form
                className="rounded-lg border border-slate-200 bg-white p-4 shadow-xs dark:border-zinc-800 dark:bg-zinc-900"
                onSubmit={handleCommentSubmit}
              >
                <textarea
                  aria-label="Leave a comment"
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-zinc-950 outline-none focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50 dark:focus:ring-zinc-800"
                  onChange={(e) => setCommentBody(e.target.value)}
                  placeholder="Leave a comment (Markdown supported)..."
                  rows={3}
                  value={commentBody}
                />
                {commentError || updateError ? (
                  <p className="mt-1.5 text-xs text-rose-700 dark:text-rose-300" role="alert">
                    {commentError || updateError}
                  </p>
                ) : null}
                <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
                  {canModifyIssue ? (
                    <Button
                      disabled={updateMutation.isPending}
                      onClick={() =>
                        updateMutation.mutate({
                          status: issue.status === "closed" ? "open" : "closed"
                        })
                      }
                      size="sm"
                      type="button"
                      variant="secondary"
                    >
                      {issue.status === "closed" ? "Reopen issue" : "Close issue"}
                    </Button>
                  ) : null}
                  <Button
                    disabled={commentMutation.isPending || !commentBody.trim()}
                    size="sm"
                    type="submit"
                    variant="primary"
                  >
                    {commentMutation.isPending ? "Posting..." : "Comment"}
                  </Button>
                </div>
              </form>
            ) : null}
          </div>

          {/* Right sidebar: labels, assignees, linked changesets */}
          <aside className="space-y-4">
            <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-2xs dark:border-zinc-800 dark:bg-zinc-900">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-zinc-400">
                  Details
                </h3>
                {canModifyIssue && !editingMeta ? (
                  <button
                    className="text-xs font-medium text-sky-700 hover:underline dark:text-sky-300"
                    onClick={() => {
                      setLabelsInput((issue.labels ?? []).join(", "));
                      setAssigneesInput((issue.assignees ?? []).join(", "));
                      setUpdateError("");
                      setEditingMeta(true);
                    }}
                    type="button"
                  >
                    Edit
                  </button>
                ) : null}
              </div>

              {editingMeta ? (
                <div className="space-y-2.5">
                  <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400">
                    Labels
                    <Input
                      className="mt-1"
                      onChange={(e) => setLabelsInput(e.target.value)}
                      placeholder="bug, ui"
                      size="sm"
                      value={labelsInput}
                    />
                  </label>
                  <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400">
                    Assignees
                    <Input
                      className="mt-1"
                      onChange={(e) => setAssigneesInput(e.target.value)}
                      placeholder="alice, bob"
                      size="sm"
                      value={assigneesInput}
                    />
                  </label>
                  {updateError ? (
                    <p className="text-xs text-rose-700 dark:text-rose-300" role="alert">
                      {updateError}
                    </p>
                  ) : null}
                  <div className="flex justify-end gap-2 pt-1">
                    <Button
                      onClick={() => {
                        setUpdateError("");
                        setEditingMeta(false);
                      }}
                      size="xs"
                      type="button"
                      variant="secondary"
                    >
                      Cancel
                    </Button>
                    <Button
                      disabled={updateMutation.isPending}
                      onClick={() =>
                        updateMutation.mutate({
                          updateLabels: true,
                          labels: labelsInput
                            .split(",")
                            .map((s) => s.trim())
                            .filter(Boolean),
                          updateAssignees: true,
                          assignees: assigneesInput
                            .split(",")
                            .map((s) => s.trim().replace(/^@/, ""))
                            .filter(Boolean)
                        })
                      }
                      size="xs"
                      type="button"
                      variant="primary"
                    >
                      Save
                    </Button>
                  </div>
                </div>
              ) : (
                <dl className="space-y-3 text-xs">
                  <div>
                    <dt className="mb-1 text-slate-500 dark:text-zinc-400">Labels</dt>
                    <dd className="flex flex-wrap gap-1.5">
                      {(issue.labels ?? []).length > 0 ? (
                        (issue.labels ?? []).map((label) => (
                          <span
                            className={cn(
                              "rounded-full border px-2 py-0.5 text-[11px] font-medium",
                              labelToneClass(label)
                            )}
                            key={label}
                          >
                            {label}
                          </span>
                        ))
                      ) : (
                        <span className="text-slate-400 dark:text-zinc-500">None</span>
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="mb-1 text-slate-500 dark:text-zinc-400">Assignees</dt>
                    <dd className="flex flex-wrap gap-1.5">
                      {(issue.assignees ?? []).length > 0 ? (
                        (issue.assignees ?? []).map((name) => (
                          <AuthorLabel
                            className="font-medium text-zinc-800 dark:text-zinc-200"
                            key={name}
                            name={name}
                          />
                        ))
                      ) : (
                        <span className="text-slate-400 dark:text-zinc-500">Unassigned</span>
                      )}
                    </dd>
                  </div>
                </dl>
              )}
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-2xs dark:border-zinc-800 dark:bg-zinc-900">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-zinc-400">
                Linked changesets
              </h3>
              {(issue.linkedChangesets ?? []).length > 0 ? (
                <ul className="space-y-2 text-xs">
                  {(issue.linkedChangesets ?? []).map((cs) => (
                    <li
                      className="rounded-md border border-slate-100 bg-slate-50/70 p-2 dark:border-zinc-800 dark:bg-zinc-950/60"
                      key={cs.changesetId}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <Link
                          className="font-mono font-semibold text-sky-700 hover:underline dark:text-sky-300"
                          params={{ id: cs.handle || cs.changesetId || "" }}
                          to="/cs/$id"
                        >
                          {cs.handle || cs.changesetId}
                        </Link>
                        <StatusBadge status={cs.status} />
                      </div>
                      <p className="mt-1 line-clamp-2 text-zinc-800 dark:text-zinc-200">
                        {cs.title}
                      </p>
                      <span className="mt-1 inline-block text-[10px] font-medium uppercase tracking-wide text-slate-500 dark:text-zinc-400">
                        {cs.relation === "fixes" ? "Auto-closes on submit" : "Mentioned"}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs leading-5 text-slate-500 dark:text-zinc-400">
                  Include <code className="font-mono text-zinc-700 dark:text-zinc-300">Fixes #{issue.number}</code> in a changeset title or description to link and auto-close this issue on submit.
                </p>
              )}
            </div>
          </aside>
        </div>
      )}
    </section>
  );
}
