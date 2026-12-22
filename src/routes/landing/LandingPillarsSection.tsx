import { Link } from "@tanstack/react-router";

import { pillars } from "./landingData";

export function LandingPillarsSection() {
  return (
    <section
      aria-labelledby="pillars-heading"
      className="mx-auto w-full max-w-7xl px-4 pb-16 sm:px-6 sm:pb-20 lg:px-8"
    >
      <div className="border-t border-slate-200/90 pt-12 dark:border-white/10 sm:pt-16">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
          <div className="max-w-2xl">
            <p className="font-mono text-xs font-medium uppercase tracking-[0.18em] text-sky-600 dark:text-sky-400">
              Why Gitslice
            </p>
            <h2
              className="mt-2.5 text-balance text-2xl font-semibold tracking-[-0.03em] text-zinc-950 dark:text-white sm:text-3xl"
              id="pillars-heading"
            >
              Built for parallel coding agents.
            </h2>
            <p className="mt-2.5 text-pretty text-sm leading-6 text-slate-600 dark:text-zinc-400 sm:text-base sm:leading-7">
              Keep laptop disks lean, open huge repositories in milliseconds, and merge concurrent
              edits without rebase loops.
            </p>
          </div>
          <Link
            className="inline-flex shrink-0 items-center gap-1.5 text-sm font-medium text-zinc-900 underline decoration-slate-300 underline-offset-4 transition hover:decoration-zinc-900 dark:text-zinc-100 dark:decoration-zinc-600 dark:hover:decoration-zinc-100"
            params={{ section: "vs-worktrees" }}
            to="/doc/$section"
          >
            Read Gitslice vs. Git worktrees <span aria-hidden="true">→</span>
          </Link>
        </div>

        <div className="mt-8 overflow-hidden rounded-2xl border border-slate-200/90 bg-slate-200/80 dark:border-white/10 dark:bg-white/10">
          <div className="grid grid-cols-1 gap-px md:grid-cols-2 lg:grid-cols-4">
            {pillars.map((pillar) => (
              <article
                className="flex min-w-0 flex-col justify-between bg-white p-6 dark:bg-zinc-950"
                key={pillar.title}
              >
                <div>
                  <p className="font-mono text-2xl font-semibold tabular-nums tracking-[-0.03em] text-zinc-950 dark:text-white">
                    {pillar.stat}
                  </p>
                  <p className="mt-1 font-mono text-xs text-slate-500 dark:text-zinc-400">
                    {pillar.statLabel}
                  </p>
                  <h3 className="mt-5 text-base font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
                    {pillar.title}
                  </h3>
                  <p className="mt-2 text-pretty text-sm leading-6 text-slate-600 dark:text-zinc-400">
                    {pillar.body}
                  </p>
                </div>

                {pillar.blogSlug && pillar.docLabel ? (
                  <div className="mt-5 pt-1">
                    <Link
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-700 underline-offset-4 hover:underline dark:text-sky-300"
                      params={{ slug: pillar.blogSlug }}
                      to="/blogs/$slug"
                    >
                      {pillar.docLabel}
                      <span aria-hidden="true">→</span>
                    </Link>
                  </div>
                ) : pillar.doc && pillar.docLabel ? (
                  <div className="mt-5 pt-1">
                    <Link
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-700 underline-offset-4 hover:underline dark:text-sky-300"
                      hash={pillar.docHash}
                      params={{ section: pillar.doc }}
                      to="/doc/$section"
                    >
                      {pillar.docLabel}
                      <span aria-hidden="true">→</span>
                    </Link>
                  </div>
                ) : null}
              </article>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
