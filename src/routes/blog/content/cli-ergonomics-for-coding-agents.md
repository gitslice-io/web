---
title: "Designing CLI Output for Coding Agents: Failure-Only Logs, Readiness Checklists, and One-Step Recovery"
dek: "How Gitslice's new CLI flags—gs auto logs --failures, unified readiness checklists with fix: commands, gs land --wait, gs auto rerun --reland, and slice-level hook trust—cut wasted agent tokens and retry loops."
date: "2026-12-17"
category: "Agents"
tags:
  - "Coding Agents"
  - "CLI"
  - "Developer Experience"
keywords:
  - "Gitslice"
  - "coding agents cli"
  - "gs auto logs failures"
  - "gs land wait"
  - "ci log filtering for ai agents"
  - "slice hook trust"
  - "monorepo agent workflow"
imageAlt: "Gitslice CLI ergonomics for coding agents showing failure-only CI logs, unified readiness checklists with fix commands, and one-step flaky-check recovery."
highlights:
  - "gs auto logs --failures"
  - "Unified readiness + fix: hints"
  - "gs land --retry-failed"
---

Most version-control CLIs were designed for a human skimming terminal output—not a coding agent paying for every line in its context window. When an agent hits a red check or a blocked changeset, three things usually go wrong: it dumps 4,000 lines of passing test output into context to find a 10-line failure, it guesses which approval or secret gate is blocking submission, or it burns extra turns juggling opaque CI run IDs just to retry a flake.

We just shipped a focused set of CLI ergonomics improvements across `gs cs`, `gs land`, `gs auto`, and `gs hooks` to make the inner loop fast, predictable, and token-efficient for both humans and coding agents.

```metrics
title: New agent-friendly CLI workflows
items:
  - label: Failure-only CI logs
    value: "--failures"
    detail: "Strips INFO/DEBUG/PASS noise and prints failing stanzas"
    accent: emerald
  - label: Compact JSON
    value: "--brief"
    detail: "Omits full file_edits and read/write sets while keeping changed_paths"
    accent: sky
  - label: Flaky-check recovery
    value: "--retry-failed"
    detail: "Reruns failed checks and re-queues gs land in one command"
    accent: amber
```

## 1. Unified readiness checklists with exact `fix:` commands

Previously, figuring out *why* a changeset could not land meant cross-referencing required checks, approval rules, external-contributor CI gates, and base-commit conflicts across multiple commands.

Now `gs cs status`, `gs cs show`, and `gs cs explain` share one unified readiness view. Every required check is printed with a canonical state (`passed`, `failed`, `running`, or `not started`) plus concrete reasons when a run is blocked—such as an external patchset waiting for `gs auto approve-ci`, a sensitive `.gitslice/` or `Dockerfile` edit waiting for `gs auto allow`, a missing secret, or an offline CI runner.

At the bottom, Gitslice emits a deduplicated, numbered blocker list with exact one-line `fix:` remediation commands:

```bash
gs cs explain <changeset-id>
```

For scripts and coding agents consuming `--json`, `gs cs show` also adds two payload-shrinking flags:

- `--no-edits`: omits `patchsets[].file_edits` and `coverage` while keeping metadata and readiness.
- `--brief`: additionally omits `path_bases`, `read_set`, and `write_set` while preserving `patchsets[].changed_paths` and the full `readiness` object.

```bash
gs cs show <changeset-id> --brief --json
```

## 2. Failure-only CI logs with `gs auto logs --failures`

Dumping a full CI build log into an agent's context window is one of the fastest ways to waste tokens and degrade reasoning quality.

`gs auto logs` now supports `--failures` (alongside `--tail <N>`, `--grep`, `--context`, and `--json`) for both automation runs and check runs. Instead of streaming thousands of `PASS` or `INFO` lines, `--failures` extracts the failing test, compiler error, panic, or data-race stanzas directly:

```bash
gs auto logs --changeset <changeset-id> --failures
gs auto logs <run-id> --failures --context 5
```

```callout
type: tip
title: Works without a local workspace
body: You can inspect readiness, pull failure-only logs, and rerun failed checks from anywhere by passing `--changeset <id>`—no need to `cd` into a checkout first.
```

## 3. Unified `gs land --wait` and one-step flaky-check recovery

Landing and watching semantics are now consistent across `gs land`, `gs push --land`, and `gs submit`:

- `gs land` and `gs push --land` default to fast enqueue (explicitly `--no-watch`), returning immediately once the changeset is queued.
- Passing `--wait` or an explicit `--watch-timeout` (for example, `gs land <id> --watch-timeout 25m`) streams live check transitions until the changeset lands or is evicted, surfaces offline CI daemons immediately, and prints failing check log tails on eviction.

When a flaky test evicts a changeset, you no longer need to look up opaque `run_...` IDs or chain separate rerun and submit commands:

```bash
# Rerun all failed checks on a changeset and re-queue for landing
gs auto rerun --changeset <changeset-id> --failed --reland --wait

# Or retry failed checks directly from gs land before enqueueing
gs land <changeset-id> --retry-failed --wait
```

You can also target a single check or automation by basename or trailing path suffix (such as `test` or `src/test`), and Gitslice deduplicates check runs linked to automation runs so `--failed` never triggers redundant work.

## 4. Ephemeral-workspace ergonomics: `gs cs apply`, slice-level hook trust, and compact overlaps

Parallel coding agents spin up and tear down fresh workspaces constantly. Three smaller upgrades remove recurring friction in ephemeral checkouts:

```compare
title: Ephemeral-workspace friction before vs. after
columns: [Workflow, Before, Now]
rows:
  - ["**Applying a draft locally**", "Manual patch export or checkout switching", "`gs cs apply <id>` applies atomically (`--3way` for conflict markers)"]
  - ["**Local hooks in fresh workspaces**", "Re-prompted for hook trust on every new workspace dir", "`gs hooks trust --slice <account/slice>` trusts the landed SHA-256 config hash across fresh checkouts"]
  - ["**Peer overlap warnings**", "Verbose multi-line dump per overlapping draft", "Single compact summary line by default (`--verbose` for full list)"]
```

Slice-level hook trust stays strictly fail-closed: Gitslice records the SHA-256 hash of the landed `.gitslice/config.yaml` hook definitions. Fresh workspaces automatically trust unchanged hooks without nagging, while any change to a hook config—or any unlanded local edit—still refuses execution until explicitly reviewed and trusted.

## 5. Try it today

All commands and flags are documented in the [CLI Reference](/doc/cli), [Automations & CI Guide](/doc/automations), and [Configuration Reference](/doc/config).

**Further reading:**
- [Deleting 8 Config Files & `gs intent`: How We Simplified Gitslice for Humans and Agents](/blogs/simplifying-gitslice-for-humans-and-agents) — flat `./` workspaces, unified `.gitslice/config.yaml`, and `gs push` + `gs land`.
- [Faster Cold Checkouts, Zero-Egress Edge Reads, and a Durable Land Queue](/blogs/fast-reads-and-durable-land-queue) — how `gs land` and cold workspace reads scale across hundreds of concurrent agents.
- [Warm Build-Cache Slices](/blogs/warm-build-cache-slices) — 29.1x faster Go builds and 24.8x faster Rust builds for ephemeral agent workspaces.
- [Gitslice vs. Git Worktrees](/doc/vs-worktrees) — concrete trade-offs, benchmarks, and when plain Git is simpler.
