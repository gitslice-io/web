---
title: "Stacked changes without Git branches: deep dive into Gitslice's workflow vs. Graphite, jj, and Sapling"
dek: A technical deep dive into how stacked changes work across branch-emulated, local-DAG, and
  server-native systems — and how Gitslice eliminates force-pushes, false merge conflicts, and
  O(N²) CI reruns when stacking changes with humans and coding agents.
date: 2026-12-29
readingMinutes: 11
category: Workflows
tags:
  - changesets
  - workflows
  - agents
keywords:
  - stack change
  - stacked changes
  - stacked changesets
  - stacked diffs
  - stacked PRs
  - stacked changes workflow
  - Graphite vs Jujutsu vs Sapling
  - Gitslice
  - branchless workflow
  - server-side restacking
  - AST merge
  - CI check reuse
  - land queue
  - coding agent workflows
imageAlt: "Technical deep dive into Gitslice's stacked changeset workflow compared to Graphite,
  Jujutsu, Sapling, GitButler, Gerrit, and chained GitHub PRs"
highlights:
  - Server-side DAG
  - AST-merged restack
  - Tree-hash CI reuse
---

Every team that grows past a handful of engineers eventually rediscovers **stacked changes** (also called *stacked diffs* or *stacked PRs*): instead of opening one 1,800-line pull request that sits unreviewed for days, you break the work into a chain of small, focused, dependent layers — schema first, service logic second, CLI or UI third — and keep building layer 3 while layer 1 is in review.

Coding agents make stacking even more important. An agent can draft a four-layer change in minutes, or run several stacks in parallel across a monorepo. At that pace, the bottleneck stops being typing code and becomes **restacking, reviewing, resolving conflicts, and running CI** across dependent layers.

Most stack tools today try to bolt stacking onto mutable Git branches and branch-based pull requests. That works up to a point, until force-pushes wipe approvals, rebasing layer 1 cascades conflict markers into layers 2–5, and merging the bottom PR forces CI to re-run from scratch on every layer above it.

This post is a technical deep dive into **how stacked changes actually work under the hood**, how the three major architectural models compare (**branch-emulated**, **local change-ID DAG**, and **server-native trunk + changeset DAG**), and how Gitslice solves the hardest edge cases natively.

```bash
# Create a 3-layer stack without naming a single branch
gs push -m "Add billing schema"
gs push --new -m "Implement invoice service"
gs push --new -m "Expose billing CLI commands"

# Inspect checks, approvals, revisions, and links across the stack, then enqueue landing
gs stack
gs land --wait
```

## 1. The three architectures of stacked changes

Almost every stacked-change tool falls into one of three underlying data models. Understanding which model a tool uses explains 90% of its ergonomics and failure modes:

```mermaid
flowchart TB
  subgraph B["1. Branch-Emulated (GitHub PRs, Graphite, GitButler)"]
    direction LR
    B1["branch: feat-1"] --> B2["branch: feat-2"] --> B3["branch: feat-3"]
    B3 -. "rebase + force-push N branches" .-> B1
  end

  subgraph L["2. Local Change-ID DAG (Jujutsu jj, Sapling sl, Gerrit)"]
    direction LR
    L1["change A (local)"] --> L2["change B (local)"] --> L3["change C (local)"]
    L3 -. "auto-rebase locally, then export to forge" .-> L1
  end

  subgraph S["3. Server-Native Changeset DAG (Gitslice)"]
    direction LR
    S0["trunk"] --> S1["cs_1 (v1, v2)"] --> S2["cs_2 (v1, v2)"] --> S3["cs_3 (v1)"]
    S3 -. "server restack + AST merge + tree-hash CI reuse" .-> S0
  end
```

1. **Branch-emulated stacks (Chained GitHub PRs, Graphite, GitButler):** Stacks are represented as a chain of named Git branches (`feat-1` → `feat-2` → `feat-3`) mapped 1:1 to pull requests on GitHub or GitLab. Tooling automates the `git rebase` + `git push --force-with-lease` choreography, and a cloud merge queue can keep stacks landing in order. Because the forge itself only sees branches and commit SHAs, history rewrites still mutate refs, force-pushes can invalidate approvals, and CI runs against rebased branch heads.
2. **Local change-ID DAGs (Jujutsu `jj`, Sapling `sl`, Gerrit):** Each logical change gets a durable identity independent of its commit hash. Editing an earlier change automatically rebases descendants locally — `jj` even stores conflict markers inside commits so rebases never block mid-operation. The seam appears at the remote boundary: unless your forge natively understands the same DAG (like Gerrit's `Change-Id` server or Meta's internal Phabricator/Sapling stack), you still have to project local changes back onto Git branches and pull requests for review and CI.
3. **Server-native trunk + changeset DAG (Gitslice):** There are no feature branches at all. Every layer is a first-class **changeset** targeting trunk, with an immutable sequence of revisions (`v1`, `v2`, `v3`, …) and explicit parent-child edges stored on the server. Restacking, reordering, approval carryover, AST merging, CI check reuse, and landing all operate directly on the same server-side graph.

## 2. How Gitslice's branchless stack model works

In Gitslice, a workspace is bound to a [slice](/doc/concepts) (the exact directory subtree you need) rather than a Git branch. You never invent branch names like `alice/billing-part-2-rebase-final` or run `git stash` to jump between layers.

### Pushing revisions vs. stacking child layers

- `gs push -m "Add billing schema"` creates a changeset (`v1`) when none is active, or uploads a new immutable revision (`v2`, `v3`, …) onto the active changeset.
- `gs push --new -m "Implement invoice service"` stacks a new child changeset directly on top of the active changeset's latest revision.
- `gs push --root -m "..."` starts an unrelated root changeset in the same workspace without stacking on your current draft.
- `gs push --sibling -m "..."` creates a parallel child off the same parent layer (useful when comparing two implementations or running two agents from a shared base).
- `--exclude <glob>` (repeatable) leaves local notes or scratch files out of any layer.

Because every revision is immutable (`v1`, `v2`, `v3`), editing layer 1 never destroys earlier review snapshots — reviewers can inspect exact revision interdiffs (`gs diff --from 1 --to 2 <cs>`) or compare overlapping paths against another open changeset (`gs diff --against <other-cs>`).

### Navigating and composing across workspaces

```bash
gs stack                                # titles, v1/v2 revisions, check tallies, approvals, and URLs
gs down | gs up                         # step one layer toward trunk or toward the tip
gs bottom | gs top                      # jump to the root or tip of the current path
gs switch <changeset>                   # jump directly to any changeset in the stack
gs cs diff [changeset]                  # diff only this layer against its parent changeset

# Cross-workspace & cross-stack composition
gs init --changeset <cs> ./work-child   # materialize an open changeset into a fresh workspace
gs move <cs-b> --onto <cs-a>            # reparent a subtree onto another open stack in the same slice
```

That cross-workspace composition (`gs init --changeset <cs>`) is especially useful for multi-agent and human-plus-agent workflows: one teammate or agent can land or iterate on the backend layer while a second workspace immediately builds the frontend or CLI layer on top of that open changeset — without pushing temporary branches or sharing a mutable checkout. Both eager checkouts (`gs init`), copy-on-write workspaces, and on-demand [lazy mounts](/doc/lazy) (`gs init --lazy`) switch layers cleanly without re-cloning.

## 3. Single-pass server restacking, AST merge, and guided conflicts

In branch-based tools, reshaping a stack — moving layer 3 below layer 2, or inserting a helper under layer 1 — requires mutating local branches one by one and force-pushing intermediate states.

Gitslice performs stack edits **on the server in a single topological pass**: it updates all parent-child links first, then restacks once from the lowest affected changeset upward. Intermediate states never mint throwaway revisions or fire duplicate CI runs.

```bash
gs move --down                          # swap the active changeset one step toward trunk
gs move --up                            # swap the active changeset one step toward the tip
gs move 97048df407 --before 3a18c204ef  # splice a changeset directly below another (even the root)
gs reorder 97048df407 3a18c204ef 8b4ee4 # rewrite an entire chain from base to top in one pass
gs insert --base 3a18c204ef -m "Extract currency rounding helper"
gs detach 8b4ee46085 -m "Follow-up CLI polish"
```

### Why server-side AST merge matters for stacks

Traditional three-way line merge produces constant false conflicts when you edit layer 1 of a stack: adding an import to the same block, appending a helper function at the bottom of a file, or inserting a neighboring JSON/YAML key causes layer 2's restack to halt even though both edits are semantically disjoint.

During server-side restacking and auto-merging, Gitslice runs **fail-safe semistructured AST merge across 48 language and format families** (configurable per folder in [`.gitslice/config.yaml`](/doc/config)). Disjoint imports, adjacent functions, and independent config keys reconcile cleanly in-process without blocking the stack — and if an AST merge fails post-merge syntax validation, it falls back cleanly to standard conflict markers rather than producing broken code. See our [AST merge deep dive](/blogs/ast-merge-for-coding-agents) for the full 66-scenario evaluation.

### Guided bottom-up conflict resolution

When two layers genuinely edit the same lines, cascading conflicts across layers 2, 3, 4, and 5 simultaneously is miserable. Gitslice stops each branch at the **first conflicted changeset** from the bottom up, leaving higher layers untouched until their base is clean:

```bash
$ gs down && $EDITOR acme/billing/invoice.go
$ gs push
updated 3a18c204ef v2
updated dependents: cs_8b4ee46085...
conflicts: 8b4ee46085
  //acme/billing/invoice.go
Resolve conflicts in the file(s) above, then run gs restack --continue.
```

Your workspace automatically switches to the conflicted layer with standard conflict markers written into the affected files. Fix the conflict, save, and resume:

```bash
$EDITOR acme/billing/invoice.go
gs restack --continue
```

`gs restack --continue` (alias for `gs update-dependents --continue`) verifies that no `<<<<<<<` / `=======` / `>>>>>>>` markers remain, uploads the resolved revision, and resumes restacking the remaining layers above it — either finishing cleanly or pausing at the next genuine conflict.

## 4. Solving the O(N²) CI tax: tree-hash check reuse and the land queue

For large teams and coding-agent fleets, the biggest hidden cost of stacked PRs is not typing `git rebase` — it is **wasted CI and serialized merge queues**.

Consider a 5-layer stack where every layer's CI takes 8 minutes:
- When layer 1 merges into `main`, layers 2, 3, 4, and 5 must be retargeted/rebased and re-tested (4 reruns).
- When layer 2 merges, layers 3, 4, and 5 re-run again (3 reruns).
- By the time layer 5 lands, you have paid for **1 + 2 + 3 + 4 + 5 = 15 CI runs** (2 hours of runner time) to test five layers whose combined code didn't change by a single byte after review.

```mermaid
flowchart LR
  subgraph L1["Layer 1 lands on main"]
    M1["main (commit C1)"] --> P2["Layer 2 auto-promotes onto C1"]
  end
  P2 --> H{"Resulting full-tree hash\n== previously tested hash?"}
  H -- "Yes (byte-for-byte identical)" --> R["Carry forward passing CI\n+ carry forward approvals\n(0s re-test)"]
  H -- "No (interleaved change)" --> T["Run affected checks\nvia land queue"]
```

```callout
type: benchmark
title: "Why Full-Tree Digest Reuse Is Safe"
body: "Every Gitslice changeset revision records a cryptographic digest of the **entire resulting repository tree**. When layer 1 lands and layer 2 promotes onto that exact commit with no other interleaved edits, layer 2's resulting tree is cryptographically identical to the tree CI already verified. Gitslice carries forward passing checks automatically — and **never** reuses failed or canceled runs, so retries always execute fresh."
```

Four properties work together when landing stacks in Gitslice:

1. **Approvals survive clean restacks.** Whenever a mechanical restack or base promotion merges cleanly without changing a layer's diff, reviewer approvals carry forward onto the new revision automatically. Reviewers can also approve an entire stack in one click with **Approve stack** in the web UI.
2. **Automatic child promotion on partial landings.** When layer 1 lands (from the CLI, the web UI, or another workspace), open children automatically advance onto the landed commit. Running `gs sync` moves your workspace straight onto layer 2 at the new base with no manual branch surgery.
3. **Durable land queue with per-path concurrency (`gs land`).** Running `gs land` (or `gs push --land`) enqueues your changeset on the server so it auto-merges as soon as required checks and approvals turn green — without blocking your terminal (add `--wait` to stream live check progress over real-time push events). Because Gitslice enforces concurrency per affected path rather than behind one global repo lock, independent stacks touching different directories land concurrently without invalidating each other's checks.
4. **Attached context per layer.** With `gs push --attach-conversation`, coding agents attach the scoped conversation transcript that produced each layer directly to its changeset, so human reviewers inspecting a 4-layer stack can see *why* each layer was structured the way it was.

## 5. Deep comparison: Gitslice vs. Graphite, Jujutsu, Sapling, GitButler, Gerrit, and GitHub

Each tool in the stacked-changes ecosystem optimizes for a different starting constraint. Here is how they compare across the six dimensions that matter in daily use:

```compare
title: Stacked Changes Workflow Architecture Comparison
columns: [Tool, Stack Model, Restack & Reorder, Conflict Handling, Approvals & CI on Land, Workspace & Multi-Agent Fit]
rows:
  - ["**GitHub (chained PRs)**", "Chained Git branches (`pr-2` targets `pr-1`)", "Manual `git rebase -i` + force-push each branch", "Stops mid-rebase; easy to drift across branches", "Force-push can dismiss reviews; full CI reruns on every retarget", "Full Git clone; 1 branch per worktree"]
  - ["**Graphite (`gt`)**", "Local Git branches synced 1:1 to GitHub PRs", "`gt reorder`, `gt restack`, `gt submit` (force-pushes branches)", "Guided local rebase per branch (`gt continue`)", "Stack-aware cloud merge queue reduces churn; GitHub CI still runs on branch heads", "Full Git clone; great for GitHub PR teams"]
  - ["**Jujutsu (`jj`)**", "Local change-ID DAG backed by Git storage", "Automatic instant local descendant rebase; `jj rebase`", "**First-class conflicts** stored inside commits; resolve in any order", "Pushes Git bookmarks/branches to forge; forge handles review & CI reruns", "Full local repo; best-in-class local Git UX"]
  - ["**Sapling (`sl`)**", "Smartlog commit DAG (Meta/Mercurial heritage)", "Automatic local restack (`sl restack`, `sl rebase`)", "Local conflict resolution + `sl rebase --continue`", "Native with Meta-style review; on GitHub uses stacked PR sync (`sl pr submit`)", "Supports sparse profiles & virtual FS on EdenFS/monorepos"]
  - ["**GitButler**", "Virtual branches applied simultaneously in one working tree", "Drag-and-drop / CLI split & reorder in local workspace", "Local virtual-branch lock/conflict tracking", "Pushes standard branches to GitHub/GitLab for review & CI", "Great for juggling parallel human edits in one local repo"]
  - ["**Gerrit**", "Independent commits linked by `Change-Id` footer", "Local `git rebase -i` + `git push HEAD:refs/for/main`", "Local rebase before re-uploading patchsets", "Server patchset history + interdiffs + submit queue; per-patchset CI", "Full Git clone; battle-tested for large commit-per-review teams"]
  - ["**Gitslice (`gs`)**", "Server-native changeset DAG on a single trunk (branchless)", "Single-pass server `gs reorder`, `gs move --before/--onto`, `gs insert`, `gs detach`", "Server **AST merge (48 langs)** + guided bottom-up pause (`gs restack --continue`)", "Clean-restack approval carryover + **full-tree digest CI reuse** + per-path land queue", "Scoped slices, 2s [lazy mounts](/doc/lazy), CoW caches, or zero-checkout MCP"]
```

### Key architectural differences up close

- **Versus Graphite (`gt`):** Graphite is the gold standard if your entire organization lives in GitHub PRs and wants a polished CLI + stack-aware merge queue on top of Git. The trade-off is that Graphite still has to work *within* Git branches and GitHub's PR model — every restack rewrites local branch history and force-pushes N refs, and GitHub doesn't have slice-scoped workspaces or server-native AST merge. Gitslice removes the branch layer altogether while still mirroring every landed commit cleanly to GitHub via [Git Mirrors](/doc/mirrors).
- **Versus Jujutsu (`jj`):** `jj` has the nicest local commit-graph ergonomics in the Git ecosystem — first-class conflict objects and automatic local descendant rebases are genuinely transformative for solo and local Git work. Where `jj` stops is the remote boundary: once you push bookmarks to GitHub, you're back in branch-based PR review and redundant CI runs. Gitslice brings branchless change-ID semantics all the way through the server, code review, CI check reuse, and the land queue.
- **Versus Sapling (`sl`) & Gerrit:** Both Sapling and Gerrit prove that real monorepo scale requires change identities divorced from branch names and immutable patchset revisions (`v1`, `v2`, …) with interdiffs. Gitslice adopts those same trunk-based principles, adds server-side AST merge and content-addressed tree-digest CI reuse, and packages scoped workspaces + MCP access specifically for modern human-and-agent teams without requiring custom corporate infrastructure.
- **Versus GitButler:** GitButler excels at letting a developer keep three unrelated threads of edits active in one local working directory before pushing branches to GitHub. Gitslice targets the multi-actor coordination problem: dozens of engineers and coding agents stacking, cross-stacking (`gs init --changeset`), reviewing, and landing changes concurrently against a shared trunk.

### When to pick which tool

- **Pick Graphite** if GitHub Pull Requests are your non-negotiable review UI and you want the smoothest stack experience on top of GitHub today.
- **Pick Jujutsu (`jj`)** if you want a dramatically better local Git client with first-class conflicts while keeping an unchanged Git/GitHub remote workflow.
- **Pick Gerrit** if your team already runs a commit-per-change Gerrit workflow (e.g. Android/Chromium-style repositories).
- **Pick Gitslice** if you want **branchless, server-native stacked changes** with AST-merged restacking, tree-identical CI reuse, per-path concurrent landing, scoped workspaces for coding agents, and automatic GitHub mirroring at the boundary.

## 6. Try a stacked changeset in two minutes

Stacked changesets are built into every Gitslice workspace with zero plugins or branch-naming rules:

```bash
curl -fsSL https://gitslice.io/install.sh | sh
gs init <account>/<slice> work && cd work

# Draft layer 1, stack layer 2 on top, inspect the stack, and enqueue landing
gs push -m "Step 1: add billing schema"
gs push --new -m "Step 2: implement invoice service"
gs stack
gs land --wait
```

```callout
type: tip
title: "Already using GitHub?"
body: "You don't have to migrate off GitHub to stack changes in Gitslice. Connect a repository with [Git Mirrors](/doc/mirrors), stack and land changesets in Gitslice with server-side restacking and CI reuse, and every landed commit mirrors automatically back to your GitHub repository."
```

Explore the [Stacked Changeset Concepts guide](/doc/concepts#stacked-changesets), [Git Users guide](/doc/git-users), [Automations & CI docs](/doc/automations), and [CLI Reference](/doc/cli) for every command and flag.

**Further reading:**
- [Gitslice vs. Git Worktrees](/doc/vs-worktrees) — side-by-side comparison of stacked changesets, parallel CI with tree-identical check reuse, benchmarks, and when plain Git is simpler.
- [Fail-Safe AST Merge Across 48 Languages in Pure Go](/blogs/ast-merge-for-coding-agents) — how server-side AST merge eliminates false line-level conflicts when restacking and landing concurrent stacks.
- [Fast Reads and a Durable Land Queue](/blogs/fast-reads-and-durable-land-queue) — how `gs land` decouples enqueueing from merging with per-path concurrency.
- [Attached Conversations for Changesets](/blogs/attached-conversations-for-changesets) — attaching coding-agent transcripts to every layer of a stack for faster review.
- [Warm Build-Cache Slices: Turning 10-Minute Rust & 3-Minute Go Builds Into Seconds](/blogs/warm-build-cache-slices) — FastCDC build-cache hydration for fresh stacked workspaces and CI runners.
- [Start Here](/doc/start) — install `gs` and land your first stacked changeset alongside GitHub in under two minutes.
