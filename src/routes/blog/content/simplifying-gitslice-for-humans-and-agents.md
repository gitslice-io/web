---
title: "Deleting 8 Config Files & gs intent: How We Simplified Gitslice for Humans and Agents"
dek: "Single-path slices now check out flat at ./, eight separate .gitslice/*.yaml files collapse into one .gitslice/config.yaml, and gs push + queue-first gs land replace create/modify/submit."
date: "2026-12-16"
category: "Workflows"
tags:
  - "Developer Experience"
  - "Coding Agents"
  - "CLI"
keywords:
  - "Gitslice"
  - "gitslice config.yaml"
  - "gs push gs land"
  - "flat workspace checkout"
  - "coding agents version control"
  - "git worktree alternative"
  - "monorepo cli workflow"
imageAlt: "Gitslice simplification summary showing flat workspaces, one .gitslice/config.yaml file, gs push and gs land, and implicit overlap warnings."
highlights:
  - "8 YAML files -> 1 config.yaml"
  - "Flat ./ single-path checkouts"
  - "gs push + queue-first gs land"
---

Most developer tools accumulate ceremony as they grow. Every capability adds another YAML file to remember, another CLI verb to explain in onboarding docs, and another pre-flight command to teach your coding agents.

Over the past few releases we went in the opposite direction. Instead of adding new flags on top of old abstractions, we simplified Gitslice's day-to-day surface across workspaces, config, landing, and agent onboarding — keeping the underlying storage, AST merge, and CI guarantees intact while cutting the concepts a developer or coding agent has to carry in its head.

```metrics
title: What changed in the simplified workflow
items:
  - label: Repo config files
    value: "8 -> 1"
    detail: "Unified .gitslice/config.yaml (optional split automations)"
    accent: emerald
  - label: Daily CLI verbs
    value: "gs push / gs land"
    detail: "Replaces create/modify/submit as the primary flow"
    accent: sky
  - label: Single-path layout
    value: "Flat at ./"
    detail: "No extra account/folder nesting by default"
    accent: violet
  - label: Pre-edit coordination
    value: "Implicit"
    detail: "Automatic draft overlap warnings replace gs intent"
    accent: amber
```

## 1. Flat single-path workspaces by default

Previously, initializing a single-path slice such as `acme:payments` placed your files at `./acme/services/payments/...` inside the workspace directory. That mirrored the global graph path cleanly, but it meant every human opening an editor and every coding agent running tests had to `cd` through extra prefix directories first.

Single-path slices now project files **flat at the workspace root (`./`)** by default:

```bash
gs init acme:payments ./work-payments
cd ./work-payments
ls
# charge.go  charge_test.go  go.mod  .gitslice/
```

Multi-path slices keep their full account-rooted paths automatically so files from different directories never collide. If a script or monorepo build expects the legacy nested layout on a single-path slice, pass `--preserve-root`:

```bash
gs init --preserve-root acme:payments ./work-payments
```

`gs init` also auto-sizes new checkouts: small and medium slices use a fast copy-on-write checkout from the shared local cache (`--eager`), while very large slices automatically switch to a unified on-demand mount (`--lazy`, backed by local NFSv3 on macOS and FUSE 3 on Linux). You can still force either mode explicitly with `--eager` or `--lazy`. See [Lazy Workspaces](/doc/lazy) for mount options.

## 2. Two daily verbs: `gs push` and queue-first `gs land`

In Git, developers already have strong muscle memory around pushing edits and merging when checks go green. Making users remember separate verbs for opening a changeset (`create`), uploading a revision (`modify`), and publishing (`submit`) added friction — especially for coding agents writing shell commands from memory.

The primary workflow is now two commands:

```bash
# 1. Push local edits: opens a changeset (v1), or uploads v2/v3 onto the active draft
gs push -m "payments: retry transient declined charges"

# 2. Stack a dependent child changeset in the same workspace
gs push --new -m "payments: add idempotency test coverage"

# 3. Enqueue landing and wait until checks, AST merge, and publish finish
gs land --wait
```

You can also combine both steps when you are ready to ship immediately:

```bash
gs push --all --if-changed -m "payments: retry transient declined charges" --land
```

Revisions now display clean `v1`, `v2`, `v3` labels instead of internal patchset numbering, and `gs land` is queue-first: inspect or manage queued landings anytime with `gs land --status`, `gs land --list`, and `gs land --cancel`. Existing scripts using `gs create`, `gs modify`, and `gs submit` continue to work as compatibility aliases.

## 3. One `.gitslice/config.yaml` instead of eight YAML files

Gitslice previously split repository configuration across up to eight separate files under `.gitslice/`: `automations.yaml`, `checks.yaml`, `owners.yaml`, `merge.yaml`, `cache.yaml`, `hooks.yaml`, `agent.yaml`, and `schemas.yaml`. That was clean internally, but annoying when setting up a new repository or asking an agent to inspect repo policy.

All repository configuration now lives in one file — `.gitslice/config.yaml` — with optional split files under `.gitslice/automations/*.yaml` if a large repo wants per-workflow files:

```yaml title=.gitslice/config.yaml
checks:
  unit-tests:
    image: golang:1.25
    run: go test ./...
    runs_on: [linux-x64]

cache:
  mounts:
    - name: gocache
      path: .gocache

merge:
  rules:
    - path: go.sum
      strategy: lockfile

owners:
  - paths: [".gitslice/**"]
    approvers: ["@platform-team"]
```

Runner targeting is simpler too: `runs_on` now uses plain runner labels (such as `runs_on: [linux-x64]` or `runs_on: [prod-vm]`) scoped to the account instead of `@account/group` syntax. See the [Config Reference](/doc/config) and [Runners guide](/doc/runners) for the complete schema.

## 4. Implicit draft overlap warnings replace `gs intent`

Earlier versions of Gitslice included explicit `gs intent` commands so parallel agents could declare which files they planned to touch before editing. In practice, explicit declarations drifted whenever an agent discovered it also needed to update a shared helper or test fixture — and asking every agent to manage a lock protocol before writing code added extra turns and tool calls.

We removed `gs intent` and replaced it with **implicit draft-changeset overlap warnings**. Whenever you run `gs diff`, `gs push`, or MCP `validate_changeset`, Gitslice checks open draft changesets on the same slice and warns immediately if another human or agent is already modifying the same paths — with zero extra commands to remember.

## 5. Account-owned agent enrollment

Onboarding a coding agent into a team account is now a single command with least-privilege path bounds and expiry built in:

```bash
gs agent enroll \
  --account acme \
  --name fix-bot \
  --role contributor \
  --slice acme:payments \
  --write-path "services/payments/**" \
  --max-changesets 5 \
  --expires 720h
```

Enrolled agents belong directly to the account, follow slice permissions and owner gates, and can be audited or revoked centrally without juggling personal API tokens. See the [Agents guide](/doc/agents) for details.

```compare
title: Before vs. after the simplification wave
columns:
  - Workflow area
  - Before
  - Now
rows:
  - - Single-path checkout
    - Nested under <account>/<dir>/
    - Flat at ./ (--preserve-root opt-out)
  - - Daily push & merge
    - gs create, gs modify, gs submit
    - gs push (v1/v2) and queue-first gs land
  - - Repo configuration
    - Up to 8 .gitslice/*.yaml files
    - Single .gitslice/config.yaml
  - - Runner targeting
    - "@account/group or label syntax"
    - Label-only runs_on: [label]
  - - Parallel edit awareness
    - Manual gs intent declarations
    - Automatic draft overlap warnings in gs diff / gs push
  - - Large vs. small init
    - Choose eager vs. --lazy manually
    - Auto-sized gs init (--eager / --lazy overrides)
```

## 6. When plain Git is still simpler

Simplifying Gitslice does not change our honest boundary with Git: if you have a small repository, work strictly offline, or only juggle one or two independent local branches, plain Git and `git worktree` require zero server setup and remain simpler. Gitslice is built for the point where stacked changesets, multi-minute CI, warm build caches, and parallel coding agents turn local branches into a daily tax.

**Further reading:**
- [Start Here](/doc/start) — install `gs` and land your first changeset alongside GitHub in under two minutes.
- [Gitslice vs. Git Worktrees](/doc/vs-worktrees) — side-by-side comparison of Git branches, `git worktree`, and Gitslice workspaces.
- [Config Reference](/doc/config) — full schema for `.gitslice/config.yaml`.
- [Stacked Changesets Without Branches](/blogs/stacked-changesets) — how server-side restacking and tree-identical CI reuse work with `gs push` and `gs land`.
- [Coding Agents in Large Codebases](/blogs/agent-harnesses-in-large-codebases) — pairing scoped slices, ancestor guides, and least-privilege agent enrollment.
