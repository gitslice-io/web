---
title: "Version-Control the Software Factory, Not Just the Source Code"
dek: "When coding agents ship changes every day, your CI checks, review policies, agent prompts, deploy runbooks, and audit loops are the real control plane. Here is why the entire software factory belongs in version control — with concrete examples in Gitslice."
date: 2026-12-30
readingMinutes: 10
category: Workflows
tags:
  - workflows
  - agents
  - governance
  - devops
keywords:
  - Gitslice
  - software factory
  - version control
  - workflows as code
  - coding agents
  - AI agent governance
  - autonomous engineering loops
  - ephemeral API keys
  - monorepo CI
  - least-privilege agents
imageAlt: "Version-controlling the entire software factory in Gitslice — unifying code, owners, CI checks, agent workflows, prompts, ledgers, and deploy runbooks under one auditable commit history"
highlights:
  - "Whole factory in VCS"
  - "Server-enforced write_paths"
  - "Auditable self-improvement"
---

For decades, engineering teams have treated version control as the home for application source code while leaving the **software factory** — review rules, CI pipelines, cron jobs, deploy scripts, agent prompts, and recurring operational audits — scattered across SaaS dashboards, wikis, secret admin panels, and ad-hoc cron servers.

When a human team merges five pull requests a day, a drifting dashboard is an annoyance. When coding agents open dozens of changesets a day — and autonomous loops audit security, architecture, docs, and open issues on a schedule — **the factory becomes your production control plane**.

If the factory lives outside version control, four things break immediately:

1. **You cannot diff behavioral drift.** When an autonomous agent starts making noisier edits on Wednesday than it made on Monday, nobody can run `gs log` on the prompt, workflow, or guardrail that changed.
2. **You cannot review or roll back factory changes safely.** A single misconfigured web-UI toggle can weaken branch protection, leak a secret to untrusted drafts, or saturate your runners — with no atomic revert alongside the code it broke.
3. **You cannot bound autonomous agents cleanly.** Without server-enforced, versioned policy on what an agent may edit and how many changesets it may open, "autonomous" quickly turns into "unpredictable."
4. **The factory cannot safely improve itself.** You want loops that catch regressions, refine prompts, and tighten CI — without ever being able to weaken their own review gates or grant themselves broader permissions.

In Gitslice, the entire software factory lives **inside the same version-controlled tree as your code** — reviewed through the same [changesets](/doc/concepts), validated by the same `gs validate` schema checks, and enforced from `main` on the server.

```mermaid
flowchart TB
  subgraph Scattered["Scattered Software Factory (Mutable & Opaque)"]
    direction LR
    S1["VCS Repo\n(App code only)"]
    S2["Forge UI Settings\n(Owners & branch rules)"]
    S3["External Cron / Bots\n(Unversioned prompts)"]
    S4["Deploy Dashboard\n(ClickOps runbooks)"]
    S1 -. "drifts from" .- S2
    S2 -. "drifts from" .- S3
    S3 -. "drifts from" .- S4
  end

  subgraph Unified["Version-Controlled Software Factory (Gitslice)"]
    direction LR
    U1["Application Code\nsrc/, web/, cli/"]
    U2["Policy & CI\n.gitslice/config.yaml"]
    U3["Workflows & Deploys\n.gitslice/workflows/*.yaml"]
    U4["Agent Prompts & State\nloops/prompts/*.md\nloops/*/state.json"]
    U1 --> U2 --> U3 --> U4
    U4 -. "changesets gated by main" .-> U1
  end
```

## 1. What belongs inside a version-controlled factory

Putting the factory in version control does not just mean checking in a CI YAML file. It means version-controlling every artifact that governs how code is checked, written, reviewed, improved, and shipped:

```text
//acme/
├── .gitslice/
│   ├── config.yaml                          # Account/folder owners, hooks, CI defaults & checks
│   └── workflows/
│       ├── daily-security-review.yaml       # Scheduled least-privilege security agent
│       ├── daily-issue-resolver.yaml        # Scheduled issue triage & fix agent
│       ├── daily-docs-consistency.yaml      # Docs, CLI & skill parity agent
│       ├── daily-architecture-audit.yaml    # Twice-weekly structural boundary audit
│       ├── daily-loop-review.yaml           # Meta-audit loop that tunes peer prompts
│       ├── deploy-server-vm.yaml            # Push-triggered blue/green deploy runbook
│       └── rollback-server-vm.yaml          # Manual rollback runbook
├── loops/
│   ├── prompts/                             # Versioned instructions (decoupled from permissions)
│   │   ├── daily-security-review.md
│   │   ├── daily-issue-resolver.md
│   │   └── daily-loop-review.md
│   ├── proposals/                           # Human-reviewable Tier 2 factory proposals
│   └── security-review/
│       ├── state.json                       # Machine-readable audit cursor & open findings
│       └── LAST_REPORT.md                   # Human-readable latest run summary
├── AGENTS.md                                # Scoped repository rules for humans & agents
└── src/
    ├── .gitslice/
    │   ├── config.yaml                      # Go checks, services, hooks & path owners
    │   └── Dockerfile                       # Reproducible CI build environment
    └── ...
```

Notice the structural split between **`.gitslice/`** (permissions, schedules, required checks, secrets, network allowlists) and **`loops/`** (prompts, state ledgers, reports, proposals). That directory boundary is what lets autonomous agents update their memory and refine peer prompts while remaining strictly locked out of changing their own security boundaries.

## 2. Policy, hooks, and CI checks as versioned code

Every folder in Gitslice can declare its own [`.gitslice/config.yaml`](/doc/config) with path owners, local pre-submit hooks, container defaults, database services, and required CI checks.

```yaml title="src/.gitslice/config.yaml"
version: 2

owners:
  - paths: ["**"]
    owners: ["platform-team"]
    require: 1

hooks:
  - name: format-go
    events: [pre-create, pre-modify]
    paths: ["**/*.go"]
    run: 'printf "%s\n" "$GS_CHANGED_FILES" | while IFS= read -r f; do [ -f "$f" ] && gofmt -w "$f"; done'
    autofix: true

defaults:
  runs_on: pool
  container:
    build:
      dockerfile: .gitslice/Dockerfile
      inputs: [go.mod, go.sum]
  timeout: "20m"
  check:
    local_ci: trusted

services:
  postgres:
    image: postgres:16
    env:
      POSTGRES_HOST_AUTH_METHOD: trust
    ready: "pg_isready -U postgres -h 127.0.0.1"

checks:
  gofmt:
    paths: ["**/*.go"]
    run: 'files="$(gofmt -l $(find . -name "*.go"))"; [ -z "$files" ]'

  test:
    paths: ["**/*.go", "**/go.mod", "**/go.sum"]
    run: "go test ./..."

  e2e-postgres:
    paths: ["**/*.go", "**/go.mod", "**/go.sum", "server/postgres/migrations/**"]
    services: [postgres]
    run: 'GITSLICE_TEST_DATABASE_URL="postgres://postgres@postgres:5432/postgres?sslmode=disable" go test -count=1 ./postgres'
```

Two properties make this fundamentally safer than UI-configured rules:

- **`main` is the trust root.** Owners, required checks, and secret allowances are evaluated from `main` — a changeset cannot delete a required check or add itself as an owner in the same patchset it wants to land. Changes to `.gitslice/**` itself trigger an explicit admin approval gate before secrets or privileged runs execute.
- **Exact path scoping saves real runner capacity.** Because every check declares explicit code globs (`**/*.go`, `migrations/**`), a documentation edit to `AGENTS.md` or `README.md` runs zero Go or database containers while still running doc/config validation.

## 3. Autonomous coding agents as versioned, least-privilege workflows

Most teams run autonomous agents from a developer laptop, a fragile GitHub Action with a broad personal access token, or a third-party SaaS UI where prompts and permissions drift invisibly.

In Gitslice [Workflows](/doc/workflows), an autonomous agent loop is a checked-in YAML file paired with a versioned `prompt_file` and a **server-enforced permission envelope**:

```yaml title=".gitslice/workflows/daily-issue-resolver.yaml"
version: 2
description: "Daily issue triage and resolution agent"
slice: acme/home
on:
  schedule:
    cron: "30 11 * * *"
    timezone: "America/Los_Angeles"
  manual:
    roles: [admin, writer]
concurrency:
  group: daily-issue-resolver
  scope: workflow
  policy: serial
timeout: 45m
runs_on:
  self_hosted: [automation-box]
  host_exec: true
agent:
  harness: agy
  model: gemini-4-neon-high
  role: writer
  write_paths:
    - "src/**"
    - "web/**"
    - "loops/issue-resolver/**"
  max_changesets: 2
  max_turns: 60
  env:
    GITSLICE_LOCAL_CI: "0"
  prompt_file: loops/prompts/daily-issue-resolver.md
```

When the schedule fires, Gitslice does not hand the agent a standing personal token:

1. **Ephemeral, attenuated credentials:** The server mints a single-run ephemeral API key scoped strictly to `slice: acme/home`, `role: writer`, `write_paths`, `max_changesets: 2`, and the run's timeout window.
2. **Server-side path enforcement:** Every `UpdateChangeset` call is checked by the server against `write_paths`. Even if a prompt injection or hallucination tells the agent to edit `.gitslice/config.yaml`, `ops/**`, or another slice, the server rejects the mutation with `PermissionDenied`.
3. **Automatic post-run revocation:** The moment the run completes, fails, or is canceled, the server immediately revokes the ephemeral API key.
4. **Full provenance by default:** Any changeset the agent opens automatically carries the workflow run link, the exact commit SHA of the prompt and workflow definition that ran, and the attached agent conversation transcript for human reviewers.

```bash
# Validate every workflow, config, and slice definition before landing
gs validate

# Inspect all scheduled and event-driven workflows in the account
gs workflow list --account acme

# Trigger a loop manually and stream live logs at zero polling overhead
gs workflow run daily-issue-resolver --account acme
gs workflow logs <run-id> --follow
```

## 4. Building a self-improving factory without losing control

Once your workflows, prompts, ledgers, and issues all live in the same repository, you can wire specialized loops into a **closed feedback cycle** — while keeping strict privilege boundaries between layers:

```mermaid
flowchart LR
  Audit["Specialized Loops\nsecurity · docs · architecture"] -->|"CI-gated fixes +\nstate.json ledgers"| Main["main\n(Trust Root)"]
  Main -->|"run logs + attached\ntranscripts"| Meta["Meta-Review Loop\ndaily-loop-review"]
  Meta -->|"Tier 1: refine peer\nloops/prompts/*.md"| Main
  Meta -->|"Tier 2: file bugs &\nloops/proposals/*.md"| Issues["Issue Tracker\n(gs issue)"]
  Issues -->|"claim + failing test\n+ Fixes #N"| Resolver["Issue Resolver\ndaily-issue-resolver"]
  Resolver -->|"verified changeset\n+ auto-close"| Main
```

We run this exact architecture on Gitslice itself. A few concrete results from our own production history show what happens when the factory is version-controlled:

- **Same-day closed-loop self-healing:** In one morning cycle, our `daily-loop-review` loop inspected peer run logs, identified two real workflow regressions (missing declared secrets failing silently instead of pre-launch, and errored check verdicts mapping to `not_started` in CLI readiness output), and filed tracked issues (`#22` and `#23`). One hour later, the scheduled `daily-issue-resolver` run claimed both issues, wrote failing `-race` regression tests across 10 Go files, landed the fix after full CI passed, and auto-closed both issues — triggering an automated production rollout.
- **Continuous security hardening with regression tests:** Our `daily-security-review` loop rotates across subsystems on a 7-day cycle, auditing recent commits against a versioned ledger (`loops/security-review/state.json`) and landing up to two bounded Critical/High fixes per day — catching real cross-tenant state isolation and runner-ownership bugs with `-race` tests before external users ever hit them.
- **Tuning the factory is just a normal PR:** When we reviewed our own automation efficiency and noticed our daily architecture audit was creating unnecessary rebase churn — and that Markdown updates to `cli/AGENTS.md` were triggering cross-OS macOS/Windows CI runs — fixing the factory took **two small, validated changesets**: changing `cron: "0 6 * * *"` to twice-weekly `cron: "0 6 * * 1,4"`, tightening path globs from `cli/**` to `cli/**/*.go`, and updating `loops/prompts/daily-issue-resolver.md` to fold ledger updates into fix changesets instead of landing separate bookkeeping commits.

Notice the critical safety invariant that makes `daily-loop-review` safe to run autonomously: its `write_paths` allows editing peer prompt files under `loops/prompts/` and writing proposals under `loops/proposals/`, while **forbidding** edits to its own prompt (`daily-loop-review.md`), `.gitslice/**`, `src/**`, or `ops/**`. It can suggest structural changes in `loops/proposals/*.md` and file bugs — humans decide whether to adopt them.

## 5. Version-controlled deploy and rollback runbooks

The factory does not stop at merge. Deploying and rolling back production belong in `.gitslice/workflows/` right beside the code and checks they serve:

```yaml title="src/.gitslice/workflows/deploy-server-vm.yaml"
version: 2
description: "Build and activate gitslice-server on prod-vm with automatic rollback on failed smoke probes"
on:
  push:
    refs: ["refs/accounts/acme/main"]
    paths: ["server/**", "contracts/**", "proto/**", "go.mod", "go.sum"]
  manual:
    roles: [admin]
concurrency:
  group: deploy-server-vm
  scope: workflow
  policy: serial
runs_on:
  self_hosted: [prod-vm]
  host_exec: true
bash:
  run: |
    set -euo pipefail
    /opt/gitslice/bin/build-and-activate.sh
```

```yaml title="ops/.gitslice/workflows/rollback-server-vm.yaml"
version: 2
description: "Roll back prod-vm blue/green slot to previous or specified release SHA"
on:
  manual:
    roles: [admin]
    confirm: "Roll back production API server to the selected release?"
    inputs:
      release:
        type: string
        default: "previous"
        description: "Target release SHA or 'previous'"
runs_on:
  self_hosted: [prod-vm]
  host_exec: true
bash:
  run: 'sudo -n /opt/gitslice/bin/rollback.sh "$INPUT_RELEASE"'
```

Because `ops/` itself has required CI checks in `ops/.gitslice/config.yaml`, even changes to `activate.sh` and `rollback.sh` — including automated smoke probes and rollback-on-probe-failure tests — are tested and reviewed before they ever touch production.

## 6. Dashboard-driven factory vs. version-controlled factory

```compare
title: "Operating a software factory: SaaS dashboards vs. version-controlled in Gitslice"
columns: ["Dimension", "Dashboard & ad-hoc bots", "Version-controlled in Gitslice"]
rows:
  - ["**Policy & CI changes**", "UI clicks with sparse audit logs", "Reviewed changesets with diffs, owners, and `gs validate`"]
  - ["**Rollback**", "Manual guesswork across multiple admin panels", "Single atomic commit revert across code, prompts, and workflows"]
  - ["**Agent permissions**", "Broad standing tokens shared across jobs", "Ephemeral per-run tokens with server-enforced `write_paths` & `max_changesets`"]
  - ["**Prompt evolution**", "Unversioned edits in external tools or env vars", "Checked-in `loops/prompts/*.md` with commit history & transcripts"]
  - ["**Self-modification risk**", "Bots with repo write access can weaken CI rules", "`main` trust root + `.gitslice/**` excluded from agent `write_paths`"]
  - ["**Deploy & rollback**", "Separate scripts or click-ops pipelines", "Versioned `.gitslice/workflows/` runbooks tested in CI"]
```

## 7. Four rules for keeping a versioned factory healthy

Running a version-controlled factory on our own codebase quickly surfaced four practical rules worth adopting from day one:

1. **Decouple prompt tuning from privilege escalation.** Keep agent instructions in `loops/prompts/*.md` and keep `write_paths`, `secrets`, `network`, and `runs_on` inside `.gitslice/workflows/*.yaml`. Never grant an agent write access to `.gitslice/**` or `ops/**`.
2. **Scope trigger globs tightly to avoid runner self-DoS.** Use explicit code globs (`**/*.go`, `migrations/**`) rather than broad `cli/**` or `server/**` globs so doc syncs and ledger updates never trigger heavy E2E or cross-OS matrices.
3. **Avoid bookkeeping-only commits when nothing changed.** Fold state ledger updates (`state.json`, `LAST_REPORT.md`) into the same changeset as the fix when an agent produces code, and exit cleanly without opening a changeset when a triage run finds no state change.
4. **Connect discovery loops to execution queues.** Audit ledgers grow fast if findings only live in JSON. Have security and reliability audits file high-severity unfixed items as real tracked issues (with daily caps) so your issue-resolver loop or engineering team actually burns the backlog down.

```callout
type: tip
title: Start version-controlling your factory today
body: Read the [Workflows & Checks guide](/doc/workflows), [Agents guide](/doc/agents), and [Config reference](/doc/config) to add `.gitslice/config.yaml` and your first scoped agent workflow — then run `gs validate` and `gs workflow list` to inspect your factory as code.
```
