---
title: "User-Uploaded Container CI — and How Gitslice Thinks About CI"
dek: Run your folder's .gitslice/Dockerfile locally with gs ci, upload verified results and logs with your patchset, and let reviewers approve or trigger Hosted CI in one click.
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
  - .gitslice/Dockerfile
  - gs ci
  - folder automations
  - monorepo CI
  - trusted local checks
imageAlt: "Gitslice User-Uploaded Container CI: local .gitslice/Dockerfile execution, review policy, and one-click Hosted CI."
highlights:
  - ".gitslice/Dockerfile"
  - "local_ci: review"
  - "One-click Hosted CI"
---

Every engineer knows the dead time between finishing a change and landing it. You just ran the test suite locally. It passed. You upload your changeset — and then you wait five or ten minutes for remote CI to pull the same dependencies, compile the same code, and run the exact same tests again.

When teams try to shortcut that wait by trusting "I ran `pytest` on my laptop," things break fast. Local machines have stray environment variables, mismatched compiler versions, dirty caches, and different operating systems. You trade wait time for broken `main`.

Gitslice now supports **user-uploaded container CI results** built around a simple standard: `<folder>/.gitslice/Dockerfile`. When you run `gs ci` locally, your checks execute inside the exact same container image that hosted runners use. When you run `gs create` or `gs modify`, Gitslice attaches those verified container results and their full logs directly to the patchset. By default (`local_ci: review`), trusted contributors skip redundant hosted CI auto-dispatch while reviewers can inspect the full logs right on the changeset page and either approve immediately or click **Run on Hosted CI** for an independent remote run.

To understand why we designed user-uploaded CI this way — strict about containers, explicit about trust boundaries, and flexible about review policy — it helps to step back and look at how Gitslice thinks about CI as a whole.

## 1. How Gitslice thinks about CI

Traditional CI treats a repository as one flat bucket: one global workflow folder at the root, one remote queue that re-runs everything on every push, and one binary assumption that your workstation can never be trusted to produce useful verification signal.

That model starts to crack in large repositories and falls apart completely when teams work with stacked changesets and dozens of parallel coding agents. Gitslice builds CI around five different principles:

```metrics
title: The five pillars of Gitslice CI
items:
  - label: Scope
    value: Per-folder
    detail: .gitslice/automations.yaml inherited by path
    accent: emerald
  - label: Environment
    value: 1 Dockerfile
    detail: Same container locally and on hosted runners
    accent: sky
  - label: Trust source
    value: Landed main
    detail: Policy and Dockerfile verified against main
    accent: amber
  - label: Redundancy
    value: Zero reruns
    detail: Reused on identical restacks & verified local runs
    accent: violet
```

1. **CI belongs next to the code it checks.** Every folder can declare its own `.gitslice/automations.yaml` and `.gitslice/Dockerfile`. Changes only trigger the automations covering the paths they actually touch, and subdirectories inherit ancestor rules automatically. See [Automations & CI](/doc/automations).
2. **One container definition for local and remote runs.** If local checks and hosted CI do not share a reproducible container boundary, local results are just anecdotes. Standardizing on `<folder>/.gitslice/Dockerfile` makes "it passed locally" mean "it passed inside the team's pinned build image."
3. **Trust boundaries always come from landed `main`.** A changeset should never be able to rewrite its own CI rules, weaken its own Dockerfile, or silently exfiltrate repository secrets. Gitslice evaluates automation definitions and container digests against landed `main`.
4. **Never burn compute re-verifying identical work.** Re-running the entire test suite after a clean restack or immediately after an identical local container run wastes both minutes and money.
5. **Keep humans in control with clear provenance and escape hatches.** Reviewers should always know whether a check ran on a contributor's container or on Hosted CI — and teams need a clean, audited way to override a blocked check when an external CI provider goes down.

## 2. One container: `.gitslice/Dockerfile`

The foundation for portable checks in Gitslice is a single file placed alongside your automation config: `<folder>/.gitslice/Dockerfile`.

Any `action.bash` automation in `<folder>/.gitslice/automations.yaml` that does not explicitly declare an `image:`, `build:`, or `runs_on:` target automatically uses `<folder>/.gitslice/Dockerfile` — both when you run `gs ci` on your laptop and when a remote runner executes the check.

```dockerfile title=web/.gitslice/Dockerfile
FROM node:22-bookworm-slim
RUN corepack enable && corepack prepare pnpm@10.6.5 --activate
WORKDIR /workspace
```

```yaml title=web/.gitslice/automations.yaml
version: 1
defaults:
  local_ci: review
automations:
  - name: test-web
    on:
      - changeset.created
      - changeset.updated
    paths: ["web/**"]
    action:
      bash:
        script: |
          cd web
          pnpm install --frozen-lockfile
          TZ=UTC pnpm test
          pnpm run build
```

Because the runtime environment lives in the folder's `Dockerfile`, you do not have to maintain parallel setup scripts for developer laptops and remote runners. Update the Node, Go, or Rust toolchain in `.gitslice/Dockerfile` once, land it on `main`, and every developer, coding agent, and runner picks up the exact same environment.

## 3. Running locally and uploading results with `gs ci`

Day to day, uploading local container results fits into the exact workflow you already use.

Run checks locally before creating a changeset:

```bash
gs ci
gs create --all -m "web: tighten keyboard navigation in diff viewer"
```

When `gs ci` runs your folder checks inside `.gitslice/Dockerfile`, it caches the verified containerized results keyed to the exact fingerprint of your workspace edits. When you follow up with `gs create` (or `gs modify`), Gitslice detects the matching cached results and automatically uploads both the check outcomes and their full logs with the patchset.

Prefer to do both in a single command? Pass `--local-ci`:

```bash
gs create --all --local-ci -m "web: tighten keyboard navigation in diff viewer"
```

And if you want to skip attaching cached local results for a particular patchset and let Hosted CI run immediately, pass `--no-local-ci`:

```bash
gs modify --no-local-ci
```

If you edit a single line after running `gs ci`, the workspace fingerprint no longer matches — stale cached results are never silently attached to a different diff.

## 4. Container-only acceptance and security boundaries

Accepting user-uploaded CI results only works if the boundaries are unambiguous. Gitslice enforces a strict set of rules before a local check result is allowed to satisfy a patchset or skip Hosted CI auto-dispatch:

```callout
type: warning
title: Container-only — host runs are never accepted
body: Only containerized runs executed inside `<folder>/.gitslice/Dockerfile` whose Dockerfile SHA-256 digest matches landed `main` can satisfy a check or skip Hosted CI. Running checks directly on your host OS is great for fast iteration, but host-mode runs are never accepted as uploaded CI results.
```

Beyond container enforcement, Gitslice draws four hard lines:

- **Trusted contributors only.** Only trusted slice writers and admins (or claimed coding agents controlled by a trusted member) can skip Hosted CI auto-dispatch with uploaded container results. External contributors always execute on Hosted CI, with maintainer approval required before any secret-bearing run.
- **Config and Dockerfile edits always run on Hosted CI.** If a patchset modifies `.gitslice/` configuration files or `.gitslice/Dockerfile` itself, Gitslice does not accept uploaded results for that patchset — Hosted CI runs automatically so container or policy changes are verified remotely.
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
  local_ci: review
automations:
  - name: unit-tests
    on: [changeset.created, changeset.updated]
    action:
      bash:
        script: go test ./...

  - name: release-verify
    local_ci: off
    on: [changeset.created, changeset.updated]
    action:
      bash:
        script: ./scripts/verify-release.sh
```

Here is how the default `review` flow works from local container run to landing:

```mermaid
flowchart LR
  A["gs ci<br/>Runs .gitslice/Dockerfile locally"] --> B["gs create / gs modify<br/>Uploads patchset + results + logs"]
  B --> C{"Matches main Dockerfile<br/>& trusted author?"}
  C -- "No (or secrets / .gitslice edit)" --> D["Auto-dispatch Hosted CI"]
  C -- "Yes (local_ci: review)" --> E["Skip Hosted CI auto-dispatch<br/>Show User-uploaded badge & logs"]
  E --> F{"Reviewer choice"}
  F -- "Inspect logs & Approve" --> G["Ready to submit"]
  F -- "Click Run on Hosted CI" --> D
  D -- "Pass" --> G
```

Notice what `review` achieves: you stop burning hosted compute on every draft patchset while you iterate, yet no single person can self-approve a locally uploaded result into `main` without either another reviewer signing off or Hosted CI confirming the result.

## 6. What reviewers see in the web UI

Trusting uploaded results requires full visibility. We never hide where a check ran behind a generic green checkmark.

On the changeset detail page, every uploaded check carries an amber **User-uploaded** provenance badge nested right under its matching automation, with the complete container stdout/stderr log expandable inline.

At the top of the checks panel, a **User-uploaded** banner gives reviewers two immediate options:

- **Inspect and approve:** Open the uploaded logs, verify the test output alongside the diff, and approve the changeset — no extra CI wait required under `local_ci: review`.
- **Verify remotely in one click:** Click **Run on Hosted CI** on any individual check, or **Run all on Hosted CI** to dispatch the full set of checks to hosted runners. Once Hosted CI finishes, its remote result replaces the uploaded provenance status.

## 7. How this fits the rest of Gitslice CI

User-uploaded container CI is one piece of a broader effort to make CI feel instantaneous without compromising safety:

- **Zero wasted reruns on stacked changesets.** When you land the bottom of a stack and restack the remaining changesets, Gitslice recognizes when a restacked tree is identical to one that already passed checks and reuses the passing result instead of restarting CI from scratch.
- **Push-driven runner wakeups.** Whether you run your own hardware with [`gs runner start`](/doc/runners) or listen for check completions in an agent workflow with `gs runner start --events-only`, Gitslice wakes listeners immediately over push events instead of hammering APIs with polling loops.
- **Audited escape hatches for external outages.** Sometimes a third-party CI provider has an outage while a critical fix is waiting to land. Account admins can override a specific required check on the current patchset with an audit reason:

```bash
gs submit --override-check ci/external-lint --override-reason "GitHub Actions outage #142; verified locally in container"
```

Or record an override on a specific check before submitting:

```bash
gs cs check cs_abc123 ci/external-lint --status pass --override --reason "External runner outage"
```

Good CI should protect `main`, not tax every edit with duplicate waiting. Put your build environment in `<folder>/.gitslice/Dockerfile`, run `gs ci` locally, and let Gitslice handle the provenance, logs, and hosted verification only when it actually adds signal.

Explore the full configuration schema in the [Config Reference](/doc/config), read the [Automations & CI guide](/doc/automations), or check the [CLI Reference](/doc/cli) for all `gs ci` and `gs create` flags.
