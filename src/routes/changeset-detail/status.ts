import type { Changeset } from "../../api/types";
import type { Crumb } from "../../components/Breadcrumb";
import {
  humanizeStatus,
  isMergeableStatus,
  isPublishing,
  isTerminalStatus,
  mergeErrorMessage,
  statusClass
} from "../../lib/changesetStatus";
import { getErrorMessage } from "../../lib/errors";
import { changesetLabel } from "../../lib/objectId";
import { formatSliceRef, sliceBreadcrumbItems } from "../../lib/sliceRoutes";

export {
  changesetLabel,
  humanizeStatus,
  isMergeableStatus,
  isPublishing,
  isTerminalStatus,
  mergeErrorMessage,
  statusClass
};

export function changesetSliceSearch(changeset: Changeset) {
  return formatSliceRef(changeset.authoringSlice);
}

export function changesetBreadcrumbItems({
  changeset,
  sliceSearch,
  viewerAccounts
}: {
  changeset: Changeset;
  sliceSearch: string;
  viewerAccounts?: readonly string[];
}): Crumb[] {
  if (!sliceSearch) {
    return [{ label: "Home", to: "/" }, { label: changesetLabel(changeset) }];
  }

  // "@account › slice › Changesets › id": the slice crumbs already locate the
  // changeset, so neither "Home" nor the slice name is repeated.
  const sliceCrumbs = sliceBreadcrumbItems(changeset.authoringSlice, viewerAccounts);
  return [
    ...(sliceCrumbs.length > 0 ? sliceCrumbs : [{ label: sliceSearch }]),
    {
      label: "Changesets",
      search: { slice: sliceSearch },
      title: `${sliceSearch} changesets`,
      to: "/changesets"
    },
    { label: changesetLabel(changeset) }
  ];
}

export function errorMessage(error: unknown) {
  return getErrorMessage(error, "Request failed.");
}

export const dangerButtonClass =
  "self-end rounded-md border border-rose-300 dark:border-rose-900/60 bg-white dark:bg-zinc-900 px-4 py-2.5 text-sm font-medium text-rose-700 dark:text-rose-300 transition hover:border-rose-500 hover:bg-rose-50 dark:hover:border-rose-700 dark:hover:bg-rose-950/40 active:translate-y-px disabled:cursor-not-allowed disabled:opacity-60";
