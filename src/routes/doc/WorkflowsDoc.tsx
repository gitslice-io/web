import { Link } from "@tanstack/react-router";

import {
  BulletPoint,
  CommandBlock,
  DocLink,
  DocSectionCard,
  DocTable,
  InlineCode,
  PageHeader,
  docTextLinkClass
} from "./DocParts";
import {
  actionTypeRows,
  agentActionFieldRows,
  apiRows,
  bashRuntimeRows,
  fieldRows,
  officialTemplateRows
} from "./WorkflowsDocData";

const STANDALONE_WORKFLOW_SNIPPET = `# ops/.gitslice/workflows/deploy-web.yaml  (ID: ops/deploy-web)
version: 2
name: "Deploy Web App"
description: Build and deploy the web slice from main or on demand
slice: acme/web                         # grant with gs workflow grant-slice
on:
  push:
    paths: ["**"]
  manual:
    roles: [admin, writer]
    confirm: "Deploy production web app?"
secrets: [CLOUDFLARE_API_TOKEN]
concurrency:
  group: prod-web
  scope: account
  policy: collapse-queued
timeout: 10m
runs_on:
  self_hosted: [prod-vm]
  host_exec: true
bash:
  working_dir: web
  run: ./scripts/deploy.sh`;

const UNIFIED_CI_SNIPPET = `version: 2
defaults:
  timeout: 20m
  runs_on: pool
  container:
    build:
      dockerfile: .gitslice/Dockerfile
      context: "."
      inputs: [go.mod, go.sum]
  caches:
    - key: "go-build-\${{ hashFiles('go.sum') }}"
      restore_keys: ["go-build-"]
      paths: ["/cache/go-build"]
services:
  postgres:
    image: postgres:16-alpine
    env: { POSTGRES_HOST_AUTH_METHOD: trust }
    ready: "pg_isready -U postgres -h 127.0.0.1"
checks:
  unit:
    paths: ["**/*.go"]
    local_ci: review
    run: go test ./...
  e2e:
    services: [postgres]
    run: DATABASE_URL="postgres://postgres@postgres:5432/postgres?sslmode=disable" go test ./tests/...`;

const WORKER_SCRIPT_SNIPPET = `export default {
  async onEvent(event, gs) {
    await gs.checks.report({ checkKey: "ci", status: "running", summary: "Dispatching external CI" });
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
    gs.waitForCallback();
  },

  async onCallback(request, gs) {
    const body = await request.json();
    await gs.checks.report({
      checkKey: "ci",
      status: body.passed ? "passed" : "failed",
      summary: body.summary,
    });
    gs.finish();
  },
};`;

const PIPELINE_SNIPPET = `# services/billing/.gitslice/workflows/release.yaml  (ID: services/billing/release)
version: 2
name: Release Billing
on:
  manual:
    roles: [admin, writer]
secrets: [GCP_SA_KEY, SLACK_WEBHOOK_PATH]
reveal: [GCP_SA_KEY]
egress: direct
steps:
  - id: build
    runs_on: hosted
    bash:
      runtime: go
      checkout: folder
      run: |
        TAG="v$(date +%Y%m%d%H%M)"
        gs-run set-output image "gcr.io/acme/billing:$TAG"
  - id: deploy
    uses: //acme/platform/templates/deploy-cloudrun@v1.0.0
    with:
      service: billing-api
      image: \${{ steps.build.outputs.image }}
  - id: notify
    if: always
    uses: //gitslice/templates/slack-notify@v3.0.0`;

const INSPECT_CLI_SNIPPET = `gs ci [--stream]                                        # run applicable changeset checks locally
gs workflow ls --all [--account <acct>] [--on manual]   # browse account workflow catalog (alias: gs wf)
gs workflow show <wrun_...|workflow-id>                 # inspect a run or workflow definition & grants
gs workflow inspect //gitslice/templates/slack-notify@v3.0.0 # resolve template pins & security ceilings
gs workflow runs --changeset <id> [--patchset <ps>]     # list patchset-filtered workflow runs
gs workflow logs -f <wrun_...>                          # push-stream live logs with gap-free seq replay
gs workflow run <id> -i version=v1.4.2 --yes -f         # trigger a manual workflow & follow /runs/<id>
gs workflow rerun <wrun_...> [--step <step-key>]        # rerun a workflow or retry a single pipeline step
gs workflow cancel <wrun_...>                           # cancel an active run (two-step confirm if privileged)
gs workflow grant-slice <id> --slice <acct/slice>       # approve a cross-folder slice binding grant
gs workflow revoke-slice <id> --slice <acct/slice>      # revoke a grant & cancel active bound runs
gs cs checks <changeset-id>                             # view check verdicts, evidence & overrides
gs cs approve-ci <changeset-id>                         # approve secretless CI on external patchset
gs cs allow-secrets <changeset-id>                      # allow folder secrets for current patchset`;

export function WorkflowsDoc() {
  return (
    <div>
      <PageHeader
        description="Define CI checks in .gitslice/config.yaml and standalone workflows in .gitslice/workflows/<name>.yaml (version: 2) — inspect CheckVerdicts on changesets, follow unified live /runs/<id> streams, manage slice binding grants, and run on hosted containers or self-hosted runner pools."
        section="workflows"
        title="Workflows & Checks"
      />

      <DocSectionCard id="how-workflows-work" title="How workflows & checks work">
        <ul className="space-y-2.5">
          <BulletPoint label="One execution model (WorkflowRun) and immutable check verdicts (CheckVerdict):">
            Every CI check, deploy, scheduled job, pipeline step, and agent task executes as a{" "}
            <InlineCode>WorkflowRun</InlineCode> (<InlineCode>wrun_...</InlineCode>) with a single
            canonical live permalink at <InlineCode>/runs/&lt;id&gt;</InlineCode>. Changeset submit
            gating evaluates an immutable <InlineCode>CheckRequirementSet</InlineCode> per patchset,
            tracking <InlineCode>CheckVerdict</InlineCode> + append-only{" "}
            <InlineCode>CheckEvidence</InlineCode> (preserving failed evidence under admin overrides
            and separating local <InlineCode>user_attestation</InlineCode> from server execution).
          </BulletPoint>
          <BulletPoint label="Account Workflows Hub & Slice Workflows tab:">
            Browse every workflow in your account at{" "}
            <InlineCode>/accounts/&lt;account&gt;?tab=workflows</InlineCode>, inspect a single
            workflow (including Slice Binding Grants and Template Inspector) at{" "}
            <InlineCode>/accounts/&lt;account&gt;/workflows/&lt;id&gt;</InlineCode>, or open any
            slice&apos;s <InlineCode>?view=workflows</InlineCode> tab.
          </BulletPoint>
          <BulletPoint label="Explicit placement & zero silent fallback:">
            Choose <InlineCode>runs_on: hosted</InlineCode> (Cloudflare Containers),{" "}
            <InlineCode>runs_on: pool</InlineCode> (your account or slice runner pool), or{" "}
            <InlineCode>{"runs_on: { self_hosted: [labels...], host_exec: false }"}</InlineCode>.
            Hosted runs never silently fall back to self-hosted runners, and container runs never
            execute on the host unless explicitly permitted.
          </BulletPoint>
        </ul>
        <p>Choose from six action types depending on where and how the workflow should run:</p>
        <DocTable
          ariaLabel="Workflow action types"
          firstColMono
          head={["Action", "Runs on", "Best for"]}
          rows={actionTypeRows}
        />
      </DocSectionCard>

      <DocSectionCard
        id="workflows-yaml"
        title="Write checks & workflows (.gitslice/config.yaml & .gitslice/workflows/*.yaml)"
      >
        <p>
          All v2 workflow files declare <InlineCode>version: 2</InlineCode>. Author standalone
          deploys, scheduled jobs, and manual runbooks under{" "}
          <InlineCode>.gitslice/workflows/&lt;name&gt;.yaml</InlineCode> and keep folder CI checks
          under <InlineCode>checks:</InlineCode> in <InlineCode>.gitslice/config.yaml</InlineCode>:
        </p>
        <CommandBlock
          label="standalone workflow file example"
          lang="yaml"
          title="ops/.gitslice/workflows/deploy-web.yaml"
        >
          {STANDALONE_WORKFLOW_SNIPPET}
        </CommandBlock>
        <DocTable
          ariaLabel="v2 workflow fields"
          firstColMono
          head={["Field", "Meaning"]}
          rows={fieldRows}
        />
      </DocSectionCard>

      <DocSectionCard id="bash-containers" title="Bash containers & egress">
        <p>
          Bash actions run inline <InlineCode>run:</InlineCode> commands or a{" "}
          <InlineCode>script:</InlineCode> under <InlineCode>.gitslice/</InlineCode> inside an
          isolated container. Use <InlineCode>gs-run</InlineCode> inside scripts to report checks (
          <InlineCode>gs-run check report</InlineCode>), emit outputs (
          <InlineCode>gs-run set-output</InlineCode>), set details URLs, and stage artifacts.
        </p>
        <DocTable
          ariaLabel="bash container runtimes"
          firstColMono
          head={["Runtime", "Preinstalled tools"]}
          rows={bashRuntimeRows}
        />
        <ul className="mt-4 space-y-2.5">
          <BulletPoint label="Three egress modes:">
            Omit <InlineCode>network</InlineCode> for <strong>offline</strong> execution. Set{" "}
            <InlineCode>network: [hosts...]</InlineCode> for <strong>http-gate</strong> (sealed{" "}
            <InlineCode>$SECRET</InlineCode> placeholders unwrapped only for allowlisted hosts). Use{" "}
            <InlineCode>egress: direct</InlineCode> + <InlineCode>reveal: [SECRET]</InlineCode> for
            direct TCP/gRPC CLIs.
          </BulletPoint>
          <BulletPoint label="Confidentiality-tiered caches & artifacts:">
            Artifacts and build caches default to confidential; untrusted fork patchsets can only
            read explicitly shared non-confidential caches and can never overwrite trusted caches or
            publish public artifacts when secrets are present.
          </BulletPoint>
        </ul>
      </DocSectionCard>

      <DocSectionCard id="check-actions" title="CI checks, builds & services">
        <p>
          Declare CI checks under <InlineCode>checks:</InlineCode> in{" "}
          <InlineCode>.gitslice/config.yaml</InlineCode>. Each check declares single-producer
          ownership, supports Dockerfile build caching and sidecar <InlineCode>services:</InlineCode>,
          carries over identical verified evidence fingerprints across restacks, and integrates with
          local <InlineCode>gs ci</InlineCode> attestations:
        </p>
        <CommandBlock
          label="unified CI check example"
          lang="yaml"
          title=".gitslice/config.yaml"
        >
          {UNIFIED_CI_SNIPPET}
        </CommandBlock>
        <p>
          External contributor patchsets pause until maintainer approval (
          <InlineCode>gs cs approve-ci</InlineCode>), and folder secrets require explicit per-patchset
          authorization (<InlineCode>gs cs allow-secrets</InlineCode>). Configure self-hosted runner
          pools in <DocLink section="runners">Runners</DocLink> and folder credentials in{" "}
          <DocLink section="secrets">Secrets</DocLink>.
        </p>
      </DocSectionCard>

      <DocSectionCard id="code-intelligence" title="Code intelligence (SCIP uploads)">
        <p>
          SCIP code-intelligence workflows stage uploads under{" "}
          <InlineCode>POST /v1/runs/codeintel</InlineCode> and promote indexes atomically only upon
          fenced <InlineCode>conclusion=success</InlineCode> — failed, canceled, preview, or
          stale-epoch runs automatically discard staged indexes. See{" "}
          <DocLink section="search">Search &amp; Code Intel</DocLink> for full setup.
        </p>
      </DocSectionCard>

      <DocSectionCard id="worker-scripts" title="Worker scripts">
        <p>
          Worker workflows are ES modules under <InlineCode>.gitslice/</InlineCode> running on
          Cloudflare Dynamic Workers with idempotent <InlineCode>gs.checks.report</InlineCode> and
          single-use epoch-fenced callbacks:
        </p>
        <CommandBlock
          label="worker script example"
          lang="javascript"
          title="services/billing/.gitslice/scripts/ci.js"
        >
          {WORKER_SCRIPT_SNIPPET}
        </CommandBlock>
        <DocTable
          ariaLabel="worker script API"
          firstColMono
          head={["API", "Purpose"]}
          rows={apiRows}
        />
      </DocSectionCard>

      <DocSectionCard id="reusable-templates" title="Reusable templates & inspector">
        <p>
          Publish reusable templates outside <InlineCode>.gitslice/</InlineCode> with{" "}
          <InlineCode>kind: template</InlineCode> and invoke them with top-level{" "}
          <InlineCode>uses:</InlineCode>. Cross-account references must pin immutable
          slice tags or commit SHAs, and security ceilings (secrets, reveal, egress, network,
          timeout) are always bounded by the caller. Inspect resolved commits, authority digests,
          and transitive template pins on any{" "}
          <InlineCode>/accounts/&lt;account&gt;/workflows/&lt;id&gt;</InlineCode> page or via{" "}
          <InlineCode>gs workflow inspect &lt;ref&gt;</InlineCode>.
        </p>
      </DocSectionCard>

      <DocSectionCard id="official-templates" title="Official first-party templates">
        <p>
          The public{" "}
          <Link
            className={docTextLinkClass}
            params={{ account: "gitslice", slice: "templates" }}
            to="/slices/$account/$slice"
          >
            gitslice/templates
          </Link>{" "}
          slice publishes ready-to-use v2 templates running with sealed HTTP-Gate secrets:
        </p>
        <DocTable
          ariaLabel="Official first-party workflow templates"
          firstColMono
          head={["Template", "Secret, network & outputs"]}
          rows={officialTemplateRows}
        />
      </DocSectionCard>

      <DocSectionCard id="pipelines" title="Multi-step pipelines">
        <p>
          Chain up to 20 sequential steps with top-level <InlineCode>steps:</InlineCode>, passing
          secret-masked outputs via <InlineCode>{"${{ steps.<id>.outputs.<key> }}"}</InlineCode> and
          retrying individual steps from <InlineCode>/runs/&lt;id&gt;</InlineCode> or{" "}
          <InlineCode>gs workflow rerun --step</InlineCode>:
        </p>
        <CommandBlock
          label="pipeline example"
          lang="yaml"
          title="services/billing/.gitslice/workflows/release.yaml"
        >
          {PIPELINE_SNIPPET}
        </CommandBlock>
      </DocSectionCard>

      <DocSectionCard id="agent-workflows" title="Agent workflows, schemas & merge queue">
        <p>
          Trigger local coding or business agents on issue events, schedules, or webhooks with a
          top-level <InlineCode>agent:</InlineCode> body in{" "}
          <InlineCode>.gitslice/workflows/*.yaml</InlineCode>. Prompts always load from the trusted
          landed ref, MCP access is restricted via <InlineCode>allowed_tools</InlineCode>, and
          ephemeral keys are revoked immediately on completion, cancellation, or grant revocation.
        </p>
        <DocTable
          ariaLabel="agent workflow YAML fields"
          firstColMono
          head={["Field", "Meaning"]}
          rows={agentActionFieldRows}
        />
      </DocSectionCard>

      <DocSectionCard id="inspect-run" title="Inspect, rerun, and slice grants">
        <CommandBlock label="workflow CLI commands" lang="bash">
          {INSPECT_CLI_SNIPPET}
        </CommandBlock>
        <p>
          Live log streams use independent per-run sequence cursors (<InlineCode>log_after_seq</InlineCode>)
          with explicit <InlineCode>run.log.gap</InlineCode> truncation notices and automatic
          archived replay via <InlineCode>ListRunLogs</InlineCode>. Revoking a cross-folder slice
          binding grant immediately revokes active execution leases and cancels bound runs.
        </p>
      </DocSectionCard>

      <DocSectionCard id="try-before-landing" title="Try before landing">
        <CommandBlock label="preview workflow command" lang="bash">
          {`gs workflow run <id> --from-changeset <changeset> --follow`}
        </CommandBlock>
        <p>
          Preview runs are isolated by centrally minted capability tokens: they never report submit
          verdicts, never write trusted caches, and never promote staged SCIP indexes.
        </p>
      </DocSectionCard>
    </div>
  );
}
