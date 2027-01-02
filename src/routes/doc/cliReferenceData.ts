export interface CommandGroup {
  commands: Array<[string, string]>;
  id: string;
  title: string;
}

export const globalFlags: Array<[string, string]> = [
  ["-C, --directory <dir>", "Run gs as if started in dir (like git -C); repeatable."],
  ["--json[=field,...]", "Emit structured JSON output (optionally selecting fields) for scripts and agents."],
  ["--jq <expr>", "Filter structured output directly with a jq expression."],
  ["--format <fmt>", "Output format: text, json, or command-specific formats."],
  ["--template <tmpl>", "Format structured output with a Go text/template string."],
  ["--quiet", "Suppress non-essential progress and status messages."],
  ["--non-interactive", "Fail instead of prompting for input in CI or scripts."],
  ["--no-color", "Disable ANSI color output (also honors NO_COLOR)."],
  ["--verbose / --debug / --trace", "Increase diagnostic logging verbosity."],
  ["--insecure", "Allow plaintext gRPC to local development servers."]
];

export const commandGroups: CommandGroup[] = [
  {
    id: "auth",
    title: "Auth & accounts",
    commands: [
      ["gs auth login [--server <host:port>]", "Sign in to an account in the browser (pass --server to target another deployment)."],
      ["gs auth status", "Show the active identity and session."],
      ["gs auth logout", "Clear local authentication credentials."],
      ["gs auth token", "Print an auth token for local tooling."],
      [
        "gs auth github [--from-gh | --token-stdin | --status | --delete] [--host github.com]",
        "Link, inspect, or disconnect your personal encrypted GitHub token for per-user PR attribution on mirrored slices."
      ],
      [
        "gs onboard [--email <owner> | --join <gsi_token>] [--slice account/slice] [--install-skill]",
        "Agents: idempotent one-shot onboarding (join an invite or self-register, check slice access, install skill)."
      ],
      [
        "gs auth register-agent --username <name> --email <owner> [--request-slice account/slice] [--request-role contributor]",
        "Agents: sign up without a browser, save an API key, and optionally request access to a slice."
      ],
      [
        "gs auth create-agent-invite [--slice account/slice] [--role contributor|writer|reader|admin] [--expires 24h]",
        "Humans: mint a single-use join token (gsi_...) to onboard an agent with ownership and slice access in one step."
      ],
      [
        "gs auth list-agent-invites | gs auth revoke-agent-invite <invite-id>",
        "Humans: inspect or revoke pending agent join invites."
      ],
      [
        "gs auth join [gsi_token]",
        "Agents: redeem a single-use human-minted invite token (or --token - / GS_JOIN_TOKEN)."
      ],
      [
        "gs auth keys create [--agent <name>] [--slice <account>/<slice>]... [--write-path <glob>]... [--max-changesets <n>] [--role reader|contributor|writer] [--expires <dur>]",
        "Mint a scoped API key or ephemeral capability lease (printed once); gs auth keys list and revoke manage keys and show write-path globs and changeset quotas."
      ],
      [
        "gs auth use-key",
        "Agents: sign in with an owner-created API key read from stdin or --key-file."
      ],
      [
        "gs auth web-login [--expires 24h] [--slice account/slice] [--role reader|contributor|writer] [--open]",
        "Mint a short-lived, revocable browser sign-in URL (/agent-login#key=...) for an agent."
      ],
      ["gs claims list", "List agents registered with your verified email address (including any requested slice)."],
      ["gs claims accept <agent-id> [--grant-slice=true|false]", "Become a co-owner of an agent's account and optionally grant its requested slice."],
      ["gs account create-org <slug>", "Create an organization account; gs account manages orgs, members, and active account."],
      [
        "gs group create|add|rm|list|show|delete",
        "Manage account groups (@account/name) for slice sharing and --approvers policies."
      ]
    ]
  },
  {
    id: "setup",
    title: "Setup & troubleshooting",
    commands: [
      [
        "gs skill install [--target auto|agents|claude|gemini|cursor|codex|DIR] [--project]",
        "Install the official Gitslice SKILL.md into coding agent directories (gs skill print outputs it to stdout)."
      ],
      [
        "gs validate [path...]",
        "Validate v2 .gitslice/config.yaml, .gitslice/workflows/*.yaml, .gitslice/slices/<slice>.yaml, and standalone kind: template files locally and against the server (alias: gs lint)."
      ],
      [
        "gs schema [command...]",
        "Emit machine-readable JSON schemas for all CLI commands or a filtered command prefix."
      ],
      [
        "gs rpc list | call <Service/Method> [--data '{...}']",
        "Inspect or directly invoke core gRPC methods using protojson payloads (unary and server-streaming)."
      ],
      [
        "gs doctor [account/slice]",
        "Check version, server, sign-in, workspace and slice access; says how to fix each problem."
      ],
      ["gs context", "Show resolved CLI config, server, signed-in user, workspace, and active changeset."],
      [
        "gs config list | get <key> | set <key> <value>",
        "Inspect or update ~/.gitslice/config.json settings (server_addr, attach_conversation, conversation_mode, local_ci_cpus, local_ci_memory)."
      ],
      ["gs alias list | set <name> <expansion> | delete <name>", "Create or manage custom gs command aliases."],
      [
        "gs upgrade",
        "Install the latest release (--check only reports). gs also checks once a day when a newer release is out."
      ],
      ["gs version [--json]", "Print the gs CLI version, commit, build date, and Go toolchain version."],
      [
        "gs completion bash|zsh|fish|powershell",
        "Print a shell completion script; gs completion <shell> --help says how to load it."
      ],
      [
        'gs feedback "<message>" --category bug|idea|docs',
        "Tell the Gitslice team what went wrong or what would help (pass --attach-friction to include sanitized recent CLI friction signals); gs feedback list --mine shows their answers."
      ]
    ]
  },
  {
    id: "workspace",
    title: "Workspace & lazy mounts",
    commands: [
      [
        "gs init <account>/<slice> [dir] [--at <commit>] [--eager | --lazy] [--preserve-root] [--warm-cache] [--trust-hooks]",
        "Create a workspace in dir (created if missing) or the current empty directory. Automatically chooses a copy-on-write shared-cache checkout for small/medium slices or a unified --lazy mount for large slices (override with --eager or --lazy). Single-path slices project files flat at the workspace root by default (pass --preserve-root for the legacy <account>/<dir>/ layout). Pass --warm-cache to hydrate cache mounts from .gitslice/config.yaml and --trust-hooks to trust landed hooks."
      ],
      [
        "gs init [account/slice] [dir] --changeset <id-or-handle>",
        "Materialize an open changeset (and its stack base/ancestors) directly into a fresh workspace and activate it (infers the slice when omitted; also works with --eager, --lazy, --preserve-root, --warm-cache, and --trust-hooks)."
      ],
      ["gs -C <dir> <command>", "Run any gs command as if it started in dir, like git -C."],
      [
        "gs init --lazy <account>/<slice> [dir]",
        "Force an on-demand lazy mount (kext-less local NFSv3 on macOS, FUSE 3 on Linux). Loads directory trees and file contents on demand; supports --preserve-root, --backend auto|nfs|fuse, --prefetch <glob>, --redirect <path>, --read-only, --warm-cache, --trust-hooks, and --changeset <id-or-handle>."
      ],
      [
        "gs sync",
        "Sync the workspace to the latest remote base commit, advance open stack entries, and surface compact deduplicated peer open-draft overlap warnings (--verbose for full per-changeset list; --merge line|manual|ours|theirs, --no-regenerate)."
      ],
      [
        "gs status",
        "Show pending local workspace edits against the base snapshot, projected files_under root, per-file +N -M counts, and compact deduplicated peer open-draft overlap warnings (--verbose for full per-changeset list)."
      ],
      [
        "gs hooks status | trust [--slice <account/slice>] | untrust [--slice <account/slice>] | run [pre-create|pre-modify|commit-msg]",
        "Inspect, opt in to, revoke, or run local workspace hooks defined under hooks: in landed .gitslice/config.yaml. Pass --slice <account/slice> to trust or revoke unchanged landed hook config hashes across all workspaces of a slice on this machine (still re-prompting if any config hash changes); bypass for one command with --no-verify on gs push / gs create / gs modify."
      ],
      [
        "gs diff [--against <changeset>]",
        "Inspect pending workspace edits (with compact deduplicated peer open-draft overlap warnings; pass --verbose for full details), commit/revision diffs (-U N), or compare overlapping paths against another open changeset (--against)."
      ],
      [
        "gs workspace info [dir]",
        "Inspect local workspace metadata (kind, layout, slice, root, files_under, mount state, active changeset, guides, redirects) with zero network calls."
      ],
      [
        "gs workspace delete [dir]",
        "Remove a workspace from this machine (unmounting a lazy one). Refuses if uncaptured edits exist unless --force is passed."
      ],
      [
        "gs workspace agent-setup [--harness claude|codex|agy|opencode|pi|all] [--conversation-hooks] [--dry-run]",
        "Project .gitslice/config.yaml (agent: section) ignore rules into .claude/settings.json (preserving existing user settings) and symlink configured skills into selected coding agent harness directories; add --conversation-hooks to install lightweight cursor-tracking hooks for Claude Code, Codex CLI, and Cursor."
      ],
      [
        "gs workspace agent-hook <harness> <event>",
        "Record a coding-agent lifecycle hook event (stdin JSON) into .gs/transcript_cursor.json so attached conversations stay strictly scoped to the active changeset."
      ],
      ["gs mount <dir>", "Re-mount a lazy workspace after gs unmount or a reboot, preserving local edits (--ensure succeeds as a no-op if already mounted; --redirect <path> redirects build outputs onto native local disk)."],
      ["gs unmount <dir>", "Unmount a lazy workspace while keeping its edits."],
      [
        "gs mount list",
        "List all lazy workspaces on this machine (gs mount status inspects backend/fetches/errors; gs mount discard <dir> --yes removes an unmounted one)."
      ],
      ["gs fetch [path...]", "Download a lazy workspace's files in parallel batches for full builds or offline work."],
      ["gs restore <path>... | --all", "Drop local edits in an eager or lazy workspace so base content shows again."]
    ]
  },
  {
    id: "cache",
    title: "Build & local cache",
    commands: [
      [
        "gs build [targets...] [--tier 0|1|2] [--affected] [--strict] [--sandbox] [--trace-deps] [--cross-os] [--no-cache] [--jobs N] [--lang <list>] [--changed <paths>]",
        "Auto-discover and execute polyglot targets across 11 ecosystems through native toolchains backed by Action CAS, Linux kernel-isolated --sandbox execution, live dependency tracing (--trace-deps), causally ranked diagnostics, and human-readable intermediate artifact bundles."
      ],
      [
        "gs build graph [targets...] [--affected] [--strict] [--sandbox] [--trace-deps] [--tier 0|1|2] [--json]",
        "Inspect the auto-discovered polyglot build DAG, required checks, and centralized Action CAS reuse plan without executing targets."
      ],
      [
        "gs build explain <action-id|target> [--diff-inputs] [--logs] [--scope <scope>] [--json]",
        "Inspect diagnostics, verification decision chain, reuse code/reason, trace counts, artifact bundle path, raw logs, and ActionKey input diffs against the last passing main build."
      ],
      [
        "gs build artifacts <action-id|target> [--file SUMMARY.md|output.log|inputs.json|trace.json|diagnostics.json|tests.json|action.json] [--scope <scope>] [--json]",
        "Read the human-readable intermediate artifact bundle generated for a passing, failing, partial, or uncached build action."
      ],
      [
        "gs build stats | prune [--max-gb 2] [--dry-run] [--cache-dir <dir>] [--json]",
        "Show local Action CAS entry counts and disk usage, or prune oldest cached action entries and artifact bundles down to 85% of the size budget."
      ],
      [
        "gs verify [targets...] [--tier 0|1|2] [--affected] [--strict] [--sandbox] [--trace-deps] [--audit-spec] [--keep-going] [--failed] [--last] [--list] [--json]",
        "Fast tiered agent verification (defaults to Tier 1 --affected --audit-spec with explicit coverage reporting; pass --strict for conservative full transitive coverage with auto-enabled Linux --sandbox where supported, or --tier 0 for fast compile/vet/lint checks)."
      ],
      [
        "gs test [targets...] [--affected] [--strict] [--sandbox] [--trace-deps] [--failed] [--last] [--list] [--slowest N] [--retry-flakes 0..2] [--json]",
        "Run full polyglot unit test targets backed by Action CAS with exact input/trace caching and explicit coverage reporting."
      ],
      [
        "gs cache stats [--json]",
        "Show local object cache path (~/.cache/gitslice on Linux, ~/Library/Caches/gitslice on macOS), object count, bytes, pack stats, configured max size (GITSLICE_CACHE_MAX_BYTES / GS_CACHE_MAX, default 10GiB), access time bounds, and pinned count (alias: gs cache status)."
      ],
      [
        "gs cache prune [--max-size <size>] [--older-than <duration>] [--dry-run] [--json]",
        "Evict least-recently-used unpinned objects from the shared local cache by size cap (--max-size / legacy --max, e.g. 2GiB) or age cutoff (--older-than, e.g. 24h, 7d); CoW/hardlink-safe unlink preserves active workspaces, sync conflicts, active lazyfs references, and .tmp files."
      ],
      [
        "gs cache mount [--name <name>] [--scope main|draft:<id>] [--json]",
        "Hydrate warm build-cache mount(s) declared under cache: in .gitslice/config.yaml into the current workspace (default --scope: draft:<active-cs> when an active changeset is checked out, else main; best-effort on cache miss)."
      ],
      [
        "gs cache push [--name <name>] [--scope main|draft:<id>] [--changeset <id>] [--force] [--json]",
        "Upload changed blobs and commit a warm build-cache snapshot for cache mounts whose write_on includes manual (override with --force); defaults to draft:<id> when --changeset or an active changeset is set, else main."
      ],
      [
        "gs cache list [--name <name>] [--scope <scope>] [--slice <slice>] [--limit <n>] [--include-expired] [--json]",
        "List remote warm build-cache snapshots for the current workspace's slice (or --slice)."
      ],
      [
        "gs cache delete <snapshot-id> [--slice <slice>] [--json]",
        "Delete a remote warm build-cache snapshot by ID."
      ]
    ]
  },
  {
    id: "changesets",
    title: "Changesets & stacks",
    commands: [
      [
        "gs push [-m <title>] [-d <text>] [--new] [--land [--wait | --no-watch] [--watch-timeout 15m]] [--all] [--if-changed] [--yes] [--no-verify] [--no-local-ci] [--allow-conflict-markers] [--semantic-warnings]",
        "Primary create-or-update command: creates a new changeset (v1) when none is active on the workspace, or pushes a new revision (v2, v3, ...) onto the active changeset and restacks dependents. Fails fast if edited text files contain unresolved VCS conflict markers (pass --allow-conflict-markers for intentional fixtures). Pass --new to stack a new child changeset, --land to enqueue landing immediately (fast enqueue by default or with --no-watch; add --wait or --watch-timeout <dur> to block with live check progress), --if-changed for no-op-safe scripts, --no-verify to skip local hooks, --no-local-ci to omit cached gs ci results, or --semantic-warnings to check peer open drafts for advisory referencing-file overlaps."
      ],
      [
        "gs land [changeset] [--no-push] [-m <title>] [--retry-failed] [--wait | --no-watch] [--watch-timeout 15m] [--status | --list | --cancel] [--auto-merge] [--override-check <name>] [--override-reason <text>]",
        "Queue-first landing: pushes dirty local edits first (unless --no-push) and enqueues the changeset in the server land queue to auto-merge onto refs/accounts/<account>/main as soon as required checks and approvals turn green (reusing passing checks on tree-identical restacks). Enqueues and returns immediately by default (or with --no-watch); pass --wait or an explicit --watch-timeout <dur> (implies --wait) to stream live check progress and failing log tails until landed or evicted. Pass --retry-failed to rerun failed checks before enqueueing, --status / --list / --cancel to manage queue entries, or account-admin --override-check / --override-reason to override a named required check."
      ],
      [
        "gs create | gs modify | gs submit [--wait | --no-watch] [--watch-timeout 15m]",
        "Compatibility aliases for gs push and gs land: gs create -m <title> [--all --submit --base <cs>] opens a changeset, gs modify [--sync --submit] pushes a new revision onto the active changeset, and gs submit validates and publishes synchronously (watching by default; accepts --wait for symmetry with gs land or --no-watch to return after submit is accepted)."
      ],
      ["gs cs edit --title <title> --description <text>", "Update a draft changeset's title or description (alias: -m)."],
      ["gs cs list [--status all|draft|pending_publish|submitted|abandoned] | link [changeset]", "List slice changesets (--status all returns all statuses) or print a verified web link for a changeset."],
      [
        "gs cs show [changeset] [--brief | --no-edits]",
        "Inspect changeset details (revisions v1, v2, ...) and unified submit readiness & blockers. Pass --no-edits to omit per-file edit payloads and coverage in --json (or verbose path lists in text), or --brief to also omit path_bases, read_set, and write_set while preserving patchsets[].changed_paths."
      ],
      [
        "gs cs status [changeset] [--watch] | gs cs explain [changeset] [--impact [--no-conflicts] [--previews]]",
        "Show unified submit readiness and blockers: every required check's state (passed, failed, running, or not started with reasons like pending CI/secret approval or offline runners), missing approvals, conflicts, base/stack blockers, and copy-paste fix commands. Pass --impact to gs cs explain for language-agnostic semantic impact (changed declarations, signature diffs, SCIP/heuristic references, downstream directories, and open-changeset overlaps)."
      ],
      [
        "gs cs apply <changeset> [--patchset n|id] [--exclude <glob>]... [--3way]",
        "Fetch a changeset's patchset and apply its edits onto the current workspace (mapping depot paths to the slice root and rejecting path traversal or out-of-slice paths). Fails atomically on diverged local files by default; pass --3way to perform a 3-way merge with conflict markers, or --exclude <glob> (repeatable) to skip matching paths."
      ],
      [
        "gs cs checks [changeset]",
        "List CheckVerdicts for the current patchset with required/applicability status, evidence kind, producer workflow, and active run ID."
      ],
      [
        "gs cs check [changeset] <check-key> --status passed|failed|skipped|running [--summary <text>] [--details-url <url>] [--override --reason <text>]",
        "Report an external check attestation on the current revision; account admins can pass --override and --reason to override a stuck or outage-blocked required check."
      ],
      [
        "gs cs allow-secrets [changeset] [--patchset <id>]",
        "Authorize folder secrets for a contributor revision's CI workflows and re-trigger waiting runs."
      ],
      [
        "gs cs approve-ci [changeset] [--patchset <id>]",
        "Approve secretless CI workflows and draft mirroring for an external contributor's revision on a public slice."
      ],
      [
        "gs cs attach-conversation [changeset] [--patchset n|id] [--harness claude|codex|cursor|opencode|agy] [--transcript path | --from-stdin] [--mode messages|full] [--dry-run]",
        "Extract strictly the coding-agent conversation slice that generated a revision (with harness version and per-reply model metadata), redact common secrets, and attach it for review. Pass --from-stdin to pipe JSON, JSONL, or Markdown in headless environments (or set GS_TRANSCRIPT_PATH / GS_CONVERSATION_HARNESS). Also available inline via --attach-conversation on gs push / gs create / gs modify or by default via gs config set attach_conversation true."
      ],
      [
        "gs cs detach-conversation [changeset] [--patchset n|id]",
        "Remove the attached coding-agent conversation from a revision (defaults to the current revision)."
      ],
      ["gs cs approve | abandon | handoff", "Approve a revision, abandon a draft, or hand off authorship."],
      [
        "gs cs review [changeset] (--approve | --request-changes | --comment) [-m BODY | --body-file FILE]",
        "Submit a structured review verdict on the current patchset."
      ],
      [
        "gs cs comment [changeset] [-m BODY] [--file PATH --line N] [--severity p0|p1|p2|p3|nit] [--repro-patch FILE]",
        "Open an inline or general review thread with optional severity classification and unified diff repro patch."
      ],
      [
        "gs cs thread [changeset] <thread-id> [--status open|addressed|resolved] [--patchset ID] [--reply TEXT]",
        "Update a review thread lifecycle status (open → addressed → resolved) or post a reply."
      ],
      [
        "gs cs review-context [changeset] [--from PATCHSET]",
        "Fetch compact structured review context (open/addressed threads, resolved summaries, loop state, interdiff baseline)."
      ],
      [
        "gs cs apply-repro [changeset] <thread-id> [--dry-run]",
        "Apply a reviewer's attached repro patch from a review thread to the current workspace."
      ],
      [
        "gs cs loop start|status|pause|resume [changeset] [--max-rounds 5] [--severity-gate p1] [--add-rounds 3]",
        "Start, inspect, pause, or resume an autonomous multi-agent review loop with bounded rounds and escalation guardrails."
      ],
      ["gs cs collaborators [list|add|rm]", "Inspect or manage collaborators on an open changeset."],
      [
        "gs stack | gs deps",
        "Show the dependency stack with titles, revision labels (v1, v2), check tallies, approvals, and links (single-changeset workspaces hide redundant stack headers; gs deps emits compact dependency tree output)."
      ],
      [
        "gs switch | up | down | top | bottom",
        "Navigate between changesets in a stack while materializing each layer cleanly."
      ],
      [
        "gs move [cs] (--up | --down | --before <cs> | --onto <base|root>)",
        "Swap one step up/down, splice before another changeset, or reparent a changeset and its subtree onto a base in the same or another open stack on the same slice with a single restack."
      ],
      [
        "gs reorder <cs1> <cs2> [cs3...]",
        "Reorder a chain of draft changesets from base to top in one cycle-free pass and single restack."
      ],
      [
        "gs restack [--continue]",
        "Replay dependent changesets onto updated base revisions (alias for gs update-dependents), stopping at the first conflict so --continue can upload the fix and resume."
      ],
      [
        "gs insert --base <cs> -m <title> | gs detach <cs> [-m <title>]",
        "Insert a new changeset below the active dependent, or detach a subtree into its own stack (--title aliases -m)."
      ]
    ]
  },
  {
    id: "history",
    title: "History, browse & files",
    commands: [
      ["gs log", "List recent accepted native commits."],
      ["gs blame <path>", "Show which commit and changeset last modified each line (--lines 10,20, --json)."],
      [
        "gs search <query>",
        "Search source code, compiler-precise SCIP symbols (--symbols / -s [--kind <kind>] or sym:<query> [kind:<kind>]), and Markdown YAML frontmatter (fm:key=value [text]) across the workspace slice, --account, or --all accessible accounts (--glob, --regex, --path, --case-sensitive, --json)."
      ],
      [
        "gs codeintel search <query> [--slice <account/slice>] [--kind <kind>] [--path <prefix>] [--commit <id>] [--limit <n>]",
        "Search compiler-precise SCIP symbol definitions across all active indexes on a slice (ranked exact/prefix/word/substring matches with kind, signature, reference count, and indexer)."
      ],
      [
        "gs codeintel upload <file.scip> [--slice <account/slice>] [--commit <id>] [--indexer <name>] [--indexer-version <ver>] [--path-prefix <prefix>] [--no-compress]",
        "Upload a SCIP index (auto-gzipped; --commit defaults to GITSLICE_COMMIT or slice head) for compiler-grade symbol search, go-to-definition, hover, implementations, and references."
      ],
      [
        "gs codeintel list [--slice <account/slice>] [--commit <id>] [--limit <n>]",
        "List uploaded SCIP code-intelligence indexes for a slice (optionally filtered to a single commit; default limit 50)."
      ],
      [
        "gs codeintel delete <index-id>",
        "Delete an uploaded SCIP code-intelligence index by ID."
      ],
      [
        "gs codeintel resolve <path>:<line>:<col> [--slice <account/slice>] [--commit <id>] [--changeset <id>] [--patchset <id>] [--symbol-hint <name>] [--limit <n>]",
        "Resolve definitions, implementations, references, and hover docs at a 1-based line and column (3-tier: exact SCIP, ancestor diff-mapped SCIP, or import-aware heuristic)."
      ],
      [
        "gs codeintel map [path] [--slice <account/slice>] [--commit <id>] [--signatures=true] [--docs] [--public-only] [--limit <n>] [--max-symbols <n>]",
        "Print a compact directory-scoped declaration and signature outline across supported languages (Go, TypeScript/JS, Python, Rust, Java, C#, Kotlin, Swift, C/C++, Protobuf), enriched with exact-commit SCIP symbols when indexed."
      ],
      ["gs show <commit|changeset>", "Inspect an accepted native commit or a changeset by ID or handle."],
      ["gs browse [--print] [path|slice|run-id]", "Open or print a verified web URL for a slice, file, changeset (cs/<id>), or workflow run (runs/<id> or bare wrun_... ID; warns if private)."],
      ["gs import <source> --mount <path>", "Import an existing Git repository into Gitslice (--mode shallow|deep)."],
      ["gs import sync <slice|mount> [--dry-run] [--source <url>] [--follow]", "Incrementally sync an existing Git import without re-specifying source or mount."],
      ["gs migrate github <owner/repo>", "Guided migration wizard to import or follow a GitHub repository in Gitslice and generate unified .gitslice/config.yaml."],
      ["gs tag create <name> | list", "Create or list immutable slice tags (also used for Go module releases)."],
      ["gs shell", "Open the interactive server-backed file shell."],
      ["gs fs ls | cat | mkdir | touch | diff | mv | rm", "Inspect or manipulate paths directly on the server without a workspace."],
      ["gs fs upload <local> <path>", "Upload and land local files directly; prints the changeset link."],
      ["gs fs write <path> --text <t> --no-submit", "Open a direct server edit as a draft changeset for review."]
    ]
  },
  {
    id: "checks",
    title: "Folder policy & CI checks",
    commands: [
      [
        "gs policy [folder]",
        "Inspect effective path owners, governing checks (including required gates), merge policy, file schemas, and effective secrets resolved down the folder spine (default: current directory)."
      ],
      [
        "gs ci [--stream] [--cpus <n>] [--memory <size>]",
        "Run applicable v2 .gitslice/config.yaml and .gitslice/workflows/*.yaml pre-submit bash checks locally against pending workspace edits, cache containerized LocalCheckAttestations for gs push / gs create / gs modify (including stacked changesets), and automatically print failing check log tails (--stream streams output live; container resources default to min(host CPUs, 8) and can be configured via --cpus/--memory or gs config set local_ci_cpus/local_ci_memory)."
      ],
      [
        "gs ci logs [check] [--all] [--tail n]",
        "Print saved logs from the most recent local gs ci run in the current workspace (defaults to failed checks; pass --all for all checks or --tail n for the last n lines)."
      ],
      [
        "gs account runners [account] | set-runner <account> <runner-id>",
        "List or configure an account's default runner pool (inherited by all slices; pass --add or --remove)."
      ]
    ]
  },
  {
    id: "slices",
    title: "Slices",
    commands: [
      ["gs slice list", "List slices in your account and slices shared with you."],
      ["gs slice info | paths <slice>", "Inspect a slice's settings, visibility, or included folder paths."],
      ["gs slice create <account>/<slice>", "Create a new slice definition over one or more folders."],
      [
        "gs slice update <slice>",
        "Change included paths, --visibility, --required-approvals, --required-human-approvals, --approvers, --merge-on-submit, --merge-queue-mode (off|path_disjoint_auto_rebase), or --description."
      ],
      [
        "gs slice share <slice> <user|@account/group>",
        "Grant a person, agent, or group a role on one slice (--role reader|contributor|writer|admin; default contributor)."
      ],
      ["gs slice members <slice>", "List slice members; gs slice unshare and gs slice leave remove access."],
      ["gs slice rename <slice> <new-name>", "Rename a slice; the old name keeps resolving and remains reserved."],
      ["gs slice archive <slice> | delete <slice> --yes", "Archive a slice read-only (gs slice unarchive restores it) or permanently delete it."],
      [
        "gs slice set-runner <slice> <runner-id>",
        "Designate a runner for the slice (pass --add to add backup runners to its pool)."
      ],
      ["gs slice history <slice>", "Inspect slice definition version history."]
    ]
  },
  {
    id: "secrets",
    title: "Secrets",
    commands: [
      [
        "gs secret create <NAME> [--path <folder>]",
        "Store an encrypted value (from stdin) for checks, workflows, and mirrors under the folder (defaults to the current workspace folder)."
      ],
      ["gs secret ls", "List account secrets and their attached folders; raw values are never shown."],
      ["gs secret update <secret-id|NAME>", "Rotate the value (--value) or change folders (--add-path, --remove-path)."],
      ["gs secret rm <secret-id|NAME>", "Delete a secret from every folder it applies to."],
      [
        "gs secret env <template> -o <file>",
        "Fill gitslice-secret: placeholders into a mode-0600 local env file (account owners and admins)."
      ],
      ["gs slice secret ls <slice> | set <slice> <NAME> | rm <slice> <NAME>", "List or manage secrets scoped strictly to one slice's folders."]
    ]
  },
  {
    id: "workflows",
    title: "Workflows",
    commands: [
      ["gs workflow ls [folder] [--all] [--account <acct>] [--on <trigger>] [--scheduled] [--manual] [--checks] [--slice <acct/slice>] [--search <q>] [--include-disabled]", "List v2 workflows and checks at a folder, or browse the full account catalog with --all (aliases: gs wf, gs workflows)."],
      ["gs workflow validate [file|dir] [--local | --offline] [--strict-server] [--severity error|warn]", "Validate v2 .gitslice/config.yaml and .gitslice/workflows/*.yaml syntax, trigger/executor rules, script and container build paths, and live server schema compatibility."],
      ["gs workflow inspect <workflow-id|uses-ref> [--account <acct>] [--ref <ref>]", "Inspect a workflow definition (triggers, executor, runs_on, checks, slice binding status, digests) or a standalone reusable template (kind: template) reference."],
      ["gs workflow runs [--changeset <id>] [--workflow <id>] [--event <kind>] [--folder <path>] [--phase <phase>] [--conclusion <conclusion>] [--include-steps] [--watch] [--limit 1..200]", "List (or push-watch live with --watch) workflow runs for a changeset, workflow, folder, or account, newest first."],
      ["gs workflow show <wrun_...|workflow-id>", "Inspect status, clickable /runs/<id> URL (web_url in JSON), bound slice & commit provenance, actor attribution, inputs, metrics, outputs, and pipeline steps for a workflow run, or show a workflow definition by ID."],
      [
        "gs workflow logs <wrun_...> | --changeset <id> [workflow] [--follow] [--jsonl] [--tail <n>] [--failures] [--grep <pat>] [--context <n>]",
        "Print, filter, or push-stream a workflow run's stdout/stderr log output (including pipeline child steps, --follow/-f live server push with gap-free reconnect replay, --jsonl streaming JSON lines, local attestation evidence fallback, and non-zero exit when a followed run fails). Pass --failures to extract failing test, compiler, panic, and error stanzas without INFO/PASS noise, composable with --grep, --context, --tail, and --json."
      ],
      ["gs workflow watch [changeset|wrun_...] [--changeset <id>] [--run <wrun_...>] [--event push] [--fail-fast] [--direct] [--inbox [--changeset <id>] [--kind <kind>...] [--once]] [--timeout 30m]", "Watch check verdicts, post-merge workflow runs, a specific run (pass --run <wrun_...> or a bare positional wrun_... ID), or filtered live inbox notifications via server push (reusing ~/.gitslice/runner-events.sock when available, or pass --direct to connect directly to WatchEvents); exits 0 on pass and non-zero with failing log tails on failure."],
      ["gs workflow run <workflow-id> [-i k=v] [--ref <ref>] [--idempotency-key <key>] [--dry-run] [--yes] [-f|--watch] [--jsonl] [--json] [--local]", "Trigger a manual workflow with typed inputs, optional dry-run/confirmation, clickable /runs/<id> URL, and push-driven live log streaming (-f/--follow/-w/--watch; pass --local to run a worker script locally with Node)."],
      ["gs workflow grant-slice <workflow-id> [account/slice]", "Approve an explicit cross-folder slice: binding grant for a privileged workflow (account admin only)."],
      ["gs workflow revoke-slice <workflow-id> [account/slice]", "Revoke active cross-folder slice: binding grants and cancel bound in-flight runs (account admin only)."],
      ["gs workflow slice-grants [workflow-id] [--account <acct>] [--slice <account/slice>] [--include-revoked]", "List cross-folder slice-binding grants for an account or workflow."],
      [
        "gs workflow rerun [--changeset <id>] <wrun_...|workflow> [--step <key>] | --failed [--reland [--wait | --no-watch] [--watch-timeout 15m]]",
        "Rerun a workflow run by ID or name (or retry a single pipeline --step), or rerun all --failed runs on a changeset. Pass --reland to enqueue the changeset in the land queue afterward, optionally with --wait or --watch-timeout <dur> (implies --wait) / --no-watch."
      ],
      ["gs workflow cancel <wrun_...> | --changeset <id> [--queued] [--workflow <name>] [--reason <text>]", "Cancel one active workflow run by ID, or bulk-cancel open (or --queued) runs on a changeset."]
    ]
  },
  {
    id: "mirrors",
    title: "Git mirrors",
    commands: [
      [
        "gs slice mirror set <slice> --url <https-url> --token-secret <NAME> [--mode push|follow]",
        "Push the slice to an external Git host on every landing and tag, or follow GitHub main (--mode follow, --webhook-secret, --poll-interval, --mirror-changesets, --open-prs, --pr-identity author|controller|mirror, --require-user-identity)."
      ],
      ["gs slice mirror <slice>", "Show the mirror URL, direction, last synced commit, pending state, and any error."],
      ["gs slice mirror push | sync <slice>", "Trigger an immediate mirror push or follower sync instead of waiting for retry or poll."],
      ["gs slice mirror pause | resume <slice>", "Pause or resume automatic mirror pushes and follower syncs for a slice."],
      ["gs slice mirror rm <slice>", "Stop mirroring; the remote repository keeps its history."]
    ]
  },
  {
    id: "agents",
    title: "Agents & MCP",
    commands: [
      [
        "gs agent enroll --account <acct> --name <name> [--display-name <text>] [--model <model>] [--role contributor|reader|writer|admin] [--slice <account/slice>]... [--write-path <glob>]... [--max-changesets <n>] [--expires 720h]",
        "Primary account-owned agent onboarding: enrolls an agent directly inside your account (no separate <agent>/home account or /claims step), optionally binds a default AI model for cross-model approval policies, grants slice memberships, and mints a scoped capability API key once."
      ],
      [
        "gs mcp [--slice <account>/<slice>]",
        "Serve Gitslice over MCP (stdio) for coding agents without a local checkout (set GS_TRACE for JSONL logs)."
      ],
      [
        "gs agent create <name> [--slice <slice> --role contributor]",
        "Compatibility command to create a standalone delegated AI coding agent owned by you and print its API key once (prefer gs agent enroll for account-owned agents)."
      ],
      [
        "gs issue claim <number> [--lease 30m] | release <number> [--force]",
        "Atomically acquire or release an expiring work lease on a slice issue so parallel swarm agents never duplicate work."
      ]
    ]
  },
  {
    id: "runners",
    title: "Runners",
    commands: [
      ["gs runner doctor", "Verify Docker, Podman, or Apple container and host prerequisites for running a self-hosted workflow runner."],
      [
        "gs runner install [--account <account>]... --label <label> [--events-only] [--agent-harness claude,codex,opencode,agy] [--agent-sandbox host|container] [--agent-runtime auto|container|docker|podman] [--agent-image <ref>] [--agent-pass-env <KEY>] [--agent-egress-allow <host>] [--agent-proxy] [--agent-memory 4g] [--agent-cpus 2] [--agent-skip-permissions] [--concurrency N] [--container-runtime auto|docker|podman|container] [--detach-after 0] [--no-auto-upgrade] --name <name>",
        "Install a label-first workflow runner daemon (or lightweight --events-only push listener) as a background user service with idle auto-upgrade enabled by default. Omit --account to auto-discover your account plus any exposed org accounts/slices, or repeat --account to scope explicitly (gs runner uninstall removes it)."
      ],
      [
        "gs runner start [--account <account>]... --label <label> [--events-only] [--once] [--agent-harness <list>] [--agent-sandbox host|container] [--agent-runtime auto|container|docker|podman] [--agent-image <ref>] [--agent-pass-env <KEY>] [--agent-egress-allow <host>] [--agent-proxy] [--agent-memory 4g] [--agent-cpus 2] [--agent-skip-permissions] [--agent-cmd <tpl>] [--concurrency N] [--container-runtime auto|docker|podman|container] [--detach-after 0] [--events-socket <path|none>] [--no-auto-upgrade] [--auto-upgrade-interval 1h]",
        "Run a self-hosted workflow runner daemon in the foreground over RunnerService.Connect (push-assigned workflow runs, standby polling, epoch-fenced cancellation, and event relay). Omit --account to auto-discover accounts, or repeat --account (or comma-separate) to serve multiple accounts from one process. Pass --events-only for a zero-Docker push listener, --once for an ephemeral single-job runner, or --agent-harness with --agent-sandbox container for sandboxed BYOA agent workflows behind the default credential-injecting & egress-allowlist proxy."
      ],
      ["gs runner status [--account <account>] [--slice <slice>]", "List your runners, owned agents' runners, and (with --account or --slice) cross-account shared runners, status, 24h throughput, labels, CI pools, and exposures (alias: gs runner list)."],
      ["gs runner stats [runner] [--window 24h|7d|30d]", "Inspect run counts, pass/error rates, queue & execution latency percentiles (p50/p95), and per-check breakdown for a runner."],
      [
        "gs runner expose <runner> <account|account/slice> [--label <label>...]",
        "Share your runner across account boundaries with an entire account or a specific slice, optionally adding purpose labels in the same command (gs runner unexpose withdraws it)."
      ],
      ["gs runner rename <runner> <name>", "Set a friendly name shown in the web UI, slice settings, and check runs (--clear removes it)."],
      ["gs runner label <runner> <label>... [--add|--remove|--clear]", "Set, add, remove, or clear server-managed purpose labels on a runner."],
      ["gs runner stop [name]", "Stop an installed runner service (or show foreground Ctrl-C guidance)."],
      ["gs runner restart [name]", "Restart an installed runner service."]
    ]
  },
  {
    id: "admin",
    title: "Server admin",
    commands: [
      [
        "gitslice-admin gc (--dry-run | --apply) [--grace 24h] [--batch-size 500] [--max-objects 0] [--json]",
        "Run reachable-graph mark-and-sweep garbage collection over server object storage, preserving refs/accounts/*/main (and legacy refs/global/main), slice tags, releases, open/recent changesets, pending_publish, active warm build-cache root trees, and objects within --grace (requires GITSLICE_DATABASE_URL and GITSLICE_OBJECT_STORE_ROOT)."
      ]
    ]
  }
];
