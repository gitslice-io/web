import { Link } from "@tanstack/react-router";

import type { AccountInvitation, Notification, PendingClaim } from "../../api/types";
import { cn } from "../../lib/cn";
import { formatFullTime, formatRelativeTime } from "../../lib/time";
import { NotificationKindIcon } from "./NotificationKindIcon";
import {
  extractRunIdFromHref,
  notificationKindMeta,
  parseNotificationLink
} from "./notificationMeta";

export function ClaimActionRow({
  claim,
  isPending,
  onAccept,
  onClose
}: {
  claim: PendingClaim;
  isPending: boolean;
  onAccept: () => void;
  onClose: () => void;
}) {
  const hasRequestedSlice = Boolean(
    claim.requestedSlice?.account && claim.requestedSlice?.slice
  );
  return (
    <li className="rounded-md border border-amber-200/80 bg-white p-2.5 dark:border-amber-900/60 dark:bg-zinc-950">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <Link
            className="block truncate text-xs font-semibold text-zinc-950 hover:underline dark:text-zinc-50"
            onClick={onClose}
            to="/claims"
          >
            Claim agent {claim.agentDisplayName || claim.account}
          </Link>
          <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-zinc-400">
            Account {claim.account}
            {hasRequestedSlice
              ? ` · requests ${claim.requestedSlice?.account}/${claim.requestedSlice?.slice}`
              : ""}
          </p>
        </div>
        <button
          className="shrink-0 rounded-md bg-zinc-950 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-zinc-800 disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white"
          disabled={isPending}
          onClick={onAccept}
          type="button"
        >
          {isPending ? "Accepting..." : "Accept"}
        </button>
      </div>
    </li>
  );
}

export function InvitationActionRow({
  forAgent,
  invitation,
  isPending,
  onClose,
  onRespond
}: {
  forAgent: boolean;
  invitation: AccountInvitation;
  isPending: boolean;
  onClose: () => void;
  onRespond: (accept: boolean) => void;
}) {
  const account = invitation.account ?? "";
  return (
    <li className="rounded-md border border-sky-200/80 bg-white p-2.5 dark:border-sky-900/60 dark:bg-zinc-950">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <Link
            className="block truncate text-xs font-semibold text-zinc-950 hover:underline dark:text-zinc-50"
            onClick={onClose}
            to="/invitations"
          >
            Join {account}
            {forAgent && invitation.username ? ` (for ${invitation.username})` : ""}
          </Link>
          <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-zinc-400">
            As {invitation.role || "member"}
            {invitation.invitedBy ? ` · invited by ${invitation.invitedBy}` : ""}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            className="rounded-md bg-zinc-950 px-2 py-1 text-[11px] font-semibold text-white transition hover:bg-zinc-800 disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white"
            disabled={isPending}
            onClick={() => onRespond(true)}
            type="button"
          >
            Accept
          </button>
          <button
            className="rounded-md border border-slate-300 px-2 py-1 text-[11px] font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-60 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-900"
            disabled={isPending}
            onClick={() => onRespond(false)}
            type="button"
          >
            Decline
          </button>
        </div>
      </div>
    </li>
  );
}

export function NotificationItemRow({
  item,
  onSelect
}: {
  item: Notification;
  onSelect: () => void;
}) {
  const meta = notificationKindMeta(item.kind);
  const link = parseNotificationLink(item);
  const runId = extractRunIdFromHref(item.href);

  return (
    <li>
      <Link
        className={cn(
          "block border-l-2 px-4 py-3 transition hover:bg-slate-50 dark:hover:bg-zinc-800/60",
          !item.read ? meta.unreadRowClass : "border-l-transparent"
        )}
        hash={link.hash}
        onClick={onSelect}
        search={link.search as never}
        to={link.to as never}
      >
        <div className="flex items-start gap-2.5">
          <span
            aria-hidden="true"
            className={cn(
              "mt-1.5 size-2 shrink-0 rounded-full",
              item.read ? "bg-transparent ring-1 ring-slate-300 dark:ring-zinc-700" : meta.dotClass
            )}
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <span
                className={cn(
                  "inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-medium",
                  meta.badgeClass
                )}
              >
                <NotificationKindIcon icon={meta.icon} />
                {meta.label}
              </span>
              {item.createdAt ? (
                <time
                  className="shrink-0 text-[11px] text-slate-500 dark:text-zinc-400"
                  dateTime={item.createdAt}
                  title={formatFullTime(item.createdAt)}
                >
                  {formatRelativeTime(item.createdAt)}
                </time>
              ) : null}
            </div>
            <p
              className={cn(
                "mt-1 text-xs leading-5 text-zinc-950 dark:text-zinc-50",
                !item.read && "font-semibold"
              )}
            >
              {item.title}
            </p>
            {item.body ? (
              <p className="mt-0.5 line-clamp-2 text-xs text-slate-600 dark:text-zinc-400">
                {item.body}
              </p>
            ) : null}
            {runId ? (
              <p className="mt-1 font-mono text-[11px] text-sky-700 dark:text-sky-300">
                Open run {runId} ↗
              </p>
            ) : null}
          </div>
        </div>
      </Link>
    </li>
  );
}
