import { MirrorAlerts } from "./MirrorAlerts";
import { Link } from "@tanstack/react-router";
import type { RefObject } from "react";
import { createPortal } from "react-dom";

import type { AccountInvitation, MirrorAlert, Notification, PendingClaim } from "../../api/types";
import { cn } from "../../lib/cn";
import { getErrorMessage } from "../slices/SlicePageParts";
import { MobileOverlayScrim, POPOVER_SURFACE_CLASS } from "../ui/OverlaySurface";
import {
  ClaimActionRow,
  InvitationActionRow,
  NotificationItemRow
} from "./NotificationRows";
import type { NotificationPanelPlace } from "./notificationMeta";

export interface RespondInvitationInput {
  account: string;
  accept: boolean;
  username?: string;
  forAgent?: boolean;
}

interface NotificationPopoverPanelProps {
  actionError: unknown;
  actionableCount: number;
  isInboxPending: boolean;
  isMarkAllReadPending: boolean;
  isAcceptClaimPending(claim: PendingClaim): boolean;
  isRespondInvitationPending(account: string, invitee: string, forAgent: boolean): boolean;
  mirrorAlerts?: readonly MirrorAlert[];
  notifications: readonly Notification[];
  onAcceptClaim(claim: PendingClaim): void;
  onClose(): void;
  onMarkAllRead(): void;
  onRespondInvitation(input: RespondInvitationInput): void;
  onSelectNotification(item: Notification): void;
  panelRef: RefObject<HTMLDivElement>;
  pendingClaims: readonly PendingClaim[];
  pendingInvitations: readonly AccountInvitation[];
  personalAccount: string;
  place: NotificationPanelPlace;
  unreadCount: number;
}

export function NotificationPopoverPanel({
  actionError,
  actionableCount,
  isInboxPending,
  isMarkAllReadPending,
  isAcceptClaimPending,
  isRespondInvitationPending,
  mirrorAlerts = [],
  notifications,
  onAcceptClaim,
  onClose,
  onMarkAllRead,
  onRespondInvitation,
  onSelectNotification,
  panelRef,
  pendingClaims,
  pendingInvitations,
  personalAccount,
  place,
  unreadCount
}: NotificationPopoverPanelProps) {
  if (typeof document === "undefined") {
    return null;
  }

  const hasActionItems = mirrorAlerts.length > 0 || pendingClaims.length > 0 || pendingInvitations.length > 0;
  const hasAnyItems = hasActionItems || notifications.length > 0;

  return createPortal(
    <>
      <MobileOverlayScrim onClose={onClose} />
      <div
        aria-label="Notification center"
        className={cn(
          "fixed z-[100] flex flex-col overflow-hidden",
          POPOVER_SURFACE_CLASS
        )}
        ref={panelRef}
        role="dialog"
        style={{
          left: place.left,
          maxHeight: place.maxHeight,
          top: place.top,
          width: place.width
        }}
      >
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200/80 bg-slate-50/90 px-4 py-3 dark:border-zinc-800 dark:bg-zinc-950/60">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
              Notifications
            </h2>
            {actionableCount > 0 ? (
              <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-sky-100 px-1.5 py-0.5 text-[11px] font-semibold text-sky-800 dark:bg-sky-950/70 dark:text-sky-300">
                {actionableCount}
              </span>
            ) : null}
          </div>
          {unreadCount > 0 ? (
            <button
              className="text-xs font-medium text-slate-600 transition hover:text-zinc-950 disabled:opacity-50 dark:text-zinc-400 dark:hover:text-zinc-100"
              disabled={isMarkAllReadPending}
              onClick={onMarkAllRead}
              type="button"
            >
              Mark all read
            </button>
          ) : null}
        </div>

        {actionError ? (
          <p
            className="shrink-0 border-b border-rose-200 bg-rose-50 px-4 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200"
            role="alert"
          >
            {getErrorMessage(actionError)}
          </p>
        ) : null}

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain divide-y divide-slate-100 dark:divide-zinc-800/80">
          {hasActionItems ? (
            <div className="bg-slate-50/70 px-3.5 py-3 dark:bg-zinc-950/40">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-zinc-400">
                Action needed
              </p>
              {mirrorAlerts.length ? (
                <div className="mt-2">
                  <MirrorAlerts alerts={mirrorAlerts} compact onClose={onClose} />
                </div>
              ) : null}
              <ul className="mt-2 space-y-2">
                {pendingClaims.map((claim) => (
                  <ClaimActionRow
                    claim={claim}
                    isPending={isAcceptClaimPending(claim)}
                    key={`claim:${claim.agentSubjectId ?? claim.account}`}
                    onAccept={() => onAcceptClaim(claim)}
                    onClose={onClose}
                  />
                ))}
                {pendingInvitations.map((invitation) => {
                  const account = invitation.account ?? "";
                  const invitee = invitation.username ?? "";
                  const forAgent = Boolean(
                    invitee && personalAccount && invitee !== personalAccount
                  );
                  return (
                    <InvitationActionRow
                      forAgent={forAgent}
                      invitation={invitation}
                      isPending={isRespondInvitationPending(account, invitee, forAgent)}
                      key={`invite:${account}:${invitee}`}
                      onClose={onClose}
                      onRespond={(accept) =>
                        onRespondInvitation(
                          forAgent
                            ? { account, accept, username: invitee, forAgent: true }
                            : { account, accept }
                        )
                      }
                    />
                  );
                })}
              </ul>
            </div>
          ) : null}

          {notifications.length > 0 ? (
            <ul className="divide-y divide-slate-100 dark:divide-zinc-800/80">
              {notifications.map((item) => (
                <NotificationItemRow
                  item={item}
                  key={item.id}
                  onSelect={() => onSelectNotification(item)}
                />
              ))}
            </ul>
          ) : !hasAnyItems ? (
            <div className="px-4 py-10 text-center text-sm text-slate-500 dark:text-zinc-400">
              {isInboxPending ? "Loading notifications..." : "You're all caught up."}
            </div>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-slate-200/80 bg-slate-50/90 px-4 py-2.5 dark:border-zinc-800 dark:bg-zinc-950/60">
          <Link
            className="text-xs font-medium text-slate-600 transition hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-100"
            onClick={onClose}
            search={{ settings: "1" } as never}
            to={"/notifications" as never}
          >
            Settings
          </Link>
          <Link
            className="flex items-center gap-1 text-xs font-medium text-sky-700 transition hover:text-sky-800 dark:text-sky-400 dark:hover:text-sky-300"
            onClick={onClose}
            to={"/notifications" as never}
          >
            <span>View all notifications</span>
            <span aria-hidden="true">→</span>
          </Link>
        </div>
      </div>
    </>,
    document.body
  );
}
