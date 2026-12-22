import type { DocSection } from "../../lib/docSections";

// Gitslice is developed on Gitslice.
export const LANDING_SOURCE_SLICE = { account: "gitslice", slice: "gitslice" } as const;

export const concepts: Array<{
  description: string;
  index: string;
  name: string;
  summary: string;
}> = [
  {
    index: "01",
    name: "Slice",
    summary: "Which files you work on",
    description:
      "A path-scoped view of the folders a human or agent needs, with its own permissions, checks, and agent instructions."
  },
  {
    index: "02",
    name: "Workspace",
    summary: "Where changes happen",
    description:
      "An isolated checkout cloned from a shared local cache on laptops or mounted lazily in milliseconds for cloud sandboxes."
  },
  {
    index: "03",
    name: "Changeset",
    summary: "What gets reviewed & merged",
    description:
      "A versioned patch with checks, attached agent transcripts, and an automatic GitHub pull request ready for your team."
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
    title: "Lightweight laptop workspaces",
    blogSlug: "cow-shared-storage-workspaces",
    docLabel: "APFS & XFS benchmarks",
    stat: "98% less disk",
    statLabel: "36.5 MiB / 97k-file Linux tree",
    body: "Native APFS clonefile and Linux FICLONE clone flat ./ workspaces from one shared cache with zero kernel extensions and full local compiler speed."
  },
  {
    index: "02",
    title: "Fast sandboxes & warm caches",
    blogSlug: "warm-build-cache-slices",
    docLabel: "Warm cache benchmarks",
    stat: "203 ms · 25×",
    statLabel: "100 GiB mount + warmer builds",
    body: "Mount 100 GiB repos on demand over loopback NFSv3 or FUSE 3 and hydrate shared Rust and Go build caches up to 25×–29× faster."
  },
  {
    index: "03",
    title: "Works alongside GitHub today",
    doc: "mirrors",
    docHash: "follower-mode",
    docLabel: "Follower mode & GitHub PRs",
    stat: "0 migration",
    statLabel: "keep PRs, Actions, LFS & submodules",
    body: "Keep GitHub as your source of truth. Follower mode tracks main continuously and turns gs push into real GitHub PRs through your existing merge queue."
  },
  {
    index: "04",
    title: "Clean merges & code intelligence",
    doc: "search",
    docLabel: "Search & SCIP navigation",
    stat: "42/42 · <5 ms",
    statLabel: "48-lang AST merge · SCIP search",
    body: "Fail-safe structural merge resolves false line conflicts across 48 languages alongside lockfile regeneration, durable landing, and exact SCIP symbol search."
  }
];
