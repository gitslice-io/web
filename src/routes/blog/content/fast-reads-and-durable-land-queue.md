---
title: "Faster Cold Checkouts, Zero-Egress Edge Reads, and a Durable Land Queue"
dek: "How Gitslice streams cold workspaces and warm build caches through a zero-egress edge read path with automatic gRPC fallback, streams large uploads directly from disk, and runs a durable multi-replica land queue."
date: "2026-12-16"
category: "Performance"
tags:
  - "Scale"
  - "Self-Hosting"
  - "Architecture"
keywords:
  - "Gitslice"
  - "zero egress git checkout"
  - "durable merge queue"
  - "coding agents monorepo scale"
  - "self-hosted version control"
  - "edge read data plane"
  - "read replica vcs"
imageAlt: "Gitslice 100x scale improvements showing zero-egress edge object reads with gRPC fallback, direct disk streaming for large uploads, and a durable multi-replica land queue."
highlights:
  - "Edge object reads + gRPC fallback"
  - "Direct streaming for >4 MiB uploads"
  - "Durable multi-replica gs land"
---

When a team scales from five coding agents to hundreds of concurrent workspaces and ephemeral CI runners, the bottleneck moves fast. First it is local disk space; then it is cold build times; and right after that, it is **object read bandwidth** and **landing queue reliability** under bursty traffic.

We just shipped three foundational reliability and scale upgrades across the Gitslice CLI, runners, and self-hosted server: an end-to-end edge read data plane with automatic failover, direct disk streaming for large uploads, and a durable multi-replica `gs land` queue with read-replica support.

```metrics
title: Scale & reliability upgrades now on by default
items:
  - label: Cold object reads
    value: "Edge + fallback"
    detail: "Compressed binary batches with automatic gRPC circuit breaker"
    accent: emerald
  - label: Large file uploads
    value: "> 4 MiB streamed"
    detail: "Streams uncached files directly from disk without extra cache copies"
    accent: sky
  - label: Landing durability
    value: "Multi-replica"
    detail: "gs land survives server restarts across Postgres or MySQL/TiDB"
    accent: violet
  - label: Read scaling
    value: "Read-replica ready"
    detail: "Pure read queries offload cleanly while writes stay on primary"
    accent: amber
```

## 1. Zero-egress edge reads across every client path

Every time a fresh sandbox runs `gs init`, a lazy workspace reads an uncached file, a CI runner materializes a changeset, or `gs init --warm-cache` hydrates a Rust `target/` directory, the client has to pull content-addressed blobs and chunks.

Previously, all of that read traffic flowed through the main application gRPC path. Now, cold blob and chunk downloads across the entire client stack — `gs init`, `gs sync`, `gs stack`, `gs mount`, CI runners, and warm build-cache hydration — route through Gitslice's edge read data plane automatically:

```mermaid
flowchart LR
  Client["gs init / sync / mount / runner / --warm-cache"] --> Edge["Edge read endpoint (compressed batches + presigned redirects)"]
  Edge -- "healthy" --> Local["Local shared object cache"]
  Edge -- "unreachable / error" --> CB["Automatic circuit breaker"]
  CB --> GRPC["Main server gRPC fallback"]
  GRPC --> Local
```

From a user and self-hoster standpoint, two guarantees matter most:

- **Automatic failover, zero manual intervention:** If the edge endpoint is unreachable, rate-limited, or disabled in your network, the client's circuit breaker automatically falls back to standard gRPC reads so checkouts and CI jobs keep running.
- **Explicit environment controls for self-hosters:** Point clients at your own edge read endpoint with `GS_EDGE_URL`, or force direct server gRPC reads in air-gapped environments with `GS_DISABLE_EDGE_READ=1`:

```bash
# Point a self-hosted fleet at a custom edge read endpoint
export GS_EDGE_URL="https://edge.gitslice.internal"

# Or force direct gRPC reads (for local dev or air-gapped CI networks)
GS_DISABLE_EDGE_READ=1 gs init acme/app ./work-app
```

## 2. Direct disk streaming for large uncached uploads

When an engineer or agent pushes a large binary asset, test fixture, or warm build artifact (`> 4 MiB`) that is not already in the local object cache, writing a duplicate copy into the local cache before uploading wastes both disk I/O and SSD space.

Uncached workspace files larger than `4 MiB` now stream directly from disk during upload without creating a redundant intermediate cache copy. Small source files continue to flow through the shared copy-on-write object cache so repeated `gs init` checkouts stay instant.

## 3. A durable, multi-replica `gs land` queue

With queue-first `gs land`, developers and coding agents can enqueue a changeset (or an entire stack) and move on while Gitslice runs checks, performs AST merge when needed, and lands onto `refs/accounts/<account>/main`.

For single-instance deployments, an in-memory queue works until a server restart or rolling deploy drops in-flight queue state. The land queue is now **durable and multi-replica safe** across both PostgreSQL and MySQL/TiDB backends:

- **Survives restarts and rolling deploys:** Queued landings persist across server restarts and automatically resume in order once a replica comes back online.
- **Cluster-wide visibility:** Running `gs land --status`, `gs land --list`, or `gs land --cancel` returns consistent state regardless of which server replica handles your request.
- **Automatic cleanup:** Completed and canceled queue entries are pruned automatically after 30 days so self-hosted databases stay lean without manual maintenance.

```bash
# Enqueue a changeset and stream progress until merged
gs land --wait

# Check queue state from another terminal or agent session
gs land --status
gs land --list

# Remove a queued changeset before it lands
gs land --cancel <changeset-id>
```

## 4. Read-replica offloading for read-heavy self-hosted teams

In large monorepos with dozens of parallel agents browsing history, inspecting diffs, listing changesets, and hydrating warm caches, read traffic vastly outnumbers writes.

Self-hosted Gitslice servers now route pure read-only metadata queries (blobs, slices, changesets, reviews, issues, releases, and cache lookups) to a configured read replica while keeping every write transaction and read-your-write mutation strictly on the primary database. That lets self-hosted teams scale read capacity horizontally without risking stale state during `gs push` or `gs land`.

```callout
type: note
title: Honest trade-off for small deployments
body: If you self-host Gitslice for a small team on a single machine, you do not need an edge read endpoint or a database read replica — a single server with local disk and PostgreSQL or SQLite stays simpler and fast. Edge reads and read replicas are strictly opt-in for teams scaling out parallel agent fleets and CI runners.
```

## 5. Try it today

Upgrade to the latest `gs` CLI to pick up edge read support, direct large-file streaming, and queue-first `gs land`:

```bash
gs upgrade
gs init acme/app ./work-app && cd ./work-app
gs push --all -m "ship faster" --land
```

**Further reading:**
- [Self-Hosting Gitslice at Agent Scale](/blogs/self-hosting-agent-scale) — full benchmarks for 2,000 concurrent coding agents and 100 GiB monorepos.
- [Warm Build-Cache Slices: Turning 10-Minute Rust & 3-Minute Go Builds Into Seconds](/blogs/warm-build-cache-slices) — pair edge object reads with FastCDC warm build caches (`29.1x` faster Go builds, `24.8x` faster Rust builds).
- [Deleting 8 Config Files & `gs intent`](/blogs/simplifying-gitslice-for-humans-and-agents) — the companion CLI and `.gitslice/config.yaml` simplification wave.
- [Gitslice vs. Git Worktrees](/doc/vs-worktrees) — concrete trade-offs, benchmarks, and when plain Git is simpler.
- [Start Here](/doc/start) — install `gs` and land your first changeset alongside GitHub in under two minutes.
