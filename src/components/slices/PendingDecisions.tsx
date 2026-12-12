import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useId, useState } from "react";

import type { Decision } from "../../api/types";
import { useApi } from "../../api/useApi";
import { useAppAuth } from "../../auth/AppAuthProvider";
import { canAdmin, canWrite } from "../../lib/accounts";
import { safeDetailsUrl } from "../../lib/checkStatus";
import { formatRelativeTime } from "../../lib/time";
import {
  pendingDecisionsForAccountsQuery,
  pendingDecisionsKeyPrefix
} from "../../queries/factory";
import { notificationsKeyPrefix } from "../../queries/notifications";
import { useSelection } from "../../state/selection";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { getErrorMessage } from "./SlicePageParts";

function riskBadgeClasses(risk: string): string {
  switch (risk.trim().toLowerCase()) {
    case "high":
    case "critical":
      return "bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-300";
    case "medium":
      return "bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300";
    default:
      return "bg-slate-100 text-slate-700 dark:bg-zinc-800 dark:text-zinc-300";
  }
}

// PendingDecisions lists open Human-in-the-Loop (HITL) agent decisions across
// accounts where the signed-in user can write or administer, with inline
// one-click resolution. Renders nothing when none are pending.
export function PendingDecisions() {
  const api = useApi();
  const queryClient = useQueryClient();
  const { isLoaded, isSignedIn } = useAppAuth();
  const { memberships } = useSelection();
  const [commentByDecision, setCommentByDecision] = useState<Record<string, string>>({});
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const writableAccounts = memberships
    .filter((m) => canWrite(m) || canAdmin(m))
    .map((m) => m.account);
  const enabled = Boolean(isLoaded && isSignedIn && writableAccounts.length > 0);

  const query = useQuery({
    ...pendingDecisionsForAccountsQuery(api, writableAccounts),
    enabled,
    retry: false
  });

  const resolveMutation = useMutation({
    mutationFn: (vars: {
      id: string;
      chosenOption?: string;
      comment?: string;
      cancel?: boolean;
    }) =>
      api.resolveDecision({
        id: vars.id,
        chosenOption: vars.chosenOption ?? "",
        comment: vars.comment ?? "",
        cancel: Boolean(vars.cancel)
      }),
    onMutate: () => {
      setActionError(null);
      setStatusMessage(null);
    },
    onError: (err) => {
      setActionError(getErrorMessage(err));
    },
    onSuccess: async (resolved) => {
      setCommentByDecision((prev) => {
        const next = { ...prev };
        if (resolved.id) {
          delete next[resolved.id];
        }
        return next;
      });
      setStatusMessage(
        resolved.status === "canceled"
          ? `Dismissed decision "${resolved.title ?? resolved.id}".`
          : `Resolved "${resolved.title ?? resolved.id}" with "${resolved.chosenOption}".`
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: pendingDecisionsKeyPrefix }),
        queryClient.invalidateQueries({ queryKey: notificationsKeyPrefix })
      ]);
    }
  });

  const decisions = query.data ?? [];
  if (!enabled || (decisions.length === 0 && !statusMessage && !actionError)) {
    return null;
  }

  return (
    <section
      aria-labelledby="pending-decisions-heading"
      className="rounded-lg border border-amber-200 bg-amber-50/40 p-4 dark:border-amber-900/60 dark:bg-amber-950/15"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2
            className="text-sm font-semibold text-zinc-950 dark:text-zinc-50"
            id="pending-decisions-heading"
          >
            Pending agent decisions
          </h2>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-zinc-400">
            Resolving wakes any waiting agent immediately and optionally commits the signed decision record.
          </p>
        </div>
        {decisions.length > 0 ? (
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium tabular-nums text-amber-900 dark:bg-amber-900/50 dark:text-amber-200">
            {decisions.length} pending
          </span>
        ) : null}
      </div>

      <div aria-live="polite" className="sr-only">
        {statusMessage ?? ""}
      </div>

      {statusMessage ? (
        <p className="mt-2.5 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200">
          {statusMessage}
        </p>
      ) : null}

      {actionError ? (
        <p
          className="mt-2.5 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200"
          role="alert"
        >
          {actionError}
        </p>
      ) : null}

      {decisions.length > 0 ? (
        <ul className="mt-3 grid gap-3">
          {decisions.map((decision) => (
            <PendingDecisionRow
              busy={resolveMutation.isPending}
              comment={commentByDecision[decision.id ?? ""] ?? ""}
              decision={decision}
              key={decision.id}
              onCommentChange={(val) =>
                setCommentByDecision((prev) => ({ ...prev, [decision.id ?? ""]: val }))
              }
              onDismiss={() =>
                resolveMutation.mutate({
                  id: decision.id ?? "",
                  comment: commentByDecision[decision.id ?? ""] ?? "",
                  cancel: true
                })
              }
              onResolve={(option) =>
                resolveMutation.mutate({
                  id: decision.id ?? "",
                  chosenOption: option,
                  comment: commentByDecision[decision.id ?? ""] ?? ""
                })
              }
            />
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function PendingDecisionRow({
  decision,
  comment,
  busy,
  onCommentChange,
  onResolve,
  onDismiss
}: {
  decision: Decision;
  comment: string;
  busy: boolean;
  onCommentChange(value: string): void;
  onResolve(option: string): void;
  onDismiss(): void;
}) {
  const commentId = useId();
  const options =
    decision.options && decision.options.length > 0 ? decision.options : ["approve", "reject"];
  const safeLinks = (decision.contextLinks ?? [])
    .map((raw) => ({ raw, safe: safeDetailsUrl(raw) }))
    .filter((item): item is { raw: string; safe: string } => Boolean(item.safe));

  return (
    <li className="rounded-md border border-slate-200 bg-white p-3.5 dark:border-zinc-800 dark:bg-zinc-900">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
          {decision.title || decision.id}
        </h3>
        {decision.account ? (
          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-600 dark:bg-zinc-800 dark:text-zinc-300">
            @{decision.account}
          </span>
        ) : null}
        {decision.riskLevel ? (
          <span
            className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${riskBadgeClasses(decision.riskLevel)}`}
          >
            risk: {decision.riskLevel}
          </span>
        ) : null}
        {decision.estimatedCost ? (
          <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-700 dark:bg-zinc-800 dark:text-zinc-300">
            {decision.estimatedCost}
          </span>
        ) : null}
      </div>

      <p className="mt-1.5 whitespace-pre-line text-sm leading-6 text-slate-700 dark:text-zinc-300">
        {decision.question}
      </p>

      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-zinc-400">
        {decision.createdByUsername ? <span>Requested by @{decision.createdByUsername}</span> : null}
        {decision.createdAt ? <span>{formatRelativeTime(decision.createdAt)}</span> : null}
        {decision.changesetId ? (
          <Link
            className="font-mono text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
            params={{ id: decision.changesetId }}
            to="/cs/$id"
          >
            cs/{decision.changesetId}
          </Link>
        ) : null}
        {decision.commitToPath ? (
          <span className="font-mono" title="Signed decision record path">
            → {decision.commitToPath}
          </span>
        ) : null}
        {safeLinks.map((item) => (
          <a
            className="text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
            href={item.safe}
            key={item.raw}
            rel="noopener noreferrer nofollow ugc"
            target="_blank"
          >
            {item.raw.replace(/^https?:\/\//, "")}
          </a>
        ))}
      </div>

      <div className="mt-3 grid gap-2 border-t border-slate-100 pt-2.5 dark:border-zinc-800">
        <div className="grid gap-1">
          <label className="text-xs font-medium text-slate-600 dark:text-zinc-400" htmlFor={commentId}>
            Resolution note (optional)
          </label>
          <Input
            id={commentId}
            onChange={(e) => onCommentChange(e.target.value)}
            placeholder="Add rationale or guardrails for the waiting agent..."
            size="sm"
            value={comment}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {options.map((option, idx) => (
            <Button
              disabled={busy}
              key={option}
              onClick={() => onResolve(option)}
              size="sm"
              variant={
                option.toLowerCase() === "reject"
                  ? "danger"
                  : idx === 0
                    ? "primary"
                    : "secondary"
              }
            >
              {option}
            </Button>
          ))}
          <Button disabled={busy} onClick={onDismiss} size="sm" variant="ghost">
            Dismiss
          </Button>
        </div>
      </div>
    </li>
  );
}
