import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { Suspense, lazy, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Link, useLoaderData, useNavigate, useParams, useSearch } from "@tanstack/react-router";

import { isDefiniteClientError, isNotFoundError } from "../api/rpcError";
import type { ListSlicesResponse } from "../api/types";
import { useApi } from "../api/useApi";
import { useAppAuth } from "../auth/AppAuthProvider";
import { rememberAvatarVersion } from "../components/AccountAvatar";
import { MonorepoCard } from "../components/slices/MonorepoCard";
import {
  SliceLoadingBlock,
  SliceNotice,
  VisibilityBadge,
  formatPathPreview,
  getErrorMessage
} from "../components/slices/SlicePageParts";
import { Timestamp } from "../components/Timestamp";
import { Button, buttonClassName } from "../components/ui/Button";
import { InfoPopover } from "../components/ui/InfoPopover";
import { canAdmin, membershipFor } from "../lib/accounts";
import { safeDetailsUrl } from "../lib/checkStatus";
import { isHomeSlice, isSliceSort, loadSliceSort, saveSliceSort, sliceSorts, sortSlices, type SliceSort } from "../lib/sliceOrder";
import { toSliceRouteParams } from "../lib/sliceRoutes";
import { accountProfileQuery, accountSlicesQuery } from "../queries/accounts";
import { seedSliceCache } from "../queries/slices";
import { useSelection } from "../state/selection";
import { AccountProfileHeader } from "./account/AccountProfileHeader";
import { GitHubIdentityPanel } from "./account/GitHubIdentityPanel";
import { YourAccounts } from "./account/YourAccounts";
import type { AccountSearch, AccountTab } from "./searchSchemas";
import { Select } from "../components/ui/Select";

const LazyAccountWorkflowsHub = lazy(() =>
  import("../components/automations/AccountWorkflowsHub").then((mod) => ({
    default: mod.AccountWorkflowsHub
  }))
);
const LazyAccountSecretsPanel = lazy(() =>
  import("../components/secrets/AccountSecretsPanel").then((mod) => ({
    default: mod.AccountSecretsPanel
  }))
);
const LazyAccountRunnerPanel = lazy(() =>
  import("../components/slices/AccountRunnerPanel").then((mod) => ({
    default: mod.AccountRunnerPanel
  }))
);
const LazyAccountGroups = lazy(() =>
  import("../components/slices/AccountGroups").then((mod) => ({
    default: mod.AccountGroups
  }))
);
const LazyAccountPeople = lazy(() =>
  import("../components/slices/AccountPeople").then((mod) => ({
    default: mod.AccountPeople
  }))
);
const LazyRunnersList = lazy(() =>
  import("../components/slices/RunnersList").then((mod) => ({
    default: mod.RunnersList
  }))
);
const LazyOwnedAgents = lazy(() =>
  import("../components/slices/OwnedAgents").then((mod) => ({
    default: mod.OwnedAgents
  }))
);
const LazyProfileEditor = lazy(() =>
  import("./account/ProfileEditor").then((mod) => ({
    default: mod.ProfileEditor
  }))
);

// An account's page, personal or organization: its slices that the visitor can
// open, and for account members, tabbed sections for agents, CI runners, and
// organization people. Anyone sees the public slices; members see every slice.
export function AccountPage() {
  const api = useApi();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { authKind, isLoaded } = useAppAuth();
  const { memberships, activeAccount, setActiveAccount } = useSelection();
  const params = useParams({ from: "/publicApp/accounts/$account" });
  const loaderData = useLoaderData({ strict: false }) as
    | { initialSort?: SliceSort }
    | undefined;
  const search = useSearch({ strict: false }) as AccountSearch;
  const account = params.account ?? "";
  // The viewer's place in this account, if they belong to it.
  const membership = membershipFor(memberships, account);
  const initialSort =
    loaderData?.initialSort && isSliceSort(loaderData.initialSort) ? loaderData.initialSort : "name";
  const [sort, setSort] = useState<SliceSort>(initialSort);
  // Read saved sort after mount so SSR and initial client hydration match while
  // syncing existing localStorage preferences into the SSR cookie for future visits.
  useEffect(() => {
    const saved = loadSliceSort();
    if (saved !== initialSort) {
      setSort(saved);
    }
    if (saved !== "name") {
      saveSliceSort(saved);
    }
  }, [initialSort]);

  const slicesQuery = useInfiniteQuery({
    ...accountSlicesQuery(api, account, membership?.role ?? "", sort),
    // Wait for auth, so a member's token is attached and their private slices
    // are included on the first request.
    enabled: Boolean(isLoaded && account),
    // Keep the current list mounted when changing sort order or resolving
    // membership role for the same account so the page does not flash.
    placeholderData: (previousData, previousQuery) =>
      previousQuery?.queryKey[1] === account ? previousData : undefined,
    // Asking again does not change a definite answer (no such account, not
    // signed in, not allowed); only failures that may pass are retried.
    retry: (count, error) => !isDefiniteClientError(error) && count < 2
  });
  const profileQuery = useQuery({
    ...accountProfileQuery(api, account),
    enabled: Boolean(account),
    retry: (count, error) => !isDefiniteClientError(error) && count < 2
  });
  const profile = profileQuery.data;
  // Every avatar of this account on the page uses the picture the profile
  // names, so an upload shows everywhere at once.
  useEffect(() => {
    if (profile?.account) {
      rememberAvatarVersion(profile.account, profile.avatarVersion ?? "");
    }
  }, [profile?.account, profile?.avatarVersion]);
  const pages = slicesQuery.data?.pages ?? [];
  useEffect(() => {
    if (slicesQuery.data?.pages.length) {
      seedSliceCache(
        queryClient,
        slicesQuery.data.pages.flatMap((page: ListSlicesResponse) => page.slices ?? []),
        slicesQuery.dataUpdatedAt
      );
    }
  }, [queryClient, slicesQuery.data, slicesQuery.dataUpdatedAt]);
  const slices = sortSlices(
    pages.flatMap((page: ListSlicesResponse) => page.slices ?? []),
    sort
  );
  const homeSlice = slices.find((slice) => isHomeSlice(slice));
  const viewSlices = homeSlice ? slices.filter((slice) => slice !== homeSlice) : slices;
  const kind = membership?.kind || profile?.kind || pages[0]?.accountKind || "";
  const displayKind = authKind === "agent" && membership?.kind === "personal" ? "agent" : kind;
  const notFound = isNotFoundError(slicesQuery.error) || isNotFoundError(profileQuery.error);
  // An organization's owners and admins edit its profile; a person edits their own.
  const canEditProfile =
    membership?.kind === "personal" || (membership?.kind === "organization" && canAdmin(membership));
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    setEditing(false);
  }, [account]);

  const tabs: Array<{ id: AccountTab; label: string }> = [];
  if (membership) {
    tabs.push({ id: "overview", label: "Overview" });
    tabs.push({ id: "workflows", label: "Workflows" });
    if (membership.kind === "personal") {
      tabs.push({ id: "agents", label: "Agents" });
    }
    if (membership.kind === "personal" || canAdmin(membership)) {
      tabs.push({ id: "runners", label: "Runners" });
    }
    tabs.push({ id: "groups", label: "Groups" });
    if (kind === "organization") {
      tabs.push({ id: "people", label: "People" });
    }
    if (canAdmin(membership)) {
      tabs.push({ id: "secrets", label: "Secrets" });
    }
  } else if (search.tab === "workflows" || slices.length > 0) {
    tabs.push({ id: "overview", label: "Overview" });
    tabs.push({ id: "workflows", label: "Workflows" });
  }
  const hasTabs = tabs.length > 1;
  const requestedTab: AccountTab =
    search.tab && tabs.some((tab) => tab.id === search.tab) ? search.tab : "overview";
  const [activeTab, setActiveTab] = useState<AccountTab>(requestedTab);
  useEffect(() => {
    setActiveTab(requestedTab);
  }, [requestedTab, account]);

  const resolvedTab: AccountTab = tabs.some((tab) => tab.id === activeTab) ? activeTab : "overview";
  const tabRefs = useRef<Partial<Record<AccountTab, HTMLButtonElement | null>>>({});

  function selectTab(next: AccountTab) {
    setActiveTab(next);
    const button = tabRefs.current[next];
    if (button && typeof button.scrollIntoView === "function") {
      button.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    void navigate({
      params: { account },
      replace: true,
      search: next === "overview" ? {} : { tab: next },
      to: "/accounts/$account"
    });
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let nextIndex = -1;
    if (event.key === "ArrowRight") {
      nextIndex = (index + 1) % tabs.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (index - 1 + tabs.length) % tabs.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = tabs.length - 1;
    }
    if (nextIndex === -1) {
      return;
    }
    event.preventDefault();
    const target = tabRefs.current[tabs[nextIndex].id];
    target?.focus();
    if (target && typeof target.scrollIntoView === "function") {
      target.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }

  const overviewContent = (
    <>
      {homeSlice ? (
        <MonorepoCard account={account} className={hasTabs ? "" : "mt-5"} homeSlice={homeSlice} />
      ) : null}

      <div className={`mb-3 ${homeSlice || !hasTabs ? "mt-5" : ""} flex flex-wrap items-center justify-between gap-2.5`}>
        <div className="flex min-w-0 items-center gap-1.5">
          <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">Slices</h2>
          {!slicesQuery.isPending && viewSlices.length > 0 && !slicesQuery.hasNextPage ? (
            <span className="rounded-full bg-slate-100 px-1.5 py-px text-[11px] font-medium tabular-nums text-slate-600 dark:bg-zinc-800 dark:text-zinc-400">
              {viewSlices.length}
            </span>
          ) : null}
          <InfoPopover docSection="concepts" label="About Slices">
            {membership ? (
              <>
                Focused views, access boundaries, and Git mirrors over{" "}
                <span className="whitespace-nowrap font-mono">//{account}</span>. Others see only
                public slices.
              </>
            ) : (
              <>Public slice views owned by {account}.</>
            )}
          </InfoPopover>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <label className="flex shrink-0 items-center gap-1.5 text-xs text-slate-500 dark:text-zinc-400">
            <span className="sr-only sm:not-sr-only">Sort</span>
            <Select
              align="right"
              size="sm"
              onChange={(event) => {
                if (isSliceSort(event.target.value)) {
                  setSort(event.target.value);
                  saveSliceSort(event.target.value);
                }
              }}
              value={sort}
            >
              {sliceSorts.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </label>
          {canAdmin(membership) ? (
            <Link
              className={buttonClassName({ size: "sm", variant: "primary" })}
              search={{ account }}
              to="/slices/new"
            >
              New slice
            </Link>
          ) : null}
        </div>
      </div>
      {slicesQuery.isPending ? (
        <SliceLoadingBlock />
      ) : slicesQuery.isError ? (
        <SliceNotice title="Could not load slices" tone="error">
          {getErrorMessage(slicesQuery.error)}
        </SliceNotice>
      ) : slices.length === 0 ? (
        <SliceNotice title={membership ? "No slices yet" : "No public slices"}>
          {membership ? `${account} has no slices yet.` : `${account} has no public slices.`}
        </SliceNotice>
      ) : viewSlices.length === 0 ? (
        <SliceNotice title="No additional slice views yet">
          Browse everything in <span className="whitespace-nowrap font-mono">//{account}</span> above, or create a slice view to scope checkouts,
          share specific folders, or mirror a folder to Git.
        </SliceNotice>
      ) : (
        <ul className="divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm shadow-slate-200/50 dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900 dark:shadow-black/50">
          {viewSlices.map((slice) => {
            const routeParams = toSliceRouteParams(slice.ref);
            const name = slice.ref?.slice ?? slice.id ?? "slice";
            const description = (slice.description ?? "").trim();
            const paths = slice.definition?.includedPaths ?? [];
            // The date the list is sorted by, when it is sorted by one.
            const when = sort === "active" ? slice.lastActivityAt || slice.createdAt : sort === "newest" ? slice.createdAt : "";
            const body = (
              <>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="truncate font-medium text-zinc-950 dark:text-zinc-50">{name}</span>
                  </span>
                  {description ? (
                    <span className="mt-1 line-clamp-1 text-xs leading-5 text-slate-600 dark:text-zinc-300 sm:line-clamp-2">
                      {description}
                    </span>
                  ) : null}
                  {paths.length > 0 || when ? (
                    <span className="mt-1 flex min-w-0 items-center gap-1.5 text-xs text-slate-500 dark:text-zinc-400 sm:gap-2">
                      {paths.length > 0 ? (
                        <span className="min-w-0 truncate font-mono">
                          {formatPathPreview(paths)}
                        </span>
                      ) : null}
                      {paths.length > 0 && when ? (
                        <span aria-hidden="true" className="shrink-0 text-slate-300 dark:text-zinc-700">
                          ·
                        </span>
                      ) : null}
                      {when ? (
                        <span className="shrink-0">
                          {sort === "active" ? "Active " : "Created "}
                          <Timestamp relative value={when} />
                        </span>
                      ) : null}
                    </span>
                  ) : null}
                </span>
                <span className="flex shrink-0 items-center gap-2 pt-0.5">
                  <VisibilityBadge visibility={slice.definition?.visibility} />
                  {routeParams ? (
                    <span
                      aria-hidden="true"
                      className="text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-slate-500 dark:text-zinc-700 dark:group-hover:text-zinc-400"
                    >
                      ›
                    </span>
                  ) : null}
                </span>
              </>
            );
            return (
              <li key={slice.id ?? name}>
                {routeParams ? (
                  <Link
                    className="group flex items-start justify-between gap-3 px-4 py-3 transition hover:bg-slate-50 dark:hover:bg-zinc-950"
                    params={routeParams}
                    to="/slices/$account/$slice"
                  >
                    {body}
                  </Link>
                ) : (
                  <div className="flex items-start justify-between gap-3 px-4 py-3">{body}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {slicesQuery.hasNextPage ? (
        <div className="mt-4 flex justify-center">
          <Button
            disabled={slicesQuery.isFetchingNextPage}
            onClick={() => void slicesQuery.fetchNextPage()}
            size="md"
            variant="secondary"
          >
            {slicesQuery.isFetchingNextPage ? "Loading…" : "Show more"}
          </Button>
        </div>
      ) : null}

      {membership?.kind === "personal" ? (
        <>
          <GitHubIdentityPanel />
          <YourAccounts memberships={memberships} />
        </>
      ) : null}
    </>
  );

  return (
    <section className="mx-auto w-full max-w-[100rem]">
      {notFound ? (
        <div className="mt-2">
          <SliceNotice title="No such account">There is no account named {account}.</SliceNotice>
        </div>
      ) : (
        <>
          <AccountProfileHeader
            account={account}
            activeAccount={activeAccount}
            canEditProfile={canEditProfile}
            displayKind={displayKind}
            editing={editing}
            membership={membership}
            onEdit={() => setEditing(true)}
            onSwitchAccount={setActiveAccount}
            profile={profile}
          />

          {editing && canEditProfile && profile ? (
            <Suspense fallback={<SliceLoadingBlock />}>
              <LazyProfileEditor
                account={account}
                key={account}
                onDone={() => setEditing(false)}
                profile={profile}
              />
            </Suspense>
          ) : profile && (profile.description || safeDetailsUrl(profile.website)) ? (
            <div className="mt-3 max-w-3xl space-y-1 text-sm leading-6 text-slate-700 dark:text-zinc-300">
              {profile.description ? <p className="whitespace-pre-line">{profile.description}</p> : null}
              {(() => {
                const safeWebsite = safeDetailsUrl(profile.website);
                if (!safeWebsite) {
                  return null;
                }
                return (
                  <a
                    className="inline-block break-all text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
                    href={safeWebsite}
                    rel="noopener noreferrer nofollow ugc"
                    target="_blank"
                  >
                    {(profile.website ?? safeWebsite).replace(/^https?:\/\//, "")}
                  </a>
                );
              })()}
            </div>
          ) : null}

          {hasTabs ? (
            <>
              <div
                aria-label="Account sections"
                className="mt-4 flex flex-nowrap items-center gap-0.5 overflow-x-auto overscroll-x-contain border-b border-slate-200 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden dark:border-zinc-800 sm:gap-1"
                role="tablist"
              >
                {tabs.map((tab, index) => {
                  const selected = resolvedTab === tab.id;
                  return (
                    <button
                      aria-selected={selected}
                      className="relative flex-none whitespace-nowrap cursor-pointer px-1.5 py-2 text-[13px] font-medium text-slate-600 transition hover:text-zinc-950 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-zinc-950 aria-selected:text-zinc-950 after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:border-b-2 after:border-transparent aria-selected:after:border-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-50 dark:focus-visible:outline-zinc-100 dark:aria-selected:text-zinc-50 dark:aria-selected:after:border-zinc-50 sm:px-3 sm:text-sm"
                      id={`account-tab-${tab.id}`}
                      key={tab.id}
                      onClick={() => selectTab(tab.id)}
                      onKeyDown={(event) => handleTabKeyDown(event, index)}
                      ref={(el) => {
                        tabRefs.current[tab.id] = el;
                      }}
                      role="tab"
                      tabIndex={selected ? 0 : -1}
                      type="button"
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              <div
                aria-labelledby={`account-tab-${resolvedTab}`}
                className="mt-4"
                role="tabpanel"
              >
                {resolvedTab === "overview" ? overviewContent : null}
                {resolvedTab !== "overview" ? (
                  <Suspense fallback={<SliceLoadingBlock />}>
                    {resolvedTab === "workflows" ? (
                      <LazyAccountWorkflowsHub
                        account={account}
                        canRunManual={
                          Boolean(membership) &&
                          membership?.role !== "reader"
                        }
                        initialView={search.view}
                        isAccountAdmin={canAdmin(membership)}
                        key={account}
                        onViewChange={(nextView) => {
                          void navigate({
                            params: { account },
                            replace: true,
                            search: { tab: "workflows", view: nextView },
                            to: "/accounts/$account"
                          });
                        }}
                      />
                    ) : null}
                    {resolvedTab === "agents" && membership?.kind === "personal" ? <LazyOwnedAgents /> : null}
                    {resolvedTab === "runners" && membership ? (
                      <div className="grid gap-8">
                        <LazyAccountRunnerPanel
                          account={account}
                          canEdit={canAdmin(membership)}
                          className=""
                          key={account}
                        />
                        {membership.kind === "personal" || canAdmin(membership) ? (
                          <LazyRunnersList
                            forAccount={kind === "organization" ? account : undefined}
                            scopeNote={
                              kind === "organization"
                                ? `Showing runners you administer and runners shared with @${account}`
                                : "Showing all runners across accounts you administer"
                            }
                            watchAccounts={
                              kind === "organization"
                                ? [account]
                                : memberships
                                    .map((m) => m.account)
                                    .filter((a): a is string => Boolean(a))
                            }
                          />
                        ) : null}
                      </div>
                    ) : null}
                    {resolvedTab === "groups" && membership ? (
                      <LazyAccountGroups account={account} className="" key={account} membership={membership} />
                    ) : null}
                    {resolvedTab === "people" && membership && kind === "organization" ? (
                      <LazyAccountPeople account={account} className="" key={account} membership={membership} />
                    ) : null}
                    {resolvedTab === "secrets" && canAdmin(membership) ? (
                      <LazyAccountSecretsPanel account={account} key={account} />
                    ) : null}
                  </Suspense>
                ) : null}
              </div>
            </>
          ) : (
            overviewContent
          )}
        </>
      )}
    </section>
  );
}
