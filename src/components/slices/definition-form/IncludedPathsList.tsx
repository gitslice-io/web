import { formatDepotPath, normalizeDepotPathInput } from "../../../lib/repoPaths";
import type { PathExistence } from "./pathValidation";

export function LockedPathsList({ includedPaths }: { includedPaths: readonly string[] }) {
  return (
    <ul className="space-y-2">
      {includedPaths.map((path, index) => (
        <li
          className="break-all rounded-md border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 px-3 py-2 font-mono text-sm text-slate-700 dark:text-zinc-300"
          key={index}
        >
          {formatDepotPath(path)}
        </li>
      ))}
    </ul>
  );
}

export function EditablePathsList({
  allowNewDirs,
  disabled,
  includedPaths,
  newDirPaths,
  onRemovePath,
  onUpdatePath,
  pathStatusByPath
}: {
  allowNewDirs: boolean;
  disabled: boolean;
  includedPaths: readonly string[];
  newDirPaths: readonly string[];
  onRemovePath(index: number): void;
  onUpdatePath(index: number, value: string): void;
  pathStatusByPath: ReadonlyMap<string, PathExistence>;
}) {
  return (
    <>
      <div className="space-y-3">
        {includedPaths.length === 0 ? (
          <div className="rounded-md border border-dashed border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 p-4 text-sm text-slate-600 dark:text-zinc-400">
            No included paths are currently set.
          </div>
        ) : (
          includedPaths.map((path, index) => {
            const status = allowNewDirs ? pathStatusByPath.get(normalizeDepotPathInput(path)) : undefined;
            return (
              <div
                className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]"
                key={index}
              >
                <label className="grid gap-2 text-sm font-medium text-zinc-950 dark:text-zinc-50">
                  <span className="flex flex-wrap items-center justify-between gap-2">
                    <span>Path {index + 1}</span>
                    {status === "new-dir" ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-200">
                        <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                        New dir
                      </span>
                    ) : status === "existing-dir" || status === "existing-file" ? (
                      <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-400">
                        {status === "existing-file" ? "Existing file" : "Existing dir"}
                      </span>
                    ) : null}
                  </span>
                  <input
                    className="h-10 min-w-0 rounded-md border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 font-mono text-sm text-zinc-950 dark:text-zinc-50 outline-none transition focus:border-slate-500 dark:focus:border-zinc-50 disabled:cursor-not-allowed disabled:bg-slate-100 dark:disabled:bg-zinc-800 disabled:text-slate-500 dark:disabled:text-zinc-400"
                    disabled={disabled}
                    onChange={(event) => onUpdatePath(index, event.target.value)}
                    placeholder="//acme/payment"
                    spellCheck={false}
                    value={path}
                  />
                </label>
                <button
                  className="self-end rounded-md border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm font-semibold text-slate-700 dark:text-zinc-300 transition hover:bg-slate-50 dark:hover:bg-zinc-950 active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-slate-100 dark:disabled:bg-zinc-800 disabled:text-slate-400 dark:disabled:text-zinc-500"
                  disabled={disabled}
                  onClick={() => onRemovePath(index)}
                  type="button"
                >
                  Remove
                </button>
              </div>
            );
          })
        )}
      </div>

      {newDirPaths.length > 0 ? (
        <div
          className="rounded-md border border-amber-200 bg-amber-50/80 px-3 py-2.5 text-xs leading-5 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200"
          role="status"
        >
          <span className="font-semibold">
            {newDirPaths.length === 1
              ? "New directory will be created: "
              : `${newDirPaths.length} new directories will be created: `}
          </span>
          {newDirPaths.map((dir, index) => (
            <span key={dir}>
              {index > 0 ? ", " : ""}
              <code className="font-mono">{formatDepotPath(dir)}</code>
            </span>
          ))}
        </div>
      ) : null}
    </>
  );
}
