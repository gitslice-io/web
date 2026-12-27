import { agentActionFieldRows } from "../AutomationsDocData";
import {
  BulletPoint,
  CommandBlock,
  DocLink,
  DocSectionCard,
  DocTable,
  InlineCode
} from "../DocParts";
import {
  AGENT_ACTION_SNIPPET,
  INSPECT_RUN_CLI_SNIPPET,
  PIPELINE_SNIPPET,
  TRY_BEFORE_LANDING_SNIPPET
} from "./snippets";

export function PipelinesSection() {
  return (
    <DocSectionCard id="pipelines" title="Multi-step pipelines">
      <p>
        Chain up to 20 sequential steps with <InlineCode>action.steps</InlineCode>. Each step can
        invoke a reusable template (<InlineCode>uses</InlineCode>) or run inline{" "}
        <InlineCode>bash</InlineCode>, <InlineCode>worker</InlineCode>, or{" "}
        <InlineCode>http</InlineCode> actions. Steps emit
        outputs via <InlineCode>gs-auto set-output</InlineCode> (bash) or{" "}
        <InlineCode>gs.setOutput</InlineCode> (worker) and pass them downstream with{" "}
        <InlineCode>{"${{ steps.<id>.outputs.<key> }}"}</InlineCode>. Control error handling with{" "}
        <InlineCode>if: success</InlineCode> (default), <InlineCode>if: failure</InlineCode>, or{" "}
        <InlineCode>if: always</InlineCode>.
      </p>
      <CommandBlock
        label="pipeline example"
        lang="yaml"
        title="services/billing/.gitslice/config.yaml"
      >
        {PIPELINE_SNIPPET}
      </CommandBlock>
    </DocSectionCard>
  );
}

export function AgentAutomationsSection() {
  return (
    <DocSectionCard id="agent-automations" title="Event-driven agent automations, schemas & merge queue">
      <p>
        Trigger local coding or business agents automatically on issue lifecycle events (
        <InlineCode>issue.labeled</InlineCode>, <InlineCode>issue.created</InlineCode>,{" "}
        <InlineCode>issue.commented</InlineCode>), cron <InlineCode>schedule</InlineCode> ticks,
        or signed inbound <InlineCode>webhook</InlineCode> deliveries using{" "}
        <InlineCode>action.agent</InlineCode>. Dispatched runs auto-claim the triggering issue
        lease, execute on an opted-in{" "}
        <DocLink hash="byoa-agent-runners" section="runners">
          BYOA agent runner
        </DocLink>
        , and open a draft changeset with an attached conversation transcript:
      </p>
      <CommandBlock
        label="action.agent example"
        lang="yaml"
        title=".gitslice/config.yaml"
      >
        {AGENT_ACTION_SNIPPET}
      </CommandBlock>
      <DocTable
        ariaLabel="action.agent YAML fields"
        firstColMono
        head={["Field", "Meaning"]}
        rows={agentActionFieldRows}
      />
      <p>
        When running on a{" "}
        <DocLink hash="byoa-agent-runners" section="runners">
          sandboxed BYOA runner
        </DocLink>{" "}
        (<InlineCode>--agent-sandbox container</InlineCode>), <InlineCode>image</InlineCode>{" "}
        overrides the runner&apos;s default container image and{" "}
        <InlineCode>allowed_hosts</InlineCode> extends the host-side{" "}
        <InlineCode>--agent-proxy</InlineCode> egress allowlist (which already permits{" "}
        <InlineCode>api.gitslice.io</InlineCode> and LLM APIs while keeping raw API keys on the
        host). To keep high-throughput agent swarms safe and conflict-free, pair{" "}
        <InlineCode>action.agent</InlineCode> with two opt-in repository guardrails:
      </p>
      <ul className="space-y-2.5">
        <BulletPoint label="Folder file-schema validation (schemas: in .gitslice/config.yaml):">
          Map path globs to JSON Schema files validating JSON, YAML, or Markdown YAML frontmatter.
          Enforced both locally via <InlineCode>gs validate</InlineCode> and server-side on{" "}
          <InlineCode>gs submit</InlineCode> so agent-authored specs and state files always
          conform to schema.
        </BulletPoint>
        <BulletPoint label="Path-disjoint speculative merge queue:">
          Enable <InlineCode>gs slice update acme/app --merge-queue-mode path_disjoint_auto_rebase</InlineCode>{" "}
          so concurrent agents editing non-overlapping paths land immediately without re-syncing or
          re-running CI, while overlapping edits fail fast with exact conflicting paths.
        </BulletPoint>
      </ul>
    </DocSectionCard>
  );
}

export function InspectAndRunSection() {
  return (
    <DocSectionCard id="inspect-run" title="Inspect, rerun, and allow">
      <CommandBlock label="automation CLI commands" lang="bash">
        {INSPECT_RUN_CLI_SNIPPET}
      </CommandBlock>
      <p>
        Discover workflows across your whole account with{" "}
        <InlineCode>gs auto ls --all</InlineCode> (filter by <InlineCode>--on manual</InlineCode>,{" "}
        <InlineCode>--on schedule</InlineCode>, <InlineCode>--slice</InlineCode>, or{" "}
        <InlineCode>--search</InlineCode>) or use the <InlineCode>gs workflow</InlineCode> alias
        for any <InlineCode>gs auto</InlineCode> subcommand. In the web UI, browse everything in
        the{" "}
        <span className="font-semibold text-zinc-950 dark:text-zinc-50">
          Account Workflows Hub
        </span>{" "}
        (<InlineCode>/accounts/&lt;account&gt;?tab=workflows</InlineCode>).
      </p>
      <p>
        Every automation run (<InlineCode>arun_...</InlineCode>) and check run (
        <InlineCode>run_...</InlineCode>) has a canonical live web permalink at{" "}
        <InlineCode>/runs/&lt;id&gt;</InlineCode> with real-time push logs, artifacts, inputs and
        outputs, bound slice and pinned commit provenance, pipeline step links, and Cancel/Rerun
        controls (printed by <InlineCode>gs auto run</InlineCode>/<InlineCode>show</InlineCode>/
        <InlineCode>rerun</InlineCode> and openable directly via{" "}
        <InlineCode>gs browse &lt;run-id&gt;</InlineCode>). Both{" "}
        <InlineCode>gs auto run -f</InlineCode> and <InlineCode>gs auto logs -f</InlineCode> (as
        well as <InlineCode>gs auto runs --watch</InlineCode>) stream over instant server push with
        automatic reconnect and gap-free replay—pass <InlineCode>--jsonl</InlineCode> for streaming
        newline-delimited JSON or <InlineCode>--json</InlineCode> for a single final JSON summary.
      </p>
      <p>
        For non-gating workflows that declare a cross-folder <InlineCode>slice:</InlineCode>{" "}
        binding with secrets, <InlineCode>runs_on</InlineCode>, or agent writes, an account admin
        authorizes execution with{" "}
        <InlineCode>gs auto grant-slice &lt;automation-id&gt; --slice &lt;account&gt;/&lt;slice&gt;</InlineCode>{" "}
        and can audit or revoke approvals with <InlineCode>gs auto slice-grants</InlineCode> and{" "}
        <InlineCode>gs auto revoke-slice</InlineCode>.
      </p>
      <p>
        By default, an <InlineCode>http</InlineCode> automation ends when its endpoint accepts the
        POST (its run records <InlineCode>delivered</InlineCode> in the log). To follow an outside
        job to completion, set <InlineCode>wait_for_callback: true</InlineCode> on the{" "}
        <InlineCode>http</InlineCode> action (which injects <InlineCode>callback_url</InlineCode>{" "}
        and <InlineCode>X-Gitslice-Callback-URL</InlineCode> and keeps the run{" "}
        <InlineCode>waiting</InlineCode>), or use a <InlineCode>worker</InlineCode> that passes{" "}
        <InlineCode>gs.callbackUrl()</InlineCode> and calls{" "}
        <InlineCode>gs.waitForCallback()</InlineCode>.
      </p>
    </DocSectionCard>
  );
}

export function TryBeforeLandingSection() {
  return (
    <DocSectionCard id="try-before-landing" title="Try an automation before it lands">
      <CommandBlock label="trying automations" lang="bash">
        {TRY_BEFORE_LANDING_SNIPPET}
      </CommandBlock>
      <p>
        <InlineCode>--local</InlineCode> runs a worker&apos;s <InlineCode>onEvent</InlineCode>,
        then <InlineCode>onCallback</InlineCode> once per <InlineCode>--callback</InlineCode>{" "}
        file, with the same rules as Gate: https only, hosts in <InlineCode>network</InlineCode>,
        and secrets only where they cannot change a request&apos;s origin. Secrets without a{" "}
        <InlineCode>--secret</InlineCode> value stay placeholders.
      </p>
      <p>
        In the web UI, open the{" "}
        <span className="font-semibold text-zinc-950 dark:text-zinc-50">Policy</span> drawer on
        any folder to inspect effective automations, run manual runbooks through the typed input
        modal, and stream live logs.
      </p>
    </DocSectionCard>
  );
}
