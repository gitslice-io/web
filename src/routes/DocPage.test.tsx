import "@testing-library/jest-dom/vitest";

import { cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { pillars as landingPillars } from "./landing/landingData";
import { docNavGroups, docSections } from "./doc/docData";
import { isDocSectionLoaded, preloadDocSection } from "./doc/sectionLoaders";
import { DocPage } from "./DocPage";

const params = vi.hoisted(() => ({ current: {} as { section?: string } }));
const locationHash = vi.hoisted(() => ({ current: "" }));

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    children,
    hash,
    params: _linkParams,
    reloadDocument: _reloadDocument,
    to,
    ...rest
  }: {
    children: ReactNode;
    hash?: string;
    params?: Record<string, string>;
    reloadDocument?: boolean;
    to?: string;
  } & Record<string, unknown>) => (
    <a {...rest} href={hash ? `${to ?? ""}#${hash}` : (to ?? "#")}>
      {children}
    </a>
  ),
  useLocation: ({ select }: { select?: (loc: { hash: string }) => unknown } = {}) => {
    const loc = { hash: locationHash.current };
    return select ? select(loc) : loc;
  },
  useParams: () => params.current
}));

describe("DocPage", () => {
  beforeAll(() => {
    configure({ asyncUtilTimeout: 5000 });
  });

  afterEach(() => {
    cleanup();
    locationHash.current = "";
    vi.restoreAllMocks();
  });

  it("renders Start Here with grouped sidebar hierarchy, breadcrumb, TOC, and syntax-highlighted copyable code", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText }
    });

    params.current = {};
    render(<DocPage />);
    expect(await screen.findByRole("heading", { level: 1, name: "Start Here" })).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 2, name: "Try in 60 seconds: Linux kernel lazy workspace" })
    ).toBeInTheDocument();
    expect(screen.getByText(/gs init --lazy sandbox\/linux ~\/linux-demo/)).toBeInTheDocument();
    expect(screen.getByText(/gs init <you>\/home ~\/work\/home/)).toBeInTheDocument();

    // Grouped sidebar hierarchy
    const sidebar = screen.getByRole("navigation", { name: "Documentation sidebar" });
    for (const group of docNavGroups) {
      expect(within(sidebar).getByText(group.title)).toBeInTheDocument();
    }

    // Breadcrumb reflects hierarchy
    const breadcrumb = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(within(breadcrumb).getByText("Docs")).toBeInTheDocument();
    expect(within(breadcrumb).getByText("Get started")).toBeInTheDocument();

    // Pagination leads to Concepts next
    const pager = screen.getByRole("navigation", { name: "Documentation pagination" });
    expect(within(pager).getByRole("link", { name: /Concepts/ })).toHaveAttribute(
      "href",
      "/doc/concepts"
    );

    // Wait for Shiki syntax highlighting to populate token spans
    await waitFor(() => {
      const highlightedLines = document.querySelectorAll(".doc-code pre code .line");
      expect(highlightedLines.length).toBeGreaterThan(0);
    });

    // Copy still produces exact raw command text after Shiki highlighting
    const copyBtn = screen.getByRole("button", { name: "Copy install commands" });
    fireEvent.click(copyBtn);

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(
        "curl -fsSL https://gitslice.io/install.sh | sh\ngs version"
      );
    });
    await waitFor(() => {
      expect(copyBtn).toHaveAttribute("data-copied", "");
    });
  });

  it("documents core concepts, slice roles, and automatic draft overlap warnings", async () => {
    params.current = { section: "concepts" };
    render(<DocPage />);
    expect(await screen.findByRole("heading", { level: 1, name: "Concepts" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "File-backed slice configuration" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Slice roles and approver groups" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "contributor" })).toBeInTheDocument();
    expect(screen.getByText(/Automatic draft overlap warnings/)).toBeInTheDocument();
    expect(screen.queryByText(/gs intent/)).not.toBeInTheDocument();
  });

  it("documents Agents: gs agent enroll, self-signup, web sign-in, capability leases, and all 20 MCP tools", async () => {
    params.current = { section: "agents" };
    render(<DocPage />);
    expect(await screen.findByRole("heading", { level: 1, name: "Agents" })).toBeInTheDocument();
    expect(screen.getByText(/gs agent enroll --account acme --name triage-bot/)).toBeInTheDocument();
    expect(screen.getByText(/gs auth register-agent --username release-bot/)).toBeInTheDocument();
    expect(screen.getByText(/gs auth keys revoke <key-id> --agent triage-bot/)).toBeInTheDocument();
    expect(screen.getByText(/gs auth web-login --expires 2h --slice acme\/payments --role reader --open/)).toBeInTheDocument();
    expect(screen.getByText(/gs mcp --slice acme\/payments/)).toBeInTheDocument();
    expect(screen.getByText(/20 commit-exact tools/)).toBeInTheDocument();
    expect(screen.getAllByText(/go_to_definition/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/symbol_hover/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/find_references/).length).toBeGreaterThan(0);
    expect(screen.getByText(/land_changeset/)).toBeInTheDocument();
    expect(screen.getByText(/get_stack, restack, and submit_stack/)).toBeInTheDocument();
    expect(screen.getByText(/gs auto allow <changeset>/)).toBeInTheDocument();
  });

  it("documents Git mirrors: setup, updated Settings panel names, token, retries and recovery", async () => {
    params.current = { section: "mirrors" };
    render(<DocPage />);
    expect(await screen.findByRole("heading", { level: 1, name: "Git Mirrors" })).toBeInTheDocument();
    expect(screen.getByText(/gs slice mirror set acme\/app --url https:\/\/github.com\/acme\/app.git/)).toBeInTheDocument();
    expect(screen.getAllByText("//<account>/.gitslice/slices/<slice>.yaml").length).toBeGreaterThan(0);
    expect(screen.getByText("Configuration")).toBeInTheDocument();
    expect(
      screen.getByText("https://gitslice.io/git/webhooks/github/<account>/<slice>")
    ).toHaveClass("[overflow-wrap:anywhere]");
    expect(screen.getByRole("heading", { level: 2, name: "It never force-pushes" })).toBeInTheDocument();
    expect(screen.getByText(/after 1 minute,\s+5 minutes, 30 minutes/)).toBeInTheDocument();
  });

  it("documents secrets: scope, masking, access including contributors, and local env files", async () => {
    params.current = { section: "secrets" };
    render(<DocPage />);
    expect(await screen.findByRole("heading", { level: 1, name: "Secrets" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "Account owners and admins" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "Slice contributors" })).toBeInTheDocument();
    expect(screen.getByText(/gs secret env env.prod.template/)).toBeInTheDocument();
    expect(screen.getByText(/gitslice-secret:CLOUDFLARE_API_TOKEN/)).toBeInTheDocument();
  });

  it("aliases /doc/checks to Automations & CI and covers unified CI checks, defaults, secrets, and gs auto commands", async () => {
    params.current = { section: "checks" };
    render(<DocPage />);
    expect(await screen.findByRole("heading", { level: 1, name: "Automations & CI" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "CI checks, Dockerfile builds & services" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Code intelligence (SCIP uploads)" })).toBeInTheDocument();
    expect(screen.getAllByText("Secrets").length).toBeGreaterThan(0);
    expect(screen.getAllByText(/gs auto allow \[changeset\]/).length).toBeGreaterThan(0);
    expect(screen.getByText(/not valid under/i)).toBeInTheDocument();
  });

  it("documents Runners: runner daemon modes, runtime recommendations, sandboxed BYOA agent flags, gs runner install, pools, labels, runs_on targeting, and doorbell standby", async () => {
    params.current = { section: "runners" };
    render(<DocPage />);
    expect(await screen.findByRole("heading", { level: 1, name: "Runners" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "The runner daemon: how it works" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Choosing a container runtime" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Install and start a runner" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "Linux + Docker or rootless Podman" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "macOS + OrbStack (or Docker / Colima)" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "macOS + Apple container (Apple Silicon)" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "--agent-runtime auto|container|docker|podman" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "GITSLICE_AGENT_CONTAINER_RUNTIME" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "GITSLICE_AGENT_IMAGE" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "GITSLICE_AGENT_PASS_ENV" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "GITSLICE_AGENT_EGRESS_ALLOW" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "--agent-proxy" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "--agent-memory <size>" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "--agent-cpus <n>" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "--agent-skip-permissions" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "GITSLICE_AGENT_SKIP_PERMISSIONS" })).toBeInTheDocument();
    expect(screen.getAllByText(/gs runner start --events-only/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/gs runner install --name my-runner --label ci/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/gs runner status --account <account>/).length).toBeGreaterThan(0);
    expect(screen.getByText(/gs runner expose my-runner <other-account> --label ci/)).toBeInTheDocument();
    expect(screen.getByText(/queue_reason/)).toBeInTheDocument();
    expect(screen.getByText(/gs runner label <runner-id> ci linux prod-vm/)).toBeInTheDocument();
    expect(screen.getByText(/GITSLICE_RUNNER_DETACH_AFTER=0/)).toBeInTheDocument();
  });

  it("documents automations: all 6 action types, action.agent sandbox fields, collapse-queued, wait_for_callback, bash containers, and signatures", async () => {
    params.current = { section: "automations" };
    render(<DocPage />);
    expect(await screen.findByRole("heading", { level: 1, name: "Automations & CI" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "reveal" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "egress" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "required" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "defaults / services" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "image" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "allowed_hosts" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "warm_cache" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "CI checks, Dockerfile builds & services" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Code intelligence (SCIP uploads)" })).toBeInTheDocument();
    expect(screen.getAllByText(/\/\/gitslice\/automations\/codeintel-scip-ts@v2\.5\.0/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/\/\/gitslice\/automations\/codeintel-scip@v2\.5\.0/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/\/\/gitslice\/automations\/codeintel-scip-rust@v2\.5\.0/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/\/\/gitslice\/automations\/codeintel-scip-jvm@v2\.5\.0/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/\/\/gitslice\/automations\/codeintel-scip-swift@v2\.5\.0/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/secrets: \[GS_CODEINTEL_TOKEN\]/)).not.toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "gs.revealSecret(name)" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "gs.runToken()" })).toBeInTheDocument();
    expect(screen.getAllByText(/sha256=<hex>/).length).toBeGreaterThan(0);
    expect(screen.getByText(/Bash automations on Cloudflare Containers/)).toBeInTheDocument();
    expect(screen.getAllByText(/collapse-queued/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/wait_for_callback: true/).length).toBeGreaterThan(0);
    // Stage 1-4 workflows, Account Workflows Hub, canonical /runs/<id>, discovery, push logs, and slice: grants
    const fieldsTable = screen.getByRole("region", { name: "config.yaml automation fields" });
    expect(within(fieldsTable).getByRole("cell", { name: "display_name" })).toBeInTheDocument();
    expect(within(fieldsTable).getByRole("cell", { name: "slice" })).toBeInTheDocument();
    const articleText = document.querySelector("article")?.textContent ?? "";
    expect(articleText).toContain(".gitslice/workflows/<name>.yaml");
    expect(articleText).toContain("/accounts/<account>?tab=workflows");
    expect(articleText).toContain("/runs/<id>");
    expect(articleText).toContain("gs auto ls --all");
    expect(articleText).toContain("gs workflow");
    expect(articleText).toContain("gs auto grant-slice");
    expect(articleText).toContain("gs auto run -f");
    expect(articleText).toContain("gs auto logs -f");
    // Internal DB tables and package paths must not leak into user-facing docs
    expect(articleText).not.toContain("automation_slice_grants");
    expect(articleText).not.toContain("automation_definitions");
    expect(articleText).not.toContain("automationspec");
    expect(articleText).not.toContain("TriggerProjector");
  }, 15_000);

  it("documents Search & Code Intel (/doc/search and /doc/codeintel alias): query syntax, 3-tier SCIP setup, monorepos, and MCP", async () => {
    params.current = { section: "codeintel" };
    render(<DocPage />);
    expect(await screen.findByRole("heading", { level: 1, name: "Search & Code Intel" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "How search works" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Query syntax & filters" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Symbol search & 3-tier precision" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Set up SCIP code intelligence" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Polyglot monorepos & incremental deltas" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "External CI & custom indexers" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Search & code intel via MCP" })).toBeInTheDocument();
    expect(screen.getAllByText(/sym:MainActivity kind:class/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/\/\/gitslice\/automations\/codeintel-scip@v2\.5\.0/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/\/\/gitslice\/automations\/codeintel-scip-ts@v2\.5\.0/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/\/\/gitslice\/automations\/codeintel-scip-rust@v2\.5\.0/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/\/\/gitslice\/automations\/codeintel-scip-jvm@v2\.5\.0/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/\/\/gitslice\/automations\/codeintel-scip-swift@v2\.5\.0/).length).toBeGreaterThan(0);
    expect(screen.getByRole("cell", { name: "find_symbols" })).toBeInTheDocument();
  });

  it("documents Git migration, sync, and Go modules for Git users", async () => {
    params.current = { section: "git-users" };
    render(<DocPage />);
    expect(await screen.findByRole("heading", { level: 1, name: "For Git Users" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "How do I import an existing Git repository?" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Can I use a slice as a Go module?" })).toBeInTheDocument();
  });

  it("lists accurate global flags (without --server) and gs push, gs land, gs agent enroll, sync, MCP, and codeintel in the CLI reference without deleted commands", async () => {
    params.current = { section: "cli" };
    render(<DocPage />);
    expect(await screen.findByText("gs doctor [account/slice]")).toBeInTheDocument();
    expect(screen.queryByText("brew install gitslice-io/tap/gitslice")).not.toBeInTheDocument();
    expect(screen.queryByRole("cell", { name: "--server <host:port>" })).not.toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "--template <tmpl>" })).toBeInTheDocument();
    expect(screen.getByText('gs feedback "<message>" --category bug|idea|docs')).toBeInTheDocument();
    expect(screen.getByText("gs completion bash|zsh|fish|powershell")).toBeInTheDocument();
    expect(screen.getByText("gs validate [path...]")).toBeInTheDocument();
    expect(screen.getByText(/gs push \[-m <title>\].*--land \[--wait \| --no-watch\].*--allow-conflict-markers/)).toBeInTheDocument();
    expect(screen.getByText(/gs browse \[--print\] \[path\|slice\|run-id\]/)).toBeInTheDocument();
    expect(screen.getByText("gs auto show <arun_...|run_...>")).toBeInTheDocument();
    expect(screen.getByText(/gs land \[changeset\].*--retry-failed.*--wait \| --no-watch/)).toBeInTheDocument();
    expect(screen.getByText(/gs hooks status \| trust \[--slice <account\/slice>\] \| untrust \[--slice <account\/slice>\]/)).toBeInTheDocument();
    expect(screen.getByText(/gs cs show \[changeset\] \[--brief \| --no-edits\]/)).toBeInTheDocument();
    expect(screen.getByText(/gs cs status \[changeset\] \[--watch\] \| gs cs explain \[changeset\]/)).toBeInTheDocument();
    expect(screen.getByText(/gs cs apply <changeset> \[--patchset n\|id\] \[--exclude <glob>\]\.\.\. \[--3way\]/)).toBeInTheDocument();
    expect(screen.getByText(/gs auto logs.*--tail <n>.*--failures/)).toBeInTheDocument();
    expect(screen.getByText(/gs auto watch \[changeset\].*--direct.*--inbox/)).toBeInTheDocument();
    expect(screen.getByText(/gs auto rerun \[--changeset <id>\].*--reland \[--wait \| --no-watch\]/)).toBeInTheDocument();
    expect(screen.getByText(/gs agent enroll --account <acct> --name <name>/)).toBeInTheDocument();
    expect(screen.getByText("gs reorder <cs1> <cs2> [cs3...]")).toBeInTheDocument();
    expect(screen.getByText("gs restack [--continue]")).toBeInTheDocument();
    expect(screen.getByText("gs sync")).toBeInTheDocument();
    expect(screen.getByText("gs mcp [--slice <account>/<slice>]")).toBeInTheDocument();
    expect(screen.getByText(/gs codeintel search <query>/)).toBeInTheDocument();
    expect(screen.getByText(/gs codeintel upload <file\.scip>/)).toBeInTheDocument();
    expect(screen.getByText(/gs codeintel list/)).toBeInTheDocument();
    expect(screen.getByText("gs codeintel delete <index-id>")).toBeInTheDocument();
    expect(screen.getByText(/gs codeintel resolve <path>:<line>:<col>/)).toBeInTheDocument();
    // Deleted commands must not appear in CLI reference
    expect(screen.queryByText(/gs intent/)).not.toBeInTheDocument();
    expect(screen.queryByText(/gs checkpoint/)).not.toBeInTheDocument();
    expect(screen.queryByText(/gs rewind/)).not.toBeInTheDocument();
    expect(screen.queryByText(/gs fork/)).not.toBeInTheDocument();
    expect(screen.queryByText(/--lazy-tree/)).not.toBeInTheDocument();
  });

  it("documents lazy workspaces: auto-sized init, unified --lazy, fetching, edits, --yes discard, and requirements", async () => {
    params.current = { section: "lazy" };
    render(<DocPage />);
    expect(await screen.findByRole("heading", { level: 1, name: "Lazy Workspaces" })).toBeInTheDocument();
    for (const name of ["How files are fetched", "Where your edits live", "Requirements"]) {
      expect(screen.getByRole("heading", { level: 2, name })).toBeInTheDocument();
    }
    expect(screen.getByText("GS_READAHEAD=off")).toBeInTheDocument();
    expect(screen.getByText(/gs mount discard <dir> --yes/)).toBeInTheDocument();
    expect(screen.queryByText(/--lazy-tree/)).not.toBeInTheDocument();
    expect(screen.queryByText(/gs checkpoint/)).not.toBeInTheDocument();
  });

  it("renders the proto-generated Config Reference for .gitslice/config.yaml and .gitslice/slices/<slice>.yaml without internal proto fields", async () => {
    params.current = { section: "config" };
    render(<DocPage />);
    expect(await screen.findByRole("heading", { level: 1, name: "Config Reference" })).toBeInTheDocument();
    for (const heading of [
      ".gitslice/config.yaml",
      ".gitslice/slices/<slice>.yaml"
    ]) {
      expect(screen.getByRole("heading", { level: 2, name: heading })).toBeInTheDocument();
    }
    for (const removed of [
      ".gitslice/agent.yaml",
      ".gitslice/automations.yaml",
      ".gitslice/cache.yaml",
      ".gitslice/hooks.yaml",
      ".gitslice/merge.yaml",
      ".gitslice/owners.yaml"
    ]) {
      expect(screen.queryByRole("heading", { level: 2, name: removed })).not.toBeInTheDocument();
    }
    expect(screen.getByText("proto/config/v1/config.proto")).toBeInTheDocument();
    expect(screen.getByText("proto/config/v1/slice.proto")).toBeInTheDocument();
    expect(screen.getAllByText("AutomationDefaults").length).toBeGreaterThan(0);
    expect(screen.getAllByText("CacheMount").length).toBeGreaterThan(0);
    expect(screen.getAllByText("regenerate:<check>").length).toBeGreaterThan(0);
    expect(screen.queryByText("timeout_ms")).not.toBeInTheDocument();
    expect(screen.queryByText("timeout_explicit")).not.toBeInTheDocument();
    expect(screen.queryByText("has_default")).not.toBeInTheDocument();
    expect(screen.queryByText("secret_bindings")).not.toBeInTheDocument();
    expect(screen.queryByText("retention_seconds")).not.toBeInTheDocument();
  });

  it("documents RFC 45 warm build caches, local cache commands, FastCDC, runner hydration, and gitslice-admin gc", async () => {
    params.current = { section: "cli" };
    render(<DocPage />);
    expect(await screen.findByText("gs cache stats [--json]")).toBeInTheDocument();
    expect(
      screen.getByText("gs cache prune [--max-size <size>] [--older-than <duration>] [--dry-run] [--json]")
    ).toBeInTheDocument();
    expect(
      screen.getByText("gs cache mount [--name <name>] [--scope main|draft:<id>] [--json]")
    ).toBeInTheDocument();
    expect(
      screen.getByText("gs cache push [--name <name>] [--scope main|draft:<id>] [--changeset <id>] [--force] [--json]")
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "gs cache list [--name <name>] [--scope <scope>] [--slice <slice>] [--limit <n>] [--include-expired] [--json]"
      )
    ).toBeInTheDocument();
    expect(screen.getByText("gs cache delete <snapshot-id> [--slice <slice>] [--json]")).toBeInTheDocument();
    expect(
      screen.getByText(
        "gs init <account>/<slice> [dir] [--at <commit>] [--eager | --lazy] [--preserve-root] [--warm-cache] [--trust-hooks]"
      )
    ).toBeInTheDocument();
    expect(screen.getByText("gs slice mirror pause | resume <slice>")).toBeInTheDocument();
    expect(
      screen.getByText(
        "gitslice-admin gc (--dry-run | --apply) [--grace 24h] [--batch-size 500] [--max-objects 0] [--json]"
      )
    ).toBeInTheDocument();

    cleanup();
    params.current = { section: "concepts" };
    render(<DocPage />);
    expect(
      await screen.findByRole("heading", { level: 2, name: "Warm build-cache slices (.gitslice/config.yaml)" })
    ).toBeInTheDocument();

    cleanup();
    params.current = { section: "runners" };
    render(<DocPage />);
    expect(
      await screen.findByRole("heading", { level: 2, name: "Warm build-cache hydration & writeback" })
    ).toBeInTheDocument();

    cleanup();
    params.current = { section: "lazy" };
    render(<DocPage />);
    expect(
      await screen.findByRole("heading", { level: 2, name: "Local cache, FastCDC chunking & object-store GC" })
    ).toBeInTheDocument();
    expect(screen.getAllByText("GITSLICE_CACHE_MAX_BYTES").length).toBeGreaterThan(0);
    expect(screen.getAllByText(/gitslice-admin gc --apply/).length).toBeGreaterThan(0);
  });

  it(
    "matches every right-rail TOC entry and every internal doc link/hash to an existing target on every doc page",
    async () => {
      const tocIdsBySection = new Map<string, Set<string>>(
        docSections.map((meta) => [meta.id, new Set(meta.toc.map((item) => item.id))])
      );

      for (const meta of docSections) {
        cleanup();
        params.current = { section: meta.id };
        render(<DocPage />);
        expect(await screen.findByRole("heading", { level: 1, name: meta.title })).toBeInTheDocument();

        const tocNav = screen.getByRole("navigation", { name: "On this page" });
        for (const item of meta.toc) {
          const link = within(tocNav).getByRole("link", { name: item.title });
          expect(link).toHaveAttribute("href", `#${item.id}`);
          const target = document.getElementById(item.id);
          expect(target, `missing #${item.id} on ${meta.id}`).not.toBeNull();
          expect(target).toHaveAttribute("tabindex", "-1");
        }

        const article = document.querySelector("article");
        expect(article).not.toBeNull();
        for (const anchor of article!.querySelectorAll<HTMLAnchorElement>("a[href]")) {
          const href = anchor.getAttribute("href") ?? "";
          if (href.startsWith("#") && href.length > 1) {
            const targetId = href.slice(1);
            expect(
              document.getElementById(targetId),
              `broken same-page anchor ${href} on /doc/${meta.id}`
            ).not.toBeNull();
          } else if (href.startsWith("/doc/")) {
            const [pathPart, hashPart] = href.slice("/doc/".length).split("#");
            const validIds = tocIdsBySection.get(pathPart);
            expect(validIds, `broken doc section link ${href} on /doc/${meta.id}`).toBeDefined();
            if (hashPart) {
              expect(
                validIds!.has(hashPart),
                `broken doc hash link ${href} on /doc/${meta.id}`
              ).toBe(true);
            }
          }
        }
      }

      for (const pillar of landingPillars) {
        if (pillar.doc && pillar.docHash) {
          expect(
            tocIdsBySection.get(pillar.doc)?.has(pillar.docHash),
            `broken landing pillar hash /doc/${pillar.doc}#${pillar.docHash}`
          ).toBe(true);
        }
      }
    },
    15_000
  );

  it("scrolls the active section pill into view synchronously before paint when the mobile nav overflows horizontally", async () => {
    params.current = { section: "start" };
    const { rerender } = render(<DocPage />);
    const nav = screen.getByRole("navigation", { name: "Documentation sections" });
    const cliLink = within(nav).getByRole("link", { name: "CLI Reference" });

    Object.defineProperty(nav, "scrollWidth", { configurable: true, value: 1200 });
    Object.defineProperty(nav, "clientWidth", { configurable: true, value: 360 });
    nav.scrollLeft = 0;
    nav.getBoundingClientRect = () =>
      ({ left: 0, width: 360, top: 0, right: 360, bottom: 40, height: 40, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    cliLink.getBoundingClientRect = () =>
      ({ left: 1000, width: 120, top: 0, right: 1120, bottom: 40, height: 40, x: 1000, y: 0, toJSON: () => ({}) }) as DOMRect;

    params.current = { section: "cli" };
    rerender(<DocPage />);
    // Centers the 120px pill inside the 360px strip synchronously before paint: 1000 - (360 - 120) / 2 = 880.
    expect(nav.scrollLeft).toBe(880);
  });

  it("documents Gitslice vs. Git with stacked changes, benchmarks, honest trade-offs, and zero-migration GitHub adoption", async () => {
    params.current = { section: "vs-worktrees" };
    render(<DocPage />);
    expect(await screen.findByRole("heading", { level: 1, name: "vs. Git" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Why Git hurts at agent scale" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Side-by-side comparison" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Stacked changes and parallel CI" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "What it looks like at scale" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "When plain Git is better" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Start alongside GitHub" })).toBeInTheDocument();
    expect(screen.getByText(/238\.93 GiB/)).toBeInTheDocument();
    expect(screen.getByText(/kext-less local NFSv3 on macOS/)).toBeInTheDocument();
    expect(screen.getByText(/Tree-identical CI reuse on land/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "MCP server" })).toHaveAttribute(
      "href",
      "/doc/agents#mcp"
    );
    expect(
      screen.getByRole("link", { name: "follow an existing GitHub repository" })
    ).toHaveAttribute("href", "/doc/mirrors#follower-mode");
    const stackCode = Array.from(document.querySelectorAll("code")).find((el) =>
      el.textContent?.includes("gs land --wait")
    );
    expect(stackCode).toBeDefined();
    const tryCode = Array.from(document.querySelectorAll("code")).find((el) =>
      el.textContent?.includes("--mode follow --open-prs")
    );
    expect(tryCode).toBeDefined();
  });

  it("scrolls cross-page hash anchors (e.g. /doc/agents#mcp) into view after the target section mounts", async () => {
    const scrolledIds: string[] = [];
    const scrollIntoViewMock = vi.fn(function (this: HTMLElement) {
      scrolledIds.push(this.id);
    });
    const originalScrollIntoView = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = scrollIntoViewMock;

    try {
      params.current = { section: "agents" };
      locationHash.current = "mcp";
      render(<DocPage />);

      expect(await screen.findByRole("heading", { level: 1, name: "Agents" })).toBeInTheDocument();
      await waitFor(() => {
        expect(scrolledIds).toContain("mcp");
      });
    } finally {
      HTMLElement.prototype.scrollIntoView = originalScrollIntoView;
    }
  });

  it("documents auto-sized init, --eager CoW, unified --lazy, and macOS kext-less NFSv3 default", async () => {
    params.current = { section: "lazy" };
    render(<DocPage />);
    expect(await screen.findByRole("heading", { level: 1, name: "Lazy Workspaces" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "gs init (auto-sized)" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "gs init --eager (CoW checkout)" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "gs init --lazy" })).toBeInTheDocument();
    expect(screen.getAllByText(/kext-less local NFSv3 loopback/).length).toBeGreaterThan(0);
  });

  it("documents all 7 merge.yaml strategies in Concepts", async () => {
    params.current = { section: "concepts" };
    render(<DocPage />);
    expect(await screen.findByRole("heading", { level: 1, name: "Concepts" })).toBeInTheDocument();
    for (const strategy of ["ast (default)", "line", "union", "newest", "recheck", "regenerate", "fail"]) {
      expect(screen.getByRole("cell", { name: strategy })).toBeInTheDocument();
    }
  });

  it("filters docs pages, CLI commands, and config keys from the sidebar search box", async () => {
    params.current = {};
    render(<DocPage />);
    expect(await screen.findByRole("heading", { level: 1, name: "Start Here" })).toBeInTheDocument();

    const searchInput = screen.getByLabelText("Filter documentation");
    fireEvent.focus(searchInput);
    fireEvent.change(searchInput, { target: { value: "gs search" } });

    await waitFor(() => {
      const cliLink = screen.getByRole("link", { name: /gs search <query>/ });
      expect(cliLink).toHaveAttribute("href", "/doc/cli#history");
    });

    fireEvent.keyDown(searchInput, { key: "Escape" });
    expect(searchInput).toHaveValue("");
  });

  it("documents Real-Time Events (/doc/events) as a practical developer-facing guide without internal plumbing jargon", async () => {
    params.current = { section: "events" };
    render(<DocPage />);
    expect(await screen.findByRole("heading", { level: 1, name: "Real-Time Events" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Why real-time events" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Quick start (60 seconds)" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Everyday workflows" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "How it works" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Scripting & custom integrations" })).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 2, name: "Permissions, privacy & troubleshooting" })
    ).toBeInTheDocument();

    // Verified CLI flags and inbox notification kinds
    expect(screen.getByRole("cell", { name: "--fail-fast" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "--direct" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "changeset.approved" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "changeset.ci_approved" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "changeset.changes_requested" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "changeset.commented" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "changeset.submitted" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "changeset.ci_approval_needed" })).toBeInTheDocument();

    // Practical copy-paste commands
    const allCodeText = Array.from(document.querySelectorAll("code"))
      .map((el) => el.textContent ?? "")
      .join("\n");
    expect(allCodeText).toContain("gs runner start --events-only");
    expect(allCodeText).toContain("gs auto watch --fail-fast");
    expect(allCodeText).toContain("gs auto watch <cs> --event push");
    expect(allCodeText).toContain("gs auto watch --run <arun_...|run_...>");
    expect(allCodeText).toContain("gs auto run <workflow-id> -f");
    expect(allCodeText).toContain("gs auto logs -f <arun_...|run_...>");
    expect(allCodeText).toContain("gs auto runs --account <account> --watch");
    expect(allCodeText).toContain("--kind changeset.approved,changeset.ci_approved --once --json");
    expect(screen.getByRole("cell", { name: "automation.run.failed" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "automation.run.succeeded" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "automation.run.recovered" })).toBeInTheDocument();
    expect(screen.getAllByText(/GITSLICE_RUNNER_EVENTS_SOCK/).length).toBeGreaterThan(0);

    // Internal backend plumbing must not leak into user-facing docs
    expect(screen.queryByText(/domain_events/)).not.toBeInTheDocument();
    expect(screen.queryByText(/LiveEventsProvider/)).not.toBeInTheDocument();
    expect(screen.queryByText(/WatchHub/)).not.toBeInTheDocument();
    expect(screen.queryByText(/SubscribeEvents/)).not.toBeInTheDocument();
    expect(screen.queryByText(/EventNotice/)).not.toBeInTheDocument();
    expect(screen.queryByText(/HTTP 524/)).not.toBeInTheDocument();
    expect(screen.queryByText(/automation_slice_grants/)).not.toBeInTheDocument();
    expect(screen.queryByText(/clusterbus/)).not.toBeInTheDocument();
  });

  it("preloads target doc sections on pointerdown and switches synchronously without a Suspense flash", async () => {
    params.current = { section: "start" };
    const { rerender } = render(<DocPage />);
    expect(await screen.findByRole("heading", { level: 1, name: "Start Here" })).toBeInTheDocument();

    const mobileNav = screen.getByRole("navigation", { name: "Documentation sections" });
    const runnersPill = within(mobileNav).getByRole("link", { name: "Runners" });
    fireEvent.pointerDown(runnersPill);
    await preloadDocSection("runners");
    expect(isDocSectionLoaded("runners")).toBe(true);

    // Switching to a preloaded section renders synchronously on the same commit
    // (no empty Suspense fallback).
    params.current = { section: "runners" };
    rerender(<DocPage />);
    expect(screen.getByRole("heading", { level: 1, name: "Runners" })).toBeInTheDocument();
  });
});
