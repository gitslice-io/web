---
title: "User-Uploaded Container CI — and How Gitslice Thinks About CI"
dek: Run your folder's .gitslice/Dockerfile against a clean copy-on-write snapshot of your workspace, upload verified results and logs with your patchset, and let reviewers approve or trigger Hosted CI in one click.
date: 2026-12-07
category: Automations
tags:
  - ci
  - automations
  - containers
keywords:
  - Gitslice
  - user-uploaded CI results
  - local container CI
  - reproducible workspaces
  - copy-on-write snapshot
  - .gitslice/Dockerfile
  - gs ci
  - folder automations
  - monorepo CI
  - trusted local checks
imageAlt: "Gitslice User-Uploaded Container CI: clean CoW workspace snapshots, .gitslice/Dockerfile execution, review policy, and one-click Hosted CI."
highlights:
  - ".gitslice/Dockerfile + clean CoW snapshot"
  - "local_ci: review"
  - "One-click Hosted CI"
---

Every engineer knows the dead time between finishing a change and landing it. You just ran the test suite locally. It passed. You upload your changeset — and then you wait five or ten minutes for remote CI to pull the same dependencies, compile the same code, and run the exact same tests again.

When teams try to shortcut that wait by trusting "I ran `pytest` on my laptop," things break fast. Local machines have stray environment variables, mismatched compiler versions, dirty caches, and different operating systems. Even when teams run tests inside Docker, mounting a live checkout read-write into the container still leaks untracked `.env` files, host `node_modules`, and stale build outputs into the run — and lets the container leave build artifacts and symlinks behind in your working tree. You trade wait time for broken `main`.

Gitslice solves **both halves** of local reproducibility — the container image **and** the workspace tree — for **user-uploaded container CI results**. Every folder standardizes on `<folder>/.gitslice/Dockerfile`, and every containerized `gs ci` run executes offline against a **clean copy-on-write snapshot** containing strictly your tracked and non-ignored workspace files: the exact same file tree a remote runner materializes from the server. When you run `gs create` or `gs modify`, Gitslice attaches those verified container results and their full logs directly to the patchset. By default (`local_ci: review`), trusted contributors skip redundant hosted CI auto-dispatch while reviewers inspect the full logs right on the changeset page and either approve immediately or click **Run on Hosted CI** for an independent remote run.

To understand why we designed user-uploaded CI this way — reproducible at both the container and workspace layers, explicit about trust boundaries, and flexible about review policy — it helps to step back and look at how Gitslice thinks about CI as a whole.

## 1. How Gitslice thinks about CI

Traditional CI treats a repository as one flat bucket: one global workflow folder at the root, one remote queue that re-runs everything on every push, and one binary assumption that your workstation can never produce trustworthy verification signal.

That model starts to crack in large repositories and falls apart completely when teams work with stacked changesets and dozens of parallel coding agents. Gitslice builds CI around five different principles:

```metrics
title: The five pillars of Gitslice CI
items:
  - label: Scope
    value: Per-folder
    detail: .gitslice/automations.yaml inherited by path
    accent: emerald
  - label: Reproducibility
    value: Image + Tree
    detail: Same Dockerfile & clean CoW snapshot locally and remotely
    accent: sky
  - label: Trust source
    value: Landed main
    detail: Policy, Dockerfile, and base overlap verified against main
    accent: amber
  - label: Redundancy
    value: Zero reruns
    detail: Reused on identical restacks, disjoint base moves & local runs
    accent: violet
```

1. **CI belongs next to the code it checks.** Every folder can declare its own `.gitslice/automations.yaml` and `.gitslice/Dockerfile`. Changes only trigger the automations covering the paths they actually touch, and subdirectories inherit ancestor rules automatically. See [Automations & CI](/doc/automations).
2. **One container and one clean workspace boundary for local and remote runs.** Matching the container image is only half of reproducibility; matching the *files* mounted into `/workspace` is the other half. Pairing `<folder>/.gitslice/Dockerfile` with an isolated copy-on-write snapshot of your Gitslice workspace makes "it passed locally" mean "it passed inside the team's pinned build image against the exact tree that `gs create` will upload."
3. **Trust boundaries always come from landed `main`.** A changeset should never be able to rewrite its own CI rules, weaken its own Dockerfile, smuggle in stale base assumptions, or silently exfiltrate repository secrets. Gitslice evaluates automation definitions, container digests, and base-commit drift against landed `main`.
4. **Never burn compute re-verifying identical work.** Re-running the entire test suite after an identical restack, a strictly path-disjoint base move, or an identical local container run wastes both minutes and money.
5. **Keep humans in control with clear provenance and escape hatches.** Reviewers should always know whether a check ran in a contributor's container or on Hosted CI — and teams need a clean, audited way to override a blocked check when an external CI provider goes down.

## 2. One container, one clean workspace tree

The foundation for reproducible checks in Gitslice combines two pieces that already live in your workspace: `<folder>/.gitslice/Dockerfile` and Gitslice's copy-on-write workspace snapshot.

Any `action.bash` automation in `<folder>/.gitslice/automations.yaml` that does not explicitly declare an `image:`, `build:`, or `runs_on:` target automatically uses `<folder>/.gitslice/Dockerfile` — both when you run `gs ci` on your workstation and when a remote runner executes the check.

```dockerfile title=web/.gitslice/Dockerfile
FROM node:22-bookworm-slim
RUN npm install -g pnpm@11.5.0 && rm -rf /root/.npm
WORKDIR /workspace
```

```yaml title=web/.gitslice/automations.yaml
version: 1
defaults:
  required: true
  local_ci: review
automations:
  test-web:
    on: [changeset.created, changeset.updated]
    paths: ["**"]
    action:
      bash:
        run: |
          pnpm install --frozen-lockfile
          TZ=UTC pnpm test
          pnpm run build
```

Because the toolchain lives in `.gitslice/Dockerfile`, you never maintain parallel setup scripts for developer laptops and remote runners. Update Node, Go, or Rust once, land it on `main`, and every developer, coding agent, and runner picks up the exact same environment.

Just as important is **what the container sees inside `/workspace`**. On a remote runner, `gs runner` materializes a fresh temporary directory containing only the patchset's exact file tree — nothing untracked, nothing `.gitignore`d. If local `gs ci` mounted your live working directory directly instead, two subtle failure modes would creep back in:

- **Untracked files leaking in:** a local `.env`, an old host-compiled binary, or a macOS `node_modules` directory could make tests pass locally while failing on `main`.
- **Container outputs leaking out:** build artifacts, temporary caches, or container-created symlinks written inside `/workspace` would pollute your live checkout and accidentally show up in `gs status` and `gs create`.

Because Gitslice workspaces already track a base snapshot, `.gitignore` rules, and copy-on-write file cloning ([APFS `clonefile` on macOS and `FICLONE` reflinks on Linux](/blogs/cow-shared-storage-workspaces)), every containerized `gs ci` check materializes a clean, isolated temporary snapshot in milliseconds — copying strictly your tracked and non-ignored workspace files, skipping `.gs/`, `.git/`, and untracked ignored paths — runs offline (`--network=none`) against that snapshot, and cleans it up automatically on exit. Your live workspace is never mutated, and local container CI sees the **exact same tree** Hosted CI would materialize.

## 3. Running locally and uploading results with `gs ci`

Day to day, reproducible local container CI fits into the exact workflow you already use.

Run checks locally before creating a changeset:

```bash
gs ci
gs create --all -m "web: tighten keyboard navigation in diff viewer"
```

When `gs ci` runs your folder checks inside `.gitslice/Dockerfile` against a clean workspace snapshot, it caches the verified containerized results keyed to the exact cryptographic fingerprint of your base commit and workspace edits. When you follow up with `gs create` (or `gs modify`), Gitslice detects the matching cached results and automatically uploads both the check outcomes and their full logs with the patchset.

Prefer to do both in a single command? Pass `--local-ci`:

```bash
gs create --all --local-ci -m "web: tighten keyboard navigation in diff viewer"
```

And if you want to skip attaching cached local results for a particular patchset and let Hosted CI run immediately, pass `--no-local-ci`:

```bash
gs modify --no-local-ci
```

If you edit a single line — or `gs sync` onto a different base commit — after running `gs ci`, the workspace fingerprint no longer matches, so stale cached results are never silently attached to a different diff.

**Sharing a local `gs runner` daemon automatically.** On workstations or agent boxes that already run [`gs runner start`](/doc/runners), `gs ci` automatically delegates containerized checks to your local runner over its user-private Unix domain socket (`~/.gitslice/runner-events.sock`), handing it the isolated snapshot directory. That keeps local and hosted runs on the exact same container runtime configuration, built image cache, and concurrency pool (`CheckSlots`) — preventing parallel coding agents and hosted jobs from fighting over CPU and RAM — while immediately canceling the container on `Ctrl-C` and falling back transparently to direct local container execution whenever no local runner is running.

## 4. Container-only acceptance and security boundaries

Accepting user-uploaded CI results only works if the boundaries are unambiguous. Gitslice enforces a strict set of rules before a local check result is allowed to satisfy a patchset or skip Hosted CI auto-dispatch:

```callout
type: warning
title: Container-only — host runs are never accepted
body: Only containerized runs executed inside `<folder>/.gitslice/Dockerfile` whose Dockerfile SHA-256 digest matches landed `main` can satisfy a check or skip Hosted CI. Running checks directly on your host OS is great for fast iteration, but host-mode runs are never accepted as uploaded CI results.
```

Beyond container enforcement and clean workspace isolation, Gitslice draws five hard lines on the server:

- **Trusted contributors only.** Only trusted slice writers and admins (or claimed coding agents controlled by a trusted member) can skip Hosted CI auto-dispatch with uploaded container results. External contributors always execute on Hosted CI, with maintainer approval required before any secret-bearing run.
- **Config and Dockerfile edits always run on Hosted CI.** If a patchset modifies `.gitslice/` configuration files or `.gitslice/Dockerfile` itself, Gitslice does not accept uploaded results for that patchset — Hosted CI runs automatically so container or policy changes are verified remotely.
- **Base-commit changes still respect the check's configuration.** If `main` advances between when you ran `gs ci` and when you upload, rebase, or submit, the server evaluates the check's own config (`paths:` triggers, folder scope, `working_dir`, `include:`, `build:` inputs, sensitive paths such as `go.mod` or `.gitslice/Dockerfile`, and `.gitslice/merge.yaml` `recheck_on_base_change` rules). Strictly disjoint upstream commits can safely carry over eligible `trusted`/`review` results without redundant reruns; any overlapping upstream change or Dockerfile update automatically rejects the stale local result and runs Hosted CI.
- **Secret-bearing checks always run on Hosted CI.** Any automation that references [folder secrets](/doc/secrets) never runs with secrets on a contributor's laptop and always dispatches to a trusted runner.
- **Targeted `runs_on:` checks stay on their runners.** Automations targeting dedicated hardware labels (such as GPUs or specific OS environments via `runs_on:`) always route to matching runners. See [Runners](/doc/runners).

## 5. Three policies: `review`, `trusted`, and `off`

Different teams — and even different folders inside the same monorepo — have different risk tolerances. You can configure `local_ci` once under `defaults:` or override it per automation in `.gitslice/automations.yaml`.

```compare
title: Local container CI policies in .gitslice/automations.yaml
columns: [Policy, Hosted CI auto-dispatch, What submit requires, Best for]
rows:
  - ["`review` (default)", "Skipped for trusted container uploads", "Independent reviewer approval OR a passing Hosted CI rerun", "Most repos: fast iteration with human or hosted verification before landing"]
  - ["`trusted`", "Skipped for trusted container uploads", "Trusted container upload satisfies the check directly", "Solo repos, rapid prototypes, or high-trust internal teams"]
  - ["`off`", "Always dispatched on Hosted CI", "Passing Hosted CI run (local uploads ignored)", "Release pipelines, compliance-sensitive paths, or strict remote-only checks"]
```

For example, a repo can default to `review` across the tree while requiring `off` for deployment checks:

```yaml title=.gitslice/automations.yaml
version: 1
defaults:
  required: true
  local_ci: review
automations:
  unit-tests:
    on: [changeset.created, changeset.updated]
    action:
      bash:
        run: go test ./...

  release-verify:
    local_ci: off
    on: [changeset.created, changeset.updated]
    action:
      bash:
        run: ./scripts/verify-release.sh
```

Here is how the default `review` flow works from clean local snapshot to landing:

```mermaid
flowchart LR
  A["gs ci<br/>Clean CoW snapshot + .gitslice/Dockerfile"] --> B["gs create / gs modify<br/>Uploads patchset + results + logs"]
  B --> C{"Matches main Dockerfile,<br/>base config & trusted author?"}
  C -- "No (or stale overlap / secrets / .gitslice edit)" --> D["Auto-dispatch Hosted CI"]
  C -- "Yes (local_ci: review)" --> E["Skip Hosted CI auto-dispatch<br/>Show User-uploaded badge & logs"]
  E --> F{"Reviewer choice"}
  F -- "Inspect logs & Approve" --> G["Ready to submit"]
  F -- "Click Run on Hosted CI" --> D
  D -- "Pass" --> G
```

Notice what `review` achieves: you stop burning hosted compute on every draft patchset while you iterate, yet no single person can self-approve a locally uploaded result into `main` without either another reviewer signing off or Hosted CI confirming the result.

## 6. What reviewers see in the web UI

Trusting uploaded results requires full visibility. We never hide where a check ran behind a generic green checkmark.

On the changeset detail page, every 1-to-1 automation and check renders as a single flat row with an amber **User-uploaded** provenance badge and the complete container stdout/stderr log expandable inline — no duplicate nested cards or redundant status pills.

At the top of the checks panel, a **User-uploaded** banner gives reviewers two immediate options:

- **Inspect and approve:** Open the uploaded logs, verify the test output alongside the diff, and approve the changeset — no extra CI wait required under `local_ci: review`.
- **Verify remotely in one click:** Click **Run on Hosted CI** on any individual check, or **Run all on Hosted CI** to dispatch the full set of checks to hosted runners. Once Hosted CI finishes, its remote result replaces the uploaded provenance status.

## 7. How this fits the rest of Gitslice CI

User-uploaded container CI is one piece of a broader effort to make CI feel instantaneous without compromising safety:

- **Zero wasted reruns on stacked changesets and disjoint base moves.** When you land the bottom of a stack or rebase onto a newer `main` whose commits do not touch your check's configured paths, build inputs, or sensitive files, Gitslice carries forward passing results (respecting `local_ci` and approval rules) instead of restarting CI from scratch.
- **Push-driven runner wakeups.** Whether you run your own hardware with [`gs runner start`](/doc/runners) or listen for check completions in an agent workflow with `gs runner start --events-only`, Gitslice wakes listeners immediately over push events instead of hammering APIs with polling loops.
- **Audited escape hatches for external outages.** Sometimes a third-party CI provider has an outage while a critical fix is waiting to land. Account admins can override a specific required check on the current patchset with an audit reason:

```bash
gs submit --override-check ci/external-lint --override-reason "GitHub Actions outage #142; verified locally in container"
```

Or record an override on a specific check before submitting:

```bash
gs cs check cs_abc123 ci/external-lint --status pass --override --reason "External runner outage"
```

Good CI should protect `main`, not tax every edit with duplicate waiting. Put your build environment in `<folder>/.gitslice/Dockerfile`, let Gitslice run `gs ci` against a clean copy-on-write snapshot of your workspace, and let the server handle provenance, base-change rules, and hosted verification only when it actually adds signal.

Explore the full configuration schema in the [Config Reference](/doc/config), read the [Automations & CI guide](/doc/automations), or check the [CLI Reference](/doc/cli) for all `gs ci` and `gs create` flags.
