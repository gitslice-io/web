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

const subscriptionTargetRows: Array<[string, string, string]> = [
  [
    "changeset_ids",
    "repeated string",
    "Changeset IDs to watch for check runs, automation runs, and status transitions (capped at 64 merged explicit targets per stream)."
  ],
  [
    "automation_run_ids",
    "repeated string",
    "Specific automation run IDs (including child pipeline step runs) to watch for status and output transitions."
  ],
  [
    "slice_refs",
    "repeated SliceRef",
    "Slice references (account + slice) to watch for slice-scoped changesets, reviews, issues, releases, git mirrors, and automations (capped at 16)."
  ],
  [
    "account_runners",
    "repeated string",
    "Account slugs to watch for runner online/offline transitions, metadata updates, and job activity for accounts the caller can read (capped at 8)."
  ],
  [
    "log_run_ids",
    "repeated string",
    "Automation or check run IDs to stream incremental live log chunks (run.log) for (capped at 8)."
  ],
  [
    "include_inbox",
    "bool",
    "Streams persisted inbox notifications delivered to the caller (approvals, CI approvals, external CI requests, landings, read updates)."
  ],
  [
    "include_snapshot",
    "bool",
    "WatchEventsRequest only: emits an initial snapshot of watched resources immediately before streaming subsequent live transitions."
  ],
  [
    "since_cursor",
    "string",
    "Opaque monotonic cursor (seq:<N>) from a prior WatchEvent.cursor for lossless replay across reconnects and local socket failovers."
  ]
];

const watchEventKindRows: Array<[string, string, string]> = [
  [
    "changeset.updated",
    "changeset_ids / slice_refs",
    "Changeset status, patchset, approval, or landing transition on a watched changeset or slice."
  ],
  [
    "check.updated",
    "changeset_ids",
    "Check run queued, running, passed, failed, errored, or canceled transition with the latest CheckRun payload."
  ],
  [
    "automation.updated",
    "changeset_ids / automation_run_ids / slice_refs",
    "Automation or pipeline step run status transition with the latest AutomationRun payload."
  ],
  [
    "review.updated",
    "changeset_ids / slice_refs",
    "Code-review decision, comment, or review thread update on a watched changeset or slice."
  ],
  [
    "issue.updated",
    "slice_refs",
    "Issue creation, status/label edit, assignment, claim, or comment update on a watched slice."
  ],
  [
    "release.updated",
    "slice_refs",
    "Release creation, tag publish, or asset update on a watched slice."
  ],
  [
    "mirror.updated",
    "slice_refs",
    "Git mirror push, follower sync, or error-state update for a watched slice."
  ],
  [
    "runner.updated",
    "account_runners",
    "Authorized runner online/offline, label, metadata, or capacity update with the latest AgentDaemon snapshot."
  ],
  [
    "notification.created",
    "include_inbox",
    "New persisted inbox notification (changeset.approved, changeset.ci_approved, changeset.submitted, or changeset.ci_approval_needed)."
  ],
  [
    "notification.updated",
    "include_inbox",
    "Inbox notification read-state or actionable-state update (including mark-all-read invalidations)."
  ],
  [
    "run.log",
    "log_run_ids",
    "Incremental live log text chunk (log_chunk) with monotonic log_offset for a running check or automation."
  ],
  [
    "snapshot",
    "include_snapshot",
    "Initial resource snapshot emitted at stream startup before waiting for live transitions."
  ],
  [
    "resync",
    "control frame",
    "Explicit recovery signal when a consumer overflows or its cursor falls behind retention; triggers a clean state refresh from storage."
  ],
  [
    "heartbeat",
    "control frame (every 20s)",
    "Keepalive frame emitted every 20 seconds so edge and reverse proxies never drop idle streams with HTTP 524 timeouts."
  ]
];

const securityBoundaryRows: Array<[string, string]> = [
  [
    "Socket path & permissions",
    "~/.gitslice/runner-events.sock created with mode 0600 inside a 0700 directory. Override with --events-socket <path|none> or GITSLICE_RUNNER_EVENTS_SOCK."
  ],
  [
    "Credential matching",
    "Local CLI watchers verify the runner's target server address and match the credential token via constant-time fingerprint comparison; mismatches transparently fall back to a direct WatchEvents stream."
  ],
  [
    "Principal-only authorization",
    "Every WatchEvents and SubscribeEvents target is authorized strictly against the connecting principal's own read permissions. Exposing a shared CI runner (exposed_to) never elevates read visibility into private slice events."
  ],
  [
    "Account-scoped runner signals",
    "Cross-replica runner dispatch and cancellation signals (RunnerJobReady, CancelAutomationRun) are strictly account-scoped so multi-tenant traffic never leaks across accounts."
  ]
];

export function EventsDoc() {
  return (
    <div>
      <PageHeader
        description="Unified real-time push event streaming over HTTP/2 Connect & gRPC, local runner-events.sock multiplexing, zero-token blocking with gs auto watch, and durable seq:<N> delivery guarantees."
        section="events"
        title="Real-Time Events"
      />

      <DocSectionCard id="overview" title="Overview & architecture">
        <p>
          Gitslice delivers live CI, automation, review, inbox, slice, and runner transitions over a
          single unified streaming architecture—so coding agents never need polling loops and
          browser tabs never open redundant polling timers.
        </p>
        <ul className="space-y-2.5">
          <BulletPoint label="Unified NotificationService.WatchEvents stream:">
            A single server-streaming RPC over HTTP/2 Connect and gRPC carries typed domain updates,
            live <InlineCode>run.log</InlineCode> chunks, and control frames (
            <InlineCode>snapshot</InlineCode>, <InlineCode>heartbeat</InlineCode>,{" "}
            <InlineCode>resync</InlineCode>) for both the web UI and the CLI.
          </BulletPoint>
          <BulletPoint label="Web UI single-tab LiveEventsProvider:">
            In the browser, <InlineCode>LiveEventsProvider</InlineCode> merges every active view&apos;s
            watch scope into one multiplexed <InlineCode>WatchEvents</InlineCode> stream per tab,
            debouncing scope changes, patching React Query caches directly on push events, and
            falling back to 15-second polling only while a stream is degraded.
          </BulletPoint>
          <BulletPoint label="Local runner multiplexing (~/.gitslice/runner-events.sock):">
            A running <InlineCode>gs runner</InlineCode> daemon (either{" "}
            <InlineCode>--events-only</InlineCode> or a full CI runner) maintains one persistent
            authenticated bidirectional <InlineCode>RunnerService.Connect</InlineCode> stream. Local
            CLI commands (<InlineCode>gs auto watch</InlineCode>,{" "}
            <InlineCode>gs submit</InlineCode>, <InlineCode>gs land --wait</InlineCode>) dial{" "}
            <InlineCode>~/.gitslice/runner-events.sock</InlineCode> and multiplex their
            subscriptions (<InlineCode>SubscribeEvents</InlineCode> &rarr;{" "}
            <InlineCode>EventNotice</InlineCode>) over that single upstream connection—waking a
            detached standby CI runner automatically and falling back transparently to direct{" "}
            <InlineCode>WatchEvents</InlineCode> whenever no matching runner is available.
          </BulletPoint>
        </ul>
      </DocSectionCard>

      <DocSectionCard id="agent-quickstart" title="Quick start for coding agents">
        <p>
          Start the lightweight <InlineCode>--events-only</InlineCode> daemon once per workstation
          or agent sandbox (no Docker or Podman required; it never executes CI jobs), then use{" "}
          <InlineCode>gs auto watch</InlineCode>, <InlineCode>gs land --wait</InlineCode>, or{" "}
          <InlineCode>gs submit</InlineCode> to block at{" "}
          <span className="font-semibold text-zinc-950 dark:text-zinc-50">zero LLM tokens</span>{" "}
          until an actionable transition arrives:
        </p>
        <CommandBlock label="agent push-event setup and watch workflows" lang="bash">{`# 1. Start the lightweight push-event daemon (zero Docker/Podman needed)
gs runner start --events-only
# Or install it as a persistent user service (systemd on Linux, launchd on macOS):
gs runner install --events-only --name agent-events

# 2. Wait for pre-merge CI checks; exit non-zero immediately with failing log tails
gs auto watch --changeset <id> --fail-fast --json

# 3. Wait for a specific automation run (arun_...) or check run (run_...)
gs auto watch --run <run-id> --fail-fast

# 4. Wait for post-merge deploy automations triggered on push
gs auto watch <changeset-id> --event push

# 5. Block at zero tokens until a human approves or approves CI
gs auto watch --inbox --changeset <id> --kind changeset.approved,changeset.ci_approved --once --json

# 6. Bypass the local runner socket and connect directly to WatchEvents
gs auto watch --changeset <id> --direct --fail-fast

# 7. Enqueue in the durable land queue and stream live check progress until landed or evicted
gs land <changeset-id> --wait
# Or direct submit (watches required checks and publish by default):
gs submit <changeset-id>`}</CommandBlock>
        <ul className="space-y-2.5">
          <BulletPoint label="Deterministic exit codes & timeouts:">
            <InlineCode>gs auto watch</InlineCode> exits <InlineCode>0</InlineCode> when all watched
            runs pass (or when <InlineCode>--inbox --once</InlineCode> receives a matching
            notification) and exits non-zero with failing log tails on failure. The default{" "}
            <InlineCode>--timeout</InlineCode> is <InlineCode>30m0s</InlineCode> (pass{" "}
            <InlineCode>--timeout 0</InlineCode> for no timeout).
          </BulletPoint>
          <BulletPoint label="Pair with failure-only logs:">
            When a multi-check matrix fails under <InlineCode>--fail-fast</InlineCode>, pull compact
            failure stanzas without <InlineCode>INFO</InlineCode>/<InlineCode>PASS</InlineCode>{" "}
            noise using <InlineCode>gs auto logs --changeset &lt;id&gt; --failures</InlineCode>.
          </BulletPoint>
        </ul>
      </DocSectionCard>

      <DocSectionCard id="watch-events" title="Subscription targets & WatchEvent kinds">
        <p>
          <InlineCode>NotificationService.WatchEvents</InlineCode> (direct stream) and{" "}
          <InlineCode>RunnerService.Connect</InlineCode> (<InlineCode>SubscribeEvents</InlineCode>{" "}
          over the runner stream) share the same subscription model:
        </p>
        <DocTable
          ariaLabel="WatchEvents subscription fields"
          firstColMono
          head={["Field", "Type", "Purpose"]}
          rows={subscriptionTargetRows}
        />
        <p className="pt-2">
          Every non-heartbeat <InlineCode>WatchEvent</InlineCode> includes a monotonic{" "}
          <InlineCode>cursor</InlineCode> (<InlineCode>seq:&lt;N&gt;</InlineCode>), RFC 3339 UTC{" "}
          <InlineCode>timestamp</InlineCode>, and typed payload for its <InlineCode>kind</InlineCode>
          :
        </p>
        <DocTable
          ariaLabel="WatchEvent kinds"
          firstColMono
          head={["Event kind", "Scope", "Description"]}
          rows={watchEventKindRows}
        />
      </DocSectionCard>

      <DocSectionCard id="reliability" title="Reliability & delivery guarantees">
        <p>
          Real-time delivery is treated as a wakeup accelerator on top of durable storage—never as a
          fire-and-forget channel that can silently drop transitions:
        </p>
        <ul className="space-y-2.5">
          <BulletPoint label="Storage as source of truth & durable seq:<N> cursors:">
            Every domain state transition writes a strictly monotonic sequence number in{" "}
            <InlineCode>domain_events</InlineCode> (retained for 7 days). Clients persist the latest{" "}
            <InlineCode>seq:&lt;N&gt;</InlineCode> cursor and send{" "}
            <InlineCode>since_cursor</InlineCode> on reconnect, scope change, or runner-socket
            failover so missed transitions replay cleanly in order without wall-clock skew bugs.
          </BulletPoint>
          <BulletPoint label="Explicit resync recovery:">
            If a slow consumer overflows its live buffer or reconnects with a cursor older than
            retention, the server emits an explicit <InlineCode>resync</InlineCode> frame instead of
            silently advancing past gaps. Both <InlineCode>LiveEventsProvider</InlineCode> and{" "}
            <InlineCode>gs auto watch</InlineCode> handle <InlineCode>resync</InlineCode> by
            refreshing watched state from storage before resuming.
          </BulletPoint>
          <BulletPoint label="20s heartbeats & 30s safety reconcile:">
            Streams emit <InlineCode>heartbeat</InlineCode> keepalives every 20 seconds to prevent
            idle <InlineCode>HTTP 524</InlineCode> proxy timeouts, while server watch sessions run a
            30-second storage reconcile pass alongside push wakeups and only advance internal{" "}
            <InlineCode>seen*</InlineCode> delivery state after a frame send succeeds.
          </BulletPoint>
          <BulletPoint label="Slow-subscriber eviction & inbox deduplication:">
            On <InlineCode>~/.gitslice/runner-events.sock</InlineCode>, the runner syncs upstream
            subscriptions before writing its <InlineCode>OK</InlineCode> handshake and evicts slow
            local subscribers on buffer overflow instead of dropping frames. The CLI automatically
            fails over to direct <InlineCode>WatchEvents</InlineCode> from its last{" "}
            <InlineCode>seq:&lt;N&gt;</InlineCode> cursor, and{" "}
            <InlineCode>gs auto watch --inbox</InlineCode> deduplicates notifications by ID across
            reconnects.
          </BulletPoint>
        </ul>
      </DocSectionCard>

      <DocSectionCard id="local-socket-security" title="Local Unix socket & security">
        <p>
          Multiplexing local CLI watchers through a shared runner daemon stays strictly isolated per
          user, per credential, and per account:
        </p>
        <DocTable
          ariaLabel="Local Unix socket and authorization guarantees"
          head={["Guarantee", "Behavior"]}
          rows={securityBoundaryRows}
        />
        <p>
          The local socket uses single-reader bounded-line framing so early frames arriving right
          after the handshake are never lost, plus 30-second keepalive pings so wedged connections
          are detected and failed over automatically. For full CI runner installation, standby
          behavior, and container execution, see the{" "}
          <DocLink section="runners">Runners documentation</DocLink> and{" "}
          <DocLink section="agents">Agents guide</DocLink>.
        </p>
        <div className="mt-4">
          <NextDocCard
            description="Configure the runner daemon for push events, self-hosted CI pools, and sandboxed agent jobs."
            section="runners"
            title="Runners"
          />
        </div>
      </DocSectionCard>
    </div>
  );
}
