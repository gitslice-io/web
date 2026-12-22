import { useEffect, useRef, useState, type FormEvent } from "react";

import { SliceNotice } from "../../components/slices/SlicePageParts";
import { Input } from "../../components/ui/Input";
import { SelectMenu } from "../../components/ui/SelectMenu";
import { statusTabs, type StatusTab } from "../../lib/changesetFilters";

const statusOptions = statusTabs.map((entry) => ({ value: entry.value, label: entry.label }));

export interface ToolbarFilterOption {
  value: string;
  label: string;
}

// ChangesetsToolbar picks which changesets to list: optional slice and author
// filters, a status group, and text to find in titles and ids or `author:name`.
// Typing updates the address after a short pause, so each keystroke is not a request.
export function ChangesetsToolbar({
  accountOptions,
  authorOptions,
  onAccountChange,
  onAuthorChange,
  onSearch,
  onSliceChange,
  onTab,
  selectedAccount = "",
  selectedAuthor = "",
  selectedSlice = "",
  sliceOptions,
  tab,
  typed
}: {
  accountOptions?: ToolbarFilterOption[];
  authorOptions?: ToolbarFilterOption[];
  onAccountChange?(account: string): void;
  onAuthorChange?(author: string): void;
  onSearch(q: string): void;
  onSliceChange?(slice: string): void;
  onTab(tab: StatusTab): void;
  selectedAccount?: string;
  selectedAuthor?: string;
  selectedSlice?: string;
  sliceOptions?: ToolbarFilterOption[];
  tab: StatusTab;
  typed: string;
}) {
  const [text, setText] = useState(typed);
  const onSearchRef = useRef(onSearch);
  onSearchRef.current = onSearch;
  // The address changed by other means (back, a link): show it.
  useEffect(() => setText(typed), [typed]);
  useEffect(() => {
    if (text === typed) {
      return;
    }
    const timer = window.setTimeout(() => onSearchRef.current(text), 300);
    return () => window.clearTimeout(timer);
    // Only typing should restart the debounce timer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);

  return (
    <div className="mb-3 flex flex-wrap items-center gap-2">
      {accountOptions && accountOptions.length > 1 && onAccountChange ? (
        <SelectMenu
          aria-label="Account"
          onChange={onAccountChange}
          options={accountOptions}
          value={selectedAccount}
        />
      ) : null}
      {sliceOptions && sliceOptions.length > 1 && onSliceChange ? (
        <SelectMenu
          aria-label="Slice"
          onChange={onSliceChange}
          options={sliceOptions}
          value={selectedSlice}
        />
      ) : null}
      <SelectMenu
        aria-label="Status"
        onChange={onTab}
        options={statusOptions}
        value={tab}
      />
      {authorOptions && authorOptions.length > 1 && onAuthorChange ? (
        <SelectMenu
          aria-label="Author"
          onChange={onAuthorChange}
          options={authorOptions}
          value={selectedAuthor}
        />
      ) : null}
      <Input
        aria-label="Search changesets"
        className="min-w-[12rem] flex-1 sm:max-w-sm"
        onChange={(event) => setText(event.target.value)}
        placeholder="Search title, ID, or author:name"
        title="Search by title, ID or author:name"
        type="search"
        value={text}
      />
    </div>
  );
}

export function MissingSliceState({
  navigateToChangeset
}: {
  navigateToChangeset(id: string): void;
}) {
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <SliceNotice title="Open a slice first">
        Use a slice page&apos;s Changesets tab to open the slice-scoped list.
      </SliceNotice>
      <OpenChangesetForm onOpen={navigateToChangeset} />
    </div>
  );
}

function OpenChangesetForm({ onOpen }: { onOpen(id: string): void }) {
  const [changeset, setChangeset] = useState("");
  const [error, setError] = useState("");

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const id = changeset.trim();

    if (!id) {
      setError("Enter a changeset id.");
      return;
    }

    setError("");
    onOpen(id);
  };

  return (
    <form
      className="rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 shadow-sm shadow-slate-200/50 dark:shadow-black/50"
      onSubmit={submit}
    >
      <label className="grid gap-2 text-sm font-medium text-zinc-800 dark:text-zinc-200">
        Open changeset
        <input
          className="h-11 rounded-md border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 text-base sm:text-sm text-zinc-950 dark:text-zinc-50 outline-none transition placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200 dark:focus:ring-zinc-700"
          onChange={(event) => setChangeset(event.target.value)}
          placeholder="3f9a2b1c4d"
          value={changeset}
        />
      </label>

      {error ? <p className="mt-2 text-sm text-rose-700 dark:text-rose-300">{error}</p> : null}

      <button
        className="mt-5 rounded-md bg-zinc-950 dark:bg-zinc-100 px-4 py-2.5 text-sm font-medium text-white dark:text-zinc-950 transition hover:bg-zinc-800 dark:hover:bg-white active:translate-y-px"
        type="submit"
      >
        Open
      </button>
    </form>
  );
}
