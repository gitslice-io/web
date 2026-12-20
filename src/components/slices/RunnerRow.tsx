import { Link } from "@tanstack/react-router";
import { useState } from "react";

import type { AgentDaemon } from "../../api/types";
import {
  daemonName,
  formatExposedTarget,
  isInAnyPool,
  isStandaloneJobRunner
} from "../../lib/runners";
import { toSliceRouteParams } from "../../lib/sliceRoutes";
import { formatRelativeTime } from "../../lib/time";
import { Button } from "../ui/Button";
import { RunnerManagePanel } from "./RunnerManagePanel";
import { RunnerStatsStrip } from "./RunnerStatsPanel";
import { RunnerIdChip, RunnerSpecBadges, RunnerStatusPill } from "./RunnerUI";

export function RunnerRow({ daemon }: { daemon: AgentDaemon }) {
  const [managing, setManaging] = useState(false);
  const shown = daemonName(daemon);
  const renamed = Boolean(daemon.displayName) && daemon.displayName !== daemon.name;
  const online = daemon.status === "online";
  const ciSlices = daemon.ciSlices ?? [];
  const ciAccounts = daemon.ciAccounts ?? [];
  const exposedTo = daemon.exposedTo ?? [];
  const manageable = daemon.manageable !== false;
  const standalone = isStandaloneJobRunner(daemon);
  const inPool = isInAnyPool(daemon);

  const metaParts: string[] = [];
  if (daemon.account) {
    metaParts.push(`@${daemon.account}`);
  }
  if (renamed) {
    metaParts.push(`starts as ${daemon.name}`);
  }
  metaParts.push(
    online
      ? "connected"
      : daemon.lastSeenAt
        ? `last seen ${formatRelativeTime(daemon.lastSeenAt)}`
        : "never seen"
  );
  if (daemon.mine === false && manageable) {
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
              CI pool
            </span>
          ) : null}
          {standalone ? (
            <span
              className="inline-flex shrink-0 items-center rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
              title="Polls for targeted automations (such as deploys)"
            >
              Job runner
            </span>
          ) : null}
        </div>
        {manageable ? (
          <div className="flex shrink-0 items-center gap-1.5">
            {daemon.id ? (
              <Link
                aria-label={`Stats ${shown}`}
                className="inline-flex items-center justify-center rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-900 shadow-xs transition hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
                params={{ daemonId: daemon.id }}
                to="/runners/$daemonId"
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
        {daemon.id ? <RunnerIdChip id={daemon.id} /> : null}
      </div>

      <RunnerSpecBadges daemon={daemon} />
      <RunnerStatsStrip daemon={daemon} />

      <p className="mt-1.5 text-xs text-slate-500 dark:text-zinc-400">
        {ciAccounts.length === 0 && ciSlices.length === 0 ? (
          standalone
            ? "Runs targeted automations (e.g. deploys)"
            : !manageable
              ? "Shared with this account"
              : "Not assigned to an account or slice"
        ) : (
          <>
            {ciAccounts.length > 0 ? (
              <>
                Default runner for{" "}
                {ciAccounts.map((acct, index) => (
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
                {ciSlices.length > 0 ? " · " : ""}
              </>
            ) : null}
            {ciSlices.length > 0 ? (
              <>
                Assigned to{" "}
                {ciSlices.map((ref, index) => {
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

      {manageable && managing ? <RunnerManagePanel daemon={daemon} /> : null}
    </li>
  );
}
