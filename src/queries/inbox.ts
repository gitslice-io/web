import { queryOptions } from "@tanstack/react-query";

import type { Changeset, Slice, SliceRef } from "../api/types";
import type { ApiClient } from "../api/useApi";
import { statusTabs } from "../lib/changesetFilters";
import { slicesListKey } from "./slices";

const SLICES_PAGE_SIZE = 100;
const WORK_INBOX_MAX_SLICES = 4;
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

function selectInboxSlices(slices: readonly Slice[]): SliceRef[] {
  const seen = new Set<string>();
  const refs: SliceRef[] = [];
  for (const slice of slices) {
    const account = (slice.ref?.account ?? "").trim();
    const name = (slice.ref?.slice ?? "").trim();
    if (!account || !name) {
      continue;
    }
    const key = `${account}/${name}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    refs.push({ account, slice: name });
    if (refs.length >= WORK_INBOX_MAX_SLICES) {
      break;
    }
  }
  return refs;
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

/**
 * Fetches recent open changesets across up to the first 4 slices of the active
 * account in parallel for the Work Inbox dashboard. Returns `[]` gracefully if
 * `listChangesets` is unavailable or individual slice queries fail.
 */
export function workInboxChangesetsQuery(
  api: Partial<Pick<ApiClient, "listChangesets">>,
  slices: readonly Slice[]
) {
  const targets = selectInboxSlices(slices);
  const keys = targets.map((ref) => sliceRefKey(ref));

  return queryOptions({
    queryKey: workInboxChangesetsKey(keys),
    queryFn: async (): Promise<Changeset[]> => {
      if (targets.length === 0 || typeof api.listChangesets !== "function") {
        return [];
      }
      const listChangesets = api.listChangesets.bind(api);
      const responses = await Promise.all(
        targets.map((authoringSlice) =>
          listChangesets({
            authoringSlice,
            statuses: OPEN_CHANGESET_STATUSES,
            summary: true,
            limit: WORK_INBOX_CHANGESETS_PER_SLICE
          })
            .then((res) => res?.changesets ?? [])
            .catch(() => [] as Changeset[])
        )
      );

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

      return Array.from(deduped.values()).sort(
        (left, right) => changesetSortStamp(right) - changesetSortStamp(left)
      );
    },
    retry: false,
    staleTime: 30_000
  });
}
