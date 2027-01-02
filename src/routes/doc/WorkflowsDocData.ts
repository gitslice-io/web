export const actionTypeRows: Array<[string, string, string]> = [
  [
    "bash",
    "Hosted Cloudflare Container, runner pool, or targeted self_hosted runner",
    "CI checks (with image/build, services, cache, required: true), deploys, and ops runbooks."
  ],
  [
    "worker",
    "Cloudflare Dynamic Worker (JS ES module)",
    "Fast event glue, idempotent gs.checks.report annotations, and async callbacks without containers."
  ],
  [
    "http",
    "Signed outbound webhook",
    "Trigger external services (with optional wait_for_callback: true to track completion)."
  ],
  [
    "uses",
    "Standalone reusable template",
    "Call a versioned YAML template (such as //gitslice/templates/*) with typed inputs and caller-bounded security ceilings."
  ],
  [
    "steps",
    "Sequential pipeline (up to 20 steps)",
    "Chain build, deploy, and notify actions passing outputs via ${{ steps.<id>.outputs.<key> }}."
  ],
  [
    "agent",
    "Opted-in BYOA local runner (--agent-harness, optional --agent-sandbox container)",
    "Event-driven coding/business agents (claude, codex, opencode, agy, custom) with ephemeral scoped tokens, allowed_tools allowlists, and auto-attached transcripts."
  ]
];

export const agentActionFieldRows: Array<[string, string]> = [
  [
    "runs_on (required)",
    "Runner label(s) (primary, e.g. { self_hosted: [coding-agent] }) or runner targets."
  ],
  [
    "harness",
    "Target coding agent harness: auto (default), claude, codex, opencode, agy, or custom."
  ],
  [
    "model",
    "Optional AI model identifier (e.g. gpt-5.4, claude-sonnet-4-6, neon-2.5-pro) passed to the harness and recorded in server-attested actor attribution for cross-model approval policies."
  ],
  [
    "slice / role",
    "Target account/slice and ephemeral GS_TOKEN role: reader, contributor, or writer (default)."
  ],
  [
    "allowed_tools",
    "Explicit MCP tool allowlist (defaults to read/codeintel/changeset tools only)."
  ],
  [
    "write_paths / max_changesets",
    "Optional glob lease restricting editable paths and maximum changesets created per run (default 3, max 20)."
  ],
  [
    "prompt / prompt_file",
    "Inline prompt or relative path (for example, loops/prompts/audit.md or .gitslice/prompts/fix.md) loaded from the trusted landed ref."
  ],
  [
    "image / allowed_hosts / warm_cache",
    "Optional custom OCI sandbox image, extra egress allowlist hosts, and warm build-cache hydration toggle."
  ]
];

export const fieldRows: Array<[string, string]> = [
  [
    "version",
    "Required schema version (version: 2) for .gitslice/config.yaml and .gitslice/workflows/<name>.yaml."
  ],
  [
    "name",
    "Optional human-friendly title shown in the Account Workflows Hub and workflow detail pages while keeping the canonical <folder>/<name> ID stable."
  ],
  [
    "description",
    "Short summary shown in the Account Workflows Hub, Slice Workflows tab, Run modal, and gs workflow ls."
  ],
  [
    "slice",
    "Optional target <account>/<slice> binding for non-gating workflows that trigger across a multi-folder slice and check out the bound slice pinned to the event commit. Privileged bindings require account-admin approval via gs workflow grant-slice (or the WorkflowDetailPage grants panel)."
  ],
  [
    "on",
    "Events that start the workflow: push, tag.created, changeset, changeset.created, changeset.updated, changeset.approved, changeset.reviewed, changeset.commented, changeset.escalated, changeset.submitted, changeset.abandoned, changeset.mirrored, check.completed, workflow.completed, issue.opened, issue.updated, issue.commented, issue.labeled, issue.closed, schedule, webhook, or manual."
  ],
  [
    "runs_on",
    "Explicit placement: hosted (Cloudflare Container, fails explicitly if unavailable), pool (account/slice default runner pool), or { self_hosted: [labels...], host_exec: false|true }."
  ],
  [
    "filter",
    "Optional event filters: labels (match issue labels), slices (account/slice scope), actor_roles (e.g. [admin, writer]), verdicts (approved, changes_requested, commented), severities (p0, p1, p2, p3, nit), mentioned (usernames/agent handles), and exclude_self (default true on review/comment triggers to prevent self-trigger loops)."
  ],
  [
    "schedule",
    "For on: [schedule]: 5-field cron expression (>= 15m interval) and optional IANA timezone synced automatically on landing."
  ],
  [
    "webhook",
    "For on: [webhook]: inbound POST /v1/webhooks/<account>/<workflow_id> with secret, signature_header, signature_scheme, and delivery_id_header (deduplicated strictly)."
  ],
  [
    "paths / changes / refs",
    'Relative path globs ("//" for account root, "!" to exclude), change kinds (added, modified, deleted, moved), and target refs.'
  ],
  [
    "required / local_ci",
    "For checks: entries: required: true (default) gates gs land / gs submit via immutable CheckRequirementSets; local_ci controls local gs ci attestation policy (off, review, or trusted)."
  ],
  [
    "inputs / on.manual",
    "Typed manual inputs (string | choice | boolean | number) and on.manual roles, require_human, and confirm (enforced via two-step confirm_token)."
  ],
  [
    "secrets / reveal / network / egress",
    "Folder secrets (sealed placeholders by default for http-gate/worker; reveal required for plaintext/direct egress), HTTPS host allowlist, and bash egress mode (offline, http-gate, direct)."
  ],
  [
    "checks",
    "Declared check keys this workflow owns (single-producer ownership enforced server-side)."
  ],
  [
    "concurrency",
    "Transactional concurrency config ({ group, scope, policy } or bare group string): cancel-superseded (default on changeset events), serial, collapse-queued, or parallel within isolated trusted/untrusted/preview namespaces."
  ],
  [
    "timeout / retry",
    "Maximum run duration and bounded exponential-backoff auto-retries (5s–60s, up to 5 attempts competing atomically via WorkflowInvocation) for transient infra_error or timed_out runs (excluding deterministic config, grant, or permission errors and superseded subjects)."
  ]
];

export const bashRuntimeRows: Array<[string, string]> = [
  [
    "base (default)",
    "Debian slim with bash, curl, jq, git, openssh-client, openssl, zstd, and gs-run."
  ],
  ["node", "base + Node.js 22 LTS, npm, and pnpm."],
  ["python", "base + Python 3.12 and uv."],
  ["go", "base + Go 1.24 toolchain."],
  [
    "cloud",
    "base + gcloud, aws, kubectl, psql, gh, and terraform for deploy and ops runbooks."
  ]
];

export const apiRows: Array<[string, string]> = [
  [
    "onEvent(event, gs)",
    "Entry point called once when the worker workflow starts."
  ],
  [
    "onCallback(request, gs)",
    "Called for each HTTP POST to the run's single-use callback URL until the run finishes."
  ],
  [
    "gs.checks.report(opts)",
    "Idempotently report a check verdict with checkKey, status, summary, detailsUrl, and file annotations (path, line or startLine/endLine, level, message)."
  ],
  [
    "gs.files.read(path) / .readText(path) / .list(dir)",
    'Read files at the changeset patchset (default), at its base ({ ref: "base" }), or at the landed target ref ({ ref: "main" }).'
  ],
  [
    "gs.changeset.get() / .diff(opts?)",
    "Fetch changeset metadata, approvals, and bounded unified diffs for the run's patchset."
  ],
  [
    "gs.secret(name) / gs.revealSecret(name)",
    "Return an opaque Gate placeholder (sealed) or raw secret value (only when declared in reveal)."
  ],
  [
    "gs.callbackUrl(data) / gs.waitForCallback()",
    "Mint a single-use epoch-bound callback URL and transition the run to phase=waiting (releasing its executor lease)."
  ],
  [
    "gs.finish() / gs.fail(message)",
    "End the run with conclusion=success or conclusion=failure."
  ],
  [
    "gs.setDetailsUrl(url) / gs.setOutput(key, value)",
    "Attach external HTTPS links and secret-masked outputs for downstream pipeline steps (${{ steps.<id>.outputs.<key> }})."
  ],
  [
    "gs.state.get() / .set(value)",
    "Persist up to 64 KiB of JSON state across callbacks within the run."
  ],
  ["console.log", "Writes to the run's sequenced log stream with secret values masked as ***."]
];

export const officialTemplateRows: Array<[string, string]> = [
  [
    "//gitslice/templates/slack-notify@v3.0.0",
    "Secret: SLACK_WEBHOOK_PATH · Host: hooks.slack.com · Output: delivered"
  ],
  [
    "//gitslice/templates/github-dispatch@v3.0.0",
    "Secret: GITHUB_TOKEN · Host: api.github.com · Outputs: dispatched_url, mode"
  ],
  [
    "//gitslice/templates/github-actions-ci@v3.0.0",
    "Secret: GITHUB_TOKEN · Host: api.github.com · Outputs: git_sha, repo, ref, outcome"
  ],
  [
    "//gitslice/templates/validate-config@v3.0.0",
    "Secret: none · Hosts: gitslice.io, api.gitslice.io · Outputs: gs_version, severity, target"
  ],
  [
    "//gitslice/templates/linear-sync@v3.0.0",
    "Secret: LINEAR_API_KEY · Host: api.linear.app · Outputs: issue_keys, synced_count"
  ],
  [
    "//gitslice/templates/vercel-deploy@v3.0.0",
    "Secret: VERCEL_DEPLOY_HOOK_PATH · Host: api.vercel.com · Outputs: job_id, job_state"
  ],
  [
    "//gitslice/templates/cloudflare-deploy@v3.0.0",
    "Secret: CLOUDFLARE_API_TOKEN · Hosts: api.cloudflare.com, registry.npmjs.org · Outputs: version_id, deployment_url"
  ],
  [
    "//gitslice/templates/cloudflare-ops@v3.0.0",
    "Secret: CLOUDFLARE_API_TOKEN · Host: api.cloudflare.com · Outputs: worker_count, latest_version_id, deployment_id, deleted, purge_id"
  ],
  [
    "//gitslice/templates/forbid-deps@v3.0.0",
    "Secret: none · Offline boundary check · Outputs: violations_count, checked_files, status"
  ],
  [
    "//gitslice/templates/codeintel-scip@v3.0.0",
    "Secret: none (capability: codeintel_publish) · Go SCIP indexing"
  ],
  [
    "//gitslice/templates/codeintel-scip-ts@v3.0.0",
    "Secret: none (capability: codeintel_publish) · TypeScript/JS SCIP indexing"
  ],
  [
    "//gitslice/templates/codeintel-scip-rust@v3.0.0",
    "Secret: none (capability: codeintel_publish) · Rust/Cargo SCIP indexing"
  ],
  [
    "//gitslice/templates/codeintel-scip-jvm@v3.0.0",
    "Secret: none (capability: codeintel_publish) · Java/Kotlin/Android SCIP indexing"
  ],
  [
    "//gitslice/templates/codeintel-scip-swift@v3.0.0",
    "Secret: none (capability: codeintel_publish) · SwiftPM/Xcode SCIP indexing (macOS runner)"
  ]
];
