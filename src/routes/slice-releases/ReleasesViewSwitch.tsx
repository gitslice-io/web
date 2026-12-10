import { cn } from "../../lib/cn";

export type ReleasesView = "releases" | "tags";

export function ReleasesViewSwitch({
  onSelectView,
  releasesCount,
  tagsCount,
  view
}: {
  onSelectView(view: ReleasesView): void;
  releasesCount?: number;
  tagsCount?: number;
  view: ReleasesView;
}) {
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <div
          aria-label="Releases and tags view"
          className="inline-flex h-8 overflow-hidden rounded-md border border-slate-200 bg-slate-50 p-0.5 dark:border-zinc-800 dark:bg-zinc-950"
          role="group"
        >
          <button
            aria-pressed={view === "releases"}
            className={cn(
              "inline-flex items-center gap-1.5 rounded px-2.5 text-xs font-medium transition",
              view === "releases"
                ? "bg-white text-zinc-950 shadow-xs dark:bg-zinc-900 dark:text-zinc-50"
                : "text-slate-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-50"
            )}
            onClick={() => onSelectView("releases")}
            type="button"
          >
            <span>Releases</span>
            {releasesCount !== undefined ? (
              <span className="rounded-full bg-black/5 px-1.5 text-[11px] tabular-nums dark:bg-white/10">
                {releasesCount}
              </span>
            ) : null}
          </button>
          <button
            aria-pressed={view === "tags"}
            className={cn(
              "inline-flex items-center gap-1.5 rounded px-2.5 text-xs font-medium transition",
              view === "tags"
                ? "bg-white text-zinc-950 shadow-xs dark:bg-zinc-900 dark:text-zinc-50"
                : "text-slate-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-50"
            )}
            onClick={() => onSelectView("tags")}
            type="button"
          >
            <span>Tags</span>
            {tagsCount !== undefined ? (
              <span className="rounded-full bg-black/5 px-1.5 text-[11px] tabular-nums dark:bg-white/10">
                {tagsCount}
              </span>
            ) : null}
          </button>
        </div>
        <p className="text-xs text-slate-500 dark:text-zinc-400">
          {view === "releases"
            ? "Releases package release notes and binary assets on top of version tags."
            : "Tags are lightweight version pointers to a slice commit."}
        </p>
      </div>
    </div>
  );
}
