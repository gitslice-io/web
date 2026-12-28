import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Suspense, lazy, useEffect, useLayoutEffect, useRef, useState } from "react";

import type { PendingClaim } from "../api/types";
import { useApi } from "../api/useApi";
import { useAppAuth } from "../auth/AppAuthProvider";
import { cn } from "../lib/cn";
import { accountInvitationsKey, accountMembersKey, accountSlicesKeyPrefix } from "../queries/accounts";
import { authStatusKey, myInvitationsKey, ownedAgentsKey, pendingClaimsKey } from "../queries/auth";
import { notificationsKeyPrefix, notificationsQuery } from "../queries/notifications";
import { slicesKeyPrefix } from "../queries/slices";
import { useSelection } from "../state/selection";
import { useWatchScope } from "./LiveEventsProvider";
import type { RespondInvitationInput } from "./notification-center/NotificationPopoverPanel";
import {
  notificationKindMeta,
  notificationPanelPlace,
  type NotificationPanelPlace
} from "./notification-center/notificationMeta";

const loadNotificationPopoverPanel = () =>
  import("./notification-center/NotificationPopoverPanel").then((mod) => ({
    default: mod.NotificationPopoverPanel
  }));
const NotificationPopoverPanel = lazy(loadNotificationPopoverPanel);

export { notificationKindMeta, notificationPanelPlace, type NotificationPanelPlace };

/**
 * Unified top-bar notification center. Combines persisted notifications
 * (approvals, CI approvals, submissions, external CI review requests) with
 * live actionable items (pending agent claims and organization invitations)
 * in a single bell popover with zero background polling timers.
 */
export function NotificationCenter() {
  const api = useApi();
  const queryClient = useQueryClient();
  const { initialSignedIn, isLoaded, isSignedIn } = useAppAuth();
  const { memberships, setActiveAccount } = useSelection();
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<NotificationPanelPlace | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const enabled = Boolean(isLoaded && isSignedIn);
  const showTrigger = isLoaded ? Boolean(isSignedIn) : Boolean(initialSignedIn);
  useWatchScope({ includeInbox: true, enabled });
  const inboxQuery = useQuery({
    ...notificationsQuery(api, { includeActionItems: true, limit: 25 }),
    enabled
  });

  // The unified inbox already returns pendingInvitations; seed the shared
  // myInvitationsKey cache so AccountSwitcher and PendingInvitations reuse it
  // without issuing a duplicate ListMyInvitations RPC.
  useEffect(() => {
    if (
      !inboxQuery.isSuccess ||
      typeof api.listNotifications !== "function" ||
      !inboxQuery.data ||
      inboxQuery.dataUpdatedAt <= 0
    ) {
      return;
    }
    const existing = queryClient.getQueryState(myInvitationsKey);
    if (existing && existing.dataUpdatedAt >= inboxQuery.dataUpdatedAt && !existing.isInvalidated) {
      return;
    }
    queryClient.setQueryData(myInvitationsKey, inboxQuery.data.pendingInvitations ?? [], {
      updatedAt: inboxQuery.dataUpdatedAt
    });
  }, [api.listNotifications, inboxQuery.data, inboxQuery.dataUpdatedAt, inboxQuery.isSuccess, queryClient]);

  // Render in a body portal with viewport-clamped coordinates so the TopBar's
  // backdrop-blur stacking context cannot trap it and narrow mobile screens
  // never clip the left side of the popover.
  useLayoutEffect(() => {
    if (!open || !triggerRef.current) {
      setPlace(null);
      return;
    }
    const measure = () => {
      if (!triggerRef.current) return;
      setPlace(
        notificationPanelPlace(
          triggerRef.current.getBoundingClientRect(),
          window.innerWidth,
          window.innerHeight
        )
      );
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const isInside = (target: EventTarget | null) =>
      target instanceof Node &&
      Boolean(containerRef.current?.contains(target) || panelRef.current?.contains(target));
    const onPointerDown = (event: PointerEvent) => {
      if (!isInside(event.target)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    const onScroll = (event: Event) => {
      if (!isInside(event.target)) {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [open]);

  const markReadMutation = useMutation({
    mutationFn: (id: string) => api.markNotificationRead({ id }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: notificationsKeyPrefix });
    }
  });

  const markAllReadMutation = useMutation({
    mutationFn: () => api.markAllNotificationsRead({}),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: notificationsKeyPrefix });
    }
  });

  const acceptClaimMutation = useMutation({
    mutationFn: (claim: PendingClaim) => {
      const hasRequestedSlice = Boolean(
        claim.requestedSlice?.account && claim.requestedSlice?.slice
      );
      return api.acceptClaim(
        hasRequestedSlice
          ? { agentSubjectId: claim.agentSubjectId ?? "", grantRequestedSlice: true }
          : { agentSubjectId: claim.agentSubjectId ?? "" }
      );
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: notificationsKeyPrefix }),
        queryClient.invalidateQueries({ queryKey: pendingClaimsKey }),
        queryClient.invalidateQueries({ queryKey: authStatusKey }),
        queryClient.invalidateQueries({ queryKey: ownedAgentsKey }),
        queryClient.invalidateQueries({ queryKey: slicesKeyPrefix }),
        queryClient.invalidateQueries({ queryKey: accountSlicesKeyPrefix })
      ]);
    }
  });

  const respondInvitationMutation = useMutation({
    mutationFn: (input: RespondInvitationInput) =>
      api.respondToInvitation(
        input.username
          ? { account: input.account, accept: input.accept, username: input.username }
          : { account: input.account, accept: input.accept }
      ),
    onSuccess: async (_result, input) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: notificationsKeyPrefix }),
        queryClient.invalidateQueries({ queryKey: myInvitationsKey }),
        queryClient.invalidateQueries({ queryKey: authStatusKey }),
        queryClient.invalidateQueries({ queryKey: accountMembersKey(input.account) }),
        queryClient.invalidateQueries({ queryKey: accountInvitationsKey(input.account) })
      ]);
      if (input.accept && !input.forAgent) {
        setActiveAccount(input.account);
      }
    }
  });

  if (!showTrigger) {
    return null;
  }

  const notifications = inboxQuery.data?.notifications ?? [];
  const pendingClaims = inboxQuery.data?.pendingClaims ?? [];
  const pendingInvitations = inboxQuery.data?.pendingInvitations ?? [];
  const mirrorAlerts = inboxQuery.data?.mirrorAlerts ?? [];
  const unreadCount = inboxQuery.data?.unreadCount ?? 0;
  const actionableCount =
    inboxQuery.data?.actionableCount ??
    unreadCount + pendingClaims.length + pendingInvitations.length + mirrorAlerts.length;
  const personalAccount = memberships.find((m) => m.kind === "personal")?.account ?? "";

  const actionError =
    markReadMutation.error ??
    markAllReadMutation.error ??
    acceptClaimMutation.error ??
    respondInvitationMutation.error;

  const badgeText = actionableCount > 99 ? "99+" : String(actionableCount);
  const triggerLabel =
    actionableCount > 0
      ? `Notifications (${actionableCount} unread or pending)`
      : "Notifications";

  return (
    <div className="relative shrink-0" ref={containerRef}>
      <button
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={triggerLabel}
        className={cn(
          "relative inline-flex size-8 shrink-0 items-center justify-center rounded-md text-slate-600 outline-none transition hover:bg-slate-100 hover:text-zinc-950 focus-visible:ring-2 focus-visible:ring-sky-500 disabled:pointer-events-none dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-50 sm:size-9",
          open && "bg-slate-100 text-zinc-950 dark:bg-zinc-800 dark:text-zinc-50"
        )}
        disabled={!enabled}
        onClick={() => {
          if (!enabled) return;
          const next = !open;
          setOpen(next);
          if (next) {
            void queryClient.invalidateQueries({ queryKey: notificationsKeyPrefix });
          }
        }}
        onFocus={() => {
          if (enabled) void loadNotificationPopoverPanel();
        }}
        onMouseEnter={() => {
          if (enabled) void loadNotificationPopoverPanel();
        }}
        ref={triggerRef}
        title={triggerLabel}
        type="button"
      >
        <svg
          aria-hidden="true"
          className="size-4 shrink-0"
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={1.8}
          viewBox="0 0 24 24"
        >
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>
        {actionableCount > 0 ? (
          <span
            className="absolute right-0.5 top-0.5 inline-flex min-w-4 items-center justify-center rounded-full bg-sky-600 px-1 text-[10px] font-semibold leading-4 text-white dark:bg-sky-500"
            data-testid="notification-badge"
          >
            {badgeText}
          </span>
        ) : null}
      </button>

      {open && place ? (
        <Suspense fallback={null}>
          <NotificationPopoverPanel
            actionError={actionError}
            actionableCount={actionableCount}
            isAcceptClaimPending={(claim) =>
              acceptClaimMutation.isPending &&
              acceptClaimMutation.variables?.agentSubjectId === claim.agentSubjectId
            }
            isInboxPending={inboxQuery.isPending}
            isMarkAllReadPending={markAllReadMutation.isPending}
            isRespondInvitationPending={(account, invitee, forAgent) =>
              respondInvitationMutation.isPending &&
              respondInvitationMutation.variables?.account === account &&
              (respondInvitationMutation.variables?.username ?? "") ===
                (forAgent ? invitee : "")
            }
            mirrorAlerts={mirrorAlerts}
            notifications={notifications}
            onAcceptClaim={(claim) => acceptClaimMutation.mutate(claim)}
            onClose={() => setOpen(false)}
            onMarkAllRead={() => markAllReadMutation.mutate()}
            onRespondInvitation={(input) => respondInvitationMutation.mutate(input)}
            onSelectNotification={(item) => {
              if (!item.read && item.id) {
                markReadMutation.mutate(item.id);
              }
              setOpen(false);
            }}
            panelRef={panelRef}
            pendingClaims={pendingClaims}
            pendingInvitations={pendingInvitations}
            personalAccount={personalAccount}
            place={place}
            unreadCount={unreadCount}
          />
        </Suspense>
      ) : null}
    </div>
  );
}
