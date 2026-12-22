import { useRef, useState, type KeyboardEvent } from "react";

import { LandingParallelDiagram } from "./landing/LandingParallelDiagram";

type TerminalTabId = "parallel" | "cli" | "mcp";

const terminalTabs: Array<{
  id: TerminalTabId;
  label: string;
  path: string;
}> = [
  { id: "parallel", label: "Parallel flow", path: "acme/storefront → 2 PRs" },
  { id: "cli", label: "CLI walkthrough", path: "./ws-checkout · gs push" },
  { id: "mcp", label: "Agents & MCP", path: "hosted /mcp · gs mcp" }
];

export function LandingHeroTerminal() {
  const [activeTab, setActiveTab] = useState<TerminalTabId>("parallel");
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
            aria-labelledby="hero-tab-parallel"
            className="col-start-1 row-start-1 min-w-0"
            hidden={activeTab !== "parallel"}
            role="tabpanel"
            tabIndex={activeTab === "parallel" ? 0 : undefined}
          >
            <LandingParallelDiagram />
          </div>

          <div
            aria-labelledby="hero-tab-cli"
            className="col-start-1 row-start-1 min-w-0"
            hidden={activeTab !== "cli"}
            role="tabpanel"
            tabIndex={activeTab === "cli" ? 0 : undefined}
          >
            <div className="min-h-[21.5rem] overflow-x-auto p-5 font-mono text-[12px] leading-6 sm:p-6 sm:text-[13px]">
              <p>
                <span className="text-sky-400">$</span>{" "}
                <span className="text-zinc-100">
                  gs slice mirror set acme/storefront --mode follow --open-prs \
                </span>
              </p>
              <p className="pl-4 text-zinc-100">
                --url https://github.com/acme/storefront.git --token-secret GH_TOKEN
              </p>
              <p className="text-zinc-400">
                following github.com/acme/storefront (main synced continuously)
              </p>

              <p className="mt-4">
                <span className="text-sky-400">$</span>{" "}
                <span className="text-zinc-100">gs init acme/checkout ./ws-checkout</span>
              </p>
              <p className="text-zinc-400">
                cloned checkout/ flat at ./ws-checkout via shared CoW cache (98% less disk)
              </p>

              <p className="mt-4">
                <span className="text-sky-400">$</span>{" "}
                <span className="text-zinc-100">
                  gs push -m &quot;Tighten retry backoff&quot;
                </span>
              </p>
              <p className="text-zinc-400">
                pushed cs/8b4ee46085 v1 · 0 conflicts with parallel docs/ slice
              </p>
              <p className="text-emerald-400">
                ✓ opened GitHub PR #418 → acme/storefront (runs your Actions &amp; merge queue)
              </p>
            </div>
          </div>

          <div
            aria-labelledby="hero-tab-mcp"
            className="col-start-1 row-start-1 min-w-0"
            hidden={activeTab !== "mcp"}
            role="tabpanel"
            tabIndex={activeTab === "mcp" ? 0 : undefined}
          >
            <div className="min-h-[21.5rem] overflow-x-auto p-5 font-mono text-[12px] leading-6 sm:p-6 sm:text-[13px]">
              <p>
                <span className="text-sky-400">$</span>{" "}
                <span className="text-zinc-100">gs mcp --slice acme/checkout</span>
              </p>
              <p className="text-zinc-400">
                serving MCP on stdio (or connect hosted https://gitslice.io/mcp)
              </p>

              <p className="mt-4 text-zinc-400">
                <span className="text-sky-400">→</span> tool:{" "}
                <span className="text-zinc-100">
                  go_to_definition(&#123; path: &quot;retry.go&quot;, line: 42 &#125;)
                </span>
              </p>
              <p className="pl-4 text-zinc-400">
                acme/checkout/backoff.go:18 · SCIP exact (&lt;5 ms)
              </p>

              <p className="mt-3 text-zinc-400">
                <span className="text-sky-400">→</span> tool:{" "}
                <span className="text-zinc-100">
                  create_changeset(&#123; edits: [...], submit: true &#125;)
                </span>
              </p>
              <p className="pl-4 text-zinc-400">
                48-lang AST merge clean · lockfile regenerated automatically
              </p>
              <p className="pl-4 text-emerald-400">
                ✓ opened PR #418 (0 push retries) · transcript attached
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-zinc-900/60 px-4 py-2.5 font-mono text-[11px] sm:px-5">
          <span className="text-zinc-400">
            One GitHub repo · Scoped slices · Zero branch collisions
          </span>
          <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-emerald-300">
            Review in GitHub
          </span>
        </div>
      </div>

      <figcaption className="sr-only">
        Interactive Gitslice overview showing one GitHub repository (acme/storefront) split into two
        scoped slices (checkout/ and docs/) with two isolated agent workspaces and two reviewable
        GitHub pull requests, plus CLI walkthrough and MCP tool examples.
      </figcaption>
    </figure>
  );
}
