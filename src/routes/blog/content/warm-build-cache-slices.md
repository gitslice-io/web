---
title: "Warm Build-Cache Slices: Turning 10-Minute Rust & 3-Minute Go Builds Into Seconds"
dek: "Instant checkouts don't help if every coding agent or CI runner still spends 10 minutes compiling Rust's target/ or Go's build cache. Meet warm build-cache slices, hybrid FastCDC chunking, and reachable-graph GC—benchmarked live on Ruff, Gitslice, Redis, Node, and Python."
date: 2026-12-13
category: Performance
tags:
  - Performance
  - Benchmarks
  - Agents
keywords:
  - warm build cache slices
  - FastCDC content-defined chunking
  - Rust cargo build cache benchmark
  - astral-sh ruff build benchmark
  - Go GOCACHE remote cache
  - coding agent sandbox cold start
  - object-store garbage collection
  - Gitslice warm cache
imageAlt: "Gitslice warm build-cache slices benchmark: 29.1x faster Go builds, 24.8x faster astral-sh/ruff Rust builds, 98.5% to 99.7% FastCDC incremental dedup, and 100% dead-byte GC reclaim"
highlights:
  - "29x Faster Go · 25x Faster Rust"
  - "98.5–99.7% Incremental Dedup"
  - "5 Languages Benchmarked Live"
---

Checking out a monorepo in 200 milliseconds feels great—right up until your coding agent or ephemeral CI runner runs `cargo build` or `go build` and stares at a compiler for the next ten minutes.

With [copy-on-write workspaces](/blogs/cow-shared-storage-workspaces) and [lazy workspaces](/doc/lazy), source checkout stopped being the bottleneck. What took its place is everything your compiler writes *next* to your source tree:

- **Rust `target/`** directories that hit 3+ GiB and take 10+ minutes to cold-compile on a 2-vCPU sandbox (`astral-sh/ruff` alone generates 7,228 files and a 182 MiB incremental `dep-graph.bin`).
- **Go `GOCACHE`** trees that take 3+ minutes to warm up across `cmd/` binaries and server packages.
- **Node `node_modules/`** folders with 36,000+ files and hundreds of megabytes of native addons.
- **C/C++ object caches** and **Python `.venv/`** trees packed with compiled `.so` wheels.

Committing build outputs to source control is an anti-pattern—it bloats history forever and mixes immutable provenance with disposable compiler artifacts. Treating build caches as giant opaque tarballs isn't much better: changing one line of Rust or Go invalidates a multi-gigabyte archive, forcing a full re-upload and full re-download on every run.

Today, Gitslice ships **warm build-cache slices**, **hybrid FastCDC content-defined chunking**, and **reachable-graph garbage collection**—giving every local agent workspace (`gs init --warm-cache`, `gs cache mount`) and every ephemeral [`gs runner`](/doc/runners) job an instant, isolated, content-addressed build cache that stays completely separate from source history.

```metrics
title: Live Benchmarks Against api.gitslice.io (2-vCPU Linux VM)
items:
  - label: Go Warm Sandbox (gitslice)
    value: "29.1x"
    detail: "185.9 s → 6.39 s local (21.4 s cold CI VM)"
    accent: emerald
  - label: Rust Warm Sandbox (astral-sh/ruff)
    value: "24.8x"
    detail: "617.6 s → 24.95 s local (99.3 s cold CI VM, 3.06 GiB)"
    accent: sky
  - label: 1-Line Edit Delta Dedup
    value: "98.5–99.7%"
    detail: "1.81 MiB / 628 MiB Go · 48.1 MiB / 3.06 GiB Ruff"
    accent: violet
  - label: 50-Snapshot Compression
    value: "32–42x"
    detail: "100% dead-byte reclaim via compaction GC"
    accent: amber
```

## 1. Source stays durable; build caches stay fast and disposable

The core design principle is clean separation of concerns: **two retention tiers, one content-addressed protocol**.

```mermaid
flowchart LR
  subgraph Server["Gitslice"]
    Source["Source Slice\n(durable history · immutable commits)"]
    Cache["Warm Build-Cache Namespace\n(TTL-governed · max snapshots · FastCDC chunks)"]
  end

  subgraph Sandbox["Agent Workspace or Ephemeral gs runner Job"]
    SrcDir["workspace/\n(source tree via CoW or --lazy)"]
    BuildDir["workspace/target or .gocache\n(warm build mount)"]
  end

  Source -- "gs init" --> SrcDir
  Cache -- "gs cache mount / --warm-cache" --> BuildDir
  BuildDir -- "green-build delta writeback\n(only changed chunks)" --> Cache
```

You opt in declaratively with a `.gitslice/cache.yaml` file in your folder (see the [config reference](/doc/config#cache)):

```yaml title=.gitslice/cache.yaml
version: 1
mounts:
  - name: cargo-target
    mount_path: target
    key: "ruff-{{os}}-{{arch}}-{{hash('Cargo.lock')}}"
    fallback_keys:
      - "ruff-{{os}}-{{arch}}-"
    retention: 7d
    max_snapshots: 20
    write_on: [pass, manual]
```

Every warm build-cache mount enforces three guarantees out of the box:

- **Deterministic keys with prefix fallback:** Keys expand `{{os}}`, `{{arch}}`, and `{{hash('path')}}` (lockfiles or build manifests). On a lockfile bump, `gs cache mount` automatically falls back to the newest snapshot matching `fallback_keys` so you still reuse 95%+ of compiled crates.
- **Draft-vs-main cache-poisoning isolation:** Draft changeset runs read their own `draft:<changeset>` namespace with fallback to `main`, never from other drafts, and unlanded changesets can never overwrite shared `main` cache keys.
- **Slice ACLs and path confinement:** Warm caches inherit the owning slice's read/write permissions, reject host-escaping paths or symlinks, and never store environment secrets in keys or metadata.

## 2. Live 5-language benchmarks on real open-source projects

We benchmarked warm build-cache slices end-to-end against live `api.gitslice.io` on a 2-vCPU Linux VM across five languages and real public projects:

1. **Rust — [`astral-sh/ruff`](https://github.com/astral-sh/ruff)** (`91da9ce`, `cargo build --bin ruff`): 7,228 files / **3.06 GiB** `target/` (`95.5%` of bytes in files `>= 256 KiB`, largest file `182.0 MiB` `dep-graph.bin`).
2. **Go — [`gitslice`](https://github.com/gitslice-io/gitslice)** (`./cmd/gs ./cmd/gitslice-server ./cmd/gitslice-admin`): 4,237 files / **628.5 MiB** `.gocache` (`94.4%` of bytes `>= 256 KiB`).
3. **C — [`redis/redis`](https://github.com/redis/redis)** (`6662200`, `make -j2` with `ccache`): 737 files / **32.2 MiB** `.ccache` (note: Redis's vendored `deps/` sub-Makefiles bypass `CC`, accounting for ~93 s of the build regardless of `ccache`; all `src/*.c` objects hit cache in ~1 s).
4. **TypeScript / Node — `gitslice-web`** (`pnpm install` + `tsc -b && vite build`): **36,536 files / 807.6 MiB** `node_modules/`.
5. **Python** (`fastapi`, `pydantic`, `numpy`, `scipy`, `sqlalchemy`, `pytest`, `ruff`): 3,775 files / **244.2 MiB** `.venv/` (`104` compiled `.so` wheels `>= 256 KiB`).

For every project we measured both a **warm local sandbox** (a brand-new `gs init` directory sharing the host's local object cache, as when running multiple local coding agents) and a **cold ephemeral CI VM** (empty local cache, downloading every byte fresh from `api.gitslice.io` over WAN).

```bar-chart
title: Cold Build vs. Warm Sandbox Wall Time (Mount + Build)
subtitle: Measured end-to-end against live api.gitslice.io on a 2-vCPU Linux VM (lower is better)
unit: s
scale: log
items:
  - label: "Rust (astral-sh/ruff) — Cold build"
    value: 617.6
    display: "617.6 s (10m 18s)"
    note: "7,228 files · 3.06 GiB target/"
  - label: "Rust (astral-sh/ruff) — Warm cold-VM"
    value: 99.3
    display: "99.3 s (6.2x faster)"
    highlight: true
    note: "90.9 s WAN mount (34.5 MiB/s) + 8.4 s build"
  - label: "Rust (astral-sh/ruff) — Warm local"
    value: 25.0
    display: "25.0 s (24.8x faster)"
    highlight: true
    note: "17.5 s local mount + 7.5 s build (-96.0%)"
  - label: "Go (gitslice) — Cold build"
    value: 185.9
    display: "185.9 s (3m 06s)"
    note: "4,237 files · 628.5 MiB .gocache"
  - label: "Go (gitslice) — Warm cold-VM"
    value: 21.4
    display: "21.4 s (8.7x faster)"
    highlight: true
    note: "19.1 s WAN mount + 2.3 s build (-88.5%)"
  - label: "Go (gitslice) — Warm local"
    value: 6.4
    display: "6.4 s (29.1x faster)"
    highlight: true
    note: "2.5 s local mount + 3.9 s build (-96.6%)"
  - label: "C (redis/redis) — Cold make -j2"
    value: 225.6
    display: "225.6 s (3m 46s)"
    note: "737 files · 32.2 MiB .ccache"
  - label: "C (redis/redis) — Warm local"
    value: 94.7
    display: "94.7 s (2.4x faster)"
    highlight: true
    note: "0.33 s mount · src/*.c hits cache in ~1 s"
```

Here is the complete breakdown across all five languages:

```compare
title: 5-Language Live Warm Build-Cache Benchmarks (api.gitslice.io)
columns: ["Project (Lang)", "Cache Tree", "Cold Build", "Push #1 (FastCDC)", "1-Line Edit Delta Push", "Warm Local (Mount + Build)", "Cold CI VM (Mount + Build)"]
rows:
  - ["**`astral-sh/ruff`** (Rust)", "3.06 GiB (7,228 files)", "617.6 s", "161.2 s (2.22 GiB · **27.5% dedup**)", "**34.0 s · 48.1 MiB** (**98.5% dedup**)", "**24.95 s** (`17.5` + `7.5`) · **24.8x**", "**99.28 s** (`90.9` + `8.4`) · **6.2x**"]
  - ["**`gitslice`** (Go)", "628.5 MiB (4,237 files)", "185.9 s", "28.9 s (595.9 MiB)", "**7.2 s · 1.81 MiB** (**99.7% dedup**)", "**6.39 s** (`2.5` + `3.9`) · **29.1x**", "**21.41 s** (`19.1` + `2.3`) · **8.7x**"]
  - ["**`redis/redis`** (C)", "32.2 MiB (737 files)", "225.6 s", "6.1 s (32.3 MiB)", "**1.8 s · 1.16 MiB** (**96.4% dedup**)", "**94.65 s** (`0.33` + `94.3`) · **2.4x**", "**97.49 s** (`3.15` + `94.3`) · **2.3x**"]
  - ["**`gitslice-web`** (TS/Node)", "807.6 MiB (36,536 files)", "119.7 s (`21.1` install + `98.6` build)", "43.1 s (455.9 MiB · **43.5% dedup**)", "**9.7 s · 0 B** (unchanged · **100%**)", "**80.86 s** (`13.0` + `67.9`, skips install)", "—"]
  - ["**Python stack** (`numpy`/`scipy`/`fastapi`)", "244.2 MiB (3,775 files)", "8.45 s (`3.65` uv + `4.80` pytest)", "4.1 s (`104` chunked `.so` wheels)", "—", "**2.99 s** (`0.87` + `2.12`) · **2.8x**", "**11.42 s** (`9.36` + `2.06`)"]
```

```callout
type: tip
title: Python .venv portability note
body: For cross-host safety, `gs cache push` intentionally skips symlinks pointing outside the mount directory (such as `.venv/bin/python -> /opt/...`). Run tests with `PYTHONPATH=.venv/lib/python3.12/site-packages python3 -m pytest` or create portable environments with `--copies` so warm Python caches work identically across every host and container image.
```

## 3. Why hybrid FastCDC (`>= 256 KiB`) beats opaque tarballs—and whole-file blobs

Whole-file SHA-256 hashing is ideal for source files (median ~2–4 KiB): chunking tiny files adds manifest overhead with zero dedup gain. Build directories have the exact opposite distribution:

- In **`astral-sh/ruff`**, just **877 files** (`>= 256 KiB`) account for **95.5% of all 3.06 GiB** in `target/`.
- In **`gitslice`**, just **332 files** (`>= 256 KiB`) account for **94.4% of all 628.5 MiB** in `.gocache`.

Gitslice's open-source Go modules (`core v0.3.0`, `vfs v0.4.0`, `client v0.4.0`) and `gs cache` use a **hybrid threshold**:

- Files **`< 256 KiB`** stay on the zero-overhead raw single-blob path.
- Files **`>= 256 KiB`** are split with a pure-Go Gear-table **FastCDC** chunker (16 KiB min, 64 KiB average, 256 KiB max) at ~190–215 MiB/s.

Three concrete wins fall straight out of that split:

1. **Intra-build dedup even on Push #1:** Before a second build even happens, identical codegen and dependency sections across artifacts deduplicate automatically—cutting Push #1 wire volume by **27.5%** on Ruff (`3.06 GiB → 2.22 GiB`) and **43.5%** on `gitslice-web` `node_modules/` (`807.6 MiB → 455.9 MiB`).
2. **Sub-file dedup on binary edits:** Editing one line in `cmd/gs/main.go` changed the compiled 41.9 MiB `gs` ELF binary—whole-file upload would resend all **41.9 MiB**, while FastCDC resent **2.29 MiB** (**94.5% sub-file dedup**, 18.3x smaller). On `redis-server` (`19.5 MiB`), a 1-line edit in `src/server.c` cut the delta from `19.5 MiB` to **`9.05 MiB`** (**53.5% sub-file dedup**).
3. **1-chunk streaming range reads:** Reading a 4 KiB slice from the middle of a **158.4 MiB** `ruff` binary or **71.5 MiB** `gitslice-server` binary hydrates **1 chunk** in **~5.4–5.8 µs**—skipping **99.99%+** of the file.

## 4. Four real bugs we hit—and fixed—by benchmarking real repos

The first time we ran these exact benchmarks against real repositories, four things broke or ran way slower than they should have. Fixing them produced some of the biggest wins in the tables above:

```compare
title: Real-World Bottlenecks Caught by Dogfooding (Before → After)
columns: [Bottleneck Found Live, Before Fix, After Fix, What Changed]
rows:
  - ["**Cold-VM `gs cache mount` (Go, 4,237 files)**", "`119.35 s` (`5.2 MiB/s`)", "**`19.09 s`** (**6.25x faster**)", "Added batched `ReadBlobs` downloads with gzip compression (plus 32-worker stream fallback for older servers) instead of one stream RPC per file."]
  - ["**Rust warm rebuild after `gs cache mount`**", "Rebuilt external deps (`12.74 s` vs `0.70 s` incremental)", "**`0.68 s`** (**18.7x faster rebuild**)", "Preserved exact nanosecond `mtime` ordering in warm-cache manifests so Cargo's `.fingerprint` checks skip all 400+ unchanged external crates while cleanly recompiling changed workspace crates."]
  - ["**Large Rust binaries (`> 256 MiB`)**", "Rejected as opaque `EOF`", "**Chunked & uploaded cleanly**", "Switched `>= 256 KiB` cache files to FastCDC chunks (16–256 KiB each), eliminating single-blob size ceilings, and fixed stream error handling so server limits never surface as bare `EOF`."]
  - ["**36,536-file `node_modules/` uploads**", "Aborted mid-upload on transient `EOF`", "**`43.1 s` push · 0 retries lost**", "Capped upload batches to 4 MiB / 256 blobs and added bounded exponential-backoff retry for transient connection drops."]
```

## 5. Keeping storage bounded: online GC, pack compaction, and `gs cache prune`

Fast caches are only half the story—if you push 50 build snapshots a day across an active team, dead chunks pile up fast. Gitslice closes the loop on both client and server:

- **Local LRU cache pruning (`gs cache stats`, `gs cache prune`):** Bounds your local shared cache (`GITSLICE_CACHE_MAX_BYTES`, `--max-size`, `--older-than`, `--dry-run`) without touching active workspace data. Scanning **6,162 objects (646.7 MiB)** took **243 ms**; pruning 6,017 objects (**627.8 MiB**) down to a `20 MB` cap completed in **1.13 s**.
- **Reachable-graph object-store GC (`gitslice-admin gc --dry-run | --apply`):** Walks live refs, tags, releases, active changesets, and live warm build-cache manifests (including every FastCDC chunk they reference), honors a 24-hour grace window for in-flight uploads, and reclaims expired snapshots safely.
- **Pack compaction (`packed.Compact`):** Rewrites sparse zstd packs whenever live-byte density drops below threshold. Across **50 incremental snapshots (800 MiB logical)** of real compiled binaries—keeping the 5 newest snapshots live and expiring the oldest 45:

```compare
title: 50-Snapshot Storage Compression & Pack Compaction (Keep 5 Live, Expire 45)
columns: [Real Binary Workload, Logical (50 Snaps), Physical Before GC, Compression Ratio, Physical After Compact, Dead Bytes Reclaimed, Compact Time]
rows:
  - ["**`astral-sh/ruff`** (`ruff`)", "800.0 MiB", "19.27 MiB", "**41.5x**", "**11.42 MiB**", "**7.85 MiB (100%)**", "87.7 ms (252/252 live verified)"]
  - ["**`gitslice`** (`gs`)", "800.0 MiB", "23.42 MiB", "**34.2x**", "**14.04 MiB**", "**9.38 MiB (100%)**", "182.5 ms (249/249 live verified)"]
  - ["**`redis/redis`** (`redis-server`)", "800.0 MiB", "24.88 MiB", "**32.2x**", "**14.17 MiB**", "**10.70 MiB (100%)**", "120.6 ms (242/242 live verified)"]
```

## 6. Try it in two minutes

1. Add a `cache:` section to `.gitslice/config.yaml` in your slice and validate it locally:

```bash
gs validate --local
```

2. Build once, then push your first warm snapshot:

```bash
gs cache push
```

3. Spin up a brand-new agent workspace with a pre-warmed build directory—or let [`gs runner`](/doc/runners#warm-build-caches) hydrate and write back automatically on green checks:

```bash
gs init acme/app ./agent-2 --warm-cache
gs cache stats
gs cache prune --max-size 10GB --dry-run
```

Full documentation is live in the [Warm Build-Cache Concepts](/doc/concepts#warm-build-caches), [`.gitslice/config.yaml` (`cache:`) Reference](/doc/config#cache), [Runners Guide](/doc/runners#warm-build-caches), and [CLI Reference](/doc/cli#cache).

**Further reading:**
- [Faster Cold Checkouts, Zero-Egress Edge Reads, and a Durable Land Queue](/blogs/fast-reads-and-durable-land-queue) — how warm build caches and cold workspaces stream through zero-egress edge reads with automatic gRPC fallback.
- [Deleting 8 Config Files & `gs intent`: How We Simplified Gitslice for Humans and Agents](/blogs/simplifying-gitslice-for-humans-and-agents) — unified `.gitslice/config.yaml`, flat `./` workspaces, and `gs push` + `gs land`.
- [Copy-on-Write Workspaces Without FUSE](/blogs/cow-shared-storage-workspaces) — APFS `clonefile` and Linux `FICLONE` cutting 10+ parallel agent disk usage by 98.1%.
- [Gitslice vs. Git Worktrees](/doc/vs-worktrees) — concrete trade-offs, benchmarks, and when plain Git is simpler.
