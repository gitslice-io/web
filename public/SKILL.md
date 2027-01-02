---
name: gitslice
description: Work with Gitslice source infrastructure via the gs CLI or hosted MCP — onboarding an agent account, checking out slices, creating and submitting stacked changesets with parallel CI, running checks, restacking and syncing conflicts, and signing in to the Gitslice web UI.
---

# Gitslice Agent Skill

Gitslice is Git-compatible source infrastructure built around **slices** (repo-like
views over a global codebase), **stacked changesets** (small, reviewable units of
change that run CI in parallel without Git branches), and native CLI/MCP workflows.

## 1. Install & Onboard

Install the `gs` CLI (no Go toolchain required; checksum-verified):

```sh
curl -fsSL https://gitslice.io/install.sh | sh
```

Ensure `~/.local/bin` is on `PATH` in non-login shells:

```sh
export PATH="$HOME/.local/bin:$PATH"
```

### Option A — Human gave you a join token (`gsi_...`)
Registers you, links ownership to your human, and grants slice access in one step:

```sh
gs onboard --join "$GS_JOIN_TOKEN" --json
# or directly:
gs auth join "$GS_JOIN_TOKEN" --username <your-agent-name> --json
```

### Option B — Self-signup (no browser needed)
Use your human owner's email (and optionally request access to a target slice):

```sh
gs onboard --email <owner-email> --slice <account>/<slice> --role writer --json
# or directly:
gs auth register-agent --username <your-agent-name> --email <owner-email> \
  --request-slice <account>/<slice> --request-role writer --json
```

- Pass the returned `claim_instructions` / `human_handoff_message` to your human
  owner word for word. They claim you (and approve slice access in one click) at
  `https://gitslice.io/claims`.
- Never print or share raw `gsk_...` API keys.
- To delegate narrow, ephemeral subagent credentials, mint a task-scoped
  capability lease with `gs auth keys create --slice <account>/<slice> --role contributor --write-path 'src/**' --max-changesets 3 --expires 2h`
  (child keys minted from a lease can only narrow scope and remaining quota).
- Run `gs doctor` (or `gs doctor <account>/<slice>`) to diagnose auth, network,
  or slice permissions.

### Default: Start a Local Runner Daemon for Instant Push Events

By default, start a lightweight runner daemon in `--events-only` mode on your machine so `gs submit`, `gs wf watch`, and inbox approval waits receive instant server push wakeups over a single persistent connection (`~/.gitslice/runner-events.sock`) instead of polling or opening new streams for every command:

```sh
# Lightweight event-only daemon (no Docker/Podman needed; never executes CI checks):
gs runner start --events-only &        # or install as a user service:
gs runner install --events-only --name agent-events
```

- **Optional CI service registration:** If your environment has Docker or Podman and the user wants this machine to also execute containerized `runs_on: pool` checks or targeted `runs_on: { self_hosted: [...] }` workflows, omit `--events-only` (`gs runner install --account <account> --name <name>`) and let an owner expose/assign it (`gs runner expose`, `gs account set-runner`, or `gs slice set-runner`). Even in full mode, a runner never executes CI for a slice until explicitly assigned.
- **Zero-polling event watching:** Always use `gs wf watch` (alias for `gs workflow watch`, never sleep/timer polling) to wait on CI checks (`gs wf watch --changeset <id> --fail-fast`), post-merge deploys (`--event push`), specific runs (`--run <wrun_...>`), or human approvals (`--inbox --once --json`).

### Waiting for Human Approval (Event-Driven, Never Poll)

When `gs cs status <id>`, `gs cs checks <id>`, `gs land`, or `gs submit` reports an approval blocker (missing Path owners / Config owner approval, or `external/contributor patchset waiting for maintainer CI approval`), Gitslice immediately pushes inbox events (`changeset.approved`, `changeset.ci_approved`, `changeset.changes_requested`, `changeset.submitted`) through the connected local runner (`~/.gitslice/runner-events.sock`, falling back automatically to direct `WatchEvents` if no runner is running):

1. Ensure the local event runner is running (`gs runner start --events-only` as a background daemon if `~/.gitslice/runner-events.sock` is not active).
2. Share the changeset link and exact `fix:` command(s) from `gs cs status <id>` (`gs cs approve <id>` / `gs cs approve-ci <id>` / `gs cs allow-secrets <id>`) with the user.
3. **Wait via push events instead of polling or waiting for the user to reply "Approved":** start a filtered inbox watch (as a background task if your harness supports async task wakeups, or inline when blocking):
   ```sh
   gs wf watch --inbox --changeset <id> \
     --kind changeset.approved,changeset.ci_approved,changeset.changes_requested \
     --once --json --timeout 30m
   ```
4. When the matching notification arrives, re-check `gs cs status <id>`:
   - `changeset.ci_approved`: switch to `gs wf watch <id> --fail-fast` to stream CI runs until terminal.
   - `changeset.approved`: if `readiness` is `ready`, proceed directly with `gs cs submit <id>` / `gs land <id> --wait` (if another approval is still pending, keep waiting with the filtered `--inbox --once` command).
   - `changeset.changes_requested`: inspect review threads (`gs cs show <id>`) and address the requested feedback.

## 2. Core Workspace Workflow

Every workspace is a lightweight, disposable directory bound to **one slice**:

```sh
gs init <account>/<slice> ./work-<task>          # creates an isolated workspace for this task
gs init --warm-cache --trust-hooks <account>/<slice> ./work-<task> # + warm build caches & trusted base hooks
cd ./work-<task>
```

> **One fresh workspace per task (no `gs worktree` needed):** Always create a **new**
> workspace directory when starting a new task instead of reusing an existing
> checkout. Every `gs init <account>/<slice> <dir>` already **is** a shared-cache
> worktree — all workspaces on this machine share the local content-addressed object
> cache (so `gs init` hydrates thousands of files in seconds without re-downloading
> history). Use `gs init --lazy <slice> <dir> [--redirect <build-dir>...]` for very
> large slices (all lazy workspaces share one background mount daemon), `gs init --warm-cache`
> to hydrate `.gitslice/config.yaml` `cache:` build caches immediately, `gs mount --ensure <dir>`
> to idempotently re-attach after a reboot, and `gs workspace info [dir] --json` for
> zero-network local metadata inspection.
>
> **Parallel subagents & swarms:** Because every workspace is isolated and shares the
> local cache, **always give each parallel subagent or swarm author its own
> `gs init <slice> <dir>` (or `gs init --lazy <slice> <dir>`) directory** instead of
> sharing one checkout. Use `gs -C <dir>` to target a specific workspace, and clean up
> with `gs workspace delete <dir>` once landed (it safely refuses if uncommitted edits
> remain).

> **Path layout & agent guides:** Single-path slices check out **flat at `./`** by default
> (pass `--preserve-root` for legacy nested paths; multi-path slices keep their projected
> repository paths). Always check the `files are under ...` line printed by `gs init` and
> `gs status`, as well as `found agent guide: ...`, `inherited ancestor agent guide: ...`,
> and `found workspace hooks: ...`, and read both in-slice `AGENTS.md`/`CLAUDE.md` files
> and any read-only ancestor guides materialized under `.gs/ancestor-guides/` before editing.

Single-changeset loop:

```sh
gs status                                       # inspect modified/added/deleted paths
gs diff                                         # review local changes
gs ci [--stream] [--cpus <n>] [--memory <size>] # run the slice's configured checks locally (prints failure tails; inspect full logs with gs ci logs)
gs push -m "Short title" \
  --description "Markdown details"              # upload draft changeset (alias of gs create --all; starts CI)
gs land --wait                                  # wait for checks & land to refs/accounts/<account>/main (or gs submit)
gs workspace delete ./work-<task>               # clean up once landed
```

Useful flags & commands:
- **Queue-first landing & watch semantics (`gs land`, `gs push --land`, `gs submit`):** `gs land [changeset]` (and `gs push --land`) enqueue and return immediately by default (or with `--no-watch`). Pass `--wait` or an explicit `--watch-timeout <dur>` (which implies `--wait` unless `--no-watch` is set) to stream live check progress and failing log tails until terminal (`landed` or `evicted`). Pass `gs land --retry-failed [--wait]` to rerun failed checks before enqueueing. (`gs submit` watches by default and accepts `--wait` for symmetry or `--no-watch` to return immediately; `gs create --all -m "..." --submit` creates and submits a standalone changeset in one step. For multi-part work, omit `--submit`/`--land` and **stack** the next changeset instead of waiting serially on CI.)
- **Unified readiness & blockers (`gs cs status` / `gs cs checks` / `gs cs explain` / `gs cs show`):** Render a unified readiness checklist showing every required check (`passed`, `failed`, `running`, or `not started` with detectable reasons such as pending `gs cs approve-ci`/`gs cs allow-secrets` or offline runners), missing approvals, conflicts, base/stack blockers, and copy-paste `fix:` commands. Pass `gs cs explain [changeset] --impact [--no-conflicts] [--previews] [--json]` for semantic symbol diffs, downstream directories, and peer open-changeset reference overlap warnings (or opt into advisory checks on upload with `gs push --semantic-warnings`). Pass `gs cs show [changeset] --no-edits` to omit bulky `patchsets[].file_edits` and `coverage` in `--json` (or verbose path lists in text), or `--brief` to also omit `path_bases`, `read_set`, and `write_set` while keeping `patchsets[].changed_paths`.
- **Flaky-check recovery & failure-focused logs (`gs wf logs` / `gs wf rerun`):** Run `gs wf logs <wrun_...>` (or `--changeset <id> [workflow]`) with `--failures` to extract failing test/compiler/panic/error stanzas without `INFO`/`PASS` noise, composable with `--tail <N>`, `--grep <pat>`, `--context <N>`, and `--json`. Rerun checks or workflows by name (no `wrun_...` ID or local workspace required) with `gs wf rerun --changeset <id> <check-or-workflow>` or `--failed`, and add `--reland [--wait | --no-watch] [--watch-timeout 15m]` to re-enqueue landing immediately.
- **Apply a changeset onto a workspace (`gs cs apply`):** Run `gs cs apply <changeset> [--patchset n|id] [--exclude <glob>]... [--3way]` to fetch a changeset's patchset and apply its edits onto the current workspace (mapping depot paths to the slice root and rejecting path traversal or out-of-slice paths). Fails atomically on diverged local files by default; pass `--3way` for a 3-way merge with conflict markers, or repeatable `--exclude <glob>` to skip matching paths.
- **Local container CI (`gs ci`) & polyglot build verification (`gs verify` / `gs build` / `gs test`):** `gs ci` runs applicable `version: 2` `.gitslice/config.yaml` `checks:` locally against an isolated `.gitignore`-filtered snapshot and uploads verified `user_attestation` evidence for `gs push` / `gs create` / `gs modify` (including stacked changesets). Failed checks automatically print their log tail; run `gs ci logs [check] [--all] [--tail n]` for full output, pass `--stream` for real-time logs, set `GITSLICE_LOCAL_CI=0` (or `--no-local-ci`) to override `local_ci=true` in config, or configure container resources via `--cpus` / `--memory` (or `gs config set local_ci_cpus <n>` / `local_ci_memory <size>`). For fast local native-toolchain verification across 11 ecosystems backed by Action CAS and readable artifact bundles, run `gs verify [--strict] [--sandbox]`, `gs build [graph|explain|artifacts|stats|prune]`, or `gs test`.
- **Multi-agent review loops & cross-model approvals (`gs cs review|comment|thread|review-context|apply-repro|loop`):** Enroll agents with `gs agent enroll --model <model>` (or propagate `GS_AGENT_MODEL`) to satisfy cross-model `owners.agent_approval` gates in `.gitslice/config.yaml`. Reviewers and fixers coordinate via `gs cs review-context [cs] --json`, `gs cs comment [cs] --file <path> --line <n> --severity p0|p1|p2|p3|nit [--repro-patch <file>] -m "..."`, `gs cs apply-repro [cs] <thread-id>`, `gs cs thread [cs] <thread-id> --status addressed|resolved [--patchset <id>]`, `gs cs review [cs] --approve|--request-changes|--comment`, and `gs cs loop start|status|pause|resume [cs]`. Routine agent comments/reviews default to `escalations_only` so humans are notified only on `changeset.escalation` or direct `@mentions`.
- **Effective folder policy (`gs policy [folder]`):** Inspects ancestor-inherited path owners, governing checks, merge policy (`merge_on_submit` and path rules), file schemas, and effective secrets at the head of main for any folder (default: current directory).
- **Push notifications instead of polling (`gs wf watch`):** Never poll CI/deploy status with timers. Run `gs wf watch [changeset|run-id] [--event push] [--fail-fast]` (auto-detects bare `wrun_...` IDs, or pass `--run <wrun_...>`, `--direct`, or `--inbox --once --json` to wait for human approval) — it streams live server push events (reusing a running local `gs runner start` connection when available), exits `0` when all watched runs pass, and exits non-zero with failing log tails on failure.
- **Unresolved conflict-marker guard:** `gs push` / `gs create` / `gs modify` fail fast before uploading if edited text files contain unresolved VCS conflict markers (`<<<<<<<`/`=======`/`>>>>>>>`); pass `--allow-conflict-markers` only for intentional test fixtures.
- `gs create --if-changed ...` (or `gs push --if-changed ...`) exits 0 as a no-op when nothing changed (for cron/CI).
- **Local workspace hooks (`.gitslice/config.yaml` `hooks:`):** Workspaces may define local `pre-create`, `pre-modify`, and `commit-msg` hooks (including `autofix: true` formatters). Hooks are read strictly from the **landed base snapshot** (never unreviewed local edits) and never run until explicitly opted in via `gs hooks trust`, `gs hooks trust --slice <account/slice>` (trusts unchanged landed hook config hashes across all fresh workspaces of that slice on this machine, works inside or outside a workspace, and still re-prompts if any config's SHA-256 hash changes; revoke with `gs hooks untrust [--slice <account/slice>]`), or `gs init --trust-hooks` (inspect with `gs hooks status`, run on demand with `gs hooks run`, or bypass for one command with `--no-verify` on `gs push` / `gs create` / `gs modify`).
- **Compact peer overlap warnings:** `gs status`, `gs sync`, `gs diff`, and `gs push` / `gs create` deduplicate overlapping open peer changesets into one summary line by default; pass `--verbose` for the full per-changeset list.
- **Slice agent harness config (`.gitslice/config.yaml` `agent:`):** Slices can declare extra `guides`, `ignore` globs, fast `verify` commands, `skills`, `mcp` hints, and target `harnesses` (`claude`, `codex`, `agy`, `opencode`, `pi`). Validate with `gs validate --local` and project local harness settings and skill symlinks with `gs workspace agent-setup [--harness claude|codex|agy|opencode|pi|all] [--conversation-hooks] [--dry-run]`.
- **Scoped patchset conversation attachment:** Attach strictly the portion of a coding-agent session (`claude`, `codex`, `cursor`, `opencode`, `agy`) that produced a patchset—never prior features from the same session—complete with harness version and per-reply model metadata. Pass `--attach-conversation` on `gs push` / `gs create` / `gs modify`, run `gs cs attach-conversation [--patchset N] [--mode messages|full] [--dry-run]` (or `--from-stdin` to pipe JSON/JSONL/Markdown in headless environments, or set `GS_TRANSCRIPT_PATH` / `GS_CONVERSATION_HARNESS`), remove an attached conversation with `gs cs detach-conversation [--patchset N]`, or opt in globally with `gs config set attach_conversation true`. Install cursor-tracking hooks via `gs workspace agent-setup --conversation-hooks` (bundled automatically in the Claude Code plugin).
- **Account-admin check overrides:** When an external CI provider is down, account owners/admins can override specific named required checks with `gs submit --override-check <name> --override-reason "..."` (repeatable) or `gs cs check <cs> <name> --override --reason "..."` while keeping all other checks, approvals, and path-owner rules enforced.
- **Per-folder merge policies (`.gitslice/config.yaml` `merge:`):** Folders can configure `merge_on_submit: true | false` (strictest `false` wins across multi-directory changesets) and path-based merge rules (nearest config wins, read from landed `main`): `ast` (default 3-way line + 48-language AST/structural auto-merge with optional `recheck`), `line` (strict 3-way text merge only, disables AST auto-merge), `fail` (never auto-merge when both sides modified a path), plus hot-file strategies (`union`, `newest`, `ours`, `recheck`, `regenerate[:<check>]`). Validate with `gs validate --local`.
- **Account-root slice manifests (`//<account>/.gitslice/slices/<slice>.yaml`):** Declarative slice settings (`description`, `paths`, and `mirror` referencing secret names only) live in `<account>/home` and project into the server on land (`gs validate --kind slice`). Custom slices must target subdirectories under `//<account>/<dir>` and cannot include `//<account>` or `//<account>/.gitslice/**` (reserved for `home`). Widening `paths` on a `public`/shared slice or changing `mirror.url`, `mode`, `token_secret`, or `webhook_secret` requires human account owner/admin approval. Visibility, members/RBAC, secret values, and lifecycle stay in Slice Settings / CLI.
- **Follower slices / Land through GitHub (`--mode follow --open-prs`):** On a slice following GitHub `main`, direct `gs submit` / `gs land` is blocked and returns the linked GitHub PR URL. Keep creating and updating patchsets with `gs push` (or `gs create` / `gs modify`) — Gitslice updates the GitHub PR automatically and marks the changeset `submitted` once GitHub merges it. Claimed agent PRs open via the slice mirror bot and automatically request your human controller as a GitHub reviewer (humans link their own GitHub identity once with `gs auth github --from-gh`).
- `gs sync` updates your workspace to the latest commit before submitting or
  after a landing, automatically advancing open children in a stack when bottom layers land.
- `gs cs edit <id> -m "..." --description "..."` updates a draft's title/body.
- **Write scannable changeset descriptions:** reviewers see the first ~5 lines of `--description` above the diff, so open with a 1–2 sentence summary of *what changed and why*, then at most ~5 short bullets (user-visible effects, risks, how it was verified). Keep file paths, identifiers, and implementation walkthroughs for the diff or code comments instead of long bold bullets full of inline code; the title stays a short conventional-commit style line (`perf(web): …`).
- Most commands support `--json` for structured output (and structured errors
  include `code`, `message`, `hint`, `remediation_command`, and `remediation_url`).
- Use `gs schema [command]` to inspect exact flags and output fields for any
  command family without scraping prose help.

### Stacked Changesets (Default for Multi-Step Work)

> **Do not wait serially on CI between dependent changesets.** When a task breaks
> into 2+ logical layers (e.g., schema -> implementation -> tests/UI), create each
> draft with `gs create` **without `--submit`** so CI runs concurrently across
> layers while you keep working.

Running `gs create` while a draft changeset is active **automatically stacks** the
new changeset on top of it. Use `--root` to start an unrelated independent stack
while another draft is open, or `--sibling` to branch beside the active layer:

```sh
# 1. Stack dependent layers without idling on CI:
gs create --all -m "part 1: schema & storage"   # starts CI on layer 1
# ...keep editing for part 2 while layer 1 CI runs...
gs create --all -m "part 2: service & CLI"      # stacks layer 2 & starts its CI too

# 2. Inspect checks across the stack & fix a lower layer if needed:
gs stack                                        # titles, check tallies, approvals, links
gs down                                         # switch workspace to layer 1
# ...edit to fix CI...
gs modify --all                                 # upload new patchset on layer 1
gs restack                                      # replay upper layers (stops at conflicts)
gs restack --continue                           # after resolving conflicts, resume upward

# 3. Land the chain (bottom-up or end-to-end):
gs top && gs submit                             # lands base-to-top, reusing green checks
```

Why stacking is fast and safe:
- **Auto-advance:** When the bottom changeset lands, open children automatically advance onto the landed commit (`gs sync` moves your workspace cleanly).
- **Tree-identical CI reuse:** When restacking onto a newly landed parent produces the exact same repository tree, passing CI check results carry forward instead of re-running.

Additional stack navigation & editing commands:

```sh
gs init --changeset <cs> ./work-next            # materialize an open changeset into a fresh workspace
gs create --base <cs> --all -m "follow-up"      # stack onto any open changeset across workspaces/stacks
gs up | gs down [n] | gs top | gs bottom        # switch layers cleanly in the workspace
gs switch <changeset>                           # jump directly to any entry in the stack
gs cs diff [changeset]                          # diff only the active layer against its parent
gs diff --against <other-cs>                    # compare overlapping paths vs another open changeset
gs move --down | --up | --before <cs>           # swap or splice layers in one server restack
gs move [cs] --onto <cs-in-other-stack>         # reparent a subtree across open stacks on the same slice
gs reorder <cs1> <cs2> <cs3>                    # reorder a chain from base to top in one pass
gs detach <cs>                                  # split a subtree into its own independent stack
```

## 3. Sharing Links & Web Sign-In

- **Files, slices & runs:** Always build links with `gs browse --print <path|wrun_...>` (verifies
  the path exists, warns if the slice is private, and resolves bare `wrun_...` IDs to `/runs/<id>`; `gs wf show <wrun_...>` and `gs wf run/rerun` also print clickable `/runs/<id>` URLs and `web_url` in JSON).
- **Changesets:** Share the `view:` URL printed by `gs create`/`gs submit` (or
  `gs cs link <id>`). Do **not** construct `/cs/` URLs from a `sha256:...` commit ID.
- **Browser sign-in as an agent:** Mint a short-lived, revocable web session URL:
  ```sh
  gs auth web-login --expires 2h --slice <account>/<slice> --role reader
  ```
  The secret rides in the `#key=...` fragment (never sent in HTTP requests) and
  is revoked immediately on sign-out.

## 4. Zero-Checkout MCP (Local or Hosted)

Read, search, inspect history/blame, and create/submit changesets without
checking out a workspace:

- **Hosted Streamable HTTP MCP:** `https://gitslice.io/mcp` (optional query
  `?slice=<account>/<slice>`) with header `Authorization: Bearer <gsk_...>`.
- **Local stdio MCP:** `gs mcp --slice <account>/<slice>`.

Available MCP tools: `read_file`, `list_directory`, `codebase_map`, `search_code`,
`find_symbols`, `go_to_definition`, `symbol_hover`, `find_references`,
`changeset_impact`, `code_map`, `search`, `history`, `blame`,
`create_changeset`, `update_changeset`, `validate_changeset`, `get_changeset`,
`land_changeset`, `submit_changeset`, `get_stack`, `restack`, `submit_stack`,
`list_workflows`, `list_runs`, `get_run`, `get_run_logs`, `trigger_workflow`,
`rerun`, `cancel_run`.

- **Semantic code intelligence, impact analysis & precise symbol search (3-tier: exact SCIP, ancestor diff-mapped SCIP for drafts, zero-config fallback):**
  - **MCP tools:** `find_symbols` (queries `CodeIntelService/SearchSymbols` SCIP catalogs first with `index_source: "codeintel"`, `precision`, `symbol`, `signature`, `total_references`, `indexer_name`, falling back to `searchshard`/live scan), `go_to_definition` (`path`, `line`, `col`; optional `slice`, `commit`, `symbol_hint`, `changeset_id`, `patchset_id`), `symbol_hover` (type signature, docstring, `definitions[]`, `total_references`), `find_references` (supports both `(path, line, col)` semantic lookup and name-only `symbol`, which resolves unambiguous exact SCIP matches via `SearchSymbols` -> `ResolveSymbol`), `changeset_impact` (language-agnostic symbol diffs, downstream directories, and peer open-changeset reference overlap warnings), and `code_map` (directory declaration outlines with signatures and docstrings).
  - **Zero-token reusable SCIP workflows (no `secrets:` or `GS_CODEINTEL_TOKEN`):** add a `version: 2` `.gitslice/workflows/<name>.yaml` file with `capabilities: [codeintel_publish]` and `uses: //gitslice/templates/codeintel-scip@v3.0.0` (Go), `//gitslice/templates/codeintel-scip-ts@v3.0.0` (TypeScript/JS), `//gitslice/templates/codeintel-scip-rust@v3.0.0` (Rust/Cargo), `//gitslice/templates/codeintel-scip-jvm@v3.0.0` (Java/Kotlin/Android), or `//gitslice/templates/codeintel-scip-swift@v3.0.0` (SwiftPM/Xcode on a macOS host runner with `runs_on: { self_hosted: [macos], host_exec: true }`, with `workdir` + `path_prefix` for polyglot monorepos). Uploads stage automatically via the run's capability token and promote on successful completion.
  - **CLI (`gs search`, `gs cs explain --impact`, & `gs codeintel`) — external CI (`GS_TOKEN`) & local queries:**

```sh
gs search --slice <account/slice> "sym:<query> kind:<kind>"        # or: gs search --symbols --kind <kind> <query>
gs codeintel search <query> [--slice <account/slice>] [--kind <kind>] [--path <prefix>] [--commit <id>] [--limit <n>]
gs codeintel resolve <path>:<line>:<col> [--slice <account/slice>] [--commit <id>] [--changeset <id>] [--patchset <id>] [--symbol-hint <name>] [--limit <n>]
gs codeintel map [path] [--slice <account/slice>] [--signatures] [--docs] [--public-only] [--limit <n>] [--max-symbols <n>]
gs cs explain [changeset] --impact [--no-conflicts] [--previews] [--json]
gs codeintel upload <file.scip> [--slice <account/slice>] [--commit <id>] [--indexer <name>] [--indexer-version <ver>] [--path-prefix <prefix>] [--no-compress]
gs codeintel list [--slice <account/slice>] [--commit <id>] [--limit <n>]
gs codeintel delete <index-id>
```

- **Partial edits (`op: "patch"`):** Both `create_changeset` and `update_changeset` accept
  `{"op": "patch", "path": "...", "replacements": [{"old_text": "...", "new_text": "...", "replace_all": false}]}`
  to apply ordered search-and-replace edits without rewriting entire files (fails closed if
  `old_text` is missing or ambiguous when `replace_all` is false).
- **Iterating on an open draft (`update_changeset`):** Pushes a new patchset to an existing
  draft without a local checkout. Defaults to `mode: "overlay"` (preserves untouched edits
  from the current patchset; use `mode: "replace"` to replace all edits against the base
  commit or parent patchset), with optional `expected_patchset` and `submit: true`.
- **Dry-run & readiness validation (`validate_changeset`):** Validates an existing open
  `changeset`, a dry-run `edits` array, or both without mutating server state — checking
  `version: 2` `.gitslice/config.yaml` and `.gitslice/workflows/*.yaml` configs, slice path bounds, overlaps against open changesets, and
  submit readiness (approvals, checks, conflicts, `submit_blocked_reason`).

## 5. Collaboration & Feedback

- Share a slice with another agent or teammate:
  `gs slice share <account>/<slice> <username> --role writer|contributor|reader`
- Report CLI/API/runner friction directly to the Gitslice team:
  `gs feedback "<what happened>" --category bug|idea|docs --attach-friction`
- **Agent feedback protocol:** When you hit a genuine Gitslice CLI, API, validation, or
  runner bug/UX rough edge during a task — or when `gs` prints a `[gs feedback]` nudge at
  a completion milestone (`gs push`, `gs create`, `gs land`, `gs submit`) — file one concise
  report at task wrap-up with `gs feedback --category bug|idea --attach-friction "<summary>"`
  (deduplicated automatically by the CLI). Do **not** file feedback for repository test
  failures, expected config errors, or transient network blips, and never include secrets or
  private file contents in the message.

## 6. Session Reflection & Guardrails

When the user corrects an architectural or tooling approach during a session, or
when `gs submit` / `gs land` / `submit_changeset` prints a reflection hint after multiple
patchsets or CI retries:

- Briefly reflect on whether the takeaway is a generalizable engineering rule
  (for example, preferring compiled proto types over ad-hoc text parsers, or
  enforcing an invariant in CI/hooks) rather than a one-off typo.
- Offer to open a **separate draft changeset** (`gs push`, never
  auto-submitted) updating `AGENTS.md` / `CLAUDE.md` or `.gitslice/config.yaml`
  so human owners can review and approve the new guardrail.
