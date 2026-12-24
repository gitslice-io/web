import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";

import type { Changeset, ListChangesetsResponse, Slice } from "../api/types";
import type { ApiClient } from "../api/useApi";
import { statusTabs } from "../lib/changesetFilters";
import { slicesListKey } from "./slices";

const SLICES_PAGE_SIZE = 100;
export const WORK_INBOX_PAGE_SIZE = 50;

const OPEN_CHANGESET_STATUSES =
  statusTabs.find((tab) => tab.value === "open")?.statuses ?? [
    "draft",
    "open",
    "published",
    "pending_publish"
  ];

export const workInboxKeyPrefix = ["workInbox"] as const;

export const workInboxChangesetsKey = (account: string) =>
  [...workInboxKeyPrefix, "changesets", account.trim()] as const;

export function dedupeInboxChangesets(pages: readonly ListChangesetsResponse[] | undefined): Changeset[] {
  if (!pages || pages.length === 0) {
    return [];
  }
  const seen = new Set<string>();
  const out: Changeset[] = [];
  for (const page of pages) {
    for (const cs of page.changesets ?? []) {
      const id = (cs.id || cs.handle || "").trim();
      if (!id || seen.has(id)) {
        continue;
      }
      seen.add(id);
      out.push(cs);
    }
  }
  return out;
}

/**
 * Shared slices list query keyed under `slicesListKey(account)` so `SlicesList`,
 * `WorkInboxPanel`, and `CommandPalette` reuse the exact same React Query cache
 * entry without issuing duplicate `listSlices` RPCs.
 */
export function accountSlicesListQuery(
  api: Partial<Pick<ApiClient, "listSlices">>,
  account: string
) {
  const trimmed = account.trim();
  return queryOptions({
    queryKey: slicesListKey(trimmed),
    queryFn: async (): Promise<Slice[]> => {
      if (!trimmed || typeof api.listSlices !== "function") {
        return [];
      }
      const slices: Slice[] = [];
      let cursor = "";
      do {
        const response = await api.listSlices({
          account: trimmed,
          cursor,
          pageSize: SLICES_PAGE_SIZE
        });
        slices.push(...(response.slices ?? []));
        cursor = response.nextCursor ?? "";
      } while (cursor);
      return slices;
    },
    staleTime: 60_000
  });
}

/**
 * Fetches open changesets across every slice accessible to the authenticated
 * caller (owned accounts + shared slices) in a single permission-aware,
 * paginated server RPC rather than fanning out per slice on the client.
 */
export function workInboxChangesetsQuery(
  api: Partial<Pick<ApiClient, "listChangesets">>,
  account: string
) {
  return infiniteQueryOptions({
    queryKey: workInboxChangesetsKey(account),
    initialPageParam: "",
    queryFn: async ({ pageParam }): Promise<ListChangesetsResponse> => {
      if (typeof api.listChangesets !== "function") {
        return { changesets: [], nextPageToken: "" };
      }
      return api.listChangesets({
        allAccessible: true,
        statuses: OPEN_CHANGESET_STATUSES,
        summary: true,
        limit: WORK_INBOX_PAGE_SIZE,
        ...(pageParam ? { pageToken: pageParam } : {})
      });
    },
    getNextPageParam: (last: ListChangesetsResponse) => last.nextPageToken || undefined,
    retry: false,
    staleTime: 30_000
  });
}
