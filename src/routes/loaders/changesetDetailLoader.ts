import { isNotFound } from "@tanstack/react-router";
import type { QueryClient } from "@tanstack/react-query";

import type { Changeset } from "../../api/types";
import type { ApiClient } from "../../api/useApi";
import { shortChangesetId } from "../../lib/objectId";
import type { ChangesetSocial } from "../../lib/socialMeta";
import {
  changesetDiffQuery,
  changesetDiffStatsQuery,
  changesetKey,
  changesetQuery,
  changesetReviewsQuery,
  dependentChangesetsQuery,
  reviewThreadsQuery,
  stackQuery
} from "../../queries/changesets";
import { changesetRunsQuery, checksQuery } from "../../queries/checks";
import { isTerminalCheckStatus, isWorkflowRunActive } from "../../lib/checkStatus";
import {
  changedPathsForDiff,
  FULL_DIFF_PATH_LIMIT,
  parseDiffEndpointSelector,
  sortedPatchsets
} from "../../lib/patchsets";
import { lookupOrNotFound } from "../layouts";
import {
  raceWithBudget,
  SSR_INITIAL_BUDGET_MS,
  SSR_SECONDARY_BUDGET_MS
} from "./ssrBudget";

export function changesetSocial(
  changeset: Changeset,
  requestedId: string,
  origin: string
): ChangesetSocial {
  return {
    handle: shortChangesetId(changeset.id ?? "") || requestedId,
    title: changeset.title ?? "",
    description: changeset.description ?? "",
    status: changeset.status ?? "",
    author: changeset.author ?? "",
    account: changeset.authoringSlice?.account ?? "",
    slice: changeset.authoringSlice?.slice ?? "",
    fileCount: changeset.affectedPaths?.length ?? 0,
    origin
  };
}

export interface PrefetchChangesetDetailOptions {
  queryClient: QueryClient;
  api: ApiClient;
  signedIn: boolean;
  changesetId: string;
  from?: string;
  to?: string;
  origin: string;
  lookup?: <T>(fn: () => Promise<T>) => Promise<T>;
  initialBudgetMs?: number;
  secondaryBudgetMs?: number;
}

export async function prefetchChangesetDetailSSR({
  queryClient,
  api,
  signedIn,
  changesetId,
  from,
  to,
  origin,
  lookup = lookupOrNotFound,
  initialBudgetMs = SSR_INITIAL_BUDGET_MS,
  secondaryBudgetMs = SSR_SECONDARY_BUDGET_MS
}: PrefetchChangesetDetailOptions): Promise<ChangesetSocial | undefined> {
  const changesetWork = lookup(() =>
    queryClient.ensureQueryData(changesetQuery(api, changesetId))
  );
  const changeset = await raceWithBudget(changesetWork, initialBudgetMs);
  if (!changeset) {
    void changesetWork.catch(() => undefined);
    return undefined;
  }
  const social = changesetSocial(changeset, changesetId, origin);

  const canonicalChangesetId = changeset.id || changesetId;
  const patchsets = sortedPatchsets(changeset);
  const ids = new Set(
    patchsets
      .map((patchset) => patchset.id)
      .filter((id): id is string => Boolean(id))
  );
  const parsedFrom = parseDiffEndpointSelector(from, ids);
  const fromPatchset = parsedFrom?.raw ?? "";
  const parsedTo = parseDiffEndpointSelector(to, ids);
  const toPatchset =
    parsedTo?.raw ??
    (changeset.currentPatchsetId || patchsets[patchsets.length - 1]?.id || "");
  const checkRunsPatchsetId =
    (parsedTo && !parsedTo.isBase ? parsedTo.patchsetId : undefined) ||
    changeset.currentPatchsetId ||
    patchsets[patchsets.length - 1]?.id ||
    "";
  const authoringSlice = changeset.authoringSlice;

  const panels: Promise<unknown>[] = [];
  if (typeof api.listReviewThreads === "function") {
    panels.push(queryClient.prefetchQuery(reviewThreadsQuery(api, canonicalChangesetId)));
  }
  if (typeof api.listChangesetReviews === "function") {
    panels.push(queryClient.prefetchQuery(changesetReviewsQuery(api, canonicalChangesetId)));
  }
  if (changeset.stackId && typeof api.getStack === "function") {
    panels.push(queryClient.prefetchQuery(stackQuery(api, changeset.stackId)));
  }
  if (signedIn && checkRunsPatchsetId) {
    const checksOpts = checksQuery(api, canonicalChangesetId, checkRunsPatchsetId);
    const checksKeyValue = checksOpts.queryKey;
    panels.push(
      queryClient.prefetchQuery(checksOpts).then(() => {
        // Non-terminal verdicts show live ticking durations; leave them to the browser.
        const resp = queryClient.getQueryData(checksKeyValue);
        if (resp?.checks?.some((verdict) => !isTerminalCheckStatus(verdict.status))) {
          queryClient.removeQueries({ exact: true, queryKey: checksKeyValue });
        }
      })
    );
    const runsOpts = changesetRunsQuery(api, canonicalChangesetId, checkRunsPatchsetId);
    const runsKeyValue = runsOpts.queryKey;
    panels.push(
      queryClient.prefetchQuery(runsOpts).then(() => {
        const runs = queryClient.getQueryData(runsKeyValue);
        if (runs?.some((run) => isWorkflowRunActive(run))) {
          queryClient.removeQueries({ exact: true, queryKey: runsKeyValue });
        }
      })
    );
  }

  const selectedFromPatchset = parsedFrom
    ? patchsets.find((patchset) => patchset.id === parsedFrom.patchsetId)
    : parsedTo?.isBase
      ? patchsets[0]
      : undefined;
  const selectedToPatchset = patchsets.find(
    (patchset) => patchset.id === (parsedTo?.patchsetId ?? toPatchset)
  );
  const usesLazyFileDiffs =
    changedPathsForDiff(selectedFromPatchset, selectedToPatchset).length > FULL_DIFF_PATH_LIMIT;

  await raceWithBudget(
    Promise.allSettled([
      ...panels,
      usesLazyFileDiffs
        ? queryClient.ensureQueryData(
            changesetDiffStatsQuery(api, canonicalChangesetId, fromPatchset, toPatchset)
          )
        : queryClient.ensureQueryData(
            changesetDiffQuery(api, canonicalChangesetId, fromPatchset, toPatchset)
          ),
      ...(authoringSlice?.account && authoringSlice?.slice
        ? [
            queryClient.ensureQueryData(
              dependentChangesetsQuery(api, authoringSlice, changeset.id ?? "")
            )
          ]
        : [])
    ]),
    secondaryBudgetMs
  );

  return social;
}

async function prefetchChangesetDetailClient({
  queryClient,
  api,
  changesetId,
  from,
  to
}: {
  queryClient: QueryClient;
  api: ApiClient;
  changesetId: string;
  from?: string;
  to?: string;
}): Promise<void> {
  try {
    const changeset = await queryClient.ensureQueryData(changesetQuery(api, changesetId));
    const canonicalId = changeset.id || changesetId;
    const patchsets = sortedPatchsets(changeset);
    const ids = new Set(patchsets.map((p) => p.id).filter((id): id is string => Boolean(id)));
    const parsedFrom = parseDiffEndpointSelector(from, ids);
    const fromPatchset = parsedFrom?.raw ?? "";
    const parsedTo = parseDiffEndpointSelector(to, ids);
    const toPatchset =
      parsedTo?.raw ??
      (changeset.currentPatchsetId || patchsets[patchsets.length - 1]?.id || "");
    const selectedFrom = parsedFrom
      ? patchsets.find((p) => p.id === parsedFrom.patchsetId)
      : parsedTo?.isBase
        ? patchsets[0]
        : undefined;
    const selectedTo = patchsets.find((p) => p.id === (parsedTo?.patchsetId ?? toPatchset));
    const usesLazyFileDiffs =
      changedPathsForDiff(selectedFrom, selectedTo).length > FULL_DIFF_PATH_LIMIT;

    if (usesLazyFileDiffs) {
      void queryClient.prefetchQuery(
        changesetDiffStatsQuery(api, canonicalId, fromPatchset, toPatchset)
      );
    } else {
      void queryClient.prefetchQuery(
        changesetDiffQuery(api, canonicalId, fromPatchset, toPatchset)
      );
    }
    if (typeof api.listReviewThreads === "function") {
      void queryClient.prefetchQuery(reviewThreadsQuery(api, canonicalId));
    }
    if (typeof api.listChangesetReviews === "function") {
      void queryClient.prefetchQuery(changesetReviewsQuery(api, canonicalId));
    }
    if (changeset.stackId && typeof api.getStack === "function") {
      void queryClient.prefetchQuery(stackQuery(api, changeset.stackId));
    }
  } catch {
    // Best-effort client prefetch; ChangesetDetailPage handles errors/retries.
  }
}

export async function loadChangesetDetail({
  context,
  deps,
  location,
  params
}: {
  context: {
    getClientApi?: () => ApiClient | undefined;
    queryClient: QueryClient;
  };
  deps?: { from?: string; to?: string };
  location?: { search?: { from?: string; to?: string } };
  params: { id: string };
}): Promise<{ social: ChangesetSocial | undefined }> {
  let social: ChangesetSocial | undefined;
  const from = deps?.from ?? location?.search?.from;
  const to = deps?.to ?? location?.search?.to;
  if (!import.meta.env.SSR) {
    const known = context.queryClient.getQueryData(changesetKey(params.id));
    if (known) {
      social = changesetSocial(known, params.id, window.location.origin);
    }
    const clientApi = context.getClientApi?.();
    if (clientApi) {
      void prefetchChangesetDetailClient({
        queryClient: context.queryClient,
        api: clientApi,
        changesetId: params.id,
        from,
        to
      });
    }
  }
  if (import.meta.env.SSR) {
    try {
      const { createServerApiClient, isServerSignedIn } = await import("../../api/serverApi");
      const { getRequestUrl } = await import("@tanstack/react-start/server");
      const [api, signedIn] = await Promise.all([
        createServerApiClient(),
        isServerSignedIn()
      ]);
      social = await prefetchChangesetDetailSSR({
        queryClient: context.queryClient,
        api,
        signedIn,
        changesetId: params.id,
        from,
        to,
        origin: getRequestUrl().origin
      });
    } catch (error) {
      // A 404 is the answer; any other failure leaves it to the component.
      if (isNotFound(error)) {
        throw error;
      }
    }
  }
  return { social };
}
