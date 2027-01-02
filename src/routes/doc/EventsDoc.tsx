import {
  BulletPoint,
  CommandBlock,
  DocLink,
  DocSectionCard,
  DocTable,
  InlineCode,
  NextDocCard,
  PageHeader
} from "./DocParts";

const watchFlagRows: Array<[string, string]> = [
  [
    "[changeset|run-id]",
    "Optional changeset ID/handle (defaults to your active workspace changeset) or a bare wrun_... ID to watch a single workflow run directly."
  ],
  [
    "--changeset <id>",
    "Watch check verdicts and workflow runs (or with --inbox, filter notifications) for a specific changeset."
  ],
  [
    "--run <id>",
    "Watch a single workflow run (wrun_...) until it finishes."
  ],
  [
    "--event <kind>",
    "Filter watched workflow runs by trigger event (for example, push for post-merge deploys)."
  ],
  [
    "--fail-fast",
    "Exit non-zero immediately on the first failed check or workflow run instead of waiting for remaining runs."
  ],
  [
    "--inbox",
    "Stream your live inbox notifications instead of waiting on check or workflow runs."
  ],
  [
    "--kind <kinds>",
    "With --inbox, filter notifications by kind (repeatable or comma-separated, e.g. changeset.approved,changeset.ci_approved)."
  ],
  [
    "--once",
    "With --inbox, exit 0 immediately after the first matching notification arrives."
  ],
  [
    "--timeout <duration>",
    "Maximum time to wait before timing out (default 30m0s; pass 0 for no timeout)."
  ],
  [
    "--json",
    "Emit machine-readable JSON output (a summary object for run watches, or one JSON object per line for --inbox)."
  ],
  [
    "--direct",
    "Bypass the local runner socket and connect directly to Gitslice for this command."
  ]
];

const inboxKindRows: Array<[string, string]> = [
  ["changeset.approved", "A reviewer approved the changeset."],
  ["changeset.ci_approved", "A maintainer approved CI (and secrets) for an external or contributor patchset."],
  ["changeset.changes_requested", "A reviewer requested changes on the changeset."],
  [
    "changeset.commented",
    "Someone left a review comment on the changeset (deep-links directly to ?file=<path>&thread=<id> for inline threads or ?tab=discussion&thread=<id> for general comments)."
  ],
  [
    "changeset.escalation",
    "An autonomous multi-agent review loop converged for human sign-off, reached max_rounds, or escalated due to repeated thread reopening."
  ],
  ["changeset.submitted", "The changeset landed."],
  ["changeset.ci_approval_needed", "A contributor or external changeset is waiting for maintainer CI approval."],
  ["workflow.run.failed", "A manual run, scheduled workflow, or post-merge deploy failed (links directly to /runs/<id>)."],
  ["workflow.run.succeeded", "A manual workflow run you triggered finished successfully (links to /runs/<id>)."],
  ["workflow.run.recovered", "A previously failing scheduled workflow succeeded again (links to /runs/<id>)."]
];

const mentalModelSteps = [
  {
    title: "Instant push from Gitslice",
    description:
      "Changes to checks, workflows, changesets, reviews, issues, releases, runners, and your inbox are streamed to connected clients right away instead of waiting for a poll interval."
  },
  {
    title: "Shared local connection (optional)",
    description:
      "When a local runner (gs runner start or gs runner start --events-only) is running, gs reuses its persistent connection over ~/.gitslice/runner-events.sock. If the runner isn't running, disconnects, or is signed in as a different account or server, gs transparently connects directly."
  },
  {
    title: "Automatic reconnect & catch-up",
    description:
      "If your network blips, your laptop wakes from sleep, or a background browser tab becomes active again, Gitslice automatically reconnects and catches up on missed updates without duplicating notifications."
  }
];

const troubleshootingItems = [
  {
    question: "Why didn't gs workflow watch use my local runner?",
    answer:
      "gs only shares ~/.gitslice/runner-events.sock when the running listener is signed in to the same Gitslice server and account. If you switched accounts, re-authenticated after starting the runner, or passed --direct, gs connects directly instead. Restart the runner (or check gs runner status) to share its connection again."
  },
  {
    question: "What if my connection drops mid-wait?",
    answer:
      "You don't need to restart your command. If your Wi-Fi blips, your laptop sleeps, or the local runner restarts, gs automatically reconnects (or fails over to a direct connection) and catches up on updates that happened while you were disconnected."
  },
  {
    question: "Do I need Docker or Podman for --events-only?",
    answer:
      "No. gs runner start --events-only (and gs runner install --events-only) runs as a lightweight event listener only—it requires no container runtime and never executes CI jobs."
  }
];

export function EventsDoc() {
  return (
    <div>
      <PageHeader
        description="Get instant push updates for CI checks, deploys, code reviews, and inbox notifications—so you never need sleep loops in scripts or coding agents."
        section="events"
        title="Real-Time Events"
      />

      <DocSectionCard id="overview" title="Why real-time events">
        <p>
          Stop polling CI checks, deploys, and code reviews with <InlineCode>sleep</InlineCode>{" "}
          loops. Gitslice pushes updates the instant state changes—keeping the web UI live
          automatically and letting CLI users and coding agents block at{" "}
          <span className="font-semibold text-zinc-950 dark:text-zinc-50">zero tokens</span> until
          work finishes or a human responds.
        </p>
        <ul className="space-y-2.5">
          <BulletPoint label="Zero-token waiting for coding agents:">
            Block in a single command (<InlineCode>gs workflow watch</InlineCode>,{" "}
            <InlineCode>gs land --wait</InlineCode>, or <InlineCode>gs submit</InlineCode>) and wake
            immediately when a check fails, a deploy finishes, or a reviewer approves—without
            burning LLM turns on repeated status checks.
          </BulletPoint>
          <BulletPoint label="Faster failure feedback:">
            Fail fast on the first red check with the failing log tail printed right to your
            terminal so you can fix and re-push immediately instead of waiting out the rest of a
            test matrix.
          </BulletPoint>
          <BulletPoint label="Always-live web UI:">
            Browser tabs stay up to date automatically as checks, reviews, issues, releases, runners,
            live logs, and notifications change—no manual refresh required.
          </BulletPoint>
        </ul>
      </DocSectionCard>

      <DocSectionCard id="quick-start" title="Quick start (60 seconds)">
        <ul className="space-y-2.5">
          <BulletPoint label="Works out of the box:">
            <InlineCode>gs workflow watch</InlineCode>, <InlineCode>gs workflow run -f</InlineCode>,{" "}
            <InlineCode>gs workflow logs -f</InlineCode>,{" "}
            <InlineCode>gs workflow runs --watch</InlineCode>, <InlineCode>gs submit</InlineCode>,
            and <InlineCode>gs land --wait</InlineCode> all use live push automatically—no extra
            setup required (<InlineCode>gs wf</InlineCode> is a short alias for{" "}
            <InlineCode>gs workflow</InlineCode>).
          </BulletPoint>
          <BulletPoint label="Recommended for coding agents (one shared connection):">
            Start a lightweight listener once with{" "}
            <InlineCode>gs runner start --events-only</InlineCode> (or install it as a background
            service with <InlineCode>gs runner install --events-only --name my-events</InlineCode>).
            No Docker or Podman is needed, and it never runs CI jobs. Every local{" "}
            <InlineCode>gs</InlineCode> command automatically shares that single connection and
            falls back seamlessly to a direct connection if the listener isn&apos;t running. If you
            already run a CI runner with <InlineCode>gs runner start</InlineCode>, it already
            provides this.
          </BulletPoint>
        </ul>
        <CommandBlock label="real-time events quick start" lang="bash">{`# Works immediately with zero setup:
gs workflow watch --fail-fast

# Recommended for coding agents — share one persistent connection (no Docker/Podman needed):
gs runner start --events-only

# Or install as a persistent background user service (systemd on Linux, launchd on macOS):
gs runner install --events-only --name my-events`}</CommandBlock>
      </DocSectionCard>

      <DocSectionCard id="workflows" title="Everyday workflows">
        <p>
          Use <InlineCode>gs workflow watch</InlineCode> (alias <InlineCode>gs wf watch</InlineCode>)
          to wait on CI checks, post-merge deploys, individual runs, or human approvals without
          writing polling loops.
        </p>

        <h3 className="pt-2 text-[0.9375rem] font-semibold text-zinc-950 dark:text-zinc-50">
          Wait for CI checks &amp; fail fast with logs
        </h3>
        <CommandBlock label="wait for CI checks with fail-fast" lang="bash">{`gs workflow watch --fail-fast
gs workflow watch <cs> --fail-fast --json`}</CommandBlock>
        <p>
          Exits <InlineCode>0</InlineCode> once all watched checks pass, and exits non-zero
          immediately on the first failure with the failing log tail printed so you or your agent
          can fix the issue and re-push right away. For compact failure excerpts across a full check
          matrix, pair it with{" "}
          <InlineCode>gs workflow logs --changeset &lt;cs&gt; --failures</InlineCode>.
        </p>

        <h3 className="pt-2 text-[0.9375rem] font-semibold text-zinc-950 dark:text-zinc-50">
          Wait for post-merge deploys
        </h3>
        <CommandBlock label="wait for post-merge deploy workflows" lang="bash">{`gs workflow watch <cs> --event push`}</CommandBlock>

        <h3 className="pt-2 text-[0.9375rem] font-semibold text-zinc-950 dark:text-zinc-50">
          Watch a single workflow run
        </h3>
        <CommandBlock label="watch a specific workflow run" lang="bash">{`gs workflow watch --run <wrun_...>
# Or pass the run ID directly as a positional argument:
gs workflow watch <wrun_...>`}</CommandBlock>

        <h3 className="pt-2 text-[0.9375rem] font-semibold text-zinc-950 dark:text-zinc-50">
          Follow manual runs, live logs &amp; account activity
        </h3>
        <CommandBlock label="follow manual runs, logs, and account runs via push" lang="bash">{`# Start a manual workflow, print its /runs/<id> URL, and stream live logs over push
gs workflow run <workflow-id> -f
# Or stream newline-delimited JSON events (use --json for one final summary document)
gs workflow run <workflow-id> -f --jsonl

# Attach to any active workflow or pipeline run with gap-free log replay
gs workflow logs -f <wrun_...>

# Watch recent workflow runs across an account (live feed matching /accounts/<account>?tab=workflows)
gs workflow runs --account <account> --watch`}</CommandBlock>
        <p>
          <InlineCode>gs workflow run -f</InlineCode> and{" "}
          <InlineCode>gs workflow logs -f</InlineCode> receive log chunks directly over server push
          (including child steps of multi-step pipelines), automatically catching up without
          duplicates if your connection reconnects. Open the printed{" "}
          <InlineCode>/runs/&lt;id&gt;</InlineCode> URL at any time to view the same live log
          stream, artifacts, bound slice, and Cancel/Rerun controls in the browser.
        </p>

        <h3 className="pt-2 text-[0.9375rem] font-semibold text-zinc-950 dark:text-zinc-50">
          Wait for human review or CI approval (agent handoff)
        </h3>
        <CommandBlock label="wait for inbox approval notification" lang="bash">{`gs workflow watch --inbox --changeset <cs> \\
  --kind changeset.approved,changeset.ci_approved --once --json`}</CommandBlock>
        <p>
          Instead of looping on <InlineCode>sleep</InlineCode> and burning tokens while a reviewer
          is away, this command blocks at{" "}
          <span className="font-semibold text-zinc-950 dark:text-zinc-50">zero LLM tokens</span> and
          exits <InlineCode>0</InlineCode> the instant a matching inbox notification arrives (add{" "}
          <InlineCode>changeset.changes_requested</InlineCode> to wake on requested changes too):
        </p>
        <CommandBlock label="inbox watch JSON output example" lang="json">{`{
  "id": "notif_01j...",
  "kind": "changeset.approved",
  "actor": "alice",
  "title": "alice approved #42",
  "changeset_id": "cs_...",
  "href": "/cs/42",
  "created_at": "2026-12-27T07:15:00Z"
}`}</CommandBlock>

        <h3 className="pt-2 text-[0.9375rem] font-semibold text-zinc-950 dark:text-zinc-50">
          Automatic speedup in gs submit and gs land --wait
        </h3>
        <p>
          Both <InlineCode>gs submit</InlineCode> (which waits for required checks and publishing by
          default) and <InlineCode>gs land --wait</InlineCode> listen for live check updates
          automatically, so landing progresses as soon as checks turn green.
        </p>

        <h3 className="pt-2 text-[0.9375rem] font-semibold text-zinc-950 dark:text-zinc-50">
          Useful flags
        </h3>
        <DocTable
          ariaLabel="gs workflow watch flags"
          firstColMono
          head={["Flag", "What it does"]}
          rows={watchFlagRows}
        />

        <h3 className="pt-2 text-[0.9375rem] font-semibold text-zinc-950 dark:text-zinc-50">
          Inbox --kind values
        </h3>
        <p>
          Per-user notification preferences (available in the notification bell settings drawer and{" "}
          <InlineCode>/notifications</InlineCode>) default <InlineCode>agent_comments</InlineCode>{" "}
          and <InlineCode>agent_reviews</InlineCode> to{" "}
          <InlineCode>escalations_only</InlineCode>, so routine multi-agent review rounds stay quiet
          and humans are notified only on <InlineCode>changeset.escalation</InlineCode> or direct{" "}
          <InlineCode>@mentions</InlineCode>.
        </p>
        <DocTable
          ariaLabel="Inbox notification kinds"
          firstColMono
          head={["Notification kind", "When it fires"]}
          rows={inboxKindRows}
        />
      </DocSectionCard>

      <DocSectionCard id="how-it-works" title="How it works">
        <ol className="mt-2 space-y-5">
          {mentalModelSteps.map((step, index) => (
            <li className="flex gap-3.5 text-[0.9375rem] leading-7" key={step.title}>
              <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-zinc-950 text-xs font-semibold tabular-nums text-white dark:bg-zinc-100 dark:text-zinc-950">
                {index + 1}
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="text-[0.9375rem] font-semibold text-zinc-950 dark:text-zinc-50">
                  {step.title}
                </h3>
                <p className="mt-1 text-slate-600 dark:text-zinc-400">{step.description}</p>
              </div>
            </li>
          ))}
        </ol>

        <div className="mt-5 rounded-lg border border-sky-200/80 bg-sky-50/70 p-4 text-sm leading-6 text-slate-700 dark:border-sky-900/60 dark:bg-sky-950/30 dark:text-zinc-300">
          <p className="font-semibold text-zinc-950 dark:text-zinc-50">
            Live Web UI — automatic, no setup needed
          </p>
          <p className="mt-1">
            Open Gitslice browser tabs—including canonical <InlineCode>/runs/&lt;id&gt;</InlineCode>{" "}
            pages and the <InlineCode>/accounts/&lt;account&gt;?tab=workflows</InlineCode> hub—stay
            up to date automatically as checks, workflow runs, reviews, issues, releases, runners,
            and live logs update, and notification unread badges stay synced across open tabs with
            no manual refresh.
          </p>
        </div>
      </DocSectionCard>

      <DocSectionCard id="scripting-and-api" title="Scripting & custom integrations">
        <p>
          <span className="font-semibold text-zinc-950 dark:text-zinc-50">
            Recommended for scripts &amp; agent hooks:
          </span>{" "}
          pipe <InlineCode>gs workflow watch --inbox --json</InlineCode> (newline-delimited JSON
          stream) or capture <InlineCode>gs workflow watch --fail-fast --json</InlineCode> (summary
          JSON) directly from shell scripts, CI glue, or agent hooks:
        </p>
        <CommandBlock label="stream inbox events as NDJSON" lang="bash">{`# Stream incoming approvals and landings as newline-delimited JSON (NDJSON)
gs workflow watch --inbox --kind changeset.approved,changeset.submitted --json \\
  | jq -r '"\\(.kind)\\t\\(.changeset_id)\\t\\(.title)"'`}</CommandBlock>

        <h3 className="pt-2 text-[0.9375rem] font-semibold text-zinc-950 dark:text-zinc-50">
          Direct API (bots &amp; IDE plugins)
        </h3>
        <p>
          For custom bots, dashboards, or IDE plugins, call the{" "}
          <InlineCode>NotificationService.WatchEvents</InlineCode> streaming RPC (gRPC or Connect).
          Pass the resources you care about (<InlineCode>changeset_ids</InlineCode>,{" "}
          <InlineCode>run_ids</InlineCode>, <InlineCode>slice_refs</InlineCode>,{" "}
          <InlineCode>account_runners</InlineCode>, <InlineCode>account_workflows</InlineCode>,{" "}
          <InlineCode>log_run_ids</InlineCode>, or <InlineCode>include_inbox</InlineCode>), and
          pass the last received <InlineCode>cursor</InlineCode> back as{" "}
          <InlineCode>since_cursor</InlineCode> (plus per-run <InlineCode>log_after_seq</InlineCode>{" "}
          cursors for active logs) if you reconnect so you catch up cleanly without missing events.
        </p>
      </DocSectionCard>

      <DocSectionCard id="privacy-and-troubleshooting" title="Permissions, privacy & troubleshooting">
        <ul className="space-y-2.5">
          <BulletPoint label="Scoped strictly to your identity:">
            You only ever see events for slices and accounts you can already read, and only your own
            inbox notifications. Exposing a CI runner to another team&apos;s slice (
            <InlineCode>gs runner expose</InlineCode>) never exposes their private events to local
            watchers.
          </BulletPoint>
          <BulletPoint label="Private local socket:">
            <InlineCode>~/.gitslice/runner-events.sock</InlineCode> is readable only by your OS
            user (<InlineCode>0600</InlineCode>), verifies your server and token before sharing a
            connection, and can be overridden with{" "}
            <InlineCode>GITSLICE_RUNNER_EVENTS_SOCK</InlineCode> (or bypassed per command with{" "}
            <InlineCode>--direct</InlineCode>).
          </BulletPoint>
        </ul>

        <h3 className="pt-3 text-[0.9375rem] font-semibold text-zinc-950 dark:text-zinc-50">
          Quick troubleshooting
        </h3>
        <div className="mt-2 grid gap-3">
          {troubleshootingItems.map((item) => (
            <article
              className="rounded-lg border border-slate-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900"
              key={item.question}
            >
              <h4 className="text-[0.9375rem] font-semibold text-zinc-950 dark:text-zinc-50">
                {item.question}
              </h4>
              <p className="mt-1.5 text-sm leading-6 text-slate-600 dark:text-zinc-400">
                {item.answer}
              </p>
            </article>
          ))}
        </div>

        <p className="pt-2">
          Ready to set up a persistent background listener or self-hosted CI compute? See the{" "}
          <DocLink section="runners">Runners documentation</DocLink> and{" "}
          <DocLink section="agents">Agents guide</DocLink>.
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <NextDocCard
            description="Install the background event listener or run self-hosted containerized CI checks."
            section="runners"
            title="Runners"
          />
          <NextDocCard
            description="Connect coding agents with scoped keys, safe roles, and zero-polling workflows."
            section="agents"
            title="Agents"
          />
        </div>
      </DocSectionCard>
    </div>
  );
}
