import { queryOptions } from "@tanstack/react-query";

export interface NativeReleasePayload {
  tagName?: string;
  tag_name?: string;
  commitId?: string;
  commit_id?: string;
  title?: string;
  body?: string;
  draft?: boolean;
  prerelease?: boolean;
  publishedAt?: string;
  published_at?: string;
  createdAt?: string;
  created_at?: string;
}

export const cliReleasesKey = (apiBaseUrl: string) => ["cliReleases", apiBaseUrl] as const;

export function cliReleasesQuery(apiBaseUrl: string) {
  const base = apiBaseUrl.trim().replace(/\/+$/, "");
  return queryOptions({
    queryKey: cliReleasesKey(base),
    queryFn: async ({ signal }): Promise<NativeReleasePayload[]> => {
      const url = `${base}/gitslice.core.v1.ReleaseService/ListReleases`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slice: { account: "gitslice", slice: "cli" },
          includeDrafts: false,
          limit: 50
        }),
        signal
      });
      if (!res.ok) {
        return [];
      }
      const data = (await res.json()) as { releases?: unknown };
      return Array.isArray(data?.releases) ? (data.releases as NativeReleasePayload[]) : [];
    },
    retry: false,
    staleTime: 5 * 60_000
  });
}
