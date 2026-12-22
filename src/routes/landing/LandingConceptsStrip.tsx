import { Link } from "@tanstack/react-router";

import { concepts } from "./landingData";

export function LandingConceptsStrip() {
  return (
    <section
      aria-labelledby="concepts-heading"
      className="mx-auto w-full max-w-7xl px-4 pb-16 sm:px-6 sm:pb-20 lg:px-8"
    >
      <div className="border-t border-slate-200/90 pt-12 dark:border-white/10 sm:pt-14">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <p className="font-mono text-xs font-medium uppercase tracking-[0.18em] text-sky-600 dark:text-sky-400">
              How it works
            </p>
            <h2
              className="mt-2 text-balance text-2xl font-semibold tracking-[-0.03em] text-zinc-950 dark:text-white sm:text-3xl"
              id="concepts-heading"
            >
              Three concepts to run agents in parallel.
            </h2>
          </div>
          <Link
            className="inline-flex shrink-0 items-center gap-1.5 text-sm font-medium text-zinc-900 underline decoration-slate-300 underline-offset-4 transition hover:decoration-zinc-900 dark:text-zinc-100 dark:decoration-zinc-600 dark:hover:decoration-zinc-100"
            params={{ section: "concepts" }}
            to="/doc/$section"
          >
            Read core concepts <span aria-hidden="true">→</span>
          </Link>
        </div>

        <ol className="mt-8 grid grid-cols-1 divide-y divide-slate-200/90 overflow-hidden rounded-2xl border border-slate-200/90 bg-white dark:divide-white/10 dark:border-white/10 dark:bg-zinc-900/55 md:grid-cols-3 md:divide-x md:divide-y-0">
          {concepts.map((concept) => (
            <li className="min-w-0 p-6 sm:p-7" key={concept.name}>
              <p className="font-mono text-xs font-medium text-sky-700 dark:text-sky-400">
                {concept.index} · {concept.name}
              </p>
              <h3 className="mt-2.5 text-base font-semibold tracking-tight text-zinc-950 dark:text-white">
                {concept.summary}
              </h3>
              <p className="mt-2 text-pretty text-sm leading-6 text-slate-600 dark:text-zinc-400">
                {concept.description}
              </p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
