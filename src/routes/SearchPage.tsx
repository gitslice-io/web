import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect, useMemo, useState, type FormEvent } from "react";

import { useApi } from "../api/useApi";
import { useAppAuth } from "../auth/AppAuthProvider";
import { Breadcrumb, type Crumb } from "../components/Breadcrumb";
import { PageHeader } from "../components/PageHeader";
import { InfoPopover } from "../components/ui/InfoPopover";
import { SliceLoadingBlock, SliceNotice, getErrorMessage } from "../components/slices/SlicePageParts";
import { parseSliceRef, sliceBreadcrumbItems } from "../lib/sliceRoutes";
import { codeSearchQuery } from "../queries/search";
import { useSelection } from "../state/selection";
import { SearchForm } from "./search/SearchForm";
import { SearchResults } from "./search/SearchResults";
import { groupMatchesByFile } from "./search/searchHighlights";
import type { SearchPageSearch } from "./searchSchemas";

export function SearchPage() {
  const api = useApi();
  const navigate = useNavigate();
  const { isLoaded, isSignedIn } = useAppAuth();
  const { accounts: viewerAccounts } = useSelection();
  const search = useSearch({ from: "/publicApp/search" });

  const parsedSlice = useMemo(() => parseSliceRef(search.slice), [search.slice]);
  const activeQuery = (search.q ?? "").trim();
  const activeAccount = parsedSlice ? "" : (search.account ?? "").trim();
  const activePath = (search.path ?? "").trim();
  const activeGlob = (search.glob ?? "").trim();
  const activeRegex = Boolean(search.regex);
  const activeCase = Boolean(search.case);
  const activeIgnored = Boolean(search.ignored);

  // Controlled form draft synced with URL search params on navigation.
  const [draftQuery, setDraftQuery] = useState(search.q ?? "");
  const [draftPath, setDraftPath] = useState(search.path ?? "");
  const [draftGlob, setDraftGlob] = useState(search.glob ?? "");
  const [draftScopeInput, setDraftScopeInput] = useState(search.slice ?? search.account ?? "");
  const [draftRegex, setDraftRegex] = useState(activeRegex);
  const [draftCase, setDraftCase] = useState(activeCase);
  const [draftIgnored, setDraftIgnored] = useState(activeIgnored);

  useEffect(() => {
    setDraftQuery(search.q ?? "");
    setDraftPath(search.path ?? "");
    setDraftGlob(search.glob ?? "");
    setDraftScopeInput(search.slice ?? search.account ?? "");
    setDraftRegex(Boolean(search.regex));
    setDraftCase(Boolean(search.case));
    setDraftIgnored(Boolean(search.ignored));
  }, [search.q, search.path, search.glob, search.slice, search.account, search.regex, search.case, search.ignored]);

  const hasScopeForQuery = Boolean(parsedSlice || activeAccount || isSignedIn);

  const wirePathPrefix = activePath.startsWith("//")
    ? activePath.slice(1)
    : activePath;

  const searchQuery = useQuery({
    ...codeSearchQuery(api, {
      query: activeQuery,
      ...(parsedSlice ? { slice: parsedSlice } : {}),
      ...(!parsedSlice && activeAccount ? { account: activeAccount } : {}),
      ...(wirePathPrefix ? { pathPrefix: wirePathPrefix } : {}),
      ...(activeGlob ? { glob: activeGlob } : {}),
      regex: activeRegex,
      caseSensitive: activeCase,
      includeIgnored: activeIgnored,
      signedIn: Boolean(isSignedIn),
      maxResults: 100
    }),
    enabled: Boolean(isLoaded && activeQuery && hasScopeForQuery),
    placeholderData: keepPreviousData
  });

  const matches = searchQuery.data?.matches ?? [];
  const fileGroups = useMemo(() => groupMatchesByFile(matches), [matches]);

  function applyNavigation(next: SearchPageSearch) {
    void navigate({
      to: "/search",
      search: next
    });
  }

  function resolveDraftScope(rawScope: string): Pick<SearchPageSearch, "slice" | "account"> {
    const trimmed = rawScope.trim().replace(/^@/, "");
    if (!trimmed) {
      return {};
    }
    const asSlice = parseSliceRef(trimmed);
    if (asSlice) {
      return { slice: `${asSlice.account}/${asSlice.slice}` };
    }
    return { account: trimmed };
  }

  function buildSearchParams(
    scopeParams: Pick<SearchPageSearch, "slice" | "account">,
    opts: { q: string; regex: boolean; case: boolean; ignored: boolean }
  ): SearchPageSearch {
    const p = draftPath.trim();
    const g = draftGlob.trim();
    return {
      ...(opts.q ? { q: opts.q } : {}),
      ...scopeParams,
      ...(p ? { path: p } : {}),
      ...(g ? { glob: g } : {}),
      ...(opts.regex ? { regex: true as const } : {}),
      ...(opts.case ? { case: true as const } : {}),
      ...(opts.ignored ? { ignored: true as const } : {})
    };
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const scopeParams = parsedSlice
      ? { slice: `${parsedSlice.account}/${parsedSlice.slice}` }
      : resolveDraftScope(draftScopeInput);
    applyNavigation(
      buildSearchParams(scopeParams, {
        q: draftQuery.trim(),
        regex: draftRegex,
        case: draftCase,
        ignored: draftIgnored
      })
    );
  }

  function updateScope(nextScope: Pick<SearchPageSearch, "slice" | "account">) {
    applyNavigation(
      buildSearchParams(nextScope, {
        q: draftQuery.trim() || activeQuery,
        regex: draftRegex,
        case: draftCase,
        ignored: draftIgnored
      })
    );
  }

  function applyOptionUpdate(patch: { regex?: boolean; case?: boolean; ignored?: boolean }) {
    const scopeParams = parsedSlice
      ? { slice: `${parsedSlice.account}/${parsedSlice.slice}` }
      : resolveDraftScope(draftScopeInput);
    applyNavigation(
      buildSearchParams(scopeParams, {
        q: draftQuery.trim() || activeQuery,
        regex: patch.regex ?? draftRegex,
        case: patch.case ?? draftCase,
        ignored: patch.ignored ?? draftIgnored
      })
    );
  }

  const breadcrumbItems: Crumb[] = [{ label: "Home", to: "/" }];
  if (parsedSlice) {
    breadcrumbItems.push(...sliceBreadcrumbItems(parsedSlice, viewerAccounts));
  } else if (activeAccount) {
    breadcrumbItems.push({
      label: `@${activeAccount}`,
      params: { account: activeAccount },
      to: "/accounts/$account"
    });
  }
  breadcrumbItems.push({ label: "Search" });

  const scopeTitle = parsedSlice
    ? `Search ${parsedSlice.account}/${parsedSlice.slice}`
    : activeAccount
      ? `Search @${activeAccount}`
      : "Search code";

  const accountOptions = useMemo(() => {
    const list = [...viewerAccounts];
    if (activeAccount && !list.includes(activeAccount)) {
      list.unshift(activeAccount);
    }
    return list;
  }, [viewerAccounts, activeAccount]);

  return (
    <section className="mx-auto w-full max-w-[100rem]">
      <PageHeader
        breadcrumb={<Breadcrumb items={breadcrumbItems} />}
        title={
          <div className="flex min-w-0 items-center gap-1.5">
            <h1 className="truncate text-base font-semibold tracking-normal text-zinc-950 dark:text-zinc-50 sm:text-lg">
              {scopeTitle}
            </h1>
            <InfoPopover
              docHash="query-syntax"
              docLabel="Search & Code Intel docs"
              docSection="search"
              label="About code and symbol search"
            >
              Search literal text, RE2 regex, Markdown frontmatter (<code>fm:key=value</code>), or
              compiler-precise SCIP symbols (<code>sym:Name kind:fn</code>).
            </InfoPopover>
          </div>
        }
      />

      <SearchForm
        accountOptions={accountOptions}
        activeAccount={activeAccount}
        activeQuery={activeQuery}
        draftCase={draftCase}
        draftGlob={draftGlob}
        draftIgnored={draftIgnored}
        draftPath={draftPath}
        draftQuery={draftQuery}
        draftRegex={draftRegex}
        draftScopeInput={draftScopeInput}
        isSignedIn={Boolean(isSignedIn)}
        onDraftCaseChange={setDraftCase}
        onDraftGlobChange={setDraftGlob}
        onDraftIgnoredChange={setDraftIgnored}
        onDraftPathChange={setDraftPath}
        onDraftQueryChange={setDraftQuery}
        onDraftRegexChange={setDraftRegex}
        onDraftScopeInputChange={setDraftScopeInput}
        onOptionUpdate={applyOptionUpdate}
        onSubmit={handleSubmit}
        onUpdateScope={updateScope}
        parsedSlice={parsedSlice}
      />

      {!activeQuery ? (
        <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/70 px-6 py-10 text-center dark:border-zinc-800 dark:bg-zinc-900/40">
          <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
            Search source code across slices and accounts
          </p>
          <p className="mt-1 text-sm text-slate-600 dark:text-zinc-400">
            Enter a literal string or enable Regex, and optionally narrow by slice, path prefix, or glob pattern.
          </p>
        </div>
      ) : !isLoaded ? (
        <SliceLoadingBlock />
      ) : !hasScopeForQuery ? (
        <div
          className="rounded-lg border border-amber-200 bg-amber-50/80 px-4 py-4 text-sm text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-100"
          role="status"
        >
          <p className="font-medium">Choose a public account or slice, or sign in to search your accounts.</p>
          <p className="mt-1 text-amber-900/90 dark:text-amber-200/90">
            Enter an account or slice in the Scope field above (for example{" "}
            <button
              className="font-mono underline decoration-amber-600/60 underline-offset-2 hover:text-zinc-950 dark:hover:text-white"
              onClick={() => updateScope({ account: "gitslice" })}
              type="button"
            >
              gitslice
            </button>
            ), or{" "}
            <Link className="font-medium underline underline-offset-2" reloadDocument to="/login">
              sign in
            </Link>{" "}
            to search across all accounts you belong to.
          </p>
        </div>
      ) : searchQuery.isError ? (
        <SliceNotice title="Search failed" tone="error">
          {getErrorMessage(searchQuery.error)}
        </SliceNotice>
      ) : searchQuery.isPending || (searchQuery.isPlaceholderData && fileGroups.length === 0) ? (
        <SliceLoadingBlock />
      ) : (
        <SearchResults
          activeCase={activeCase}
          activeQuery={activeQuery}
          activeRegex={activeRegex}
          data={searchQuery.data}
          fileGroups={fileGroups}
          isPlaceholderData={searchQuery.isPlaceholderData}
          matchCount={matches.length}
        />
      )}
    </section>
  );
}
