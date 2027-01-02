import { MirrorAlerts } from "../components/notification-center/MirrorAlerts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { useApi } from "../api/useApi";
import { useAppAuth } from "../auth/AppAuthProvider";
import { useWatchScope } from "../components/LiveEventsProvider";
import { NotificationKindIcon } from "../components/notification-center/NotificationKindIcon";
import {
  formatAgentNotificationSummary,
  NotificationSettingsDrawer
} from "../components/notification-center/NotificationSettingsDrawer";
import {
  extractRunIdFromHref,
  notificationKindMeta,
  parseNotificationLink
} from "../components/notification-center/notificationMeta";
import { PageHeader } from "../components/PageHeader";
import { PendingClaims } from "../components/slices/PendingClaims";
import { PendingInvitations } from "../components/slices/PendingInvitations";
import { getErrorMessage } from "../components/slices/SlicePageParts";
import { Button } from "../components/ui/Button";
import { cn } from "../lib/cn";
import { formatFullTime, formatRelativeTime } from "../lib/time";
import {
  notificationsKey,
  notificationsKeyPrefix,
  notificationSettingsQuery,
  notificationsQuery
} from "../queries/notifications";

export function NotificationsPage() {
  const api = useApi();
  const queryClient = useQueryClient();
  const { isLoaded, isSignedIn } = useAppAuth();
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const enabled = Boolean(isLoaded && isSignedIn);
  useWatchScope({ includeInbox: true, enabled });

  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      if (params.get("settings") === "1") {
        setSettingsOpen(true);
      }
    }
  }, []);

  const query = useQuery({
    ...notificationsQuery(api, { unreadOnly, includeActionItems: true, limit: 100 }),
    enabled,
    placeholderData: () =>
      !unreadOnly ? queryClient.getQueryData(notificationsKey(false, true, 25)) : undefined
  });

  const settingsQuery = useQuery({
    ...notificationSettingsQuery(api),
    enabled
  });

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

  const mirrorAlerts = query.data?.mirrorAlerts ?? [];
  const notifications = query.data?.notifications ?? [];
  const unreadCount = query.data?.unreadCount ?? 0;
  const mutationError = markReadMutation.error ?? markAllReadMutation.error;
  const agentSummary = formatAgentNotificationSummary(settingsQuery.data);

  return (
    <section className="mx-auto w-full max-w-5xl">
      <PageHeader
        primaryAction={
          <div className="flex flex-wrap items-center gap-2">
            <button
              className="inline-flex items-center gap-1.5 rounded-md border border-violet-200 bg-violet-50/70 px-2.5 py-1 text-xs font-medium text-violet-900 transition hover:bg-violet-100/80 dark:border-violet-900/60 dark:bg-violet-950/35 dark:text-violet-200 dark:hover:bg-violet-950/60"
              onClick={() => setSettingsOpen(true)}
              type="button"
            >
              <span>{agentSummary}</span>
              <span className="text-[11px] opacity-75">· Settings</span>
            </button>
            <div
              className="inline-flex rounded-md border border-slate-200 bg-white p-0.5 text-xs dark:border-zinc-800 dark:bg-zinc-900"
              role="group"
              aria-label="Filter notifications"
            >
              <button
                aria-pressed={!unreadOnly}
                className={cn(
                  "rounded px-2.5 py-1 font-medium transition",
                  !unreadOnly
                    ? "bg-zinc-950 text-white dark:bg-zinc-100 dark:text-zinc-950"
                    : "text-slate-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-100"
                )}
                onClick={() => setUnreadOnly(false)}
                type="button"
              >
                All
              </button>
              <button
                aria-pressed={unreadOnly}
                className={cn(
                  "rounded px-2.5 py-1 font-medium transition",
                  unreadOnly
                    ? "bg-zinc-950 text-white dark:bg-zinc-100 dark:text-zinc-950"
                    : "text-slate-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-100"
                )}
                onClick={() => setUnreadOnly(true)}
                type="button"
              >
                Unread{unreadCount > 0 ? ` (${unreadCount})` : ""}
              </button>
            </div>
            {unreadCount > 0 ? (
              <Button
                disabled={markAllReadMutation.isPending}
                onClick={() => markAllReadMutation.mutate()}
                variant="secondary"
              >
                {markAllReadMutation.isPending ? "Marking..." : "Mark all read"}
              </Button>
            ) : null}
          </div>
        }
        title={
          <h1 className="truncate text-base font-semibold tracking-normal text-zinc-950 dark:text-zinc-50 sm:text-lg">
            Notifications
          </h1>
        }
      />

      <NotificationSettingsDrawer
        onClose={() => setSettingsOpen(false)}
        open={settingsOpen}
      />

      <div className="mt-2 grid gap-6">
        <MirrorAlerts alerts={mirrorAlerts} />
        <PendingClaims />
        <PendingInvitations />

        {mutationError ? (
          <div
            className="rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200"
            role="alert"
          >
            {getErrorMessage(mutationError)}
          </div>
        ) : null}

        {query.isError ? (
          <div
            className="rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200"
            role="alert"
          >
            Could not load notifications: {getErrorMessage(query.error)}
          </div>
        ) : !notifications.length && mirrorAlerts.length ? null : notifications.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-300 bg-white p-6 text-sm text-slate-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-400">
            {query.isPending
              ? "Loading notifications..."
              : unreadOnly
                ? "No unread notifications."
                : "No notifications yet. Changeset approvals, CI approvals, submissions, external CI review requests, and workflow run alerts will appear here."}
          </div>
        ) : (
          <ul className="overflow-hidden rounded-lg border border-slate-200 bg-white divide-y divide-slate-100 dark:border-zinc-800 dark:bg-zinc-900 dark:divide-zinc-800">
            {notifications.map((item) => {
              const meta = notificationKindMeta(item.kind);
              const link = parseNotificationLink(item);
              const runId = extractRunIdFromHref(item.href);
              return (
                <li
                  className={cn(
                    "flex flex-wrap items-start justify-between gap-3 border-l-2 px-4 py-3 transition",
                    !item.read ? meta.unreadRowClass : "border-l-transparent"
                  )}
                  key={item.id}
                >
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <span
                      aria-hidden="true"
                      className={cn(
                        "mt-2 size-2 shrink-0 rounded-full",
                        item.read
                          ? "bg-transparent ring-1 ring-slate-300 dark:ring-zinc-700"
                          : meta.dotClass
                      )}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={cn(
                            "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium",
                            meta.badgeClass
                          )}
                        >
                          <NotificationKindIcon icon={meta.icon} />
                          {meta.label}
                        </span>
                        {item.createdAt ? (
                          <time
                            className="text-xs text-slate-500 dark:text-zinc-400"
                            dateTime={item.createdAt}
                            title={formatFullTime(item.createdAt)}
                          >
                            {formatRelativeTime(item.createdAt)}
                          </time>
                        ) : null}
                      </div>
                      <Link
                        className={cn(
                          "mt-1 block text-sm text-zinc-950 hover:underline dark:text-zinc-50",
                          !item.read && "font-semibold"
                        )}
                        hash={link.hash}
                        onClick={() => {
                          if (!item.read && item.id) {
                            markReadMutation.mutate(item.id);
                          }
                        }}
                        search={link.search as never}
                        to={link.to as never}
                      >
                        {item.title}
                      </Link>
                      {item.body ? (
                        <p className="mt-0.5 text-sm text-slate-600 dark:text-zinc-400">
                          {item.body}
                        </p>
                      ) : null}
                      {runId ? (
                        <Link
                          className="mt-1 inline-flex items-center gap-1 font-mono text-xs font-medium text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
                          onClick={() => {
                            if (!item.read && item.id) {
                              markReadMutation.mutate(item.id);
                            }
                          }}
                          params={{ runId }}
                          to="/runs/$runId"
                        >
                          Open run {runId} ↗
                        </Link>
                      ) : null}
                    </div>
                  </div>
                  {!item.read && item.id ? (
                    <button
                      className="shrink-0 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 transition hover:bg-slate-50 hover:text-zinc-950 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                      disabled={
                        markReadMutation.isPending && markReadMutation.variables === item.id
                      }
                      onClick={() => markReadMutation.mutate(item.id!)}
                      type="button"
                    >
                      Mark read
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
