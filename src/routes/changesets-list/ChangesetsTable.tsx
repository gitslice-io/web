import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";

import type { Changeset } from "../../api/types";
import type { ApiClient } from "../../api/useApi";
import { AuthorLabel } from "../../components/AccountAvatar";
import { ChangesetMetaLine } from "../../components/changesets/ChangesetMetaLine";
import { StatusBadge } from "../../components/changesets/StatusBadge";
import { Timestamp } from "../../components/Timestamp";
import type { StatusTab } from "../../lib/changesetFilters";
import { isMergeableStatus, mergeErrorMessage } from "../../lib/changesetStatus";
import { safeDetailsUrl } from "../../lib/checkStatus";
import { cn } from "../../lib/cn";
import { changesetLabel, shortChangesetId } from "../../lib/objectId";
import {
  accountChangesetsListKeyPrefix,
  allChangesetsListKeyPrefix,
  changesetsListKeyPrefix
} from "../../queries/changesets";
import { workInboxKeyPrefix } from "../../queries/inbox";
import { notificationsKeyPrefix } from "../../queries/notifications";
import { displaySubmitBlockedReason } from "../stackPageUtils";
import {
  evaluateListTriage,
  type ListApprovalPill,
  type ListChecksPill,
  type ListTriageInfo
} from "./changesetListReadiness";

// The key every variant of the list shares, to refresh them all at once.
export type ChangesetsQueryKey = readonly ["changesets", string, string];

export function ChangesetsTable({
  api,
  submittable,
  changesets,
  onSelectSlice,
  queryKey,
  selectedAccount,
  showSliceBadge = false,
  tab = "open",
  triageById,
  viewer
}: {
  api: ApiClient;
  submittable: ReadonlySet<Changeset>;
  changesets: Changeset[];
  onSelectSlice?(sliceRef: string): void;
  queryKey: ChangesetsQueryKey;
  selectedAccount?: string;
  showSliceBadge?: boolean;
  tab?: StatusTab;
  triageById?: ReadonlyMap<string, ListTriageInfo>;
  viewer?: { account?: string; subjectId?: string };
}) {
  return (
    <div className="overflow-hidden rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-sm shadow-slate-200/50 dark:shadow-black/50">
      <div className="overflow-x-auto">
        <table className="w-full divide-y divide-slate-200 dark:divide-zinc-800 text-left text-sm">
          <thead className="hidden bg-slate-50 dark:bg-zinc-950 text-xs font-medium text-slate-500 dark:text-zinc-400 sm:table-header-group">
            <tr>
              <th className="px-3 py-3 sm:px-4">Changeset</th>
              <th className="hidden px-3 py-3 sm:table-cell sm:px-4">Checks &amp; review</th>
              <th className="hidden px-4 py-3 md:table-cell">Author</th>
              <th className="hidden px-4 py-3 lg:table-cell">Updated</th>
              {submittable.size > 0 ? (
                <th className="hidden px-3 py-3 text-right sm:table-cell sm:px-4">Actions</th>
              ) : null}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-zinc-800">
            {changesets.map((changeset) => {
              const key = changeset.id || String(changeset.number ?? "");
              const triage =
                (changeset.id ? triageById?.get(changeset.id) : undefined) ??
                evaluateListTriage(changeset, viewer);
              return (
                <ChangesetRow
                  api={api}
                  canSubmit={submittable.has(changeset)}
                  showActions={submittable.size > 0}
                  changeset={changeset}
                  key={key}
                  onSelectSlice={onSelectSlice}
                  queryKey={queryKey}
                  selectedAccount={selectedAccount}
                  showSliceBadge={showSliceBadge}
                  tab={tab}
                  triage={triage}
                />
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function showStatusBadgeForRow(status: string | undefined, tab: StatusTab): boolean {
  const normalized = (status || "").toLowerCase();
  if (tab === "open") {
    // Every open changeset defaults to "draft"/"open", so only call out
    // non-default states like "pending_publish" ("Publishing").
    return normalized !== "" && normalized !== "draft" && normalized !== "open";
  }
  return true;
}

function ChecksPill({ pill }: { pill: ListChecksPill }) {
  const toneClass =
    pill.tone === "passed"
      ? "text-emerald-700 dark:text-emerald-300"
      : pill.tone === "failed"
        ? "text-rose-700 dark:text-rose-300"
        : pill.tone === "running"
          ? "text-amber-800 dark:text-amber-200"
          : "text-slate-600 dark:text-zinc-300";

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-xs font-medium leading-4 whitespace-nowrap",
        toneClass
      )}
      title={pill.title}
    >
      {pill.tone === "passed" ? (
        <span aria-hidden="true">✓</span>
      ) : pill.tone === "failed" ? (
        <span aria-hidden="true">✕</span>
      ) : pill.tone === "running" ? (
        <span
          aria-hidden="true"
          className="h-1.5 w-1.5 rounded-full bg-amber-500 animate-pulse dark:bg-amber-400"
        />
      ) : (
        <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-slate-400 dark:bg-zinc-500" />
      )}
      <span>{pill.label}</span>
    </span>
  );
}

function ApprovalPill({ pill }: { pill: ListApprovalPill }) {
  const toneClass =
    pill.tone === "met" || pill.tone === "approved"
      ? "text-emerald-700 dark:text-emerald-300"
      : pill.tone === "changes_requested"
        ? "text-rose-700 dark:text-rose-300"
        : "text-amber-800 dark:text-amber-200";

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-xs font-medium leading-4 whitespace-nowrap",
        toneClass
      )}
      title={pill.title}
    >
      {pill.tone === "met" || pill.tone === "approved" ? (
        <span aria-hidden="true">✓</span>
      ) : pill.tone === "changes_requested" ? (
        <span aria-hidden="true">✕</span>
      ) : null}
      <span>{pill.label}</span>
    </span>
  );
}

function ContextChips({ changeset }: { changeset: Changeset }) {
  const patchsetNum = Number(changeset.currentPatchsetNumber ?? 0);
  const isStacked = Boolean(changeset.parentChangesetId) || Number(changeset.stackDepth ?? 0) > 0;
  const externalPr = changeset.externalPr;
  const prUrl = safeDetailsUrl(externalPr?.url);
  const unresolvedThreads = changeset.unresolvedThreadCount ?? 0;

  if (patchsetNum <= 1 && !isStacked && !externalPr?.number && unresolvedThreads <= 0) {
    return null;
  }

  return (
    <>
      {unresolvedThreads > 0 ? (
        <span
          className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium leading-4 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/45 dark:text-amber-200"
          title={`${unresolvedThreads} unresolved review ${unresolvedThreads === 1 ? "thread" : "threads"}`}
        >
          {unresolvedThreads} {unresolvedThreads === 1 ? "comment" : "comments"}
        </span>
      ) : null}
      {patchsetNum > 1 ? (
        <span
          className="font-mono text-[11px] text-slate-500 dark:text-zinc-400"
          title={`Revision v${patchsetNum}`}
        >
          v{patchsetNum}
        </span>
      ) : null}
      {isStacked ? (
        <span
          className="inline-flex items-center rounded-full border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[10px] font-medium leading-4 text-sky-800 dark:border-sky-800/70 dark:bg-sky-950/45 dark:text-sky-300"
          title="Part of a changeset stack"
        >
          Stacked
        </span>
      ) : null}
      {externalPr?.number ? (
        prUrl ? (
          <a
            className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium leading-4 text-slate-700 transition hover:border-slate-300 hover:text-zinc-950 dark:border-zinc-700 dark:bg-zinc-800/70 dark:text-zinc-300 dark:hover:text-zinc-50"
            href={prUrl}
            rel="noreferrer"
            target="_blank"
            title={`GitHub PR #${externalPr.number} (${externalPr.state || "open"})`}
          >
            PR #{externalPr.number}
          </a>
        ) : (
          <span className="text-[11px] text-slate-500 dark:text-zinc-400">
            PR #{externalPr.number}
          </span>
        )
      ) : null}
    </>
  );
}

function ChangesetRow({
  api,
  canSubmit,
  showActions,
  changeset,
  onSelectSlice,
  queryKey,
  selectedAccount,
  showSliceBadge,
  tab,
  triage
}: {
  api: ApiClient;
  canSubmit: boolean;
  showActions: boolean;
  changeset: Changeset;
  onSelectSlice?(sliceRef: string): void;
  queryKey: ChangesetsQueryKey;
  selectedAccount?: string;
  showSliceBadge?: boolean;
  tab: StatusTab;
  triage: ListTriageInfo;
}) {
  const queryClient = useQueryClient();
  const changesetId = changeset.id ?? "";
  const detailId = shortChangesetId(changesetId) || changesetId;
  const label = changesetLabel(changeset);
  const mergeable = isMergeableStatus(changeset.status);
  const showStatus = showStatusBadgeForRow(changeset.status, tab);
  const [rowError, setRowError] = useState("");
  const sliceAccount = changeset.authoringSlice?.account?.trim() ?? "";
  const sliceSlug = changeset.authoringSlice?.slice?.trim() ?? "";
  const sliceRefStr = sliceAccount && sliceSlug ? `${sliceAccount}/${sliceSlug}` : "";
  const sliceBadgeLabel =
    sliceRefStr && selectedAccount && sliceAccount === selectedAccount ? sliceSlug : sliceRefStr;

  const invalidateList = async () => {
    const tasks: Promise<unknown>[] = [
      queryClient.invalidateQueries({ queryKey }),
      queryClient.invalidateQueries({ queryKey: allChangesetsListKeyPrefix }),
      queryClient.invalidateQueries({ queryKey: workInboxKeyPrefix }),
      queryClient.invalidateQueries({ queryKey: notificationsKeyPrefix })
    ];
    if (sliceAccount && sliceSlug) {
      tasks.push(
        queryClient.invalidateQueries({
          queryKey: changesetsListKeyPrefix({ account: sliceAccount, slice: sliceSlug })
        }),
        queryClient.invalidateQueries({
          queryKey: accountChangesetsListKeyPrefix(sliceAccount)
        })
      );
    }
    await Promise.all(tasks);
  };

  const mergeMutation = useMutation({
    mutationFn: async () => {
      if (!changesetId) {
        throw new Error("This changeset did not return an id.");
      }

      return api.submitChangeset({
        changesetId,
        expectedCurrentPatchsetId: changeset.currentPatchsetId
      });
    },
    onError: (error) => setRowError(mergeErrorMessage(error)),
    onMutate: () => setRowError(""),
    onSuccess: async () => {
      setRowError("");
      await invalidateList();
    }
  });

  const busy = mergeMutation.isPending;
  const hasReadinessPills = Boolean(showStatus || triage.checks || triage.approval);

  const renderMergeButton = (compact: boolean) => {
    if (!canSubmit || !mergeable) {
      return null;
    }
    if (triage.isReadyToMerge) {
      return (
        <button
          className={cn(
            "rounded-md border border-emerald-600/30 bg-emerald-600 font-semibold text-white shadow-xs transition hover:bg-emerald-700 active:translate-y-px disabled:cursor-not-allowed disabled:opacity-60 dark:border-emerald-500/40 dark:bg-emerald-600 dark:hover:bg-emerald-500",
            compact ? "px-2.5 py-1 text-xs" : "px-2.5 py-1.5 text-xs"
          )}
          disabled={busy || !changesetId}
          onClick={() => mergeMutation.mutate()}
          type="button"
        >
          {busy ? "Submitting..." : "Submit"}
        </button>
      );
    }
    if (compact) {
      return null;
    }
    return (
      <button
        className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-400 cursor-not-allowed dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-500"
        disabled
        title={triage.blockedReason || "Not ready to submit"}
        type="button"
      >
        Submit
      </button>
    );
  };

  return (
    <tr className="align-top transition hover:bg-slate-50/80 dark:hover:bg-zinc-950/60">
      <td className="px-3 py-3 sm:px-4">
        <div className="flex flex-col gap-1.5">
          {/* Title first — full width on mobile */}
          <div className="min-w-0">
            {detailId ? (
              <Link
                className="group block min-w-0 [overflow-wrap:anywhere]"
                title={changeset.title}
                params={{ id: detailId }}
                to="/cs/$id"
              >
                <span className="max-w-2xl line-clamp-2 [overflow-wrap:anywhere] font-semibold leading-snug text-zinc-950 dark:text-zinc-50 underline-offset-2 group-hover:text-sky-700 group-hover:underline dark:group-hover:text-sky-300">
                  {changeset.title || "Untitled changeset"}
                </span>
              </Link>
            ) : (
              <span className="max-w-2xl line-clamp-2 [overflow-wrap:anywhere] font-semibold leading-snug text-zinc-950 dark:text-zinc-50">
                {changeset.title || "Untitled changeset"}
              </span>
            )}
          </div>

          {/* Mobile readiness strip + context chips + truthful Merge button */}
          <div className="flex flex-wrap items-center justify-between gap-2 sm:hidden">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {showStatus ? <StatusBadge status={changeset.status} /> : null}
              {triage.checks ? <ChecksPill pill={triage.checks} /> : null}
              {triage.approval ? <ApprovalPill pill={triage.approval} /> : null}
              <ContextChips changeset={changeset} />
            </div>
            {renderMergeButton(true)}
          </div>

          {/* Dense metadata line: slice badge (aggregated view), author (below md), relative time (below lg), touched area, short id, desktop context chips */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-zinc-400">
            {showSliceBadge && sliceRefStr ? (
              onSelectSlice ? (
                <button
                  className="inline-flex max-w-48 shrink-0 items-center truncate rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-100 hover:text-zinc-950 dark:border-zinc-700 dark:bg-zinc-800/80 dark:text-zinc-300 dark:hover:border-zinc-600 dark:hover:text-zinc-50"
                  onClick={() => onSelectSlice(sliceRefStr)}
                  title={`Filter to slice ${sliceRefStr}`}
                  type="button"
                >
                  {sliceBadgeLabel}
                </button>
              ) : (
                <span className="inline-flex max-w-48 shrink-0 items-center truncate rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-700 dark:border-zinc-700 dark:bg-zinc-800/80 dark:text-zinc-300">
                  {sliceBadgeLabel}
                </span>
              )
            ) : null}
            <div className="min-w-0 md:hidden">
              <ChangesetMetaLine changeset={changeset} />
            </div>
            {triage.timestamp ? (
              <Timestamp className="lg:hidden whitespace-nowrap" relative value={triage.timestamp} />
            ) : null}
            {triage.areaLabel ? (
              <span
                className="truncate max-w-48 lg:max-w-64 font-mono text-[11px] text-slate-600 dark:text-zinc-400"
                title={changeset.affectedPaths?.join("\n")}
              >
                {triage.areaLabel}
              </span>
            ) : null}
            {label ? (
              <span className="max-w-full truncate font-mono text-[11px] text-slate-500 dark:text-zinc-400">
                {label}
              </span>
            ) : null}
            <div className="hidden flex-wrap items-center gap-2 sm:inline-flex">
              <ContextChips changeset={changeset} />
            </div>
          </div>

          {changeset.submitBlockedReason ? (
            <p className="mt-1 rounded-md border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 px-2 py-1 text-xs leading-5 text-amber-900 dark:text-amber-200 sm:hidden">
              {displaySubmitBlockedReason(changeset.submitBlockedReason)}
            </p>
          ) : null}
          {rowError ? (
            <p className="mt-1 rounded-md border border-red-200 bg-red-50 px-2 py-1 text-xs leading-5 text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200 sm:hidden">
              {rowError}
            </p>
          ) : null}
        </div>
      </td>

      {/* Desktop Checks & review column */}
      <td className="hidden px-3 py-3 sm:table-cell sm:px-4">
        <div className="flex flex-col items-start gap-1.5">
          {hasReadinessPills ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {showStatus ? <StatusBadge status={changeset.status} /> : null}
              {triage.checks ? <ChecksPill pill={triage.checks} /> : null}
              {triage.approval ? <ApprovalPill pill={triage.approval} /> : null}
            </div>
          ) : (
            <span className="text-xs text-slate-400 dark:text-zinc-500">Ready</span>
          )}
          {changeset.submitBlockedReason ? (
            <p className="max-w-xs text-xs leading-4 text-amber-800 dark:text-amber-300">
              {displaySubmitBlockedReason(changeset.submitBlockedReason)}
            </p>
          ) : null}
          {rowError ? (
            <p className="max-w-xs rounded-md border border-red-200 bg-red-50 px-2 py-1 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
              {rowError}
            </p>
          ) : null}
        </div>
      </td>

      {/* Desktop Author column */}
      <td className="hidden max-w-48 px-4 py-3 text-xs [overflow-wrap:anywhere] text-slate-700 dark:text-zinc-300 md:table-cell">
        {changeset.author ? <AuthorLabel name={changeset.author} /> : "—"}
      </td>

      {/* Desktop Updated column */}
      <td className="hidden whitespace-nowrap px-4 py-3 text-xs text-slate-500 dark:text-zinc-400 lg:table-cell">
        {triage.timestamp ? (
          <Timestamp relative value={triage.timestamp} />
        ) : (
          <span className="text-slate-400 dark:text-zinc-600">—</span>
        )}
      </td>

      {/* Desktop Actions column */}
      {showActions ? (
        <td className="hidden whitespace-nowrap px-3 py-3 sm:table-cell sm:px-4">
          <div className="flex justify-end gap-2">
            {renderMergeButton(false)}
          </div>
        </td>
      ) : null}
    </tr>
  );
}
