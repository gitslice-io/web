import type { DocSection } from "../../lib/docSections";

export type { DocSection };

export interface DocParams {
  section?: string;
}

export type DocGroupId = "get-started" | "workspaces-agents" | "delivery-security" | "reference";

export interface DocTocItem {
  depth?: 2 | 3;
  id: string;
  title: string;
}

export interface DocFaqItem {
  answer: string;
  question: string;
}

export interface DocSectionMeta {
  description: string;
  faq?: DocFaqItem[];
  groupId: DocGroupId;
  groupTitle: string;
  id: DocSection;
  seoTitle?: string;
  title: string;
  toc: DocTocItem[];
}

export interface DocNavGroup {
  id: DocGroupId;
  sections: DocSectionMeta[];
  title: string;
}

export const docNavGroups: DocNavGroup[] = [
  {
    id: "get-started",
    title: "Get started",
    sections: [
      {
        id: "start",
        groupId: "get-started",
        groupTitle: "Get started",
        title: "Start Here",
        description: "Install gs, sign in, open your home slice, and land a first changeset.",
        toc: [
          { id: "try-60s", title: "Try in 60 seconds" },
          { id: "first-workflow", title: "First workflow" },
          { id: "good-to-know", title: "Good to know up front" }
        ]
      },
      {
        id: "concepts",
        groupId: "get-started",
        groupTitle: "Get started",
        title: "Concepts",
        description: "Accounts, slices, workspaces, changesets, roles, and native commits.",
        toc: [
          { id: "core-primitives", title: "Core primitives" },
          { id: "how-pieces-line-up", title: "How the pieces line up" },
          { id: "slice-config", title: "File-backed slice config" },
          { id: "warm-build-caches", title: "Warm build-cache slices" },
          { id: "submit-lifecycle", title: "Submit lifecycle" },
          { id: "stacked-changesets", title: "Stacked changeset workflow" },
          { id: "slice-roles", title: "Slice roles and approver groups" },
          { id: "groups", title: "Account groups" }
        ]
      },
      {
        id: "git-users",
        groupId: "get-started",
        groupTitle: "Get started",
        title: "For Git Users",
        description: "Map Git habits to Gitslice, import repos, and use slices as Go modules.",
        toc: [
          { id: "git-to-gitslice", title: "Git to Gitslice" },
          { id: "daily-workflow", title: "Familiar workflow, native land" },
          { id: "local-hooks", title: "Local hooks (.gitslice/config.yaml)" },
          { id: "faq", title: "Common questions" }
        ]
      },
      {
        id: "vs-worktrees",
        groupId: "get-started",
        groupTitle: "Get started",
        title: "vs. Git",
        seoTitle: "Git Worktree vs. Shared-Storage Workspace (Gitslice vs. Git)",
        description:
          "Git worktree vs. Gitslice stacked changesets, parallel CI with tree-identical check reuse, and shared-storage workspaces for coding agents and monorepos — including benchmarks and when plain Git is simpler.",
        toc: [
          { id: "quick-answer", title: "Quick answer" },
          { id: "the-shift", title: "Why Git hurts at agent scale" },
          { id: "comparison", title: "Side-by-side comparison" },
          { id: "stacked-workflow", title: "Stacked changes & parallel CI" },
          { id: "multi-workspace-workflow", title: "Parallel workflow" },
          { id: "benchmarks", title: "What it looks like at scale" },
          { id: "when-git-worktree", title: "When plain Git is better" },
          { id: "side-by-side", title: "Start alongside GitHub" },
          { id: "faq", title: "Frequently asked questions" }
        ],
        faq: [
          {
            question: "What is the difference between a git branch, a git worktree, and a Gitslice workspace?",
            answer:
              "A git branch is a movable pointer to a commit inside a single working directory — switching branches mutates the files in place, so two agents cannot work on two branches in the same checkout simultaneously. A git worktree checks out a second branch into a separate directory, duplicating the full working tree and index on disk and requiring a unique branch name per directory. A Gitslice workspace is branchless, projects single-path slices flat at ./ by default, shares one local copy-on-write object cache (or mounts on demand with --lazy), and pushes/lands changesets onto a single trunk with gs push and gs land."
          },
          {
            question: "What is the difference between a git worktree and a Gitslice workspace?",
            answer:
              "A git worktree duplicates the entire checked-out working tree and index on disk and requires its own unique branch. A Gitslice workspace is branchless, shares one local object cache via OS copy-on-write (APFS clonefile on macOS, FICLONE on Linux XFS/Btrfs) or mounts on demand with --lazy, and stacks changesets on the server without manual rebasing."
          },
          {
            question: "What is a Git slice (path-scoped slice)?",
            answer:
              "A slice is a path-scoped view of a repository (such as a single service, package, or docs directory) with its own permissions, ancestor AGENTS.md/CLAUDE.md guide inheritance, and independent workspaces. Agents and developers only hydrate and hold write access to the paths they actually work on."
          },
          {
            question: "How do I share Rust target/ or Go build caches across parallel agent workspaces?",
            answer:
              "Configure cache: in .gitslice/config.yaml to declare warm build-cache mounts (such as target/ or .gocache) and initialize new workspaces with gs init --warm-cache. Gitslice uses hybrid FastCDC chunking to hydrate warm build artifacts in seconds while keeping disposable compiler outputs separate from durable source history."
          },
          {
            question: "Do I have to migrate off GitHub to use Gitslice?",
            answer:
              "No. You can run Gitslice in follower mode against an existing GitHub repository so coding agents get fast, path-scoped workspaces while your team continues reviewing and merging normal GitHub PRs, or land natively on Gitslice and mirror commits back to GitHub."
          },
          {
            question: "When should I stick with plain git worktree?",
            answer:
              "Stick with plain git worktree for small repositories with independent single-PR changes, strictly offline local-only workflows without a server, or build scripts that read .git/ internals directly and cannot be adapted."
          }
        ]
      }
    ]
  },
  {
    id: "workspaces-agents",
    title: "Workspaces & agents",
    sections: [
      {
        id: "lazy",
        groupId: "workspaces-agents",
        groupTitle: "Workspaces & agents",
        title: "Lazy Workspaces",
        description: "Auto-sized gs init, flat single-path checkouts, unified --lazy mounts (macOS NFSv3, Linux FUSE 3), FastCDC chunking, local cache pruning, and object-store GC.",
        toc: [
          { id: "when-to-use", title: "When to use one" },
          { id: "start", title: "Start" },
          { id: "fetching", title: "How files are fetched" },
          { id: "edits", title: "Where your edits live" },
          { id: "cache-and-gc", title: "Local cache, FastCDC & GC" },
          { id: "requirements", title: "Requirements" },
          { id: "troubleshooting", title: "Troubleshooting" }
        ]
      },
      {
        id: "agents",
        groupId: "workspaces-agents",
        groupTitle: "Workspaces & agents",
        title: "Agents",
        description: "Agent Skill, gs agent enroll, capability leases, safe contributor roles, .gitslice/config.yaml agent settings, and MCP.",
        toc: [
          { id: "agent-skill", title: "Install the Agent Skill & Plugin" },
          { id: "agent-owner-provision", title: "Option 1: Enroll an account-owned agent" },
          { id: "agent-invites", title: "Option 2: Single-use invite" },
          { id: "agent-signup", title: "Option 3: Self-register" },
          { id: "agent-runner-daemon", title: "Run a local runner daemon" },
          { id: "guardrails", title: "Keep agents safe" },
          { id: "mcp", title: "MCP server" },
          { id: "agent-harness", title: "Ancestor guides & config.yaml agent:" },
          { id: "swarm-coordination", title: "Swarm coordination & file governance" },
          { id: "agent-web-login", title: "Sign in to the web UI" }
        ]
      },
      {
        id: "events",
        groupId: "workspaces-agents",
        groupTitle: "Workspaces & agents",
        title: "Real-Time Events",
        seoTitle: "Real-Time Events & Live Push Notifications",
        description:
          "Get instant push updates for CI checks, deploys, code reviews, and inbox notifications—so you never need sleep loops in scripts or coding agents.",
        toc: [
          { id: "overview", title: "Why real-time events" },
          { id: "quick-start", title: "Quick start" },
          { id: "workflows", title: "Everyday workflows" },
          { id: "how-it-works", title: "How it works" },
          { id: "scripting-and-api", title: "Scripting & API" },
          { id: "privacy-and-troubleshooting", title: "Permissions & troubleshooting" }
        ],
        faq: [
          {
            question: "Do I need Docker or Podman to use real-time events?",
            answer:
              "No. gs workflow watch, gs submit, and gs land --wait work out of the box with no setup. If you want local commands to share one persistent connection, run gs runner start --events-only (or gs runner install --events-only)—it requires no Docker or Podman and never executes CI jobs."
          },
          {
            question: "What happens if my connection drops while gs workflow watch is waiting?",
            answer:
              "Gitslice automatically reconnects and catches up on missed updates without duplicating notifications. If a local runner daemon restarts or disconnects mid-wait, gs transparently fails over to a direct connection so your command keeps running."
          },
          {
            question: "How do coding agents wait for human review or CI approval without burning tokens?",
            answer:
              "Run gs workflow watch --inbox --changeset <cs> --kind changeset.approved,changeset.ci_approved --once --json. The command blocks in the shell at zero LLM tokens and exits 0 with structured JSON the instant a matching approval arrives."
          }
        ]
      },
      {
        id: "search",
        groupId: "workspaces-agents",
        groupTitle: "Workspaces & agents",
        title: "Search & Code Intel",
        seoTitle: "Code Search & Compiler-Precise SCIP Code Intelligence",
        description:
          "Commit-exact full-text search, Markdown frontmatter queries, compiler-precise SCIP symbol search across Go, TypeScript, Rust, Java, and Kotlin, zero-token setup, and MCP tools.",
        toc: [
          { id: "how-search-works", title: "How search works" },
          { id: "query-syntax", title: "Query syntax & filters" },
          { id: "symbol-search", title: "Symbol search & 3-tier precision" },
          { id: "setup-scip", title: "Set up SCIP code intelligence" },
          { id: "monorepo-deltas", title: "Polyglot monorepos & deltas" },
          { id: "external-ci", title: "External CI & custom indexers" },
          { id: "mcp-agents", title: "Search & code intel via MCP" }
        ],
        faq: [
          {
            question: "Does Gitslice code search require any setup?",
            answer:
              "No. Commit-exact full-text search (literal, RE2 regex, path/glob filters), Markdown frontmatter queries (fm:key=value), and syntax-level symbol search work automatically on every slice with zero configuration."
          },
          {
            question: "How do I upgrade a slice to compiler-precise symbol search and navigation?",
            answer:
              "Add one of the official zero-token reusable SCIP workflow templates in .gitslice/workflows/*.yaml (//gitslice/templates/codeintel-scip for Go, codeintel-scip-ts for TypeScript/JS, codeintel-scip-rust for Rust, codeintel-scip-jvm for Java/Kotlin/Android, or codeintel-scip-swift for Swift/Xcode) with capabilities: [codeintel_publish]. No user tokens or folder secrets are needed."
          },
          {
            question: "Can a polyglot monorepo have multiple SCIP indexes on the same slice?",
            answer:
              "Yes. Gitslice retains one active index per distinct (indexer_name, path_prefix) pair on a slice, so a monorepo can index TypeScript under turbo/, Rust under crates/, Kotlin under android/, and Swift under ios/ and desktop/ simultaneously and search across all of them in one query."
          }
        ]
      }
    ]
  },
  {
    id: "delivery-security",
    title: "Delivery & security",
    sections: [
      {
        id: "workflows",
        groupId: "delivery-security",
        groupTitle: "Delivery & security",
        title: "Workflows & Checks",
        description:
          "Define CI checks in .gitslice/config.yaml and standalone workflows in .gitslice/workflows/<name>.yaml (version: 2), browse the Account Workflows Hub, follow live /runs/<id> streams, manage slice binding grants, and run on hosted containers or self-hosted runner pools.",
        toc: [
          { id: "how-workflows-work", title: "How workflows & checks work" },
          { id: "workflows-yaml", title: "Write checks & workflows" },
          { id: "bash-containers", title: "Bash containers & egress" },
          { id: "check-actions", title: "CI checks, builds & services" },
          { id: "code-intelligence", title: "Code intelligence (SCIP uploads)" },
          { id: "worker-scripts", title: "Worker scripts" },
          { id: "reusable-templates", title: "Reusable templates & inspector" },
          { id: "official-templates", title: "Official catalog" },
          { id: "pipelines", title: "Multi-step pipelines" },
          { id: "agent-workflows", title: "Agent workflows, schemas & merge queue" },
          { id: "inspect-run", title: "Inspect, rerun, and grants" },
          { id: "try-before-landing", title: "Try before landing" }
        ]
      },
      {
        id: "runners",
        groupId: "delivery-security",
        groupTitle: "Delivery & security",
        title: "Runners",
        description: "Run the Gitslice runner daemon for instant local push events (--events-only), label-first account CI checks, warm build-cache hydration, targeted runs_on jobs, and sandboxed BYOA agent harnesses.",
        toc: [
          { id: "runner-daemon", title: "The runner daemon" },
          { id: "how-runners-work", title: "How CI execution works" },
          { id: "runtime-recommendations", title: "Choosing a container runtime" },
          { id: "install-runner", title: "Install and start a runner" },
          { id: "pools-and-exposure", title: "Account pools, failover & exposure" },
          { id: "runs-on-targeting", title: "Labels & runs_on targeting" },
          { id: "byoa-agent-runners", title: "BYOA & sandboxed agent runners" },
          { id: "warm-build-caches", title: "Warm build caches" },
          { id: "standby-doorbell", title: "Idle standby & wake signals" }
        ]
      },
      {
        id: "secrets",
        groupId: "delivery-security",
        groupTitle: "Delivery & security",
        title: "Secrets",
        description: "Encrypted folder-scoped secrets for checks, automations, mirrors, and local env files.",
        toc: [
          { id: "how-secrets-work", title: "How secrets work" },
          { id: "manage-secrets", title: "Add and manage secrets" },
          { id: "slice-secrets", title: "One slice at a time" },
          { id: "access-model", title: "Who can see what" },
          { id: "local-env", title: "Fill a local env file" }
        ]
      },
      {
        id: "mirrors",
        groupId: "delivery-security",
        groupTitle: "Delivery & security",
        title: "Git Mirrors",
        description: "Automatically push a slice to GitHub or follow GitHub main as source of truth.",
        toc: [
          { id: "adoption-modes", title: "Four GitHub adoption modes" },
          { id: "setup", title: "Set up a mirror" },
          { id: "github-token", title: "Create a GitHub token" },
          { id: "what-is-pushed", title: "What is pushed" },
          { id: "when-it-pushes", title: "When it pushes" },
          { id: "follower-mode", title: "Follower mode" },
          { id: "pr-identity", title: "Per-user PR identity" },
          { id: "no-force-push", title: "It never force-pushes" },
          { id: "token-rotation", title: "When the token expires" },
          { id: "security", title: "Security" },
          { id: "limitations", title: "Current limitations" },
          { id: "example", title: "Example: Gitslice itself" }
        ]
      }
    ]
  },
  {
    id: "reference",
    title: "Reference",
    sections: [
      {
        id: "config",
        groupId: "reference",
        groupTitle: "Reference",
        title: "Config Reference",
        description: "Auto-generated YAML schema reference for .gitslice/config.yaml (v2), .gitslice/workflows/<name>.yaml, reusable templates, and .gitslice/slices/<slice>.yaml.",
        toc: [
          { id: "overview", title: "Overview & shared rules" },
          { id: "validate", title: "Validate locally & in CI" },
          { id: "config", title: ".gitslice/config.yaml (v2)" },
          { id: "workflows", title: ".gitslice/workflows/*.yaml" },
          { id: "templates", title: "Reusable Workflow Templates" },
          { id: "slice", title: ".gitslice/slices/<slice>.yaml" }
        ]
      },
      {
        id: "cli",
        groupId: "reference",
        groupTitle: "Reference",
        title: "CLI Reference",
        description: "Install options, global flags, and a complete command lookup for daily gs work.",
        toc: [
          { id: "install", title: "Install the gs CLI" },
          { id: "global-flags", title: "Global flags" },
          { id: "auth", title: "Auth & accounts" },
          { id: "setup", title: "Setup & troubleshooting" },
          { id: "workspace", title: "Workspace & lazy mounts" },
          { id: "cache", title: "Build & local cache" },
          { id: "changesets", title: "Changesets & stacks" },
          { id: "history", title: "History, browse & files" },
          { id: "checks", title: "Folder policy & CI checks" },
          { id: "slices", title: "Slices" },
          { id: "secrets", title: "Secrets" },
          { id: "workflows", title: "Workflows" },
          { id: "mirrors", title: "Git mirrors" },
          { id: "agents", title: "Agents & MCP" },
          { id: "runners", title: "Runners" },
          { id: "admin", title: "Server admin" }
        ]
      }
    ]
  }
];

export const docSections: DocSectionMeta[] = docNavGroups.flatMap((group) => group.sections);

export function getDocSectionMeta(section: DocSection): DocSectionMeta {
  return docSections.find((item) => item.id === section) ?? docSections[0];
}

export function getAdjacentDocSections(section: DocSection): {
  next?: DocSectionMeta;
  prev?: DocSectionMeta;
} {
  const index = docSections.findIndex((item) => item.id === section);
  if (index === -1) {
    return {};
  }
  return {
    prev: index > 0 ? docSections[index - 1] : undefined,
    next: index < docSections.length - 1 ? docSections[index + 1] : undefined
  };
}

export function docPath(section: DocSection) {
  return section === "start" ? "/doc" : `/doc/${section}`;
}

export function normalizeSection(value: string | undefined): DocSection {
  if (value === "checks" || value === "automations") {
    return "workflows";
  }
  if (value === "codeintel" || value === "code-intelligence") {
    return "search";
  }
  if (
    value === "concepts" ||
    value === "agents" ||
    value === "events" ||
    value === "lazy" ||
    value === "search" ||
    value === "workflows" ||
    value === "runners" ||
    value === "secrets" ||
    value === "mirrors" ||
    value === "git-users" ||
    value === "vs-worktrees" ||
    value === "config" ||
    value === "cli"
  ) {
    return value;
  }
  return "start";
}
