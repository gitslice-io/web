---
title: "Disjoint Slices, Real Boundaries: Escaping the Git Monorepo vs. Polyrepo Trap"
dek: "We split Gitslice's own codebase into ten standalone Go modules and disjoint sibling slices—keeping private ops out of our public mirror while preserving atomic cross-layer changes under one source graph."
date: 2026-12-06
category: Architecture
tags: [Architecture, Slices, Go Modules, Monorepo]
keywords:
  - Gitslice disjoint slices
  - monorepo vs polyrepo vs slices
  - Go multi-module architecture
  - coding agent blast radius
  - public and private slices
  - declarative slice manifests
  - folder-scoped governance
imageAlt: "Disjoint Slices, Real Boundaries — enforcing compile-time, permission, and deploy boundaries without polyrepo overhead"
highlights:
  - 10 Standalone Go Modules
  - 1M Files · 2.98 ms Slice Listing
  - Public OSS + Private Ops in One Graph
  - Atomic Cross-Layer Landings
---

Every growing engineering organization eventually hits the same architectural wall in Git: you have to choose between a **monorepo** and **polyrepos**, and both choices fail in opposite ways.

In a **Git monorepo**, cross-layer refactors are atomic—you can update a protobuf schema, implement the server handler, add a CLI flag, and document it in the web app in one commit. But the repository itself offers almost no real boundaries. Internal packages bleed across layers, frontend or ops agents check out and reason over the entire backend, public and private directories cannot cleanly share one history, and every CI pipeline tends to accrete into one giant root workflow.

In **Git polyrepos**, you get hard compile, visibility, and deploy boundaries. You also inherit a tax on every cross-cutting change: four pull requests across four repositories, version-bump choreography, skew between clients and servers, and broken intermediate states whenever an interface evolves.

Gitslice was designed to eliminate that false binary. Because we self-host Gitslice on Gitslice itself, we recently reorganized our own account (`//gitslice`) into **disjoint directories, ten standalone Go modules, and declarative domain slices**—without giving up atomic cross-layer commits. Here is why we did it, how we executed it, and how it compares to Git.

```metrics
title: Gitslice's Own Boundary Split
items:
  - label: Go Modules
    value: "10"
    detail: proto, contracts, core, vfs, client (+2), server, cli, root
    accent: emerald
  - label: Server-Private Packages
    value: "30"
    detail: Locked under server/internal/ — compiler-blocked from CLI
    accent: sky
  - label: Disjoint Root Slices
    value: "11+"
    detail: core, vfs, client, web, workers, ops (private), plugins, automations, server, cli, src
    accent: violet
  - label: Cross-Slice Tax
    value: "0 PRs"
    detail: One atomic changeset via gitslice/home when layers move together
    accent: amber
```

---

## 1. Why We Broke Up Our Own Monolith

Even though our storage kernel (`core/`, `vfs/`, `client/`) was already split into reusable Go modules, the rest of `//gitslice/src` had grown into a classic single-folder monolith:

1. **A 60-package flat `internal/` soup.** Because Go's `internal/` visibility rule applies at the parent directory, placing all 60 packages directly under `src/internal/` meant *any* package in the repository could import *any* other package. When we traced the actual import graph, 30 packages were strictly server-only (`postgres`, `storage`, `gitcompat`, `secretbox`, `automations`) and 6 were strictly CLI/daemon-only (`cli`, `agentd`, `checkexec`, `mountd`, `remoteshell`, `selfupdate`). Worse, a single accidental import—`mountd` importing `internal/qos` for a priority header constant—transitively pulled server-side metrics and auth context into the `gs` CLI binary.
2. **Public open-source code mixed with private production ops.** Our public slice `gitslice/gitslice` mirrors `//gitslice/src` to GitHub. Yet production VM activation scripts, release pipelines, edge-worker configs, the web app, and coding-agent plugin bundles were all living under that same `//gitslice/src` root alongside the open-source Go server and CLI.
3. **Over-broad agent blast radius.** Coding agents working on web documentation, edge workers, or CLI ergonomics should not have database migrations, production deploy scripts, or unrelated subsystems sitting in their workspace—even when those subsystems live in the same source graph.

We wanted **three real boundaries at once**:

- **Compile-time boundaries:** The Go compiler and module resolver physically reject server↔CLI cross-imports, and narrow slices compile and test standalone (`GOWORK=off go test ./...`).
- **Visibility, RBAC, and secret boundaries:** Production ops live in a private directory and slice that never touches the public mirror, while folder-scoped [secrets](/doc/secrets) and `owners.yaml` stay bound to the directories they govern.
- **Independent CI and deploy units:** Each domain owns its own `.gitslice/automations.yaml` and ships on its own cadence without dragging unrelated builds.

---

## 2. How We Structured `//gitslice`

Instead of stuffing everything under one root or fracturing into disconnected Git repositories, we promoted independent runtimes to **disjoint sibling directories directly under `//gitslice/`**, split the Go core into **independent modules with a strict DAG**, and layered **declarative slices** over them via `//gitslice/.gitslice/slices/*.yaml`.

```mermaid
flowchart TB
  Home["gitslice/home (private umbrella · //gitslice)"]
  OSS["gitslice/gitslice (public OSS mirror · //gitslice/src)"]

  subgraph Account["Account Root (//gitslice)"]
    Ops["//gitslice/ops\n(gitslice/ops · private)"]
    Web["//gitslice/web\n(gitslice/web)"]
    Workers["//gitslice/workers\n(gitslice/workers + gs-exec)"]
    Plugins["//gitslice/plugins\n(gitslice/plugins)"]
    Autos["//gitslice/automations\n(gitslice/automations)"]

    subgraph Libs["Standalone Released Go Library Slices"]
      Core["//gitslice/core\n(gitslice/core · v0.2.0)"]
      VFS["//gitslice/vfs\n(gitslice/vfs · v0.2.1)"]
      Client["//gitslice/client\n(gitslice/client · v0.2.0)"]
    end

    subgraph Src["//gitslice/src (Go Product Core + Self-Host Deploy)"]
      Proto["proto/ (go.mod)"]
      Contracts["contracts/ (go.mod)"]
      Server["server/ (go.mod + server/internal/*)"]
      CLI["cli/ (go.mod + cli/internal/*)"]
      Deploy["deploy/"]
    end
  end

  Home -. "atomic cross-domain changesets" .-> Account
  OSS -. "public Git mirror" .-> Src
  VFS --> Core
  Client --> Core
  Contracts --> Proto
  Contracts --> Core
  Server --> Contracts
  Server --> VFS
  CLI --> Contracts
  CLI --> Client
```

### Step 1: Untangle leaks and enforce Go module walls

Before moving a single directory out of `src/`, we cleaned up the Go dependency graph:

- **Extracted pure wire contracts.** We moved the priority header constants and gRPC metadata context helpers out of `internal/qos` into `contracts/qoswire`, and moved `auth/servicetoken` into `contracts/servicetoken`. The server-side load-shedding controller (`server/internal/qos`) simply re-exports those wire types.
- **Split `internal/` into four new Go modules alongside `core/`, `vfs/`, and `client/`:**
  - `proto/` (`gitslice.io/gitslice/proto`) — canonical protobuf API & `.gitslice/*.yaml` config schemas. Zero internal deps.
  - `contracts/` (`gitslice.io/gitslice/contracts`) — pure YAML config parsers, `configvalidate`, `model`, `mcpserver`, `qoswire`, `servicetoken`, and shared domain primitives. Zero database, HTTP server, or CLI framework deps.
  - `server/` (`gitslice.io/gitslice/server`) — backend server wiring, `server/service/`, storage/Postgres drivers (implementing transactional `vfs.MetaStore` so tree reads, transactional direct commits, 3-way merges, and blame run directly on `gitslice.io/gitslice/vfs`), standalone `server/cmd/{gitslice-server,gitslice-admin}`, and **30 server-only packages locked inside `server/internal/`**.
  - `cli/` (`gitslice.io/gitslice/cli`) — Cobra commands, `cli/mountd/`, standalone `cli/cmd/gs`, and local daemon packages locked inside `cli/internal/`. Zero imports of `server`, `vfs`, `pgx`, or cloud storage SDKs—not even in unit tests (the 19 in-memory CLI↔Server integration tests moved to the umbrella `tests/climem/` suite).
- **Wired a root `go.work` plus thin `cmd/` shims.** Full-stack developers get seamless cross-module editing via `go.work` and external users keep `go install gitslice.io/gitslice/cmd/gs@latest`, while CI runs `GOWORK=off go test ./...` inside every module individually to guarantee standalone builds never silently regress.

### Step 2: Lift independent runtimes and released libraries out of `//gitslice/src`

Next, using `gitslice/home` (`//gitslice`) as the private maintainer umbrella, we moved both independent runtimes and stable, independently versioned Go libraries to disjoint sibling directories under `//gitslice/`:

- **`//gitslice/core` (`gitslice/core`), `//gitslice/vfs` (`gitslice/vfs`), and `//gitslice/client` (`gitslice/client`):** Our reusable Go storage kernel (`core`), versioned filesystem (`vfs`), and workspace/FUSE/NFS client stack (`client`, `client/fusefs`, `client/nfsfs`) each live in their own public top-level slice with standalone CI and independent semver tags (`gitslice/<mod>/v0.2.x` served directly from `https://gitslice.io/git/gitslice/<mod>.git` and indexed by `proxy.golang.org`). Dropping local `replace => ../` directives forces real versioned package boundaries even for our own server and CLI.
- **`//gitslice/ops` (`gitslice/ops`, private):** Production VM activation scripts, release pipelines, and deployment runbooks moved out of the public OSS tree into a private slice.
- **`//gitslice/web` (`gitslice/web`):** The TanStack Start web app, documentation, and blog—with its own `.gitslice/automations.yaml` for tests and deployment.
- **`//gitslice/workers` (`gitslice/workers`):** All four edge workers—absorbing the tiny stdlib-only `gs-exec` helper directly into `workers/automation-dispatch/gs-exec/` so container builds are completely self-contained.
- **`//gitslice/plugins` (`gitslice/plugins`):** The distributable coding-agent plugin bundle, mirroring how `//gitslice/automations` already lives as a sibling slice.
- **`//gitslice/src` (`gitslice/gitslice`, public):** Stays focused on the co-evolving product core (`proto/`, `contracts/`, `server/`, `cli/`), self-hosted `deploy/` stack, and cross-module integration tests—mirrored cleanly to GitHub.

### Step 3: Codify narrow slices with file-backed manifests

With `core`, `vfs`, and `client` consumed as real released Go modules—and `contracts`/`server` decoupled from `client` (including moving server-only `edgefetch` into `server/internal/edgefetch` and replacing concrete `*clientcache.ObjectCache` fields in `contracts` with narrow interfaces and callbacks)—our narrow product slices in `//gitslice/.gitslice/slices/*.yaml` (documented in [Config Reference](/doc/config)) shrink to just three directories each:

```yaml title=//gitslice/.gitslice/slices/cli.yaml
version: 1
description: Narrow Go CLI slice (proto, contracts, cli) for standalone gs CLI development
paths:
  - //gitslice/src/cli
  - //gitslice/src/contracts
  - //gitslice/src/proto
```

```yaml title=//gitslice/.gitslice/slices/server.yaml
version: 1
description: Narrow Go backend slice (proto, contracts, server) for standalone server development
paths:
  - //gitslice/src/contracts
  - //gitslice/src/proto
  - //gitslice/src/server
```

Because **every Gitslice workspace preserves canonical `//<account>/<dir>` paths**, a relative `replace` directive like `gitslice.io/gitslice/contracts => ../contracts` or `gitslice.io/gitslice/proto => ../proto` in `cli/go.mod` and `server/go.mod` resolves to the **exact same filesystem path** whether you checked out `gitslice/cli`, `gitslice/server`, `gitslice/gitslice`, or `gitslice/home`—so cross-cutting RPC and schema changes stay atomic without path remapping, submodule SHA pinning, or `git subtree` hacks. Meanwhile, well-defined libraries (`core`, `vfs`, `client`) graduate out of `//gitslice/src` into standalone slices consumed as real versioned Go modules.

And because **policies attach to directories, not slices**, `owners.yaml`, `automations.yaml`, and folder secrets apply identically no matter which slice opens a changeset. A CLI agent checked out on `gitslice/cli` gets read access to `proto/` and `contracts/` so it can compile locally, while `proto/.gitslice/owners.yaml` still enforces API-owner review if it proposes a schema change.

---

## 3. How This Compares to the Git Model

```compare
title: Git Monorepo vs. Git Polyrepos vs. Gitslice Disjoint Slices
columns: [Dimension, Git Monorepo, Git Polyrepos, Gitslice Disjoint Slices]
rows:
  - [Cross-layer changes (proto + server + CLI + web), "Atomic in 1 commit", "Multi-PR dance + version bumps + skew", "Atomic in 1 changeset via umbrella slice (gitslice/home)"]
  - [Public + private code in one graph, "Not possible (whole repo is public or private)", "Separate repos; hard to coordinate changes", "Native: private //gitslice/ops beside public //gitslice/src"]
  - [Compile-time & dependency isolation, "Easy to leak via shared root go.mod / internal/", "Hard isolation per repo", "Hard isolation via per-dir go.mod + nested internal/ + GOWORK=off CI"]
  - [Permission & agent blast radius, "Everyone & every agent sees the whole repo", "Per-repo RBAC, but breaks shared-contract dev", "Narrow multi-path slices (gitslice/web, gitslice/cli, gitslice/server)"]
  - [Partial checkouts & relative paths, "git sparse-checkout still downloads repo history & breaks assumptions", "Each repo roots at / — relative links break across repos", "Account-rooted canonical paths (//gitslice/<dir>) keep ../contracts & ../proto identical everywhere"]
  - [Policy, secrets & CI ownership, "Centralized root workflows; secrets scoped to whole repo", "Duplicated CI & secret sprawl across repos", "Folder-scoped .gitslice/{owners,automations,merge}.yaml + folder secrets"]
```

### Why `git sparse-checkout` and submodules don't get you here

Teams often ask whether `git sparse-checkout` or `git submodule` achieves the same result in Git:

- **`git sparse-checkout` is purely a client-side working-tree filter.** It does not enforce server-side visibility or RBAC (you still cannot keep `//gitslice/ops` private inside a public Git repo), it does not give you per-folder secret isolation, and every checkout still operates against the same repo-wide permissions and mirror boundary.
- **`git submodule` / `git subtree` give you repo isolation at the cost of atomicity.** Changing a shared contract requires landing and tagging the upstream repo, bumping a commit pointer in each downstream repo, and living with version skew between them.

In Gitslice, **directories are the unit of policy and compilation, while slices are composable views over those directories**. You can give a frontend agent [`gitslice/web`](/slices/gitslice/web), give a backend agent [`gitslice/server`](/slices/gitslice/server), mirror each public slice to its own standalone GitHub repository (`gitslice-io/{gitslice,web,workers,plugins,deploy,cli,server,automations}`), lock `gitslice/ops` to private maintainer access, and still land a single atomic changeset across all of them from `gitslice/home` whenever a system-wide refactor calls for it.

---

## 4. Does One Account Graph Actually Scale?

There is an obvious objection to putting an entire organization's services, web apps, workers, and docs inside one account graph and carving out slices: *won't a single account hit a scaling wall once it reaches hundreds of thousands or millions of files?*

To test that directly, we ran our customer-shape load suite (`TestLoadCustomerShape100kTo1MScale`) on a single 4-vCPU, 3.8 GiB RAM Linux VM with PostgreSQL 16 and our packed object store, scaling one account from **100,000 → 500,000 → 1,000,000 files** (1,000 to 10,000 service directories) and measuring spread `ReadFile` latency, 1,000-file slice-scoped `ListFiles`, and 24 concurrent end-to-end disjoint landings:

| Single-Account Size | Directories | Batch Seed | `ReadFile` p50 / p95 | 1,000-File Slice `ListFiles` | 24 Concurrent Landings | Landing p50 / p95 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| **100,000 files** | 1,000 | 14.66 s | **1.01 ms** / 2.28 ms | **2.45 ms** | **44.6 /s** (0.54 s) | 150 ms / 218 ms |
| **500,000 files** | 5,000 | 65.78 s | **0.94 ms** / 3.10 ms | **1.94 ms** | **19.0 /s** (1.27 s) | 251 ms / 779 ms |
| **1,000,000 files** | 10,000 | 112.51 s | **1.70 ms** / 5.52 ms | **2.98 ms** | **11.4 /s** (2.11 s) | 409 ms / 1,394 ms |

Across a **10× jump in total files per account**, point reads (`1.01 ms → 1.70 ms` p50) and 1,000-file slice listings (`2.45 ms → 2.98 ms`) stay in **single-digit milliseconds**. A slice checkout or listing pays for the size of the *slice*, not the size of the whole account, because lookups traverse only the touched path's Merkle tree spine (`O(depth)`).

Four storage and execution optimizations make a single large-scale account practical in production:

1. **Chunked Prolly-tree directories (`gitslice.tree.v2`).** Any directory exceeding 1,024 entries automatically switches from a flat node to history-independent, content-defined B-tree chunks (256–1,024 entries per chunk, ~25–60 KiB before zstd compression). Adding or deleting a file in a massive directory rewrites only the affected chunk spine (`O(log N)`) instead of re-serializing every sibling.
2. **Per-account main refs (`refs/accounts/<account>/main`) & lock-free tree publishing.** Each account maintains its own ref, `path_heads`, `pending_publish` queue, and outbox, while the 3-stage asynchronous publisher drains up to 16 refs in parallel and holds zero database locks during Merkle tree construction.
3. **Stateless sharded code search with Merkle subtree pruning.** Source files pack into deterministic content-addressed search shards stored directly in object storage—validated at **114K files / 1.0 GiB across 250 shards** (`32.9 ms` rare-literal search reading `3.5 KB`, `21.9 ms` symbol lookup with `0` blob reads, and `659 ms` 1-file incremental compaction reusing 249 of 250 shards), with zero-delta subtree pruning so unrelated commits do zero work.
4. **Lightweight workspaces on the client.** Even when a slice itself is huge—like the 97,390-file Linux kernel—copy-on-write `gs init` uses **58.2 MiB per workspace** (**5.68 GiB** for 100 workspaces vs. **238.9 GiB** for `git worktree`), and `gs init --lazy` mounts a **100 GiB** monorepo in **203 ms** on **~3 MiB** of disk with **29 ms `gs status`** ([self-hosting benchmarks](/blogs/self-hosting-agent-scale) · [CoW workspace benchmarks](/blogs/cow-shared-storage-workspaces)).

That means you do not have to split your codebase across separate accounts—or separate Git repositories—just to stay fast. One account can comfortably hold a million files across dozens of disjoint slices while every narrow slice behaves like a tiny, sub-3 ms repo.

---

## Explore It Yourself

Every pattern in this post is live on Gitslice's own public slices and documentation:

- Browse our disjoint public slices directly: [`gitslice/gitslice`](/slices/gitslice/gitslice), [`gitslice/core`](/slices/gitslice/core), [`gitslice/vfs`](/slices/gitslice/vfs), [`gitslice/client`](/slices/gitslice/client), [`gitslice/cli`](/slices/gitslice/cli), [`gitslice/server`](/slices/gitslice/server), [`gitslice/web`](/slices/gitslice/web), [`gitslice/workers`](/slices/gitslice/workers), [`gitslice/plugins`](/slices/gitslice/plugins), [`gitslice/deploy`](/slices/gitslice/deploy), and [`gitslice/automations`](/slices/gitslice/automations).
- Read the [Concepts](/doc/concepts) guide for how slices, changesets, and folder ownership work together.
- Browse the auto-generated [Config Reference](/doc/config) for `.gitslice/{owners,automations,merge,hooks,agent}.yaml` syntax.
- See [Git Mirrors](/doc/mirrors) and [Automations](/doc/automations) to mirror public slices to separate GitHub repositories while keeping private ops isolated.
