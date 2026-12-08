import { queryOptions } from "@tanstack/react-query";

import type { IssueComment, ListIssuesResponse, SliceRef } from "../api/types";
import type { ApiClient } from "../api/useApi";

export const issuesSliceKeyPrefix = (account: string, slice: string) =>
  ["issues", account, slice] as const;

export const issueKey = (account: string, slice: string, number: number) =>
  ["issue", account, slice, number] as const;

export const issueCommentsKey = (account: string, slice: string, number: number) =>
  ["issueComments", account, slice, number] as const;

export function issuesListQuery(
  api: Pick<ApiClient, "listIssues">,
  slice: SliceRef,
  filters: { status?: string; label?: string; query?: string } = {}
) {
  const account = slice.account ?? "";
  const sliceName = slice.slice ?? "";
  const status = filters.status || "open";
  const label = filters.label || "";
  const query = filters.query || "";
  return queryOptions({
    queryKey: [...issuesSliceKeyPrefix(account, sliceName), status, label, query] as const,
    queryFn: async (): Promise<ListIssuesResponse> =>
      api.listIssues({
        slice,
        status,
        label: label || undefined,
        query: query || undefined,
        limit: 100
      })
  });
}

export function issueDetailQuery(
  api: Pick<ApiClient, "getIssue">,
  account: string,
  slice: string,
  number: number
) {
  return queryOptions({
    queryKey: issueKey(account, slice, number),
    queryFn: () =>
      api.getIssue({
        slice: { account, slice },
        number: String(number)
      })
  });
}

export function issueCommentsQuery(
  api: Pick<ApiClient, "listIssueComments">,
  account: string,
  slice: string,
  number: number
) {
  return queryOptions({
    queryKey: issueCommentsKey(account, slice, number),
    queryFn: async (): Promise<IssueComment[]> =>
      (await api.listIssueComments({ slice: { account, slice }, number: String(number) })).comments ?? []
  });
}
