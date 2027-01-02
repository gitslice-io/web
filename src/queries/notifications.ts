import { queryOptions } from "@tanstack/react-query";

import type { ListNotificationsResponse, NotificationSettings } from "../api/types";
import type { ApiClient } from "../api/useApi";

export const notificationsKeyPrefix = ["notifications"] as const;
export const notificationSettingsKey = ["notifications", "settings"] as const;

export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
  escalations: true,
  agentComments: "escalations_only",
  agentReviews: "escalations_only",
  humanComments: "all",
  humanReviews: "all",
  workflowFailures: "all",
  changesetSubmitted: true
};

export const notificationsKey = (
  unreadOnly = false,
  includeActionItems = true,
  limit = 25
) => ["notifications", { unreadOnly, includeActionItems, limit }] as const;

const EMPTY_NOTIFICATIONS: ListNotificationsResponse = {
  notifications: [],
  unreadCount: 0,
  pendingClaims: [],
  pendingInvitations: [],
  actionableCount: 0
};

// Unified inbox query shared by the top-bar NotificationCenter and the full
// /notifications page. Never uses fixed-interval polling; refreshes on mount,
// window focus, and explicit invalidation after mutations.
export function notificationsQuery(
  api: Partial<Pick<ApiClient, "listNotifications">>,
  options: {
    unreadOnly?: boolean;
    includeActionItems?: boolean;
    limit?: number;
  } = {}
) {
  const unreadOnly = options.unreadOnly ?? false;
  const includeActionItems = options.includeActionItems ?? true;
  const limit = options.limit ?? 25;

  return queryOptions({
    queryKey: notificationsKey(unreadOnly, includeActionItems, limit),
    queryFn: async (): Promise<ListNotificationsResponse> => {
      if (typeof api.listNotifications !== "function") {
        return EMPTY_NOTIFICATIONS;
      }
      return api.listNotifications({
        unreadOnly,
        includeActionItems,
        limit
      });
    },
    retry: false,
    staleTime: 60_000
  });
}

export function notificationSettingsQuery(
  api: Partial<Pick<ApiClient, "getNotificationSettings">>
) {
  return queryOptions({
    queryKey: notificationSettingsKey,
    queryFn: async (): Promise<NotificationSettings> => {
      if (typeof api.getNotificationSettings !== "function") {
        return DEFAULT_NOTIFICATION_SETTINGS;
      }
      return api.getNotificationSettings({});
    },
    retry: false,
    staleTime: 60_000
  });
}
