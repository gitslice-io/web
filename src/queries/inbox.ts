import { queryOptions } from "@tanstack/react-query";

import type { Changeset, SharedSlice, Slice, SliceRef } from "../api/types";
import type { ApiClient } from "../api/useApi";
import { statusTabs } from "../lib/changesetFilters";
import { slicesListKey } from "./slices";

const SLICES_PAGE_SIZE = 100;
const WORK_INBOX_MAX_SLICES = 12;
const INBOX_CONCURRENCY = 4;
const WORK_INBOX_CHANGESETS_PER_SLICE = 8;

const OPEN_CHANGESET_STATUSES =
  statusTabs.find((tab) => tab.value === "open")?.statuses ?? [
    "draft",
    "open",
    "published",
    "pending_publish"
  ];

export const workInboxKeyPrefix = ["workInbox"] as const;

export const workInboxChangesetsKey = (sliceKeys: readonly string[]) =>
  [...workInboxKeyPrefix, "changesets", ...sliceKeys] as const;

function sliceRefKey(ref: SliceRef | undefined): string {
  const account = (ref?.account ?? "").trim();
  const slice = (ref?.slice ?? "").trim();
  return account && slice ? `${account}/${slice}` : "";
}

// An account can own a slice and have a direct grant to it. Use one row and
// one request per canonical ref, preferring the account's own record.
export function reviewSlices(owned: readonly Slice[] = [], shared: readonly SharedSlice[] = []) {
  const seen = new Set<string>();
  return [...owned, ...shared.map((grant) => grant.slice)].filter(
    (item): item is Slice & { ref: { account: string; slice: string } } => {
      const key = sliceRefKey(item?.ref);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    }
  );
}

function changesetSortStamp(cs: Changeset): number {
  const raw = cs.updatedAt || cs.createdAt || "";
  if (!raw) {
    return 0;
  }
  const parsed = Date.parse(raw);
  return Number.isNaN(parsed) ? 0 : parsed;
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

// Bound the size of the preview and concurrent requests even for large teams.
export function workInboxChangesetsQuery(
  api: Partial<Pick<ApiClient, "listChangesets">>,
  slices: readonly Slice[]
) {
  const targets = slices.flatMap((slice) => slice.ref ? [slice.ref] : []).slice(0, WORK_INBOX_MAX_SLICES);
  const keys = targets.map(sliceRefKey);

  return queryOptions({
    queryKey: workInboxChangesetsKey(keys),
    queryFn: async () => {
      const responses: Changeset[][] = [];
      let incomplete = false;
      const listChangesets = api.listChangesets?.bind(api);
      if (listChangesets) {
        for (let i = 0; i < targets.length; i += INBOX_CONCURRENCY) {
          const batch = await Promise.allSettled(
            targets.slice(i, i + INBOX_CONCURRENCY).map((authoringSlice) =>
              listChangesets({
                authoringSlice,
                statuses: OPEN_CHANGESET_STATUSES,
                summary: true,
                limit: WORK_INBOX_CHANGESETS_PER_SLICE
              })
            )
          );
          for (const result of batch) {
            if (result.status === "fulfilled") responses.push(result.value?.changesets ?? []);
            else incomplete = true;
          }
        }
      }
      const deduped = new Map<string, Changeset>();
      for (const batch of responses) {
        for (const cs of batch) {
          const id = (cs.id || cs.handle || "").trim();
          if (!id) {
            continue;
          }
          if (!deduped.has(id)) {
            deduped.set(id, cs);
          }
        }
      }

      const changesets = Array.from(deduped.values()).sort(
        (left, right) => changesetSortStamp(right) - changesetSortStamp(left)
      );
      return { changesets, incomplete, checked: targets.length };
    },
    retry: false,
    staleTime: 30_000
  });
}
