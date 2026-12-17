---
title: "We Built Gitslice in Gitslice: 200+ Commits a Week, 11 Disjoint Slices, Zero Worktree Sprawl"
dek: "What happens when humans and coding-agent swarms build a full VCS, web app, CLI, and reusable Go modules inside Gitslice itself? Real numbers from a week of dogfooding, parallel landing with zero push retries, and the exact rules that keep agents fast and safe."
date: 2026-12-12
category: Workflows
tags: [Workflows, Agents, Benchmarks]
keywords:
  - Gitslice dogfooding
  - coding agent workspaces
  - disjoint slices monorepo
  - parallel landing version control
  - APFS clonefile copy-on-write workspaces
  - hot file merge rules lww regenerate
  - Apple container CI runner
imageAlt: "We built Gitslice in Gitslice: 200+ weekly commits across 11 disjoint slices with CoW workspaces and zero push retries"
highlights:
  - "200+ Weekly Commits"
  - "11 Disjoint Slices"
  - "98.1% Less Disk"
---

The hardest test of source infrastructure for coding agents is living in it every day. Every line of Gitslice—the server, the `gs` CLI, the web app, the reusable Go modules, the agent plugins, and the release pipelines—is developed, reviewed, checked, and landed inside Gitslice itself, then mirrored continuously out to GitHub.

Here is what a week of building Gitslice inside Gitslice actually looks like, the concrete numbers behind it, and the workflow patterns any engineering team running coding agents can copy today.

```metrics
title: One Week of Building Gitslice in Gitslice (Dec 6 – Dec 12, 2026)
items:
  - label: Landed Commits (7 Days)
    value: "200+"
    detail: "99 commits (10,863 path edits) in gitslice/gitslice + 109 commits (7,300 path edits) in gitslice/web"
    accent: sky
  - label: Disjoint Public Slices
    value: "11"
    detail: "Scoped views over one global source graph with independent CI and releases"
    accent: emerald
  - label: CLI Releases Shipped
    value: "61"
    detail: "v0.4.0 through v0.4.52 — latest 6 cut directly from the narrow gitslice/cli slice"
    accent: violet
  - label: Local Workspace Overhead
    value: "36.5 MiB"
    detail: "98.1% less disk than full copies on macOS APFS CoW (Linux kernel 97,390-file benchmark)"
    accent: amber
```

## 1. Eleven Disjoint Slices Over One Source Graph

Traditional teams are stuck choosing between a monorepo (everyone pulls everything, every CI check fires on every push) and polyrepos (cross-cutting refactors break across N pull requests and release locks).

Gitslice resolves that tradeoff by letting you carve **disjoint slices** over one global source graph. Instead of handing an agent the entire repository when it only needs to fix a UI bug or cut a CLI release, you check out just the slice for that domain:

```mermaid
flowchart LR
  Graph["Global Source Graph (//gitslice)"]
  Graph --> Core["gitslice/core, vfs, client<br/>(Reusable Go modules)"]
  Graph --> Src["gitslice/gitslice<br/>(Server + CLI + E2E tests)"]
  Graph --> Narrow["gitslice/cli & gitslice/server<br/>(Narrow domain slices)"]
  Graph --> Web["gitslice/web<br/>(Web app, docs & blog)"]
  Graph --> Aux["gitslice/plugins, deploy, automations<br/>(Plugins, Helm & templates)"]
```

In practice, that means:

- **Faster agent context and builds:** An agent fixing a web tab bar checks out `gitslice/web` (688 files hydrated from local cache in ~1 second) and runs only web unit tests and the frontend build. It never waits on Go Postgres E2E suites.
- **Narrow native releases:** CLI releases (`v0.4.47` through `v0.4.52`) are cut directly from `gitslice/cli`, which contains only the CLI and its contracts—zero server or database dependencies.
- **Atomic cross-domain history:** Because every slice is a view over one global graph, changesets across `gitslice/gitslice` and `gitslice/web` share one linear history without submodule bumps or cross-repo sync scripts.

See [Concepts](/doc/concepts) for how slices, path boundaries, and visibility work.

## 2. Parallel Agent Workspaces Without Filling Your SSD

When ten coding agents run in parallel on a laptop or devbox, full Git clones and worktrees burn gigabytes of disk and minutes of checkout time.

In our day-to-day workflow, every task starts in a disposable CoW workspace (`gs init`) or a sub-second lazy mount (`gs init --lazy`), lands its changeset, and deletes the workspace when done:

```bash title=disposable-agent-workspace.sh
# Materialize an isolated workspace sharing 98% of disk blocks via APFS/XFS CoW
gs init gitslice/web ./work-fix-tabs

# Or mount a 100 GiB monorepo cold in ~200 ms on ~3 MiB of disk (cloud sandboxes / CI)
gs init --lazy orbit/monorepo /sandbox/work

# Snapshot before a speculative refactor, rewind or fork instantly
gs checkpoint -m "baseline green"
gs create --all -m "Tighten mobile tab spacing" --submit

# Clean up the disposable workspace once landed
gs workspace delete --force ./work-fix-tabs
```

```bar-chart
title: Disk Footprint per Workspace (97,390-File Linux Kernel, ~1.9 GiB Tree)
subtitle: Measured via dedicated APFS / XFS volume sync + df (lower is better)
scale: log
items:
  - label: Full copy + JSON metadata (macOS APFS)
    value: 1912
    display: "1,912 MiB"
    note: "3 checkouts consume 5.6 GiB"
  - label: Full copy + JSON metadata (Linux XFS)
    value: 1586
    display: "1,586 MiB"
    note: "Baseline full-tree copy"
  - label: gs init — Linux XFS FICLONE CoW
    value: 50
    display: "46–55 MiB"
    highlight: true
    note: "97% less disk, 5.2x faster spin-up"
  - label: gs init — macOS APFS clonefile CoW
    value: 36.5
    display: "36.5 MiB"
    highlight: true
    note: "98.1% less disk, zero FUSE, native FS reads"
  - label: gs init --lazy — FUSE mount (100 GiB repo)
    value: 3
    display: "~3 MiB"
    highlight: true
    note: "203 ms cold mount; streams only opened files"
```

Because local `gs init` uses native OS copy-on-write (`clonefile` on macOS, `FICLONE` on Linux XFS/Btrfs), compilers and test suites read at full native filesystem speed with no kernel extension and no FUSE overhead. See [Lazy Workspaces](/doc/lazy) and [Gitslice vs. Git Worktrees](/doc/vs-worktrees) for full details.

## 3. Parallel Landing and Hot-File Rules That Stop Merge Loops

Spinning up 16 coding agents is easy; landing their work without an endless rebase-and-push storm is the real bottleneck.

In Git, concurrent pushes to `main` race against each other—retries grow quadratically with agent count. In Gitslice, path-scoped admission lands disjoint changesets independently with **0 push retries**, and `.gitslice/merge.yaml` controls exactly what happens when two changesets touch the same hot file:

```yaml title=.gitslice/merge.yaml
version: 1
merge_on_submit: true
rules:
  - paths: ["go.sum", "**/go.sum"]
    merge: union

  - paths: ["**/pnpm-lock.yaml"]
    merge: recheck
    recheck: ["web-build"]
    recheck_on_base_change: true

  - paths: ["**/package-lock.json"]
    merge: regenerate:regen-lockfile
    command: "npm install --package-lock-only"

  - paths: [".agent/status.json"]
    merge: lww
```

Each rule addresses a specific multi-agent failure mode:

- **`merge: union`** merges additive line sets like `go.sum` without conflict markers.
- **`merge: recheck`** never blindly trusts a textually clean lockfile merge—it requires verification checks to pass on the post-merge tree.
- **`merge: regenerate`** starts from the landed base and runs your regenerator automatically (in CI or locally in `gs sync`) so lockfiles never land half-merged.
- **`merge: lww` (last-writer-wins)** resolves text, binary, add/add, and modify/delete races on shared agent state or metadata files by cleanly keeping the latest writer's version—zero conflict stalls for autonomous swarms.

```compare
title: 16 Concurrent Agents Landing at the Same Moment (Same-Disk Git Baseline)
columns: ["Scenario", "Git (Time & Retries)", "Gitslice (Time & Retries)"]
rows:
  - ["16 agents, disjoint files", "5.3 s · 120 push retries", "2.4 s · 0 retries"]
  - ["16 agents, same file (merge on submit)", "5.4 s · 120 push retries", "3.5 s · 0 retries"]
  - ["1,000 simultaneous agents end-to-end", "Serialized push bottleneck", "3.36 s · 297.9 commits/s · 0 errors"]
```

## 4. Local Runners With Docker, Podman, or Apple `container`

Every changeset in `gitslice/gitslice` and `gitslice/web` is verified by folder-scoped automations in `.gitslice/automations.yaml` running on connected `gs runner` daemons—including Go unit tests, Postgres E2E suites, frontend builds, and automated deploys on submit.

Runners now auto-detect **Docker**, **Podman**, and **Apple's native `container` CLI** on macOS Apple Silicon (running each check in its own lightweight Linux VM without Docker Desktop):

```bash title=runner-setup.sh
# Inspect auth, container runtime, disk headroom, and host toolchains
gs runner doctor

# Pin a specific runtime if you have more than one installed
gs runner install --name mac-ci --account acme --container-runtime container
gs runner install --name linux-ci --account acme --container-runtime podman
```

For coding agents that also execute headless tasks on events (`issue.labeled`, `changeset.updated`), runners can advertise local harnesses (`--agent-harness claude --agent-harness codex`) while high-risk actions pause cleanly for human approval via `gs decision` and the web notifications inbox. See [Runners](/doc/runners) and [Automations](/doc/automations).

## 5. Start in 30 Seconds: Hand Your Coding Agent One Prompt

You don't need a flag-day migration off GitHub to try this workflow. Keep GitHub as your source of truth with [Git Mirrors](/doc/mirrors) (`--mode follow --open-prs`), and hand your coding agent a single prompt to install `gs`, register an account under your email, and send you a claim link:

```text title=agent-install-prompt.txt
Read https://gitslice.io/llms.txt, install gs, and register yourself under my email.
```

```callout
type: tip
title: Try it on the live public slices
body: "Every slice mentioned in this post—gitslice/gitslice, gitslice/web, gitslice/cli, gitslice/core, gitslice/vfs, and gitslice/client—is publicly readable on gitslice.io. Run `gs init gitslice/cli ./gs-cli` or `gs init --lazy sandbox/linux ~/linux-demo` to measure CoW and lazy mount speed on your own machine."
```

Read the [Start Here guide](/doc), browse the [CLI Reference](/doc/cli), or check [Config Reference](/doc/config) for every `.gitslice/merge.yaml` and `.gitslice/automations.yaml` option.
