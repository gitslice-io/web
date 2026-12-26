import { queryOptions } from "@tanstack/react-query";

import type { IssueComment, ListIssuesResponse, SliceRef } from "../api/types";
import type { ApiClient } from "../api/useApi";

export const issuesSliceKeyPrefix = (account: string, slice: string) =>
  ["issues", account.trim(), slice.trim()] as const;

export const issuesAccountKeyPrefix = (account: string) =>
  ["issues", account.trim(), ""] as const;

export const issueDetailSliceKeyPrefix = (account: string, slice: string) =>
  ["issue", account, slice] as const;

export const issueKey = (account: string, slice: string, number: number) =>
  ["issue", account, slice, number] as const;

export const issueCommentsSliceKeyPrefix = (account: string, slice: string) =>
  ["issueComments", account, slice] as const;

export const issueCommentsKey = (account: string, slice: string, number: number) =>
  ["issueComments", account, slice, number] as const;

export type IssuesListTarget = SliceRef | { account: string; slice?: undefined };

export function issuesListQuery(
  api: Pick<ApiClient, "listIssues">,
  target: IssuesListTarget,
  filters: { status?: string; label?: string; query?: string } = {}
) {
  const account = (target.account ?? "").trim();
  const sliceName = (target.slice ?? "").trim();
  const status = filters.status || "open";
  const label = filters.label || "";
  const query = filters.query || "";
  return queryOptions({
    queryKey: [
      ...(sliceName ? issuesSliceKeyPrefix(account, sliceName) : issuesAccountKeyPrefix(account)),
      status,
      label,
      query
    ] as const,
    queryFn: async (): Promise<ListIssuesResponse> =>
      api.listIssues({
        ...(sliceName ? { slice: { account, slice: sliceName } } : { account }),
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
