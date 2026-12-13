import { Link } from "@tanstack/react-router";

import type { SearchCodeResponse } from "../../api/types";
import { cn } from "../../lib/cn";
import { formatSliceRef, toSliceRouteParams } from "../../lib/sliceRoutes";
import {
  renderHighlightedSnippet,
  shortCommit,
  splitFilePath,
  type FileMatchGroup
} from "./searchHighlights";

interface SearchResultsProps {
  data: SearchCodeResponse | undefined;
  fileGroups: readonly FileMatchGroup[];
  matchCount: number;
  activeQuery: string;
  activeRegex: boolean;
  activeCase: boolean;
  isPlaceholderData: boolean;
}

export function SearchResults({
  data,
  fileGroups,
  matchCount,
  activeQuery,
  activeRegex,
  activeCase,
  isPlaceholderData
}: SearchResultsProps) {
  return (
    <div className={cn("space-y-4 transition-opacity", isPlaceholderData && "opacity-60")}>
      <div
        aria-live="polite"
        className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-zinc-400"
        role="status"
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-zinc-900 dark:text-zinc-100">
            {isPlaceholderData
              ? "Searching…"
              : matchCount === 0
                ? "No matches found"
                : data?.truncated
                  ? `Showing first ${matchCount} ${matchCount === 1 ? "match" : "matches"} in ${fileGroups.length} ${fileGroups.length === 1 ? "file" : "files"}`
                  : `${matchCount} ${matchCount === 1 ? "match" : "matches"} in ${fileGroups.length} ${fileGroups.length === 1 ? "file" : "files"}`}
          </span>
          {data?.truncated ? (
            <span className="rounded bg-amber-100 px-1.5 py-0.5 font-medium text-amber-900 dark:bg-amber-900/40 dark:text-amber-200">
              Truncated — narrow your query or path
            </span>
          ) : null}
        </div>
        {data?.commitId ? (
          <span
            className="font-mono text-[11px] text-slate-500 dark:text-zinc-500"
            title={
              data?.indexSource
                ? `Commit ${data.commitId} · ${data.indexSource}${
                    data.shardsTotal
                      ? ` (${data.shardsRouted ?? 0}/${data.shardsTotal} shards)`
                      : ""
                  }`
                : `Commit ${data.commitId}`
            }
          >
            @{shortCommit(data.commitId)}
          </span>
        ) : null}
      </div>

      {fileGroups.length === 0 ? (
        <div className="rounded-lg border border-slate-200 bg-white px-6 py-10 text-center dark:border-zinc-800 dark:bg-zinc-900">
          <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
            No code matched{" "}
            <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs dark:bg-zinc-800">
              {activeQuery}
            </code>
          </p>
          <p className="mt-1 text-sm text-slate-600 dark:text-zinc-400">
            Try broadening the scope, removing path/glob filters, or turning off Match case.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {fileGroups.map((group) => {
            const { dir, name } = splitFilePath(group.path);
            const sliceParams = toSliceRouteParams(group.slice);
            const sliceLabel = formatSliceRef(group.slice);
            return (
              <article
                className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-zinc-800 dark:bg-zinc-900"
                key={group.path}
              >
                <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/90 px-3.5 py-2 text-xs dark:border-zinc-800 dark:bg-zinc-950/80">
                  <div className="flex min-w-0 items-center gap-2 font-mono">
                    {sliceParams ? (
                      <Link
                        className="min-w-0 truncate text-zinc-900 transition hover:underline dark:text-zinc-100"
                        params={sliceParams}
                        search={{ path: group.path }}
                        to="/slices/$account/$slice"
                      >
                        <span className="text-slate-500 dark:text-zinc-400">{dir}</span>
                        <span className="font-semibold">{name}</span>
                      </Link>
                    ) : (
                      <span className="min-w-0 truncate text-zinc-900 dark:text-zinc-100">
                        <span className="text-slate-500 dark:text-zinc-400">{dir}</span>
                        <span className="font-semibold">{name}</span>
                      </span>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {sliceParams && sliceLabel ? (
                      <Link
                        className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[11px] text-slate-600 transition hover:border-slate-300 hover:text-zinc-950 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:border-zinc-700 dark:hover:text-zinc-100"
                        params={sliceParams}
                        search={{ path: group.path }}
                        to="/slices/$account/$slice"
                      >
                        {sliceLabel}
                      </Link>
                    ) : null}
                    <span className="tabular-nums text-slate-500 dark:text-zinc-500">
                      {group.matches.length} {group.matches.length === 1 ? "line" : "lines"}
                    </span>
                  </div>
                </header>
                <ul className="divide-y divide-slate-100 dark:divide-zinc-800/80">
                  {group.matches.map((match, idx) => {
                    const lineNum = match.line ?? 1;
                    const rowSliceParams = toSliceRouteParams(match.slice) ?? sliceParams;
                    const snippet = isPlaceholderData
                      ? (match.text ?? "")
                      : renderHighlightedSnippet(
                          match.text ?? "",
                          activeQuery,
                          activeRegex,
                          activeCase
                        );
                    const rowClass = cn(
                      "flex items-baseline gap-3 px-3.5 py-1.5 font-mono text-xs leading-6 text-zinc-800 transition dark:text-zinc-200",
                      rowSliceParams &&
                        "hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-zinc-900 dark:hover:bg-zinc-800/60 dark:focus-visible:bg-zinc-800/60 dark:focus-visible:outline-zinc-100"
                    );
                    return (
                      <li key={`${group.path}:${lineNum}:${match.column ?? 0}:${idx}`}>
                        {rowSliceParams ? (
                          <Link
                            className={rowClass}
                            hash={`L${lineNum}`}
                            params={rowSliceParams}
                            search={{ path: group.path }}
                            to="/slices/$account/$slice"
                          >
                            <span className="w-12 shrink-0 select-none text-right tabular-nums text-slate-400 dark:text-zinc-500">
                              {lineNum}
                            </span>
                            <code className="min-w-0 flex-1 overflow-x-auto whitespace-pre">
                              {snippet}
                            </code>
                          </Link>
                        ) : (
                          <div className={rowClass}>
                            <span className="w-12 shrink-0 select-none text-right tabular-nums text-slate-400 dark:text-zinc-500">
                              {lineNum}
                            </span>
                            <code className="min-w-0 flex-1 overflow-x-auto whitespace-pre">
                              {snippet}
                            </code>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
