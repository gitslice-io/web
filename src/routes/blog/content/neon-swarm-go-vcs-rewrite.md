---
title: "How a Neon Agent Swarm Made Our Go VCS Up to 865x Faster (and Cut 45% of Mount Code)"
dek: "We pointed a Neon agent swarm at Gitslice's open-source Go modules (core, vfs, client, fusefs, nfsfs) with a benchmark-first mandate. The result: 865x faster file history, 258x faster slice diffs, 355x faster lazy Rmdir, 135x faster blame, and up to 45% less mount code—all shipped in v0.3.0."
date: 2026-12-10
category: Performance
tags: [Performance, Go Modules, Agents]
keywords:
  - Gitslice v0.3.0 performance
  - Go VCS benchmarks
  - Neon coding agent swarm
  - Go FUSE passthrough performance
  - Go NFSv3 loopback filesystem
  - Merkle tree diff Go
  - backwards line blame algorithm
imageAlt: "How a Neon agent swarm made Gitslice's open-source Go VCS modules up to 865x faster and cut up to 45% of mount code in v0.3.0"
highlights:
  - "Up to 865x Faster"
  - "Up to -45% Mount LOC"
  - "v0.3.0 Go Modules"
---

Every systems codebase accumulates "sensible" layers over time. A convenience wrapper here, a second blame engine there, a translation shim so live FUSE takeover can work around an upstream library's unexported internals. None of it looks alarming in any single pull request—until you zoom out and realize your open-source VCS kernel is doing `O(repo)` work on `O(1)` operations.

So we ran a clean-sheet experiment on Gitslice's standalone Apache-2.0 Go modules—`core`, `vfs`, `client`, `client/fusefs`, and `client/nfsfs` (introduced in [our modular VCS post](/blogs/modular-vcs-go-building-blocks))—by handing the entire stack to a **Neon** agent swarm with one prompt:

> *"If you rewrote this from scratch for much less code and 10x better performance, what would you change? Now implement the whole plan."*

Not micro-optimizations. Not toy demos. Real `benchstat` baselines first, clean-sheet rewrites across 22,000+ lines of Go, `-race` verification, adversarial verifier reviews, and staged module releases to `proxy.golang.org` as **`core v0.2.1`**, **`vfs v0.3.0`**, **`client v0.3.0`**, **`client/fusefs v0.3.0`**, and **`client/nfsfs v0.3.0`**.

```metrics
title: v0.2.x → v0.3.0 Headline Wins
items:
  - label: File History Log
    value: "865x"
    detail: "5.34 ms → 6.2 µs (147x less RAM)"
    accent: emerald
  - label: Lazy Rmdir (50k Files)
    value: "355x"
    detail: "3.13 ms → 8.8 µs (O(1) sparse inodes)"
    accent: sky
  - label: Slice Diff (200µs Store)
    value: "258x"
    detail: "2.73 s → 10.6 ms (200x fewer ops)"
    accent: violet
  - label: Mount Code Deleted
    value: "-45%"
    detail: "nfsfs -45.3% · fusefs -30.1% · vfs -20.6%"
    accent: amber
```

## 1. The Verified Benchmark Numbers

Before changing a single production line, dedicated benchmark workers captured 5-run `-benchmem` baselines on `v0.2.x`. Every `v0.3.0` number below runs the exact same workload on the same Linux `amd64` runner.

```bar-chart
title: Speedup Multiplier Across Core Workloads (v0.2.x → v0.3.0)
subtitle: Median wall-time speedup across 5 runs (log scale — higher is faster)
scale: log
items:
  - label: "vfs: LogFileHistory (5k commits)"
    value: 865
    display: "865x faster"
    highlight: true
    note: "5.34 ms → 6.2 µs · 1.03 MB → 7.2 KB"
  - label: "lazyfs: Rmdir after 50k base reads"
    value: 355.2
    display: "355x faster"
    highlight: true
    note: "3.13 ms → 8.82 µs · eliminates O(N) inode scan"
  - label: "vfs: View.Diff (1% slice, 200µs store)"
    value: 258.6
    display: "258x faster"
    highlight: true
    note: "2.73 s → 10.6 ms · 3,204 → 16 object ops"
  - label: "vfs: Blame (recent rewrite, 200 commits)"
    value: 134.9
    display: "135x faster"
    highlight: true
    note: "57.0 ms → 423 µs · 73.4 MB → 180 KB (416x less RAM)"
  - label: "nfsfs: InvalidatePaths (100 paths / 5k handles)"
    value: 85.2
    display: "85x faster"
    note: "11.93 ms → 140 µs · async coalescing flush"
  - label: "vfs: Blame (deep 200-commit history, 200µs store)"
    value: 28.6
    display: "28.6x faster"
    note: "1.05 s → 36.6 ms · 803 → 203 object ops"
  - label: "workspace: Commit single file (5k-file repo)"
    value: 18.1
    display: "18.1x faster"
    note: "1.13 s → 62.7 ms · skips rewriting unchanged files"
  - label: "vfs: UnifiedDiff (50 files, 200µs store)"
    value: 17.4
    display: "17.4x faster"
    note: "377 ms → 21.7 ms · bounded concurrent blob I/O"
  - label: "lazyfs: Stat depth 8 (base file)"
    value: 13.5
    display: "13.5x faster"
    note: "4.29 µs → 319 ns · 0 B / 0 allocs"
  - label: "nfsfs: Paginated READDIRPLUS (5k files)"
    value: 8.7
    display: "8.7x faster"
    note: "73.2 ms → 8.45 ms · 27.4 MB → 2.22 MB"
  - label: "fusefs: Hot-path Lookup + GetAttr"
    value: 4.04
    display: "4.0x faster"
    note: "5.82 µs → 1.44 µs · 856 B → 16 B (25 → 1 alloc)"
```

Here is the complete side-by-side breakdown covering both latency and allocation pressure:

```compare
title: Full v0.2.x → v0.3.0 Benchmark Summary (5-Run Medians)
columns: [Package, Workload, v0.2.x, v0.3.0, Speedup, Memory / I/O Win]
rows:
  - ["`vfs`", "File history `Log` (5k commits)", "5.34 ms", "6.2 µs", "**865x**", "1.03 MB → 7.2 KB (**147x**)"]
  - ["`vfs`", "`View.Diff` (1% slice, 200µs)", "2.73 s", "10.6 ms", "**258.6x**", "3,204 → 16 ops (**200x**)"]
  - ["`vfs`", "`Blame` (recent rewrite)", "57.0 ms", "423 µs", "**134.9x**", "73.4 MB → 180 KB (**416x**)"]
  - ["`vfs`", "`Blame` (deep 200 commits, 200µs)", "1.05 s", "36.6 ms", "**28.6x**", "803 → 203 ops (**4x**)"]
  - ["`vfs`", "`UnifiedDiff` (50 files, 200µs)", "377 ms", "21.7 ms", "**17.4x**", "Concurrent blob pool"]
  - ["`vfs`", "Parallel `Commit` rebase (1 vs 1k)", "35.7 ms", "10.3 ms", "**3.5x–6x**", "315 → 13 ops (**24x**)"]
  - ["`lazyfs`", "`Rmdir` after 50k base reads", "3.13 ms", "8.82 µs", "**355.2x**", "`O(1)` vs `O(50k)` scan"]
  - ["`nfsfs`", "`InvalidatePaths` (100 paths)", "11.9 ms", "140 µs", "**85.2x**", "Async coalescing queue"]
  - ["`workspace`", "`Commit` 1 file in 5k-file repo", "1.13 s", "62.7 ms", "**18.1x**", "204k → 38k allocs"]
  - ["`lazyfs`", "`Stat` at depth 8", "4.29 µs", "319 ns", "**13.5x**", "**0 B / 0 allocs**"]
  - ["`nfsfs`", "Paginated `READDIRPLUS` (5k files)", "73.2 ms", "8.45 ms", "**8.7x**", "27.4 → 2.22 MB (**12x**)"]
  - ["`workspace`", "`Status` (5k clean files)", "181 ms", "39.6 ms", "**4.6x**", "Persistent stat cache"]
  - ["`fusefs`", "`Lookup` + `GetAttr` hot path", "5.82 µs", "1.44 µs", "**4.0x**", "856 → **16 B** (25 → 1 alloc)"]
  - ["`cache`", "`Read` (64 KiB blob)", "195 µs", "62.2 µs", "**3.1x**", "279 → **64.6 KB**"]
```

And where the architecture had accumulated redundant layers, the code got substantially smaller at the same time:

- **`client/nfsfs`**: **-45.3% LOC** (5,373 → 2,937 lines)
- **`client/fusefs`**: **-30.1% LOC** (5,186 → 3,627 lines)
- **`vfs`**: **-20.6% LOC** (4,202 → 3,335 lines)
- **`client/lazyfs`**: **-9.9% LOC** (5,847 → 5,268 lines, *even after adding CRC32C binary manifests and a binary WAL*)

## 2. Six "Wait, We Were Doing What?" Bottlenecks Neon Eliminated

None of the big wins came from clever micro-hacks. Every single one came from deleting accidental `O(N)` work and redundant translation layers.

### 1. Diffing `/` on Every Slice Diff and Parallel Rebase

In `v0.2.1`, calling `View.Diff` on a 1% slice diffed the **entire monorepo root `"/"`**, ran an N+1 `GetFile` lookup for every changed file, and threw away 99% of the output. Worse, optimistic parallel `Commit` ran the exact same global `DiffTree("/")` on every retry—just to check whether 1 edited file had changed concurrently!

**The `v0.3.0` fix:** We added two small additive primitives to `gitslice.io/gitslice/core/treestore`:
- `GetEntries(ctx, rootTreeID, paths)` — a single sorted shared-prefix tree probe so parallel commits check conflicts in **`O(|edits| log N)`** instead of `O(all concurrent repo changes)` (**24x fewer object-store ops**).
- `DiffPairs(ctx, oldRoot, newRoot, prefixes...)` — a single two-cursor Merkle walk that skips equal subtree hashes in `O(1)`, descends *only* into the slice's prefixes, and returns `{Path, Old, New}` directly with zero N+1 lookups (**258x faster**, dropping 3,204 object ops to 16).

### 2. Replaying 500 Commits Forward for Line Blame

`vfs/blame` previously shipped **two separate blame engines** (1,566 LOC combined). Both walked all the way back to file creation (up to 500 commits), buffered every historical version in memory as `[]string` slices, and then replayed diffs forward—re-interning every line of both files into a fresh `map[string]int` on every step.

**The `v0.3.0` fix:** One unified backwards, early-terminating `blame.Engine` using `diffutil.MatchHashes` over `[]uint64` line hashes hashed directly from `[]byte`. Only two file versions ever live in RAM, and the walk terminates the instant every line in `HEAD` is attributed (`unresolved == 0`) or hits a cached run-length-encoded snapshot. Result: **135x faster and 416x less memory** on recently rewritten files, and **28.6x faster** across deep 200-commit histories.

### 3. Four Stacked Inode Tables (and a 1,135-Line FUSE Shim)

On the client mount stack ([lazy workspaces](/doc/lazy)), `lazyfs` cached every base file ever `Stat`'d in an unbounded map and scanned the entire map on every `Rmdir`, `Rename`, or `Restore`. Then `fusefs` stacked three more inode/generation layers on top—including a **1,135-line `takeoverRawFS` ID translator** solely to work around `go-fuse/fs.Inode`'s unexported node table during live daemon restarts.

**The `v0.3.0` fix:**
- Replaced `lazyfs`'s full-map base cache with **sparse zero-map base inodes** (deterministic 62-bit hash, storing map entries *only* on rare hash collisions) plus `O(D)` single-pass ancestor resolution. `Rmdir` after 50k reads dropped from **3.13 ms to 8.8 µs (355x faster)**, and depth-8 `Stat` dropped to **319 ns with 0 allocations**.
- Extracted a shared `client/mountfs` core (unified `View` for repo + confined `.gs` passthrough, ref-counted open-FD LRU, subtree-indexed `HandleTable`, `StatFS`, `IsMounted`).
- Rewrote `client/fusefs` directly on `fuse.RawFileSystem` using `lazyfs` inode numbers directly as FUSE `NodeID`s—deleting all 1,135 lines of `takeoverRawFS`, `inodeTracker`, and per-op tree path walks.

### 4. Linux 6.9+ FUSE Passthrough Was Silently Disabled

During the audit, Neon caught a subtle bug in `v0.2.0`: `fusefs`'s callback proxy didn't satisfy `go-fuse`'s internal backing-FD interface, so Linux FUSE Passthrough was silently disabled on the very first open, *and* `NewProtocolServer` forced `DisableSplice = true`.

**The `v0.3.0` fix:** Direct `RawFileSystem` with real `FUSE_DEV_IOC_BACKING_OPEN`/`CLOSE` passthrough ioctls, zero-copy `splice(2)` reads on real `/dev/fuse` devices, a bounded worker pool with size-classed reply buffers, and a zero-alloc fast path when slow-request tracing is off (**53x less memory per `Lookup+GetAttr`**).

### 5. Opening and Closing the File on Every 64 KiB NFSv3 RPC

Our macOS local NFSv3 backend (`client/nfsfs`) previously had no open-FD cache, capped `rsize`/`wsize` at 64 KiB, duplicated ~750 lines of `.gs` passthrough branches across 14 RPC handlers, and rebuilt the entire directory under an exclusive lock on every paginated `READDIRPLUS` chunk (`O(N²)`).

**The `v0.3.0` fix:** Dispatched all handlers through `mountfs.View` + `mountfs.FDTable` (open-FD LRU), bumped loopback `rsize`/`wsize` to 256 KiB, read directly into pooled XDR reply buffers with zero extra copy, sliced `READDIRPLUS` pages *before* handle lookup, and moved client cache flushes onto an async coalescing queue. Result: **-45.3% LOC**, **8.7x faster** paginated `READDIRPLUS` (**12x less RAM**), and **85x faster** cache invalidation.

### 6. NDJSON Manifests, NDJSON WAL, and Serial Workspace Scans

`lazyfs` persisted manifests and its write-ahead log as NDJSON while holding its global mutex across `json.Marshal`, `fsync`, serial SHA-256 hashing, and rebase merge callbacks. Meanwhile, `client/workspace` re-hashed every file on `Status()` and rewrote every unchanged file after `Commit()`.

**The `v0.3.0` fix:** Compact CRC32C binary manifests and binary WAL (both auto-detecting legacy NDJSON so existing local workspaces upgrade transparently), decoupled `journalMu`, unlocked parallel `Rebase`/`Switch`, a persistent stat cache in `workspace.Status`, and `O(changed)` post-commit refreshes (**18x faster single-file commits**).

## 3. Why a Verifier-Gated Swarm Beat a Single-Agent Rewrite

Handing a 22,000-line systems rewrite to one agent in one prompt is how subtle regressions slip into production. Structuring the **Neon swarm** like an actual systems team—running on isolated Gitslice workspaces with strict package ownership—made the difference:

```mermaid
flowchart LR
  Bench["Baseline Bench Worker (v0.2.x)"] --> Verify
  Core["core-author (treestore + diffutil)"] --> Verify["Independent Verifier (-race, audit, benchstat)"]
  VFS["vfs-author (Snapshot, Commit, Blame)"] --> Verify
  Client["Wave 1 & 2 Client Authors (cache, lazyfs, mountfs, fusefs, nfsfs)"] --> Verify
  Verify -->|"Bugs kicked back by @name"| VFS
  Verify -->|"Bugs kicked back by @name"| Client
  Verify -->|"All gates + benchstat green"| Release["Staged v0.3.0 Releases & CI (12/12 PASS)"]
```

The single highest-leverage role in the entire run was the **independent verifier agent**, which never edited authors' code and audited every diff from first principles. Before a single changeset was even created, the verifiers caught and forced regression tests for:

1. **A view-scope escape** in `Snapshot.DiffTo("/")` when called on a prefix-scoped `View`.
2. **A `uint64` integer overflow panic** in the new CRC32C binary manifest decoder on crafted length fields.
3. **A path-traversal bug** in `workspace.Restore("../../outside.txt")` introduced by the direct-path fast path.
4. **A `d_ino == 0` mismatch** in `.gs` `ReadDirPlus` entries on `fusefs` before handle allocation.
5. **An empty-directory diff regression** in `DiffTreeAtTree` that would have left orphaned directories during incremental checkouts.

Every one of those was fixed, re-verified under `-race` and cross-OS builds (`linux`, `darwin`, `windows`), and validated against the full multi-database CI suite.

```callout
type: benchmark
title: Upgrade to v0.3.0 Today
body: "All updated Apache-2.0 modules are live on `proxy.golang.org` right now: `go get gitslice.io/gitslice/core@v0.2.1 gitslice.io/gitslice/vfs@v0.3.0 gitslice.io/gitslice/client@v0.3.0`. Existing local `--lazy` workspaces upgrade automatically from legacy NDJSON manifests and journals on first open."
```

## 4. What Changed for Us

Most teams treat coding agents as fast typists for boilerplate and stay nervous about letting them touch core storage, diffing, or kernel-facing filesystem code.

Our experience was the opposite: **deep systems rewrites are where strong reasoning models + verifier-gated swarms shine brightest**. When you give a swarm reproducible benchmarks, clean module boundaries, isolated workspaces, and an adversarial verifier that doesn't hesitate to reject a diff, agents don't feel sentimental about legacy shims. They measure the cost, delete the layers, and prove the speedup in `benchstat`.

**Further reading:**
- [Hardening Go Diff and Blame Against OOM Under Concurrent Load](/blogs/hardening-go-diff-and-blame-oom) — server-side Go memory guardrails (flat `[]int32` DP, `singleflight` + global semaphores, batched `AbortSignal` diffs).
- [Lazy Workspaces](/doc/lazy) — how Gitslice's `client/fusefs` and macOS kext-less `client/nfsfs` loopback mounts work in production.
- [Gitslice vs. Git Worktrees](/doc/vs-worktrees) — concrete trade-offs, benchmarks, and when plain Git is simpler.
- [Start Here](/doc/start) — install `gs` and land your first changeset alongside GitHub in under two minutes.
