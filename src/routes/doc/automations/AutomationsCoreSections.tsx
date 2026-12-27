import {
  actionTypeRows,
  bashRuntimeRows,
  fieldRows
} from "../AutomationsDocData";
import {
  BulletPoint,
  CommandBlock,
  DocLink,
  DocSectionCard,
  DocTable,
  InlineCode
} from "../DocParts";
import {
  AUTOMATIONS_YAML_SNIPPET,
  DIRECT_EGRESS_MIGRATION_SNIPPET,
  UNIFIED_CI_SNIPPET
} from "./snippets";

export function HowAutomationsWorkSection() {
  return (
    <DocSectionCard id="how-automations-work" title="How automations work">
      <ul className="space-y-2.5">
        <BulletPoint label="Committed beside your code in .gitslice/config.yaml:">
          Put <InlineCode>checks:</InlineCode> and <InlineCode>automations:</InlineCode> in a
          folder&apos;s unified <InlineCode>.gitslice/config.yaml</InlineCode> (or split large
          suites into <InlineCode>.gitslice/automations/*.yaml</InlineCode>).
          Changes in that folder or below it evaluate its rules and those of every ancestor
          folder, regardless of which slice authored the change. Inspect effective automations,
          checks, owners, and secrets with <InlineCode>gs policy</InlineCode> or the folder{" "}
          <span className="font-semibold text-zinc-950 dark:text-zinc-50">Policy</span> drawer in
          the web UI.
        </BulletPoint>
        <BulletPoint label="Browse workflows:">
          Open Automations on a slice to search workflows by name, filter by trigger and inspect
          recent runs. For a nested folder, choose Policy, then Browse automations. Open Access
          to compare your account and slice roles. The server checks permissions for each action.
        </BulletPoint>
        <BulletPoint label="Secure manual runbooks:">
          Add <InlineCode>manual</InlineCode> to <InlineCode>on</InlineCode> with typed{" "}
          <InlineCode>inputs</InlineCode> and optional <InlineCode>manual.roles</InlineCode>,{" "}
          <InlineCode>manual.require_human</InlineCode>, and{" "}
          <InlineCode>manual.confirm</InlineCode> guards. By default, writers and higher roles
          covering the defining folder can run the job. With <InlineCode>roles: [admin]</InlineCode>,
          only an account admin or owner can run it. A slice admin alone does not qualify.
          A human-only rule excludes agents. Confirmation asks the caller to acknowledge the run.
        </BulletPoint>
        <BulletPoint label="Trusted landed definitions:">
          By default, Gitslice loads <InlineCode>.gitslice/config.yaml</InlineCode> (and split or
          referenced scripts under <InlineCode>.gitslice/</InlineCode>) from the head of the
          target ref (<InlineCode>refs/accounts/&lt;account&gt;/main</InlineCode>).
          To preview an open changeset explicitly, use <InlineCode>gs auto run --from-changeset</InlineCode>.
          Previews that declare secrets, reveal values or use self-hosted runners require an account
          admin or owner, and preview runs stay isolated from real check runs, submit gates, secret
          allowances, and build-cache writes. Any edit under <InlineCode>.gitslice/</InlineCode>{" "}
          requires approval from an account owner or admin.
        </BulletPoint>
      </ul>
      <p>Choose from six action types depending on where and how the workflow should run:</p>
      <DocTable
        ariaLabel="Automation action types"
        firstColMono
        head={["Action", "Runs on", "Best for"]}
        rows={actionTypeRows}
      />
    </DocSectionCard>
  );
}

export function AutomationsYamlSection() {
  return (
    <DocSectionCard id="automations-yaml" title="Write checks & automations in .gitslice/config.yaml">
      <CommandBlock
        label="config.yaml automations example"
        lang="yaml"
        title="services/billing/.gitslice/config.yaml"
      >
        {AUTOMATIONS_YAML_SNIPPET}
      </CommandBlock>
      <p>
        For <InlineCode>http</InlineCode> actions with <InlineCode>sign</InlineCode> set, Gitslice
        sends <InlineCode>X-Gitslice-Signature-256</InlineCode> formatted as{" "}
        <InlineCode>sha256=&lt;hex&gt;</InlineCode> (HMAC-SHA256 of the raw request body keyed by
        the named <DocLink section="secrets">secret</DocLink>), along with{" "}
        <InlineCode>X-Gitslice-Event-ID</InlineCode> so receivers can deduplicate retries.
      </p>
      <DocTable
        ariaLabel="config.yaml automation fields"
        firstColMono
        head={["Field", "Meaning"]}
        rows={fieldRows}
      />
    </DocSectionCard>
  );
}

export function BashContainersSection() {
  return (
    <DocSectionCard id="bash-containers" title="Bash automations on Cloudflare Containers">
      <p>
        A <InlineCode>bash</InlineCode> action runs inline <InlineCode>run:</InlineCode> commands
        or a <InlineCode>script:</InlineCode> under <InlineCode>.gitslice/</InlineCode> inside a
        fresh, single-run Cloudflare Container destroyed immediately upon exit. Inputs are passed
        strictly as data (<InlineCode>$INPUT_&lt;UPPER_SNAKE&gt;</InlineCode> and{" "}
        <InlineCode>$GITSLICE_EVENT_FILE</InlineCode>), never text-interpolated into shell source.
      </p>
      <DocTable
        ariaLabel="bash container runtimes"
        firstColMono
        head={["Runtime", "Preinstalled tools"]}
        rows={bashRuntimeRows}
      />
      <ul className="mt-4 space-y-2.5">
        <BulletPoint label="Three egress modes:">
          Omit <InlineCode>network</InlineCode> for <strong>offline</strong> execution (no public
          internet). Specify <InlineCode>network: [hosts...]</InlineCode> for{" "}
          <strong>http-gate</strong> (default): Cloudflare disables direct internet and intercepts
          HTTPS through <InlineCode>Gate</InlineCode>, unsealing <InlineCode>$SECRET</InlineCode>{" "}
          placeholders only for allowlisted hosts so raw secrets never enter container RAM. Use{" "}
          <InlineCode>egress: direct</InlineCode> + <InlineCode>reveal: [SECRET]</InlineCode> for
          non-HTTP TCP/gRPC CLIs such as <InlineCode>psql</InlineCode>,{" "}
          <InlineCode>ssh</InlineCode>, <InlineCode>kubectl</InlineCode>,{" "}
          <InlineCode>aws</InlineCode>, or <InlineCode>gcloud</InlineCode>.
        </BulletPoint>
        <BulletPoint label="Secrets as env vars and tmpfs files:">
          Every declared secret is injected as <InlineCode>$NAME</InlineCode> and written to an
          in-memory file at <InlineCode>$GITSLICE_SECRETS_DIR/&lt;NAME&gt;</InlineCode> (
          <InlineCode>/run/secrets/&lt;NAME&gt;</InlineCode>, mode <InlineCode>0400</InlineCode>),
          making multi-line credentials such as GCP service account JSON or SSH private keys clean
          to pass via <InlineCode>--key-file</InlineCode> or <InlineCode>-i</InlineCode>. All log
          output is scrubbed of secret values in both the dispatcher and the server.
        </BulletPoint>
        <BulletPoint label="Helper CLI inside the container:">
          Use <InlineCode>gs-auto check create|update</InlineCode>,{" "}
          <InlineCode>gs-auto state get|set</InlineCode>,{" "}
          <InlineCode>gs-auto set-output &lt;key&gt; &lt;value&gt;</InlineCode>,{" "}
          <InlineCode>gs-auto set-details-url &lt;url&gt;</InlineCode>, and{" "}
          <InlineCode>gs-auto artifact upload|download|list</InlineCode> without exposing the run
          token to shell code.
        </BulletPoint>
      </ul>
      <CommandBlock
        label="direct-egress database migration example"
        lang="yaml"
        title="services/billing/.gitslice/config.yaml"
      >
        {DIRECT_EGRESS_MIGRATION_SNIPPET}
      </CommandBlock>
    </DocSectionCard>
  );
}

export function CheckActionsSection() {
  return (
    <DocSectionCard id="check-actions" title="CI checks, Dockerfile builds & services">
      <p>
        Declare CI checks directly under <InlineCode>checks:</InlineCode> in{" "}
        <InlineCode>&lt;folder&gt;/.gitslice/config.yaml</InlineCode> using file-level{" "}
        <InlineCode>defaults:</InlineCode> and <InlineCode>services:</InlineCode>. Entries under{" "}
        <InlineCode>checks:</InlineCode> default to{" "}
        <InlineCode>on: [changeset.created, changeset.updated]</InlineCode>,{" "}
        <InlineCode>required: true</InlineCode>, and support concise top-level{" "}
        <InlineCode>run:</InlineCode> / <InlineCode>script:</InlineCode> bash shorthand. Each
        check projects a revision status (<InlineCode>queued</InlineCode> →{" "}
        <InlineCode>running</InlineCode> → <InlineCode>passed</InlineCode>/
        <InlineCode>failed</InlineCode>) with a canonical <InlineCode>/runs/&lt;id&gt;</InlineCode>{" "}
        detail page, gates <InlineCode>gs land</InlineCode> (and{" "}
        <InlineCode>gs submit</InlineCode>) with fast-fail inline log tails (automations set to{" "}
        <InlineCode>enabled: false</InlineCode> never leave unrunnable required check obligations),
        reuses passing results automatically when a stacked changeset restacks to the exact same
        repository tree, and runs locally with <InlineCode>gs ci</InlineCode>:
      </p>
      <CommandBlock
        label="unified CI check example"
        lang="yaml"
        title=".gitslice/config.yaml"
      >
        {UNIFIED_CI_SNIPPET}
      </CommandBlock>
      <ul className="space-y-2.5">
        <BulletPoint
          label={
            <>
              Shared <InlineCode>defaults:</InlineCode> vs. per-automation fields:
            </>
          }
        >
          <InlineCode>required</InlineCode>, <InlineCode>image</InlineCode>,{" "}
          <InlineCode>build</InlineCode>, <InlineCode>setup</InlineCode>,{" "}
          <InlineCode>env</InlineCode>, <InlineCode>network</InlineCode>,{" "}
          <InlineCode>timeout</InlineCode>, <InlineCode>cache</InlineCode>,{" "}
          <InlineCode>exclude</InlineCode>, <InlineCode>memory</InlineCode>, and{" "}
          <InlineCode>cpus</InlineCode> can be shared under <InlineCode>defaults:</InlineCode>{" "}
          (also inherited by sibling <InlineCode>.gitslice/automations/*.yaml</InlineCode> split
          files alongside <InlineCode>services:</InlineCode>) or overridden per automation (explicit{" "}
          <InlineCode>runs_on</InlineCode> jobs do not inherit container{" "}
          <InlineCode>defaults</InlineCode>). <InlineCode>paths</InlineCode>,{" "}
          <InlineCode>working_dir</InlineCode>, <InlineCode>include</InlineCode>, and{" "}
          <InlineCode>description</InlineCode> are per-automation only (not valid under{" "}
          <InlineCode>defaults</InlineCode>).
        </BulletPoint>
        <BulletPoint label="Dockerfile build caching & sidecar services:">
          Use <InlineCode>build:</InlineCode> (mutually exclusive with{" "}
          <InlineCode>image:</InlineCode>) to build check images from source; only the Dockerfile
          and listed <InlineCode>inputs</InlineCode> are hashed and cached until they change (the
          runner keeps the two newest images per Dockerfile). Top-level{" "}
          <InlineCode>services:</InlineCode> start fresh sidecar containers on a private per-run
          Docker/Podman network reachable by service name, waiting for each{" "}
          <InlineCode>ready</InlineCode> probe before the check begins.
        </BulletPoint>
        <BulletPoint label="Secretless contributor runs & self-hosted runners:">
          Contributor checks start without secrets. Explicit{" "}
          <InlineCode>gs auto allow [changeset]</InlineCode> (or{" "}
          <span className="font-semibold text-zinc-950 dark:text-zinc-50">
            Allow secrets &amp; rerun CI
          </span>{" "}
          in the web UI) is required to authorize secrets for one revision—code review approval does
          not implicitly unlock CI secrets. Sensitive CI edits require an account admin or owner.
          Containerized checks run on your
          account or slice&apos;s{" "}
          <DocLink hash="install-runner" section="runners">
            self-hosted runners
          </DocLink>{" "}
          (<InlineCode>gs runner install</InlineCode>) with folder secrets from{" "}
          <DocLink section="secrets">Secrets</DocLink>.
        </BulletPoint>
      </ul>
    </DocSectionCard>
  );
}
