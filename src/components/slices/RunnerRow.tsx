import { Link } from "@tanstack/react-router";
import { useState } from "react";

import type { Runner } from "../../api/types";
import { formatExposedTarget, isInAnyPool, runnerName } from "../../lib/runners";
import { toSliceRouteParams } from "../../lib/sliceRoutes";
import { formatRelativeTime } from "../../lib/time";
import { Button } from "../ui/Button";
import { RunnerManagePanel } from "./RunnerManagePanel";
import { RunnerStatsStrip } from "./RunnerStatsPanel";
import { RunnerIdChip, RunnerSpecBadges, RunnerStatusPill } from "./RunnerUI";

export function RunnerRow({ runner }: { runner: Runner }) {
  const [managing, setManaging] = useState(false);
  const shown = runnerName(runner);
  const renamed = Boolean(runner.displayName) && runner.displayName !== runner.name;
  const online = runner.status === "online";
  const poolSlices = runner.poolSlices ?? [];
  const poolAccounts = runner.poolAccounts ?? [];
  const exposedTo = runner.exposedTo ?? [];
  const manageable = runner.manageable !== false;
  const inPool = isInAnyPool(runner);

  const metaParts: string[] = [];
  if (runner.account) {
    metaParts.push(`@${runner.account}`);
  }
  if (renamed) {
    metaParts.push(`starts as ${runner.name}`);
  }
  metaParts.push(
    online
      ? "connected"
      : runner.lastSeenAt
        ? `last seen ${formatRelativeTime(runner.lastSeenAt)}`
        : "never seen"
  );
  if (runner.mine === false && manageable) {
    metaParts.push("co-owned");
  }

  return (
    <li className="px-4 py-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <p className="truncate text-sm font-medium text-zinc-950 dark:text-zinc-50" title={shown}>
            {shown}
          </p>
          <RunnerStatusPill online={online} />
          {!manageable ? (
            <span
              className="inline-flex shrink-0 items-center rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-800 dark:bg-sky-950/40 dark:text-sky-300"
              title="Shared from another account"
            >
              Shared
            </span>
          ) : null}
          {inPool ? (
            <span className="inline-flex shrink-0 items-center rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
              Pool
            </span>
          ) : null}
        </div>
        {manageable ? (
          <div className="flex shrink-0 items-center gap-1.5">
            {runner.id ? (
              <Link
                aria-label={`Stats ${shown}`}
                className="inline-flex items-center justify-center rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-900 shadow-xs transition hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
                params={{ runnerId: runner.id }}
                to="/runners/$runnerId"
              >
                Stats
              </Link>
            ) : null}
            <Button
              aria-expanded={managing}
              aria-label={`Manage ${shown}`}
              onClick={() => setManaging((open) => !open)}
              size="xs"
              variant="secondary"
            >
              {managing ? "Done" : "Manage"}
            </Button>
          </div>
        ) : null}
      </div>

      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-zinc-400">
        <span>{metaParts.join(" · ")}</span>
        {runner.id ? <RunnerIdChip id={runner.id} /> : null}
      </div>

      <RunnerSpecBadges runner={runner} />
      <RunnerStatsStrip runner={runner} />

      <p className="mt-1.5 text-xs text-slate-500 dark:text-zinc-400">
        {poolAccounts.length === 0 && poolSlices.length === 0 ? (
          !manageable
            ? "Shared with this account"
            : "Not assigned to an account or slice pool"
        ) : (
          <>
            {poolAccounts.length > 0 ? (
              <>
                Default runner for{" "}
                {poolAccounts.map((acct, index) => (
                  <span key={acct}>
                    {index > 0 ? ", " : ""}
                    <Link
                      className="underline decoration-slate-300 underline-offset-2 hover:decoration-slate-700"
                      params={{ account: acct }}
                      to="/accounts/$account"
                    >
                      @{acct}
                    </Link>
                  </span>
                ))}
                {poolSlices.length > 0 ? " · " : ""}
              </>
            ) : null}
            {poolSlices.length > 0 ? (
              <>
                Assigned to{" "}
                {poolSlices.map((ref, index) => {
                  const params = toSliceRouteParams(ref);
                  const label = `${ref.account}/${ref.slice}`;
                  return (
                    <span key={label}>
                      {index > 0 ? ", " : ""}
                      {params ? (
                        <Link
                          className="underline decoration-slate-300 underline-offset-2 hover:decoration-slate-700"
                          params={params}
                          to="/slices/$account/$slice/settings"
                        >
                          {label}
                        </Link>
                      ) : (
                        label
                      )}
                    </span>
                  );
                })}
              </>
            ) : null}
          </>
        )}
        {manageable && !managing && exposedTo.length > 0 ? (
          <>
            {" · "}Shared with{" "}
            {exposedTo.length <= 2
              ? exposedTo.map((ref) => formatExposedTarget(ref)).join(", ")
              : `${exposedTo.length} accounts/slices`}
          </>
        ) : null}
      </p>

      {manageable && managing ? <RunnerManagePanel runner={runner} /> : null}
    </li>
  );
}
