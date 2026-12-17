import { Link } from "@tanstack/react-router";

import { GITHUB_MIRROR_URL } from "../../lib/siteLinks";
import { LANDING_SOURCE_SLICE } from "./landingData";

export function LandingTrustStrip() {
  return (
    <section
      aria-label="Platform guarantees"
      className="mx-auto w-full max-w-7xl px-4 pb-16 sm:px-6 sm:pb-20 lg:px-8"
    >
      <div className="grid grid-cols-1 gap-4 rounded-2xl border border-slate-200/90 bg-white/90 p-5 shadow-sm dark:border-white/10 dark:bg-zinc-900/55 sm:grid-cols-2 lg:grid-cols-4 lg:gap-0 lg:divide-x lg:divide-slate-200/80 lg:p-0 dark:lg:divide-white/10">
        <div className="min-w-0 lg:p-6">
          <p className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-emerald-700 dark:text-emerald-400">
            Zero Flag-Day Switch
          </p>
          <p className="mt-1.5 text-sm font-semibold text-zinc-950 dark:text-white">
            Keep GitHub as source of truth
          </p>
          <p className="mt-1 text-xs leading-5 text-slate-600 dark:text-zinc-400">
            Follower mode ingests <code className="font-mono text-[11px]">main</code> (with LFS
            &amp; submodules) and opens real{" "}
            <Link
              className="font-medium text-zinc-900 underline decoration-slate-300 underline-offset-2 hover:decoration-zinc-900 dark:text-zinc-200 dark:decoration-zinc-600"
              params={{ section: "mirrors" }}
              to="/doc/$section"
            >
              GitHub PRs
            </Link>{" "}
            through your merge queue.
          </p>
        </div>

        <div className="min-w-0 lg:p-6">
          <p className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-sky-700 dark:text-sky-400">
            Zero Kexts on Laptops
          </p>
          <p className="mt-1.5 text-sm font-semibold text-zinc-950 dark:text-white">
            APFS, XFS &amp; loopback NFSv3
          </p>
          <p className="mt-1 text-xs leading-5 text-slate-600 dark:text-zinc-400">
            Native <code className="font-mono text-[11px]">clonefile</code> and{" "}
            <code className="font-mono text-[11px]">FICLONE</code> cut disk use 98%, and{" "}
            <code className="font-mono text-[11px]">--lazy</code> runs over loopback NFSv3 on macOS
            or FUSE 3 on Linux.
          </p>
        </div>

        <div className="min-w-0 lg:p-6">
          <p className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-indigo-700 dark:text-indigo-400">
            Security &amp; Harness Gates
          </p>
          <p className="mt-1.5 text-sm font-semibold text-zinc-950 dark:text-white">
            Sealed secrets &amp; human approvals
          </p>
          <p className="mt-1 text-xs leading-5 text-slate-600 dark:text-zinc-400">
            Encrypted folder secrets, <code className="font-mono text-[11px]">protect_agent_harness</code>,
            and admin-approved <code className="font-mono text-[11px]">config.yaml</code> rules.{" "}
            <Link
              className="font-medium text-zinc-900 underline decoration-slate-300 underline-offset-2 hover:decoration-zinc-900 dark:text-zinc-200 dark:decoration-zinc-600"
              to="/security"
            >
              Security details →
            </Link>
          </p>
        </div>

        <div className="min-w-0 lg:p-6">
          <p className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-slate-600 dark:text-zinc-400">
            Apache 2.0 Open Source
          </p>
          <p className="mt-1.5 text-sm font-semibold text-zinc-950 dark:text-white">
            Self-hostable &amp; dogfooded
          </p>
          <p className="mt-1 text-xs leading-5 text-slate-600 dark:text-zinc-400">
            Inspect live{" "}
            <Link
              className="font-medium text-zinc-900 underline decoration-slate-300 underline-offset-2 hover:decoration-zinc-900 dark:text-zinc-200 dark:decoration-zinc-600"
              params={LANDING_SOURCE_SLICE}
              to="/slices/$account/$slice"
            >
              source
            </Link>
            ,{" "}
            <Link
              className="font-medium text-zinc-900 underline decoration-slate-300 underline-offset-2 hover:decoration-zinc-900 dark:text-zinc-200 dark:decoration-zinc-600"
              search={{ slice: "gitslice/gitslice" }}
              to="/changesets"
            >
              changesets
            </Link>
            , or our{" "}
            <a
              className="font-medium text-zinc-900 underline decoration-slate-300 underline-offset-2 hover:decoration-zinc-900 dark:text-zinc-200 dark:decoration-zinc-600"
              href={GITHUB_MIRROR_URL}
              rel="noopener noreferrer"
              target="_blank"
            >
              GitHub mirror
            </a>
            .
          </p>
        </div>
      </div>
    </section>
  );
}
