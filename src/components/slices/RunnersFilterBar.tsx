import type { AgentDaemon } from "../../api/types";
import {
  isInAnyPool,
  isStandaloneJobRunner,
  runnerGroups,
  runnerLabels
} from "../../lib/runners";

export type RunnerFilter =
  | { kind: "all" }
  | { kind: "ci_pool" }
  | { kind: "job_runners" }
  | { kind: "tag"; value: string };

export function collectRunnerFilterTags(daemons: AgentDaemon[]): string[] {
  const filterTags: string[] = [];
  const seenTag = new Set<string>();
  for (const daemon of daemons) {
    for (const group of runnerGroups(daemon)) {
      if (!seenTag.has(group)) {
        seenTag.add(group);
        filterTags.push(group);
      }
    }
    for (const label of runnerLabels(daemon)) {
      if (!seenTag.has(label)) {
        seenTag.add(label);
        filterTags.push(label);
      }
    }
  }
  return filterTags;
}

export function filterRunners(daemons: AgentDaemon[], filter: RunnerFilter): AgentDaemon[] {
  return daemons.filter((daemon) => {
    switch (filter.kind) {
      case "all":
        return true;
      case "ci_pool":
        return isInAnyPool(daemon);
      case "job_runners":
        return isStandaloneJobRunner(daemon);
      case "tag":
        return (
          runnerGroups(daemon).includes(filter.value) ||
          runnerLabels(daemon).includes(filter.value)
        );
    }
  });
}

function filterPillClass(active: boolean) {
  return active
    ? "inline-flex items-center rounded-full bg-zinc-900 px-2.5 py-1 text-xs font-medium text-white dark:bg-zinc-100 dark:text-zinc-950"
    : "inline-flex items-center rounded-full border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 transition hover:bg-slate-50 hover:text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100";
}

export function RunnersFilterBar({
  filter,
  filterTags,
  hasJobRunners,
  hasPoolRunners,
  onFilterChange,
  totalCount
}: {
  filter: RunnerFilter;
  filterTags: string[];
  hasJobRunners: boolean;
  hasPoolRunners: boolean;
  onFilterChange(filter: RunnerFilter): void;
  totalCount: number;
}) {
  return (
    <div
      aria-label="Filter runners"
      className="mt-2.5 flex flex-wrap items-center gap-1.5"
      role="group"
    >
      <button
        aria-pressed={filter.kind === "all"}
        className={filterPillClass(filter.kind === "all")}
        onClick={() => onFilterChange({ kind: "all" })}
        type="button"
      >
        All ({totalCount})
      </button>
      {hasPoolRunners ? (
        <button
          aria-pressed={filter.kind === "ci_pool"}
          className={filterPillClass(filter.kind === "ci_pool")}
          onClick={() => onFilterChange({ kind: "ci_pool" })}
          type="button"
        >
          CI pool
        </button>
      ) : null}
      {hasJobRunners ? (
        <button
          aria-pressed={filter.kind === "job_runners"}
          className={filterPillClass(filter.kind === "job_runners")}
          onClick={() => onFilterChange({ kind: "job_runners" })}
          type="button"
        >
          Job runners
        </button>
      ) : null}
      {filterTags.map((tag) => {
        const active = filter.kind === "tag" && filter.value === tag;
        return (
          <button
            aria-pressed={active}
            className={`${filterPillClass(active)} font-mono`}
            key={tag}
            onClick={() =>
              onFilterChange(active ? { kind: "all" } : { kind: "tag", value: tag })
            }
            type="button"
          >
            {tag}
          </button>
        );
      })}
    </div>
  );
}
