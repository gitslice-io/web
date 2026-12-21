import { useId, type FormEvent } from "react";

import type { SliceRef } from "../../api/types";
import { Select } from "../../components/ui/Select";
import type { SearchPageSearch } from "../searchSchemas";

interface SearchFormProps {
  parsedSlice: SliceRef | null;
  activeQuery: string;
  activeAccount: string;
  isSignedIn: boolean;
  accountOptions: string[];
  draftQuery: string;
  draftPath: string;
  draftGlob: string;
  draftScopeInput: string;
  draftRegex: boolean;
  draftCase: boolean;
  draftIgnored: boolean;
  onDraftQueryChange: (value: string) => void;
  onDraftPathChange: (value: string) => void;
  onDraftGlobChange: (value: string) => void;
  onDraftScopeInputChange: (value: string) => void;
  onDraftRegexChange: (checked: boolean) => void;
  onDraftCaseChange: (checked: boolean) => void;
  onDraftIgnoredChange: (checked: boolean) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onUpdateScope: (nextScope: Pick<SearchPageSearch, "slice" | "account">) => void;
  onOptionUpdate: (patch: { regex?: boolean; case?: boolean; ignored?: boolean }) => void;
}

export function SearchForm({
  parsedSlice,
  activeQuery,
  activeAccount,
  isSignedIn,
  accountOptions,
  draftQuery,
  draftPath,
  draftGlob,
  draftScopeInput,
  draftRegex,
  draftCase,
  draftIgnored,
  onDraftQueryChange,
  onDraftPathChange,
  onDraftGlobChange,
  onDraftScopeInputChange,
  onDraftRegexChange,
  onDraftCaseChange,
  onDraftIgnoredChange,
  onSubmit,
  onUpdateScope,
  onOptionUpdate
}: SearchFormProps) {
  const queryId = useId();
  const scopeId = useId();
  const pathId = useId();
  const globId = useId();

  return (
    <div
      className="mb-6 rounded-lg border border-slate-200 bg-white p-4 shadow-2xs dark:border-zinc-800 dark:bg-zinc-900"
      role="search"
    >
      <form action="/search" className="space-y-3" method="GET" onSubmit={onSubmit}>
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="min-w-0 flex-1">
            <label className="sr-only" htmlFor={queryId}>
              Search query
            </label>
            <input
              autoCapitalize="none"
              autoComplete="off"
              autoCorrect="off"
              className="min-h-10 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-base text-zinc-950 placeholder:font-sans placeholder:text-slate-400 focus:border-zinc-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900/15 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-zinc-500 dark:focus-visible:ring-zinc-100/15 sm:text-sm"
              enterKeyHint="search"
              id={queryId}
              name="q"
              onChange={(event) => onDraftQueryChange(event.target.value)}
              placeholder={
                draftRegex
                  ? "Regular expression (RE2), e.g. func\\s+Handle\\w+"
                  : "Search code, sym:MyFunc kind:fn, or fm:status=open…"
              }
              spellCheck={false}
              type="search"
              value={draftQuery}
            />
          </div>
          <button
            className="inline-flex min-h-10 shrink-0 items-center justify-center rounded-md bg-zinc-950 px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900 active:scale-[0.99] dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white dark:focus-visible:outline-zinc-100"
            type="submit"
          >
            Search
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="min-w-0">
            {parsedSlice ? (
              <span className="mb-1 block text-xs font-medium text-slate-600 dark:text-zinc-400">
                Scope
              </span>
            ) : (
              <label
                className="mb-1 block text-xs font-medium text-slate-600 dark:text-zinc-400"
                htmlFor={scopeId}
              >
                Scope
              </label>
            )}
            {parsedSlice ? (
              <div className="flex min-h-9 flex-wrap items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs dark:border-zinc-800 dark:bg-zinc-950">
                <span className="truncate font-mono font-medium text-zinc-900 dark:text-zinc-100">
                  {parsedSlice.account}/{parsedSlice.slice}
                </span>
                <button
                  className="ml-auto rounded px-1.5 py-0.5 text-slate-600 transition hover:bg-slate-200 hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                  onClick={() => onUpdateScope({ account: parsedSlice.account })}
                  type="button"
                >
                  @{parsedSlice.account}
                </button>
                {isSignedIn ? (
                  <button
                    className="rounded px-1.5 py-0.5 text-slate-600 transition hover:bg-slate-200 hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                    onClick={() => onUpdateScope({})}
                    type="button"
                  >
                    All
                  </button>
                ) : null}
              </div>
            ) : isSignedIn && accountOptions.length > 0 ? (
              <Select
                className="w-full"
                id={scopeId}
                name="account"
                onChange={(event) => {
                  const next = event.target.value;
                  onDraftScopeInputChange(next);
                  onUpdateScope(next ? { account: next } : {});
                }}
                value={activeAccount}
              >
                <option value="">All accessible accounts</option>
                {accountOptions.map((acct) => (
                  <option key={acct} value={acct}>
                    @{acct}
                  </option>
                ))}
              </Select>
            ) : (
              <input
                autoCapitalize="none"
                autoComplete="off"
                autoCorrect="off"
                className="min-h-9 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-base text-zinc-900 placeholder:font-sans placeholder:text-slate-400 focus:border-zinc-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900/15 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder:text-zinc-500 sm:text-sm"
                id={scopeId}
                name="account"
                onChange={(event) => onDraftScopeInputChange(event.target.value)}
                placeholder="account or account/slice"
                spellCheck={false}
                type="text"
                value={draftScopeInput}
              />
            )}
          </div>

          <div className="min-w-0">
            <label
              className="mb-1 block text-xs font-medium text-slate-600 dark:text-zinc-400"
              htmlFor={pathId}
            >
              Path prefix
            </label>
            <input
              autoCapitalize="none"
              autoComplete="off"
              autoCorrect="off"
              className="min-h-9 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-base text-zinc-900 placeholder:font-sans placeholder:text-slate-400 focus:border-zinc-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900/15 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder:text-zinc-500 sm:text-sm"
              id={pathId}
              name="path"
              onChange={(event) => onDraftPathChange(event.target.value)}
              placeholder="e.g. web/src or //gitslice/service"
              spellCheck={false}
              type="text"
              value={draftPath}
            />
          </div>

          <div className="min-w-0">
            <label
              className="mb-1 block text-xs font-medium text-slate-600 dark:text-zinc-400"
              htmlFor={globId}
            >
              File glob
            </label>
            <input
              autoCapitalize="none"
              autoComplete="off"
              autoCorrect="off"
              className="min-h-9 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-base text-zinc-900 placeholder:font-sans placeholder:text-slate-400 focus:border-zinc-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900/15 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder:text-zinc-500 sm:text-sm"
              id={globId}
              name="glob"
              onChange={(event) => onDraftGlobChange(event.target.value)}
              placeholder="e.g. *.go or **/*.tsx"
              spellCheck={false}
              type="text"
              value={draftGlob}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-0.5 text-sm text-slate-700 dark:text-zinc-300">
          <label className="inline-flex cursor-pointer items-center gap-2 select-none">
            <input
              checked={draftRegex}
              className="size-4 rounded border-slate-300 accent-zinc-900 dark:border-zinc-600 dark:accent-zinc-100"
              name="regex"
              onChange={(event) => {
                const checked = event.target.checked;
                onDraftRegexChange(checked);
                if (activeQuery) {
                  onOptionUpdate({ regex: checked });
                }
              }}
              type="checkbox"
              value="1"
            />
            <span>Regex</span>
          </label>
          <label className="inline-flex cursor-pointer items-center gap-2 select-none">
            <input
              checked={draftCase}
              className="size-4 rounded border-slate-300 accent-zinc-900 dark:border-zinc-600 dark:accent-zinc-100"
              name="case"
              onChange={(event) => {
                const checked = event.target.checked;
                onDraftCaseChange(checked);
                if (activeQuery) {
                  onOptionUpdate({ case: checked });
                }
              }}
              type="checkbox"
              value="1"
            />
            <span>Match case</span>
          </label>
          <label className="inline-flex cursor-pointer items-center gap-2 select-none">
            <input
              checked={draftIgnored}
              className="size-4 rounded border-slate-300 accent-zinc-900 dark:border-zinc-600 dark:accent-zinc-100"
              name="ignored"
              onChange={(event) => {
                const checked = event.target.checked;
                onDraftIgnoredChange(checked);
                if (activeQuery) {
                  onOptionUpdate({ ignored: checked });
                }
              }}
              type="checkbox"
              value="1"
            />
            <span>Include ignored files</span>
          </label>
        </div>
      </form>
    </div>
  );
}
