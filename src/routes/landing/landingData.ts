import type { DocSection } from "../../lib/docSections";

// Gitslice is developed on Gitslice.
export const LANDING_SOURCE_SLICE = { account: "gitslice", slice: "gitslice" } as const;

export type FeatureIconName =
  | "slice"
  | "changeset"
  | "agent"
  | "check"
  | "git"
  | "terminal";

export const features: Array<{
  description: string;
  doc: DocSection;
  docHash?: string;
  docLabel: string;
  icon: FeatureIconName;
  title: string;
}> = [
  {
    title: "CoW, lazy mounts & warm build caches",
    description:
      "Flat ./ checkouts clone from one shared cache via APFS clonefile or Linux FICLONE (98% less disk, zero kexts). Add --lazy (NFSv3 on macOS, FUSE 3 on Linux) to open 100 GiB repos in ~200 ms, and --warm-cache to hydrate Rust/Go build caches up to 25×–29× faster.",
    icon: "terminal",
    doc: "lazy",
    docLabel: "Workspaces & warm caches"
  },
  {
    title: "GitHub follower & automatic PRs",
    description:
      "Keep GitHub as your source of truth with --mode follow --open-prs. Webhooks ingest main continuously — hydrating Git LFS binaries and submodules — while gs push opens and reconciles real GitHub PRs through your existing review and merge queue.",
    icon: "git",
    doc: "mirrors",
    docHash: "follower-mode",
    docLabel: "GitHub mirrors & PRs"
  },
  {
    title: "48-language AST merge & parallel landing",
    description:
      "Pure-Go fail-safe structural merge resolves false line conflicts across 48 language families with zero false negatives, paired with deterministic .gitslice/config.yaml lockfile regeneration and a durable multi-replica gs land queue.",
    icon: "changeset",
    doc: "concepts",
    docHash: "submit-lifecycle",
    docLabel: "AST merge & submit lifecycle"
  },
  {
    title: "Slices & harness governance",
    description:
      "Path-scoped views over one global source graph. Give each team or agent only the folders it owns — with inherited AGENTS.md/CLAUDE.md guides, protect_agent_harness human gates, and implicit draft overlap warnings.",
    icon: "slice",
    doc: "concepts",
    docLabel: "Slices & governance"
  },
  {
    title: "Unified config.yaml, CI & BYOA automations",
    description:
      "Commit owners, checks, merge rules, build caches, sealed folder secrets, reusable templates, pipelines, and sandboxed BYOA action.agent runs in one .gitslice/config.yaml — without agents ever holding raw credentials.",
    icon: "check",
    doc: "automations",
    docLabel: "Automations & pipelines"
  },
  {
    title: "Hosted MCP, SCIP search & transcripts",
    description:
      "Onboard agents in one gs onboard command, connect hosted /mcp or stdio gs mcp, navigate symbols in <5 ms with 3-tier SCIP code intelligence, and attach secret-scrubbed agent transcripts beside every review diff.",
    icon: "agent",
    doc: "agents",
    docLabel: "Agents, MCP & SCIP"
  }
];

// Measured on torvalds/linux (97,390 files) on Apple M3 Pro APFS (sync + df -k)
// and Linux XFS (reflink=1, df --output=used), plus 100 GiB cold lazy mount.
export const workspaceRows: Array<{
  diskPerWs: string;
  environment: string;
  highlight?: boolean;
  mode: string;
  notes: string;
  spinUp: string;
}> = [
  {
    mode: "Standard full copy + JSON",
    environment: "macOS APFS · 97,390 files",
    diskPerWs: "1,912 MiB",
    spinUp: "144.7 s",
    notes: "Baseline full-tree copy; 3 trees take 5.6 GiB"
  },
  {
    mode: "gs init (APFS clonefile CoW)",
    environment: "macOS APFS · 97,390 files",
    diskPerWs: "36.5 MiB",
    spinUp: "39.7 s",
    notes: "98.1% less disk (10 trees), 3.6× faster, zero kexts",
    highlight: true
  },
  {
    mode: "Standard full copy + JSON",
    environment: "Linux XFS · 97,390 files",
    diskPerWs: "1,586 MiB",
    spinUp: "50.4 s",
    notes: "Baseline full-tree copy on XFS"
  },
  {
    mode: "gs init (XFS FICLONE CoW)",
    environment: "Linux XFS · 97,390 files",
    diskPerWs: "46–55 MiB",
    spinUp: "9.6 s",
    notes: "97% less disk, 5.2× faster, native FS reads",
    highlight: true
  },
  {
    mode: "gs init --lazy (NFSv3 / FUSE mount)",
    environment: "Cloud / CI · 100 GiB repo",
    diskPerWs: "~3 MiB",
    spinUp: "203 ms",
    notes: "Cold mount (NFSv3 on macOS, FUSE 3 on Linux); streams opened files",
    highlight: true
  }
];

// Measured by tests/cli/bench_agents_test.go (design/28_benchmarks.md,
// "Landing in parallel"): agents landing at once, medians, 2-vCPU VM.
export const parallelRows: Array<{
  agents: number;
  gitRetries: number;
  gitSeconds: string;
  gsRetries: number;
  gsSeconds: string;
  scenario: string;
}> = [
  {
    scenario: "Each agent edits its own file",
    agents: 8,
    gitSeconds: "1.4 s",
    gitRetries: 28,
    gsSeconds: "1.2 s",
    gsRetries: 0
  },
  {
    scenario: "Each agent edits its own file",
    agents: 16,
    gitSeconds: "5.3 s",
    gitRetries: 120,
    gsSeconds: "2.4 s",
    gsRetries: 0
  },
  {
    scenario: "One file, a block each (merge on submit)",
    agents: 8,
    gitSeconds: "1.4 s",
    gitRetries: 28,
    gsSeconds: "1.8 s",
    gsRetries: 0
  },
  {
    scenario: "One file, a block each (merge on submit)",
    agents: 16,
    gitSeconds: "5.4 s",
    gitRetries: 120,
    gsSeconds: "3.5 s",
    gsRetries: 0
  }
];

export const pillars: Array<{
  blogSlug?: string;
  body: string;
  doc?: DocSection;
  docHash?: string;
  docLabel?: string;
  index: string;
  stat: string;
  statLabel: string;
  title: string;
}> = [
  {
    index: "01",
    title: "100 workspaces on one laptop",
    blogSlug: "cow-shared-storage-workspaces",
    docLabel: "Read APFS & XFS benchmarks",
    stat: "98% less disk",
    statLabel: "36.5 MiB / 97k-file Linux tree, flat ./",
    body: "Native APFS clonefile and Linux FICLONE clone flat ./ workspaces from one shared cache with zero kernel extensions, zero reboots, and native compiler speed — auto-sizing between CoW and lazy mounts."
  },
  {
    index: "02",
    title: "Sub-second sandboxes & warm builds",
    blogSlug: "warm-build-cache-slices",
    docLabel: "Read warm cache benchmarks",
    stat: "203 ms · 25×",
    statLabel: "100 GiB mount + 25×–29× faster builds",
    body: "gs init --lazy --warm-cache mounts a 100 GiB repo immediately (loopback NFSv3 on macOS, FUSE 3 on Linux) over zero-egress edge reads and hydrates FastCDC Rust/Go build caches in seconds instead of cold-compiling."
  },
  {
    index: "03",
    title: "Adopt alongside GitHub today",
    doc: "mirrors",
    docHash: "follower-mode",
    docLabel: "Follower mode & GitHub PRs",
    stat: "0 migration",
    statLabel: "keep PRs, Actions, LFS & submodules",
    body: "Run in follower mode so GitHub stays your source of truth. Webhooks ingest main continuously (hydrating LFS and submodules automatically), and gs push opens real GitHub PRs through your existing review and merge queue."
  },
  {
    index: "04",
    title: "48-language AST merge & parallel landing",
    blogSlug: "ast-merge-for-coding-agents",
    docLabel: "Read 48-language AST merge eval",
    stat: "42/42 · 0 retries",
    statLabel: "0 false negatives · durable land queue",
    body: "Pure-Go fail-safe AST merge across 48 languages eliminates false conflicts on server and CLI without accepting semantic hazards — paired with .gitslice/config.yaml lockfile regen and a durable parallel gs land queue."
  }
];
