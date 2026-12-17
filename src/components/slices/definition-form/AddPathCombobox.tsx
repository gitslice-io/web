import { useEffect, useId, useRef, useState } from "react";

import { cn } from "../../../lib/cn";
import { formatDepotPath } from "../../../lib/repoPaths";
import type { NamedTreeEntry } from "./pathValidation";

interface AddPathComboboxProps {
  canAddPath: boolean;
  disabled: boolean;
  draftIsNewDir: boolean;
  hasUnaddedDraft: boolean;
  onAddPath(): void;
  onPathDraftChange(value: string): void;
  onSelectSuggestion(entry: NamedTreeEntry): void;
  pathDraft: string;
  pathSuggestions: readonly NamedTreeEntry[];
  trimmedPathDraft: string;
}

export function AddPathCombobox({
  canAddPath,
  disabled,
  draftIsNewDir,
  hasUnaddedDraft,
  onAddPath,
  onPathDraftChange,
  onSelectSuggestion,
  pathDraft,
  pathSuggestions,
  trimmedPathDraft
}: AddPathComboboxProps) {
  const suggestionsListId = useId();
  const pathDraftInput = useRef<HTMLInputElement>(null);
  const [isPathDraftFocused, setIsPathDraftFocused] = useState(false);
  const [suggestionsDismissed, setSuggestionsDismissed] = useState(false);
  const [activeSuggestionIndex, setActiveSuggestionIndex] = useState(-1);

  const showPathSuggestions =
    !disabled &&
    isPathDraftFocused &&
    !suggestionsDismissed &&
    pathSuggestions.length > 0;
  const clampedActiveSuggestion =
    activeSuggestionIndex >= 0 && activeSuggestionIndex < pathSuggestions.length
      ? activeSuggestionIndex
      : -1;
  const suggestionOptionId = (index: number) => `${suggestionsListId}-option-${index}`;

  useEffect(() => {
    setActiveSuggestionIndex(-1);
  }, [pathDraft, pathSuggestions.length]);

  function handleSelectSuggestion(entry: NamedTreeEntry) {
    onSelectSuggestion(entry);
    setSuggestionsDismissed(false);
    setActiveSuggestionIndex(-1);
    pathDraftInput.current?.focus();
  }

  function handleAdd() {
    onAddPath();
    setActiveSuggestionIndex(-1);
  }

  return (
    <div className="space-y-1.5">
      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
        <label className="grid gap-2 text-sm font-medium text-zinc-950 dark:text-zinc-50">
          <span className="flex flex-wrap items-center justify-between gap-2">
            <span>Add path</span>
            {draftIsNewDir ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-200">
                <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                New dir
              </span>
            ) : null}
          </span>
          <div className="relative">
            <input
              aria-activedescendant={
                showPathSuggestions && clampedActiveSuggestion >= 0
                  ? suggestionOptionId(clampedActiveSuggestion)
                  : undefined
              }
              aria-autocomplete="list"
              aria-controls={showPathSuggestions ? suggestionsListId : undefined}
              aria-expanded={showPathSuggestions}
              aria-haspopup="listbox"
              className="h-10 w-full min-w-0 rounded-md border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 font-mono text-sm text-zinc-950 dark:text-zinc-50 outline-none transition focus:border-slate-500 dark:focus:border-zinc-50 disabled:cursor-not-allowed disabled:bg-slate-100 dark:disabled:bg-zinc-800 disabled:text-slate-500 dark:disabled:text-zinc-400"
              disabled={disabled}
              onBlur={() => {
                setIsPathDraftFocused(false);
                setActiveSuggestionIndex(-1);
              }}
              onChange={(event) => {
                setSuggestionsDismissed(false);
                onPathDraftChange(event.target.value);
              }}
              onFocus={() => {
                setSuggestionsDismissed(false);
                setIsPathDraftFocused(true);
              }}
              onKeyDown={(event) => {
                if (showPathSuggestions && event.key === "ArrowDown") {
                  event.preventDefault();
                  setActiveSuggestionIndex((current) =>
                    current < 0 || current >= pathSuggestions.length - 1 ? 0 : current + 1
                  );
                  return;
                }
                if (showPathSuggestions && event.key === "ArrowUp") {
                  event.preventDefault();
                  setActiveSuggestionIndex((current) =>
                    current <= 0 ? pathSuggestions.length - 1 : current - 1
                  );
                  return;
                }
                if (showPathSuggestions && event.key === "Escape") {
                  event.preventDefault();
                  setSuggestionsDismissed(true);
                  setActiveSuggestionIndex(-1);
                  return;
                }
                if (event.key === "Enter") {
                  event.preventDefault();
                  if (showPathSuggestions && clampedActiveSuggestion >= 0) {
                    handleSelectSuggestion(pathSuggestions[clampedActiveSuggestion]);
                    return;
                  }
                  handleAdd();
                }
              }}
              placeholder="//acme/proto/payment"
              ref={pathDraftInput}
              role="combobox"
              spellCheck={false}
              value={pathDraft}
            />
            {showPathSuggestions ? (
              <div
                className="surface-popover surface-popover-enter absolute left-0 right-0 top-full z-20 mt-1.5 overflow-hidden rounded-xl bg-white dark:bg-zinc-900"
                id={suggestionsListId}
                role="listbox"
              >
                {pathSuggestions.map((entry, index) => {
                  const isActive = index === clampedActiveSuggestion;
                  return (
                    <button
                      aria-selected={isActive}
                      className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left font-mono text-sm text-zinc-950 dark:text-zinc-50 transition hover:bg-slate-50 dark:hover:bg-zinc-950 focus:bg-slate-50 dark:focus:bg-zinc-950 focus:outline-none ${isActive ? "bg-slate-100 dark:bg-zinc-800" : ""}`}
                      id={suggestionOptionId(index)}
                      key={`${entry.kind ?? "entry"}:${entry.name}`}
                      onClick={() => handleSelectSuggestion(entry)}
                      onMouseDown={(event) => event.preventDefault()}
                      onMouseEnter={() => setActiveSuggestionIndex(index)}
                      role="option"
                      type="button"
                    >
                      <span className="min-w-0 truncate">{entry.name}</span>
                      <span className="shrink-0 rounded border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-zinc-400">
                        {entry.kind === "ENTRY_KIND_DIRECTORY" ? "dir" : "file"}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>
        </label>
        <button
          className={cn(
            "self-end rounded-md border px-4 py-2 text-sm font-semibold transition active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-slate-100 dark:disabled:bg-zinc-800 disabled:text-slate-400 dark:disabled:text-zinc-500",
            hasUnaddedDraft
              ? "border-zinc-950 bg-zinc-950 text-white hover:bg-zinc-800 dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white"
              : "border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-zinc-950"
          )}
          disabled={!canAddPath}
          onClick={handleAdd}
          type="button"
        >
          Add path
        </button>
      </div>
      {draftIsNewDir ? (
        <p className="text-xs text-amber-800 dark:text-amber-300">
          <code className="font-mono">{formatDepotPath(trimmedPathDraft)}</code> does not exist yet and will be created as a new directory.
        </p>
      ) : hasUnaddedDraft ? (
        <p className="text-xs text-slate-500 dark:text-zinc-400">
          Press <kbd className="rounded border border-slate-300 px-1 font-mono text-[11px] dark:border-zinc-700">Enter</kbd> or click <span className="font-medium text-zinc-700 dark:text-zinc-200">Add path</span> to add <code className="font-mono">{trimmedPathDraft}</code> to the list.
        </p>
      ) : null}
    </div>
  );
}
