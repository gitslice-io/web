---
title: "Hardening Go Diff and Blame Against OOM Under Concurrent Load"
dek: "Concurrent code review diffs and blame walks can spike Go heap memory fast. Four concrete fixes in Gitslice — flat int32 DP tables, singleflight with bounded semaphores, path-scoped blame walks, and batched client diffs with AbortSignal — keep memory predictable under load."
date: 2026-12-09
category: Performance
tags:
  - go
  - performance
  - self-hosting
keywords:
  - Gitslice
  - Go OOM prevention
  - Go singleflight
  - LCS diff flat int32
  - Go GC pointer scanning
  - concurrent diff and blame performance
  - React Query AbortSignal cancellation
  - self-hosted version control memory limits
imageAlt: "Hardening Go Diff and Blame Against OOM Under Concurrent Load — flat int32 DP tables, singleflight with bounded semaphores, path-scoped blame walks, and batched client diffs"
highlights:
  - "4 MiB Pointer-Free DP"
  - "16 Diff / 8 Blame Slots"
  - "11 → 2 Web Diff RPCs"
---

When multiple reviewers and coding agents open large changesets or inspect file history at the same time, two read-heavy operations dominate memory usage in a self-hosted VCS server: **line-by-line diffs** and **cold blame walks**.

Both look cheap in isolation. Under concurrent load — ten tabs opening the same multi-file changeset, or a user clicking rapidly across patchsets — unbounded goroutines, pointer-heavy dynamic programming tables, and unbatched browser fan-out can push a small VM straight into an out-of-memory kill.

Here are the four concrete changes we shipped in Gitslice to bound peak memory and keep diff and blame predictable on modest hardware.

```metrics
title: Memory & Concurrency Guardrails at a Glance
items:
  - label: LCS DP Allocation
    value: "4 MiB"
    detail: "Flat []int32 single pointer-free slice (down from 8 MiB [][]int + GC scans)"
    accent: emerald
  - label: Server-Wide Diff Cap
    value: "16 Slots"
    detail: "Global semaphore across concurrent diff RPCs with context cancellation"
    accent: sky
  - label: Cold Blame Cap
    value: "8 Slots"
    detail: "Global semaphore + singleflight deduplication; path-scoped history only"
    accent: violet
  - label: Initial Web Fan-Out
    value: "11 → 2 RPCs"
    detail: "Batched initial file diff request + AbortSignal on patchset/file switch"
    accent: amber
```

## 1. Replace `[][]int` with a flat, pointer-free `[]int32` DP table

Classic longest-common-subsequence (LCS) line diffing builds an `(m + 1) × (n + 1)` matrix. In Go, allocating that matrix as a `[][]int` has two hidden costs:

1. On 64-bit platforms, each `int` is 8 bytes, so a 1,024 × 1,024 table costs ~8 MiB of values plus 1,025 separate slice headers and backing allocations.
2. Because `[][]int` contains pointers (the outer slice holds pointers to every row), the Go garbage collector has to trace the outer slice during every concurrent mark cycle.

Switching to a single flat `[]int32` cuts the value footprint in half (4 bytes per cell → ~4 MiB) and produces one **pointer-free (`noscan`)** heap allocation that the Go GC skips during mark traversal:

```go title=flat_dp.go
width := n + 1
dp := make([]int32, (m+1)*width)

for i := m - 1; i >= 0; i-- {
    row := i * width
    nextRow := (i + 1) * width
    for j := n - 1; j >= 0; j-- {
        if a[i] == b[j] {
            dp[row+j] = dp[nextRow+j+1] + 1
        } else if dp[nextRow+j] >= dp[row+j+1] {
            dp[row+j] = dp[nextRow+j]
        } else {
            dp[row+j] = dp[row+j+1]
        }
    }
}
```

Line counts in bounded LCS diffs fit comfortably inside `int32` (over 2 billion lines), so you give up zero range while cutting allocation count from `O(m)` to `1`.

## 2. Bound server-wide concurrency and deduplicate identical work

Per-request worker pools protect a single RPC from spawning too many goroutines, but they do not protect the server when 20 requests arrive simultaneously. If each request runs 64 file-diff workers, 20 concurrent requests mean 1,280 simultaneous diffs competing for the same heap.

Gitslice now applies three layers of backpressure to both diff and blame:

- **Global semaphores:** Concurrent file-diff workers are capped at **16 server-wide** (down from 64 per request), and cold blame history walks are capped at **8 server-wide**. Waiting callers respect `context.Context` cancellation, so a client that closes its tab never holds a slot.
- **Singleflight deduplication:** Identical uncached diff requests and identical blame walks coalesce via `singleflight.Group`. When ten reviewers or agents request the same changeset diff simultaneously, the server computes it once and fans out the result.
- **Detached shared work with caller-scoped cancellation:** Using `DoChan` with a bounded timeout lets a single canceled caller return immediately without aborting the shared computation for everyone else waiting on the same key.

## 3. Never hydrate full-tree snapshots on a cold blame walk

For a single-file blame request, you only care about the commits that touched that path. Previously, if a cold blame walk fell back to loading commit snapshots without a path filter, walking 100 commits could hydrate metadata for every file in the repository instead of just the target file.

Removing the pathless snapshot fallback guarantees that cold blame walks stay strictly path-scoped, and acquiring the global blame semaphore only after a fast-path cache miss keeps cached blame responses instant without queuing behind cold history traversals.

Similarly, diff requests now load only the lightweight changeset metadata and the 1–2 patchset endpoints actually being compared, rather than hydrating unrelated approvals, conversations, or every historical patchset payload.

## 4. Collapse browser fan-out and wire `AbortSignal` end to end

Server-side limits work best when the browser stops creating artificial thundering herds in the first place.

When opening a changeset with many modified files, eager per-file diff hooks previously fired 11 separate requests on initial mount (one summary request plus 10 individual file-diff calls). If a reviewer clicked through three patchsets in two seconds, stale requests kept running on the server even after the UI moved on.

Two client fixes eliminated that waste:

1. **Batch initial eager diffs:** The web viewer now fetches the first 10 file diffs in a single batched `paths` request, cutting mount fan-out from **11 RPCs down to 2**, and only issues per-file queries when a user explicitly expands or focuses additional paths.
2. **Forward `AbortSignal` through unary RPCs:** Wiring React Query's cancellation signal into the generated RPC client ensures that switching patchsets or navigating away aborts in-flight HTTP requests immediately, freeing server semaphore slots for active work.

```compare
title: Before vs. After Under Concurrent Diff & Blame Load
columns:
  - Vector
  - Before
  - After
rows:
  - - LCS DP table
    - "[][]int (~8 MiB + O(m) allocations + GC pointer scans)"
    - "Flat []int32 (~4 MiB, 1 pointer-free noscan allocation)"
  - - Concurrent diff workers
    - "64 per request (unbounded across concurrent RPCs)"
    - "16 server-wide semaphore + singleflight deduplication"
  - - Cold blame walks
    - "Unbounded concurrency; pathless snapshot fallback"
    - "8 server-wide semaphore + singleflight; strictly path-scoped"
  - - Web diff mount fan-out
    - "11 concurrent RPCs; stale requests ran to completion"
    - "2 RPCs (batched initial paths) + AbortSignal cancellation"
```

```callout
type: tip
title: Practical takeaway for self-hosters
body: You don't need an oversized VM to run Gitslice for a team and a fleet of coding agents. Predictable memory comes from bounding total server-wide work (global semaphores + singleflight) and propagating client aborts so canceled tabs stop consuming heap immediately.
```

## 5. Try Gitslice on your own repository

Gitslice is open source under Apache 2.0 and runs alongside your existing GitHub repos without forcing a migration:

```bash
curl -fsSL https://gitslice.io/install.sh | sh
```

- [Start Here](/doc/start) — install the CLI, initialize a workspace, and land your first changeset in under two minutes.
- [Gitslice vs. Git Worktrees](/doc/vs-worktrees) — concrete trade-offs, benchmarks, and where plain Git is still simpler.
- [Self-Hosting Gitslice at Agent Scale](/blogs/self-hosting-agent-scale) — sizing and architecture notes for running Gitslice for 100 to 2,000 concurrent coding agents.
