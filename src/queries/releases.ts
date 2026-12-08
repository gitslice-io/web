import { queryOptions } from "@tanstack/react-query";

import type { Release, SliceRef } from "../api/types";
import type { ApiClient } from "../api/useApi";

export const releasesSliceKeyPrefix = (account: string, slice: string) =>
  ["releases", account, slice] as const;

export function releasesListQuery(
  api: Pick<ApiClient, "listReleases">,
  slice: SliceRef,
  includeDrafts = false
) {
  const account = slice.account ?? "";
  const sliceName = slice.slice ?? "";
  return queryOptions({
    queryKey: [...releasesSliceKeyPrefix(account, sliceName), includeDrafts] as const,
    queryFn: async (): Promise<Release[]> =>
      (await api.listReleases({ slice, includeDrafts, limit: 50 })).releases ?? []
  });
}
