const parallelLanes = [
  {
    accent: "sky" as const,
    agent: "Agent 1",
    workspace: "./ws-checkout",
    slicePath: "checkout/",
    sliceRef: "acme/checkout",
    scopeNote: "Only checkout files & secrets",
    task: "Tighten retry backoff",
    prNumber: "PR #418",
    prStatus: "Checks green"
  },
  {
    accent: "emerald" as const,
    agent: "Agent 2",
    workspace: "./ws-docs",
    slicePath: "docs/",
    sliceRef: "acme/docs",
    scopeNote: "Only docs & guides",
    task: "Update checkout API guide",
    prNumber: "PR #419",
    prStatus: "Checks green"
  }
];

function LaneStepArrow() {
  return (
    <div aria-hidden="true" className="flex justify-center py-0.5 text-zinc-600">
      <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.75" viewBox="0 0 16 16">
        <path d="M8 2v10M4.75 9.25 8 12.5l3.25-3.25" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </div>
  );
}

export function LandingParallelDiagram() {
  return (
    <div className="min-h-[21.5rem] p-4 sm:p-5">
      {/* Stage 1: Single GitHub repository */}
      <div className="flex flex-col items-center">
        <div className="w-full max-w-sm rounded-xl border border-white/15 bg-zinc-900/95 px-3.5 py-2.5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-zinc-400">
              1 GitHub Repo
            </span>
            <span className="rounded-full border border-white/10 bg-white/[0.05] px-2 py-0.5 font-mono text-[10px] text-zinc-300">
              main · source of truth
            </span>
          </div>
          <div className="mt-1.5 flex items-center gap-2 font-mono text-xs font-semibold text-white">
            <svg
              aria-hidden="true"
              className="h-4 w-4 shrink-0 text-zinc-300"
              fill="currentColor"
              viewBox="0 0 16 16"
            >
              <path d="M8 0C3.58 0 0 3.58 0 8a8.01 8.01 0 0 0 5.47 7.59c.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.65 7.65 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
            </svg>
            <span className="truncate">acme/storefront</span>
          </div>
        </div>

        {/* Branching connector from 1 repo into 2 scoped slices */}
        <svg
          aria-hidden="true"
          className="hidden h-7 w-full max-w-md text-zinc-700 sm:block"
          fill="none"
          preserveAspectRatio="none"
          viewBox="0 0 320 28"
        >
          <path d="M160 0v12" stroke="currentColor" strokeWidth="1.5" />
          <path d="M80 12h160" stroke="currentColor" strokeWidth="1.5" />
          <path d="M80 12v14" stroke="#38bdf8" strokeOpacity="0.65" strokeWidth="1.5" />
          <path d="M240 12v14" stroke="#34d399" strokeOpacity="0.65" strokeWidth="1.5" />
        </svg>
        <div aria-hidden="true" className="py-1 sm:hidden">
          <LaneStepArrow />
        </div>
      </div>

      {/* Stages 2 → 3 → 4: Parallel Scoped Slices → Isolated Agent Workspaces → GitHub PRs */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {parallelLanes.map((lane) => {
          const isSky = lane.accent === "sky";
          const sliceBorder = isSky
            ? "border-sky-500/35 bg-sky-500/[0.07]"
            : "border-emerald-500/35 bg-emerald-500/[0.07]";
          const sliceBadge = isSky ? "text-sky-300" : "text-emerald-300";
          const dotColor = isSky ? "bg-sky-400" : "bg-emerald-400";

          return (
            <div className="flex min-w-0 flex-col" key={lane.sliceRef}>
              {/* Stage 2: Scoped Slice */}
              <div className={`rounded-xl border px-3 py-2.5 ${sliceBorder}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className={`font-mono text-[10px] font-medium uppercase tracking-[0.12em] ${sliceBadge}`}>
                    Scoped slice
                  </span>
                  <span className="font-mono text-[11px] font-semibold text-white">
                    {lane.slicePath}
                  </span>
                </div>
                <p className="mt-1 truncate font-mono text-[11px] text-zinc-300">{lane.sliceRef}</p>
                <p className="mt-0.5 text-[11px] text-zinc-400">{lane.scopeNote}</p>
              </div>

              <LaneStepArrow />

              {/* Stage 3: Isolated Agent Workspace */}
              <div className="rounded-xl border border-white/10 bg-zinc-900/80 px-3 py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-zinc-400">
                    <span className={`h-1.5 w-1.5 rounded-full ${dotColor}`} />
                    {lane.agent} workspace
                  </span>
                  <span className="font-mono text-[10px] text-zinc-400">{lane.workspace}</span>
                </div>
                <p className="mt-1 truncate text-xs font-medium text-zinc-100">{lane.task}</p>
              </div>

              <LaneStepArrow />

              {/* Stage 4: Reviewable GitHub PR */}
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/[0.06] px-3 py-2">
                <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                  <span className="font-semibold text-emerald-300">GitHub {lane.prNumber}</span>
                  <span className="text-zinc-300">{lane.prStatus}</span>
                </div>
                <p className="mt-0.5 text-[11px] text-zinc-400">Review &amp; merge right on GitHub</p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
