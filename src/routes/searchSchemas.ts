import { pathSearchValue } from "../lib/sourceTree";
import { parseStatusTab, type StatusTab } from "../lib/changesetFilters";

// Validated search (query string) shapes of the routes whose addresses carry
// state. Each validator is a pure function from whatever the address held
// (the router has already JSON-parsed it, so "1" may arrive as 1 or "1") to
// the typed object the pages and the SSR loaders read, so the two cannot
// disagree about what an address means and navigation is checked by the
// compiler. Unknown or malformed values are dropped, never thrown on: a broken
// deep link opens the page as if the part were missing.

function text(value: unknown): string | undefined {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed === "" ? undefined : trimmed;
  }
  return undefined;
}

// Typed text, kept as typed (a trailing space is part of what is being typed),
// unless it is blank. The address may have parsed it as a number (?q=2024).
function typedText(value: unknown): string | undefined {
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }
  return typeof value === "string" && value.trim() !== "" ? value : undefined;
}

// An on/off switch in the address: `?history`, `?history=1`, `?history=true`.
function flag(value: unknown): true | undefined {
  if (value === true || value === 1) {
    return true;
  }
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    return normalized !== "" && normalized !== "0" && normalized !== "false" ? true : undefined;
  }
  return undefined;
}

export interface SliceDetailSearch {
  view?: "workflows" | "access";
  folder?: string;
  // The file or folder shown.
  path?: string;
  // The history, tags, Folder Policy, and (for a file) blame views are on, in
  // the address so the back gesture closes them instead of leaving the slice.
  history?: true;
  tags?: true;
  policy?: true;
  blame?: true;
  // The change selected in the blame, a short commit id.
  blameAt?: string;
  // The commit the slice is browsed at (from a tag); unset is the latest.
  at?: string;
}

export function validateSliceDetailSearch(search: Record<string, unknown>): SliceDetailSearch {
  const path = pathSearchValue(search.path);
  const blameAt = text(search.blameAt);
  const at = text(search.at);
  return {
    ...(path ? { path } : {}),
    ...(search.view === "workflows" || search.view === "access"
      ? { view: search.view as "workflows" | "access", ...(text(search.folder) ? { folder: text(search.folder) } : {}) }
      : {}),
    ...(flag(search.history) ? { history: true as const } : {}),
    ...(flag(search.tags) ? { tags: true as const } : {}),
    ...(flag(search.policy) ? { policy: true as const } : {}),
    ...(flag(search.blame) ? { blame: true as const } : {}),
    ...(blameAt ? { blameAt } : {}),
    ...(at ? { at } : {})
  };
}

export type DiffSide = "original" | "changed";

export interface ChangesetDetailSearch {
  // The patchsets compared: the base and the one shown.
  from?: string;
  to?: string;
  // The active review tab ("files" is the default).
  tab?: "files" | "discussion";
  // The file the diff scrolls to.
  file?: string;
  // A review thread id to jump to and highlight.
  thread?: string;
  // Fallback deep-link hint for legacy comment notifications without a thread id.
  focus?: "comment";
  // A changed file read in full, and the side of it.
  view?: string;
  side?: DiffSide;
  // The diff's mode; unified is the default and stays out of the address.
  diff?: "split";
  // Attached agent conversation drawer: patchset id/number, or "1" for current.
  conversation?: string;
}

export function validateChangesetDetailSearch(search: Record<string, unknown>): ChangesetDetailSearch {
  const from = text(search.from);
  const to = text(search.to);
  const tab = search.tab === "files" || search.tab === "discussion" ? search.tab : undefined;
  const file = text(search.file);
  const thread = text(search.thread);
  const focus = search.focus === "comment" ? ("comment" as const) : undefined;
  const view = text(search.view);
  const side = search.side === "original" || search.side === "changed" ? search.side : undefined;
  const conversation = typedText(search.conversation);
  return {
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    ...(tab ? { tab } : {}),
    ...(file ? { file } : {}),
    ...(thread ? { thread } : {}),
    ...(focus ? { focus } : {}),
    ...(view ? { view } : {}),
    ...(side ? { side } : {}),
    ...(search.diff === "split" ? { diff: "split" as const } : {}),
    ...(conversation ? { conversation } : {})
  };
}

export type ChangesetsTriageParam = "ready" | "failing" | "needs_review" | "mine";

export interface ChangesetsSearch {
  // The slice, as account/slice (account:slice also opens).
  slice?: string;
  // Optional account filter in the cross-account /changesets inbox.
  account?: string;
  // When true on a home slice (?slice=<account>/home&exact=1), show only
  // changesets authored directly in the home slice instead of aggregating.
  exact?: true;
  // The status group; open is the default and stays out of the address.
  status?: StatusTab;
  // The typed filter text.
  q?: string;
  // Filter by changeset author username.
  author?: string;
  // Quick triage chip on the open tab; unset means all open.
  triage?: ChangesetsTriageParam;
}

export function validateChangesetsSearch(search: Record<string, unknown>): ChangesetsSearch {
  const slice = text(search.slice);
  const account = text(search.account);
  const exact = flag(search.exact);
  const status = text(search.status) ? parseStatusTab(search.status) : undefined;
  const q = typedText(search.q);
  const author = text(search.author);
  const rawTriage = text(search.triage);
  const triage: ChangesetsTriageParam | undefined =
    rawTriage === "ready" ||
    rawTriage === "failing" ||
    rawTriage === "needs_review" ||
    rawTriage === "mine"
      ? rawTriage
      : undefined;
  return {
    ...(slice ? { slice } : {}),
    ...(account ? { account } : {}),
    ...(exact ? { exact: true as const } : {}),
    ...(status ? { status } : {}),
    ...(q ? { q } : {}),
    ...(author ? { author } : {}),
    ...(triage ? { triage } : {})
  };
}

export interface SliceCreateSearch {
  // The account the new slice starts in.
  account?: string;
}

export function validateSliceCreateSearch(search: Record<string, unknown>): SliceCreateSearch {
  const account = text(search.account);
  return account ? { account } : {};
}

export type IssueStatusFilter = "open" | "closed" | "all";

export interface SliceIssuesSearch {
  // The issue status filter; open is the default and stays out of the address.
  status?: Exclude<IssueStatusFilter, "open">;
  // Selected label filter.
  label?: string;
  // Typed search filter text.
  q?: string;
  // On <account>/home/issues, restricts the list to home itself instead of
  // aggregating issues across all slices in the account.
  exact?: true;
}

export function validateSliceIssuesSearch(search: Record<string, unknown>): SliceIssuesSearch {
  const rawStatus = text(search.status)?.toLowerCase();
  const status = rawStatus === "closed" || rawStatus === "all" ? rawStatus : undefined;
  const label = text(search.label);
  const q = typedText(search.q);
  return {
    ...(status ? { status } : {}),
    ...(label ? { label } : {}),
    ...(q ? { q } : {}),
    ...(flag(search.exact) ? { exact: true as const } : {})
  };
}

export interface SliceReleasesSearch {
  // The active sub-view on the Releases page; releases is the default and stays out of the address.
  view?: "tags";
}

export function validateSliceReleasesSearch(search: Record<string, unknown>): SliceReleasesSearch {
  return text(search.view)?.toLowerCase() === "tags" ? { view: "tags" } : {};
}

export type AccountTab =
  | "overview"
  | "workflows"
  | "agents"
  | "runners"
  | "groups"
  | "people"
  | "secrets";

export type AccountWorkflowsView = "scheduled" | "manual" | "triggered" | "checks" | "runs";

export interface AccountSearch {
  // The active tab on an account page; overview is the default and stays out of the address.
  tab?: Exclude<AccountTab, "overview">;
  // Sub-view inside the Account Workflows Hub (?tab=workflows&view=scheduled|manual|triggered|checks|runs).
  view?: AccountWorkflowsView;
}

export function validateAccountSearch(search: Record<string, unknown>): AccountSearch {
  const raw = text(search.tab);
  const rawView = text(search.view);
  const view: AccountWorkflowsView | undefined =
    rawView === "scheduled" ||
    rawView === "manual" ||
    rawView === "triggered" ||
    rawView === "checks" ||
    rawView === "runs"
      ? rawView
      : undefined;
  if (raw === "workflows") {
    return view ? { tab: "workflows", view } : { tab: "workflows" };
  }
  if (
    raw === "agents" ||
    raw === "runners" ||
    raw === "groups" ||
    raw === "people" ||
    raw === "secrets"
  ) {
    return { tab: raw };
  }
  return {};
}

export interface ReaderSearch {
  // The commit the page is read at; unset is the latest.
  at?: string;
}

export function validateReaderSearch(search: Record<string, unknown>): ReaderSearch {
  const at = text(search.at);
  return at ? { at } : {};
}

export interface RunnerStatsSearch {
  // The aggregation window; 24h is the default and stays out of the address.
  window?: "7d" | "30d";
}

export function validateRunnerStatsSearch(search: Record<string, unknown>): RunnerStatsSearch {
  const raw = text(search.window);
  if (raw === "7d" || raw === "30d") {
    return { window: raw };
  }
  return {};
}

export { validateSearchPageSearch, type SearchPageSearch } from "../lib/searchQuery";

