import { useRef, useState, type KeyboardEvent } from "react";

type TerminalTabId = "github-prs" | "cloud-lazy" | "parallel-mcp";

const terminalTabs: Array<{
  id: TerminalTabId;
  label: string;
  path: string;
}> = [
  { id: "github-prs", label: "Alongside GitHub", path: "./agent-12 · APFS CoW" },
  { id: "cloud-lazy", label: "Cloud & Warm Cache", path: "/sandbox/work · --lazy --warm-cache" },
  { id: "parallel-mcp", label: "Agents & MCP", path: "hosted /mcp · gs mcp" }
];

const workspaceLanes = [
  { agent: "laptop-cow", detail: "APFS clonefile · 36.5 MiB · flat ./", state: "PR #418 open" },
  { agent: "sandbox-ci", detail: "203 ms lazy + 25× warmer Rust cache", state: "checks passed" },
  { agent: "ast-queue", detail: "48-lang AST merge + config.yaml regen", state: "0 retries · landed" }
];

export function LandingHeroTerminal() {
  const [activeTab, setActiveTab] = useState<TerminalTabId>("github-prs");
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const activeMeta = terminalTabs.find((t) => t.id === activeTab) ?? terminalTabs[0];

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let nextIndex = -1;
    if (event.key === "ArrowRight") {
      nextIndex = (index + 1) % terminalTabs.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (index - 1 + terminalTabs.length) % terminalTabs.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = terminalTabs.length - 1;
    }

    if (nextIndex !== -1) {
      event.preventDefault();
      const nextTab = terminalTabs[nextIndex];
      setActiveTab(nextTab.id);
      tabRefs.current[index]?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
      tabRefs.current[nextIndex]?.focus();
    }
  }

  return (
    <figure className="relative min-w-0 max-w-full">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-4 -z-10 rounded-[2rem] bg-gradient-to-br from-sky-500/[0.10] via-transparent to-emerald-500/[0.08] blur-2xl dark:from-sky-400/[0.12] dark:to-emerald-400/[0.08]"
      />

      <div className="overflow-hidden rounded-2xl border border-zinc-800/90 bg-zinc-950 shadow-2xl shadow-zinc-950/35 ring-1 ring-white/[0.06] dark:border-white/10 dark:shadow-black/60">
        <div className="flex items-center justify-between gap-3 border-b border-white/10 bg-zinc-900/90 px-4">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <div aria-hidden="true" className="flex shrink-0 gap-1.5 py-3.5">
              <span className="h-2.5 w-2.5 rounded-full bg-zinc-700" />
              <span className="h-2.5 w-2.5 rounded-full bg-zinc-700" />
              <span className="h-2.5 w-2.5 rounded-full bg-zinc-700" />
            </div>

            <div
              aria-label="Gitslice workflow examples"
              className="flex items-center overflow-x-auto"
              role="tablist"
              {...({ focusgroup: "tablist nomemory" } as Record<string, string>)}
            >
              {terminalTabs.map((tab, index) => {
                const selected = activeTab === tab.id;
                return (
                  <button
                    aria-selected={selected}
                    className={[
                      "landing-tab shrink-0 px-3 py-3 font-mono text-xs outline-none transition-colors focus-visible:text-white focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sky-400",
                      selected ? "text-white" : "text-zinc-400 hover:text-zinc-200"
                    ].join(" ")}
                    id={`hero-tab-${tab.id}`}
                    key={tab.id}
                    onClick={() => setActiveTab(tab.id)}
                    onKeyDown={(e) => handleTabKeyDown(e, index)}
                    ref={(el) => {
                      tabRefs.current[index] = el;
                    }}
                    role="tab"
                    tabIndex={selected ? 0 : -1}
                    type="button"
                    {...(selected ? ({ focusgroupstart: "" } as Record<string, string>) : {})}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          <span className="hidden truncate font-mono text-[11px] text-zinc-500 sm:inline">
            {activeMeta.path}
          </span>
        </div>

        <div className="grid grid-cols-1">
          <div
            aria-labelledby="hero-tab-github-prs"
            className="col-start-1 row-start-1 min-w-0"
            hidden={activeTab !== "github-prs"}
            role="tabpanel"
            tabIndex={activeTab === "github-prs" ? 0 : undefined}
          >
            <div className="min-h-[21.5rem] overflow-x-auto p-5 font-mono text-[12px] leading-6 sm:p-6 sm:text-[13px]">
              <p>
                <span className="text-sky-400">$</span>{" "}
                <span className="text-zinc-100">
                  gs slice mirror set acme/app --mode follow --open-prs \
                </span>
              </p>
              <p className="pl-4 text-zinc-100">
                --url https://github.com/acme/app.git --token-secret GH_TOKEN
              </p>
              <p className="text-zinc-400">
                following github.com/acme/app (LFS + submodules hydrated automatically)
              </p>

              <p className="mt-4">
                <span className="text-sky-400">$</span>{" "}
                <span className="text-zinc-100">gs init acme/app ./agent-12</span>
              </p>
              <p className="text-zinc-400">
                cloned 97,390 files flat at ./ via APFS clonefile (36.5 MiB · 98% shared)
              </p>

              <p className="mt-4">
                <span className="text-sky-400">$</span>{" "}
                <span className="text-zinc-100">
                  gs push -m &quot;Tighten retry backoff&quot;
                </span>
              </p>
              <p className="text-zinc-400">
                pushed 8b4ee46085 v1 · synced gitslice/cs-8b4ee46085 (LFS pointers preserved)
              </p>
              <p className="text-emerald-400">
                ✓ opened GitHub PR #418 → acme/app (runs your Actions &amp; merge queue)
              </p>
            </div>
          </div>

          <div
            aria-labelledby="hero-tab-cloud-lazy"
            className="col-start-1 row-start-1 min-w-0"
            hidden={activeTab !== "cloud-lazy"}
            role="tabpanel"
            tabIndex={activeTab === "cloud-lazy" ? 0 : undefined}
          >
            <div className="min-h-[21.5rem] overflow-x-auto p-5 font-mono text-[12px] leading-6 sm:p-6 sm:text-[13px]">
              <p>
                <span className="text-sky-400">$</span>{" "}
                <span className="text-zinc-100">
                  gs init --lazy --warm-cache orbit/monorepo /sandbox/work
                </span>
              </p>
              <p className="text-zinc-400">
                mounted 100 GiB repo in 203 ms (NFSv3/FUSE) · hydrated warm target/ via edge read
              </p>

              <p className="mt-4">
                <span className="text-sky-400">$</span>{" "}
                <span className="text-zinc-100">
                  gs push -m &quot;checkout: retry transient gateway errors&quot;
                </span>
              </p>
              <p className="text-zinc-400">
                pushed cs_7a4e1c v1 (2 files; 3 checks queued; 0 draft overlaps)
              </p>

              <p className="mt-4">
                <span className="text-sky-400">$</span>{" "}
                <span className="text-zinc-100">gs land --wait</span>
              </p>
              <p className="text-emerald-400">
                ✓ queued #1 → 3/3 checks green → landed on refs/accounts/orbit/main
              </p>
            </div>
          </div>

          <div
            aria-labelledby="hero-tab-parallel-mcp"
            className="col-start-1 row-start-1 min-w-0"
            hidden={activeTab !== "parallel-mcp"}
            role="tabpanel"
            tabIndex={activeTab === "parallel-mcp" ? 0 : undefined}
          >
            <div className="min-h-[21.5rem] overflow-x-auto p-5 font-mono text-[12px] leading-6 sm:p-6 sm:text-[13px]">
              <p>
                <span className="text-sky-400">$</span>{" "}
                <span className="text-zinc-100">gs mcp --slice orbit/checkout</span>
              </p>
              <p className="text-zinc-400">
                serving MCP on stdio (or connect hosted https://gitslice.io/mcp)
              </p>

              <p className="mt-4 text-zinc-400">
                <span className="text-sky-400">→</span> tool:{" "}
                <span className="text-zinc-100">
                  go_to_definition(&#123; path: &quot;auth.go&quot;, line: 42 &#125;)
                </span>
              </p>
              <p className="pl-4 text-zinc-400">
                orbit/checkout/tokens.go:18 · SCIP exact (&lt;5 ms)
              </p>

              <p className="mt-3 text-zinc-400">
                <span className="text-sky-400">→</span> tool:{" "}
                <span className="text-zinc-100">
                  create_changeset(&#123; edits: [...], submit: true &#125;)
                </span>
              </p>
              <p className="pl-4 text-zinc-400">
                48-lang AST merge clean · config.yaml regenerated pnpm-lock.yaml
              </p>
              <p className="pl-4 text-emerald-400">
                ✓ status: &quot;submitted&quot; (0 push retries) · commit: &quot;sha256:3f8d…&quot;
              </p>
            </div>
          </div>
        </div>

        <div className="border-t border-white/10 bg-zinc-900/60 px-4 py-3 sm:px-5">
          <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
            <span className="uppercase tracking-[0.14em] text-zinc-400">
              One source graph · laptop, sandbox &amp; GitHub
            </span>
            <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-emerald-300">
              98% less disk
            </span>
          </div>
          <div className="mt-2.5 grid gap-1.5 font-mono text-[11px]">
            {workspaceLanes.map((lane) => (
              <div
                className="flex items-center justify-between gap-2 rounded-md border border-white/[0.06] bg-zinc-950/80 px-2.5 py-1.5"
                key={lane.agent}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
                  <span className="shrink-0 text-zinc-200">{lane.agent}</span>
                  <span className="truncate text-zinc-500">{lane.detail}</span>
                </div>
                <span className="shrink-0 text-emerald-400">{lane.state}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <figcaption className="sr-only">
        Interactive Gitslice workflow examples showing follower mode with automatic GitHub PRs and
        flat APFS copy-on-write workspaces, sub-second lazy mounts with warm build caches and
        durable parallel landing, and hosted or stdio MCP with SCIP symbol navigation and
        48-language AST merge.
      </figcaption>
    </figure>
  );
}
