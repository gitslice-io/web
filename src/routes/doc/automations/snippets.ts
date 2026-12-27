export const officialTemplateRows: Array<[string, string]> = [
  [
    "//gitslice/automations/slack-notify@v2.0.0",
    "Secret: SLACK_WEBHOOK_PATH · Host: hooks.slack.com · Output: delivered"
  ],
  [
    "//gitslice/automations/github-dispatch@v2.0.0",
    "Secret: GITHUB_TOKEN · Host: api.github.com · Outputs: dispatched_url, mode"
  ],
  [
    "//gitslice/automations/github-actions-ci@v2.0.0",
    "Secret: GITHUB_TOKEN · Host: api.github.com · Outputs: git_sha, repo, ref, outcome, total_checks, failed_checks"
  ],
  [
    "//gitslice/automations/validate-config@v2.0.0",
    "Secret: none · Hosts: gitslice.io, api.gitslice.io · Outputs: gs_version, severity, target"
  ],
  [
    "//gitslice/automations/linear-sync@v2.0.0",
    "Secret: LINEAR_API_KEY · Host: api.linear.app · Outputs: issue_keys, issue_urls, synced_count"
  ],
  [
    "//gitslice/automations/vercel-deploy@v2.0.0",
    "Secret: VERCEL_DEPLOY_HOOK_PATH · Host: api.vercel.com · Outputs: job_id, job_state"
  ],
  [
    "//gitslice/automations/cloudflare-deploy@v2.0.0",
    "Secret: CLOUDFLARE_API_TOKEN · Hosts: api.cloudflare.com, registry.npmjs.org · Outputs: version_id, deployment_url"
  ],
  [
    "//gitslice/automations/forbid-deps@v2.1.0",
    "Secret: none · Hosts: none · Outputs: violations_count, checked_files, skipped_files, truncated, status"
  ],
  [
    "//gitslice/automations/codeintel-scip@v2.5.0",
    "Secret: none (automatic per-run token) · Hosts: proxy.golang.org, sum.golang.org · Outputs: index_id, slice, commit_id, indexer_name, document_count, symbol_count, occurrence_count"
  ],
  [
    "//gitslice/automations/codeintel-scip-ts@v2.5.0",
    "Secret: none (automatic per-run token) · Host: registry.npmjs.org · Outputs: index_id, slice, commit_id, indexer_name, document_count, symbol_count, occurrence_count"
  ],
  [
    "//gitslice/automations/codeintel-scip-rust@v2.5.0",
    "Secret: none (automatic per-run token) · Rust/Cargo workspace SCIP indexing via rust-analyzer · Outputs: index_id, slice, commit_id, indexer_name, document_count, symbol_count, occurrence_count"
  ],
  [
    "//gitslice/automations/codeintel-scip-jvm@v2.5.0",
    "Secret: none (automatic per-run token) · Java, Kotlin & Android SCIP indexing via scip-java · Outputs: index_id, slice, commit_id, indexer_name, document_count, symbol_count, occurrence_count"
  ],
  [
    "//gitslice/automations/codeintel-scip-swift@v2.5.0",
    "Secret: none (automatic per-run token) · SwiftPM & Xcode (iOS / macOS) SCIP indexing via scip-swift on a macOS host runner · Outputs: index_id, slice, commit_id, indexer_name, document_count, symbol_count, occurrence_count"
  ]
];

export const STANDALONE_WORKFLOW_SNIPPET = `# ops/.gitslice/workflows/deploy-web.yaml  (ID: ops/deploy-web)
version: 1
display_name: "Deploy Web App"
description: Build and deploy the web slice from main or on demand
slice: acme/web                         # optional multi-folder slice binding (grant with gs auto grant-slice)
on: [push, manual]
paths: ["**"]
manual:
  roles: [admin, writer]
secrets: [CLOUDFLARE_API_TOKEN]
concurrency_group: prod-web
concurrency: collapse-queued
timeout: 10m
action:
  bash:
    runs_on: [prod-vm]
    working_dir: web
    run: ./scripts/deploy.sh`;

export const AUTOMATIONS_YAML_SNIPPET = `version: 1
automations:
  deploy-staging:
    description: Deploy the billing service to staging
    on: [manual]
    manual:
      roles: [admin, writer]
      require_human: true
      confirm: "Deploy billing service to staging?"
    inputs:
      version:
        type: string
        required: true
        description: Release tag or commit SHA
        pattern: "^[a-zA-Z0-9._-]+$"
      region:
        type: choice
        options: [us-central1, europe-west1]
        default: us-central1
      dry_run:
        type: boolean
        default: false
    secrets: [CLOUDFLARE_API_TOKEN]
    network: [api.cloudflare.com]        # http-gate: sealed placeholder unwrapped at egress
    concurrency: serial
    timeout: 10m
    action:
      bash:
        runtime: cloud                   # base | node | python | go | cloud
        size: basic                      # lite | basic | standard-1 | standard-2
        checkout: folder                 # none | folder | account
        run: |
          echo "Deploying $INPUT_VERSION to $INPUT_REGION (dry_run=$INPUT_DRY_RUN)"
          curl -fsS -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" \\
            https://api.cloudflare.com/client/v4/user/tokens/verify

  notify:
    on: [push]
    refs: [main]
    paths: ["**/*.go", "!**/*_test.go"]
    secrets: [DEPLOY_TOKEN, DEPLOY_HMAC]
    action:
      http:
        url: https://deploy.example.com/hooks/billing
        headers:
          Authorization: "Bearer \${{ secrets.DEPLOY_TOKEN }}"
        sign: DEPLOY_HMAC                # X-Gitslice-Signature-256: sha256=<hex>`;

export const DIRECT_EGRESS_MIGRATION_SNIPPET = `version: 1
automations:
  migrate-staging-db:
    description: Apply SQL migrations to staging Postgres
    on: [manual]
    manual:
      roles: [admin]
      require_human: true
      confirm: "Apply pending SQL migrations to staging?"
    secrets: [STAGING_DATABASE_URL]
    reveal: [STAGING_DATABASE_URL]
    egress: direct
    concurrency: serial
    timeout: 15m
    action:
      bash:
        runtime: cloud
        script: scripts/migrate.sh`;

export const UNIFIED_CI_SNIPPET = `version: 1
defaults:
  timeout: 20m
  cache: ["/cache/go-build"]
  build:
    dockerfile: .gitslice/Dockerfile
    context: "."
    inputs: [go.mod, go.sum]
services:
  postgres:
    image: postgres:16-alpine
    env: { POSTGRES_HOST_AUTH_METHOD: trust }
    ready: "pg_isready -U postgres -h 127.0.0.1"
checks:
  unit:
    paths: ["**/*.go"]
    runs_on: [ci]
    run: go test ./...
  e2e:
    services: [postgres]
    runs_on: [ci]
    run: DATABASE_URL="postgres://postgres@postgres:5432/postgres?sslmode=disable" go test ./tests/...`;

export const SCIP_AUTOMATION_SNIPPET = `version: 1
automations:
  # Go (default indexer: scip-go; zero secrets required)
  codeintel-go:
    on: [push, manual]
    paths: ["**/*.go", "**/go.mod", "**/go.sum"]
    network: [proxy.golang.org, sum.golang.org]
    action:
      uses: //gitslice/automations/codeintel-scip@v2.5.0

  # TypeScript / JavaScript (Node.js 22 runtime; zero secrets required)
  codeintel-ts:
    on: [push, manual]
    paths: ["**/*.ts", "**/*.tsx", "package.json", "tsconfig.json"]
    network: [registry.npmjs.org]
    action:
      uses: //gitslice/automations/codeintel-scip-ts@v2.5.0
      with:
        install_command: "pnpm install --frozen-lockfile"`;

export const SCIP_CLI_SNIPPET = `# Upload from external CI (with GS_TOKEN) or locally (auto-gzips uncompressed .scip)
gs codeintel upload index.scip --slice acme/payments

# Search compiler-precise symbol definitions across a slice's SCIP indexes
gs codeintel search --slice acme/payments --kind fn HandleCharge

# List uploaded SCIP indexes for a slice or commit
gs codeintel list --slice acme/payments --limit 20

# Resolve a symbol (1-based path:line:col) from the terminal
gs codeintel resolve //acme/payments/server.go:42:10 --slice acme/payments

# Remove an uploaded index by ID
gs codeintel delete <index-id>`;

export const WORKER_SCRIPT_SNIPPET = `export default {
  async onEvent(event, gs) {
    const check = await gs.checks.create({ name: "ci", status: "queued" });
    await fetch("https://api.github.com/repos/acme/ci/actions/workflows/ci.yml/dispatches", {
      method: "POST",
      headers: { Authorization: \`Bearer \${gs.secret("GH_TOKEN")}\` },
      body: JSON.stringify({
        ref: "main",
        inputs: {
          commit: event.changeset.commit_id,
          callback: gs.callbackUrl(),
        },
      }),
    });
    await gs.state.set({ checkId: check.id });
    gs.waitForCallback();
  },

  async onCallback(request, gs) {
    const body = await request.json();
    const { checkId } = await gs.state.get();
    await gs.checks.update(checkId, {
      status: body.passed ? "passed" : "failed",
      summary: body.summary,
    });
    gs.finish();
  },
};`;

export const REUSABLE_TEMPLATE_SNIPPET = `# //acme/platform/templates/deploy-cloudrun.yaml  (standalone reusable template, outside .gitslice/)
version: 1
description: Deploy a service to Google Cloud Run
inputs:
  service: { type: string, required: true }
  region:  { type: choice, options: [us-central1, europe-west1], default: us-central1 }
  image:   { type: string, required: true }
secrets: [GCP_SA_KEY]
reveal: [GCP_SA_KEY]
egress: direct
action:
  bash:
    runtime: cloud
    run: |
      gcloud auth activate-service-account --key-file="$GITSLICE_SECRETS_DIR/GCP_SA_KEY"
      gcloud run deploy "$INPUT_SERVICE" --region="$INPUT_REGION" --image="$INPUT_IMAGE"
      gs-auto set-output service_url "https://$INPUT_SERVICE.run.app"

# //acme/services/billing/.gitslice/config.yaml  (caller)
version: 1
automations:
  deploy-prod:
    on: [manual]
    manual: { roles: [admin], require_human: true, confirm: "Deploy billing to prod?" }
    secrets:
      GCP_SA_KEY: BILLING_PROD_GCP_KEY     # template slot -> caller folder secret
    reveal: [BILLING_PROD_GCP_KEY]         # caller explicitly grants reveal + direct egress
    egress: direct
    action:
      uses: //acme/platform/templates/deploy-cloudrun # same-account live; cross-account must pin @v1.0.0 or @sha256:...
      with:
        service: billing-api               # bound here; "region" and "image" stay promptable inputs`;

export const OFFICIAL_CATALOG_SNIPPET = `# Inspect any template's full input schema, secrets, hosts, and tags:
#   gs auto inspect //gitslice/automations/slack-notify@v2.0.0

version: 1
automations:
  # 1. Slack notification on push (SLACK_WEBHOOK_PATH = path after https://hooks.slack.com/services/)
  notify-slack:
    on: [push]
    secrets: [SLACK_WEBHOOK_PATH]
    network: [hooks.slack.com]
    action:
      uses: //gitslice/automations/slack-notify@v2.0.0
      with:
        status: success
        include_files: true

  # 2. Trigger a GitHub Actions workflow on tag creation
  trigger-gh-release:
    on: [tag.created]
    secrets: [GITHUB_TOKEN]
    network: [api.github.com]
    action:
      uses: //gitslice/automations/github-dispatch@v2.0.0
      with:
        owner: acme
        repo: app-mirror
        mode: workflow_dispatch
        workflow: release.yml
        ref: main

  # 3. Sync Linear issues (e.g. ENG-123) mentioned in changesets
  linear-on-submit:
    on: [changeset.submitted]
    secrets: [LINEAR_API_KEY]
    network: [api.linear.app]
    action:
      uses: //gitslice/automations/linear-sync@v2.0.0
      with:
        team_prefix: ENG
        target_state: Done

  # 4. Trigger Vercel deploy hook (VERCEL_DEPLOY_HOOK_PATH = path after .../integrations/deploy/)
  deploy-frontend:
    on: [push]
    paths: [web/**]
    secrets: [VERCEL_DEPLOY_HOOK_PATH]
    network: [api.vercel.com]
    action:
      uses: //gitslice/automations/vercel-deploy@v2.0.0
      with:
        project_url: https://app.acme.com

  # 5. Build and deploy a Cloudflare Worker with wrangler in the node container runtime
  deploy-worker:
    on: [push, manual]
    secrets: [CLOUDFLARE_API_TOKEN]
    network: [api.cloudflare.com, registry.npmjs.org]
    action:
      uses: //gitslice/automations/cloudflare-deploy@v2.0.0
      with:
        account_id: "0123456789abcdef0123456789abcdef"
        directory: worker
        build_command: npm run build
        environment: production`;

export const PIPELINE_SNIPPET = `version: 1
automations:
  release:
    on: [manual]
    secrets: [GCP_SA_KEY, SLACK_WEBHOOK]
    reveal: [GCP_SA_KEY]
    egress: direct
    action:
      steps:
        - id: build
          bash:
            runtime: go
            checkout: folder
            run: |
              TAG="v$(date +%Y%m%d%H%M)"
              gs-auto set-output image "gcr.io/acme/billing:$TAG"
        - id: deploy
          uses: //acme/platform/templates/deploy-cloudrun
          with:
            service: billing-api
            image: \${{ steps.build.outputs.image }}
        - id: notify
          if: always
          http:
            url: https://hooks.slack.com/services/\${{ secrets.SLACK_WEBHOOK }}`;

export const AGENT_ACTION_SNIPPET = `version: 1
automations:
  auto-fix-issue:
    description: Dispatch a local coding agent when an issue is labeled auto-fix
    on: [issue.labeled, manual]
    filter:
      labels: [auto-fix]
      actor_roles: [admin, writer]
    concurrency_group: "issue-{{event.issue.number}}"
    timeout: 30m
    action:
      agent:
        runs_on: [coding-agent]
        harness: auto              # auto | claude | codex | opencode | agy | custom
        slice: acme/app
        role: contributor          # reader | contributor (default) | writer
        max_changesets: 3
        prompt_file: .gitslice/prompts/auto-fix-issue.md
        image: ghcr.io/acme/agent-sandbox:latest # optional custom image for --agent-sandbox container
        allowed_hosts:             # optional extra egress allowlist hosts (merged with --agent-egress-allow)
          - registry.npmjs.org
          - "*.github.com"
        warm_cache: true           # optional: hydrate cache: mounts in .gitslice/config.yaml via gs init --warm-cache (default true)`;

export const INSPECT_RUN_CLI_SNIPPET = `gs ci [--stream] [--cpus <n>] [--memory <size>]          # run applicable changeset checks locally (prints failure tails)
gs ci logs [check] [--all] [--tail n]                    # inspect saved logs from the last local gs ci run
gs auto ls --all [--account <acct>] [--on manual|schedule|push] [--slice <acct/slice>] [--search <q>] # browse account catalog
gs workflow ls --all --on manual                         # gs workflow is an alias for gs auto
gs auto validate [file|dir]                              # validate .gitslice/config.yaml and .gitslice/workflows/*.yaml
gs auto inspect //acme/platform/templates/deploy-cloudrun # inspect a reusable template & tags
gs auto runs --changeset <id> [--event push] [--watch]   # list or live-watch runs (--automation, --account, --status)
gs auto show <arun_...|run_...>                          # run status, /runs/<id> URL, bound slice, outputs, and pipeline steps
gs browse <arun_...|run_...>                             # open canonical /runs/<id> page in the browser
gs auto run <id> -i version=v1.4.2 --yes -f [--jsonl]    # start a manual workflow, print /runs/<id>, and push-stream live logs
gs auto logs -f <arun_...|run_...> [--jsonl]             # push-stream live logs (with reconnect replay & pipeline child steps)
gs auto logs --changeset <id> [automation] --follow      # stream logs by changeset (follows collapsed runs)
gs auto logs <run-id> --failures --tail 80               # extract failing stanzas or tail/grep by run ID
gs auto watch <arun_...|run_...>                         # watch a single automation or check run directly
gs auto watch --changeset <id> [--event push] --fail-fast # watch checks or post-merge deploys via push events
gs auto watch --inbox --changeset <id> --kind changeset.approved,changeset.ci_approved --once --json # wait for approval push event
gs auto grant-slice <automation-id> --slice <acct/slice> # approve a privileged cross-folder slice: binding (account admin)
gs auto slice-grants [--account <acct>] [--automation <id>] # list active slice-binding grants
gs auto revoke-slice <automation-id> --slice <acct/slice> # revoke a slice-binding grant
gs auto rerun --changeset <id> <check-or-automation>     # rerun by name or run ID (works outside a workspace)
gs auto rerun --changeset <id> --failed --reland --wait  # rerun all failed runs and watch landing
gs auto allow [changeset]                                # allow folder secrets on a contributor patchset
gs auto approve-ci [changeset]                           # approve secretless CI & mirroring on an external patchset
gs auto cancel <run-id>                                  # stop a queued, running, or waiting run
gs land [changeset] --retry-failed --wait                # rerun failed checks and watch landing until terminal
gs submit [--wait | --no-watch] --wait-all               # wait for all checks (not just required gates) before landing`;

export const TRY_BEFORE_LANDING_SNIPPET = `# On the server, using an open changeset (secrets, reveal or self-hosted runners require an account admin or owner)
gs auto run <id> --from-changeset <changeset> --follow

# Locally with node, from the workspace's files, with a stand-in gs
gs auto run <id> --local --secret TOKEN=test-value --callback build-done.json`;
