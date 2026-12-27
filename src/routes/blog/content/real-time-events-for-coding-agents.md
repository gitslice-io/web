---
title: "Real-Time Event Streaming for Coding Agents: Zero Polling, Zero-Token Waiting, and Zero-Loss Delivery"
dek: "How Gitslice's unified WatchEvents pipeline, local runner-events.sock multiplexing, durable seq:<N> cursors, and zero-token gs auto watch eliminate agent polling loops and missed events."
date: "2026-12-26"
category: "Agents"
tags:
  - "Coding Agents"
  - "Real-Time Events"
  - "Architecture"
keywords:
  - "Gitslice"
  - "coding agents"
  - "real-time event streaming"
  - "gs auto watch"
  - "zero-token waiting"
  - "runner-events.sock"
  - "WatchEvents HTTP/2"
  - "durable event cursor"
imageAlt: "Gitslice real-time event streaming architecture for coding agents showing zero-polling push wakeups, local runner-events.sock multiplexing, and durable seq cursors."
highlights:
  - "Zero-token gs auto watch"
  - "Shared runner-events.sock"
  - "Durable seq:<N> cursors"
---

Coding agents do not spend most of their wall-clock time writing code. They spend it waiting—for pre-merge CI checks, post-merge deploy automations, human code-review approvals, and external CI approval gates. When your source-control CLI only offers status snapshots, every wait turns into a polling loop: `sleep`, query status, burn another LLM turn reading `"still running..."`, and repeat until a check fails or a timeout hits.

We built and hardened a unified real-time event streaming pipeline across Gitslice—from durable storage cursors and multi-replica fan-out to the browser's `LiveEventsProvider`, a local runner event socket (`~/.gitslice/runner-events.sock`), and zero-token blocking commands like `gs auto watch`. The goal is simple: agents and humans should react in sub-second latency, spend zero LLM tokens while waiting, and never silently miss a state transition across proxy drops or reconnects.

```metrics
title: Real-time event delivery guarantees
items:
  - label: Tokens burned while waiting
    value: "0"
    detail: "gs auto watch blocks in the shell until a matching or terminal event arrives"
    accent: emerald
  - label: Stream keepalive
    value: "20s"
    detail: "Heartbeats prevent edge proxies from dropping quiet streams with HTTP 524"
    accent: sky
  - label: Safety reconcile
    value: "30s"
    detail: "Storage-backed safety pass runs alongside instant push wakeups"
    accent: violet
  - label: Local socket isolation
    value: "0600"
    detail: "User-private ~/.gitslice/runner-events.sock with token-fingerprint auth"
    accent: amber
```

## 1. The agent polling bottleneck

Polling is a minor annoyance for a human glancing at a terminal, but it breaks down quickly for autonomous coding agents:

- **Wasted tokens and context pollution:** Every `sleep 20 && gs cs status` or `gh pr checks` check-in consumes a full model turn and appends repetitive status output to the conversation window, pushing relevant code and diff context further out of focus.
- **Compounding reaction lag:** Polling every 15–60 seconds adds half an interval of dead air to every single transition. Across a multi-patchset fix cycle—push, fail on lint, fix, fail on integration test, fix, wait for reviewer approval, deploy—those wasted half-intervals stack into minutes of idle wall-clock time.
- **Flaky timeouts and rate limits at fleet scale:** When dozens of parallel agents poll the same server every few seconds, they generate noisy read traffic that does no useful work, while short script timeouts prematurely abort long builds and force agents into recovery turns.
- **Awkward human-in-the-loop gates:** Waiting for a teammate to approve a changeset or approve external-contributor CI checks is notoriously brittle with polling loops—either the loop exits too early and forgets the task, or it burns tokens indefinitely while the reviewer is away.

What coding agents actually need is a **deterministic, zero-token blocking primitive** backed by real push delivery: call one command, sleep at zero model cost while platform work runs, and wake up immediately with structured JSON and failure log tails the moment something actionable happens.

## 2. Real-time push built for both humans and agents

Rather than building separate webhook hacks for the CLI and polling timers for the browser, Gitslice routes live updates through one unified streaming protocol.

```mermaid
flowchart LR
  Store["Durable Storage (domain_events seq)"] --> Bus["Watch Session + 30s Reconcile"]
  Bus -->|"WatchEvents (HTTP/2 Connect & gRPC, 20s heartbeat)"| Web["Web UI (LiveEventsProvider)"]
  Bus -->|"RunnerService.Connect (EventNotice)"| Runner["Local gs runner daemon"]
  Runner -->|"~/.gitslice/runner-events.sock (0600)"| CLI["gs auto watch / gs submit / gs land --wait"]
  CLI -.->|"Automatic direct WatchEvents fallback"| Bus
```

### Unified `NotificationService.WatchEvents` over HTTP/2

Every client—whether the web app or a standalone CLI invocation—speaks the same `NotificationService.WatchEvents` server-streaming RPC over HTTP/2 Connect and gRPC. A single stream carries typed updates across the entire lifecycle: `check.updated`, `automation.updated`, `changeset.updated`, `notification.created`, `notification.updated`, `review.updated`, `issue.updated`, `release.updated`, `mirror.updated`, `runner.updated`, and incremental `run.log` chunks, alongside `"snapshot"`, `"heartbeat"`, and `"resync"` control frames.

Two details make this work smoothly in real-world networks:

- **Single-tab web multiplexing:** In the browser, `LiveEventsProvider` merges every active component's watch scope—changesets, inbox notifications, slice activity, runner status, and live logs—into one HTTP/2 stream per tab, debouncing scope changes and patching the query cache directly without spawning duplicate connections.
- **20-second keepalive heartbeats:** Quiet CI builds or long waits for a human review can sit idle for minutes. Emitting a `"heartbeat"` frame every 20 seconds keeps traffic moving over the stream so Cloudflare and other edge proxies never sever idle connections with `HTTP 524` timeouts.

### Reusing the local runner connection (`~/.gitslice/runner-events.sock`)

When dozens of local agent processes or terminal tabs run on the same workstation or sandbox, opening a separate long-lived upstream stream per command is unnecessary overhead.

Instead, an agent running `gs runner start --events-only`—which requires **zero Docker or Podman** and never executes CI jobs—or a full self-hosted CI runner maintains one persistent, authenticated bidirectional `RunnerService.Connect` stream to Gitslice. On Linux and macOS, the daemon exposes a user-private Unix domain socket at `~/.gitslice/runner-events.sock` (file mode `0600`):

```bash
# Lightweight event-listener mode for coding agents (no Docker/Podman required)
gs runner start --events-only

# Or install it as a persistent user service (systemd on Linux, launchd on macOS)
gs runner install --events-only --name agent-events
```

Whenever a local `gs auto watch`, `gs submit`, or `gs land --wait` command runs, it dials `~/.gitslice/runner-events.sock`, verifies both the target server address and a constant-time token fingerprint against the runner's credentials, and multiplexes its watch filters (`SubscribeEvents` → `EventNotice`) onto the runner's single upstream connection:

- **Automatic standby wakeups:** If a full CI runner has detached to standby while idle, attaching a local watcher wakes it automatically without manual intervention.
- **Transparent direct fallback:** If no runner is running, the credentials belong to a different account, or the runner restarts mid-watch, the CLI transparently opens a direct authenticated `NotificationService.WatchEvents` stream (you can also bypass the socket explicitly with `--direct`).

## 3. Zero-token waiting with `gs auto watch`, `gs land --wait`, and `gs submit`

With push delivery underneath, coding agents replace multi-turn polling loops with a single blocking command. While blocked in the shell, the agent uses **zero LLM tokens**, wakes within sub-second latency on the first actionable transition, and receives structured output it can act on immediately.

### Pre-merge CI checks with immediate failure log tails

```bash
# Block until all checks pass, or exit non-zero immediately with failing log tails
gs auto watch --changeset <id> --fail-fast --json

# Or watch a specific automation run (arun_...) or check run (run_...)
gs auto watch --run <run-id> --fail-fast
```

Passing `--fail-fast` returns the moment any required check or automation turns red instead of waiting out the rest of a slow test matrix, printing the failing log tail so the agent can start fixing the root cause on its very next turn. The default `--timeout` is `30m0s` (or pass `--timeout 0` for no timeout).

### Post-merge deploy automations

```bash
# After landing, watch post-merge push automations/deploys for that changeset
gs auto watch <changeset-id> --event push
```

Filtering by `--event push` keeps the watcher focused strictly on post-merge pipelines without mixing in earlier pre-merge check runs.

### Blocking until a human approves or approves CI

```bash
# Sleep at zero LLM tokens until a reviewer approves the changeset or approves CI
gs auto watch --inbox --changeset <id> --kind changeset.approved,changeset.ci_approved --once --json
```

Combining `--inbox`, `--changeset`, repeatable or comma-separated `--kind` filters, and `--once` turns human review gates into a clean synchronous wait. Unrelated inbox traffic never wakes the agent; the exact approval event exits `0` with the JSON payload so the agent can immediately proceed to land.

### Queue-first landing and direct submit

```bash
# Enqueue in the durable land queue and stream live check progress until landed or evicted
gs land <changeset-id> --wait

# Or submit directly (watches required checks and publish by default)
gs submit <changeset-id>
```

Both `gs land --wait` and `gs submit` sit on the exact same push-event stream—reusing `~/.gitslice/runner-events.sock` when available and falling back to direct `WatchEvents` otherwise.

```callout
type: tip
title: Pair push wakeups with failure-only logs
body: When `gs auto watch --fail-fast` exits non-zero on a complex failure and you want extra context without flooding the context window, follow up with `gs auto logs --changeset <id> --failures` to extract only the failing test or compiler stanzas.
```

## 4. Engineering for zero-loss delivery

Real-time streaming is easy to demo and notoriously easy to get subtly wrong in production. Two classic failure modes cause silent hangs for agents waiting on push streams:

1. **Wall-clock cursors lose events:** Resuming a stream with `"events since 2026-12-26T18:04:12.401Z"` breaks whenever application servers and databases have slight clock skew, or when two transitions commit within the same timestamp tick—leaving a client permanently waiting on an update that already happened.
2. **Fire-and-forget pub/sub silently drops frames:** If an in-memory channel fills up under bursty CI traffic, a proxy drops an HTTP/2 connection, or a local socket consumer stalls briefly, pure pub/sub drops the event on the floor with no signal to the watcher.

We hardened every hop of Gitslice's event path so neither failure mode can silently strand a waiting agent.

### Storage as source of truth + durable monotonic `seq:<N>` cursors

In Gitslice, the live bus is a wakeup accelerator—**durable storage is always the source of truth**. Every domain state transition records a strictly monotonic sequence number (`seq`) in `domain_events`.

Each non-heartbeat `WatchEvent` carries an opaque monotonic cursor (`seq:<N>`). Whenever a client reconnects—after an edge timeout, a network blip, a runner socket failover, or a Web UI tab changing watch scopes—it passes `since_cursor: "seq:<N>"` in `WatchEventsRequest` (or `SubscribeEvents` over the runner connection). The server replays every missed transition cleanly in order from `domain_events`.

What if a consumer was disconnected for so long that its cursor fell behind event retention, or its live buffer overflowed? Instead of silently skipping gaps, the server emits an explicit `"resync"` frame. Both the browser's `LiveEventsProvider` and `gs auto watch` treat `"resync"` as a deterministic signal to refresh watched state from storage before continuing.

### Zero-silent-drop guarantees end-to-end

- **Never advance delivery state before a send succeeds:** Server watch sessions only advance their `seen*` tracking after a frame is actually delivered onto the stream. A write error during a disconnect never marks an undelivered check or approval transition as seen.
- **30-second safety-net reconcile:** Alongside instant push wakeups, every watch session runs a `30s` storage reconcile pass. Even if an in-memory wakeup were ever delayed across replicas, storage reconciliation catches the transition automatically.
- **Evict slow local subscribers instead of dropping frames:** On `~/.gitslice/runner-events.sock`, the runner syncs upstream subscriptions before acknowledging the local handshake and uses single-reader framing so early frames arriving right after connect are never lost. If a local subscriber falls behind and overflows its buffer, the runner explicitly evicts that subscriber rather than silently dropping events—causing `OpenPushEventStream` to fail over cleanly to a fresh stream from its last `seq:<N>` cursor, while `gs auto watch --inbox` deduplicates notifications by notification ID across reconnects.
- **Strict principal-scoped authorization and multi-replica isolation:** Every event subscription is authorized strictly against the connecting principal's own read permissions. Exposing a shared CI runner (`exposed_to`) to execute checks for another account or slice never elevates that runner's or local agent's visibility into private slice events. Across multi-replica server deployments, internal runner signals (`RunnerJobReady` and `CancelAutomationRun`) are strictly account-scoped over `clusterbus`.

## 5. Impact on agent velocity: polling vs. real-time push

Replacing polling scripts with a reliable push-event stream changes both how fast coding agents iterate and how much context they keep clean for actual engineering work:

```compare
title: "Coding-agent wait loop: polling vs. Gitslice real-time push"
columns: [Dimension, Naive polling loop, "Gitslice push (gs auto watch + runner-events.sock)"]
rows:
  - ["**LLM tokens spent waiting**", "1 model turn + status payload per poll interval", "**0 tokens** while blocked in a single shell call"]
  - ["**Detection latency**", "15–60s poll intervals waiting for the next timer", "**Sub-second** push wakeup on pass, fail, or approval"]
  - ["**Failure triage**", "Detect red status, look up run ID, fetch logs in follow-up turns", "**Immediate non-zero exit + failing log tail** (`--fail-fast`)"]
  - ["**Human approval gates**", "Brittle timeouts or endless polling while reviewer is away", "**Deterministic `--inbox --kind ... --once` block** until approved"]
  - ["**Reconnect & failover safety**", "Ad-hoc retries risk missed transitions or rate limits", "**Durable `seq:<N>` catch-up**, explicit `resync`, and 30s reconcile"]
  - ["**Web & CLI parity**", "Separate polling timers across browser tabs and terminals", "**One `WatchEvents` stream** powering `LiveEventsProvider` and CLI"]
```

In practice, an agent's end-to-end landing loop collapses into four deterministic commands with zero sleep timers:

```bash
# 1. Push local changes to a changeset
gs push --all -m "fix parser edge case"

# 2. Wait at zero LLM tokens for pre-merge checks (exits immediately on first failure)
gs auto watch --changeset <id> --fail-fast --json

# 3. If a human approval is required, sleep cleanly until approved
gs auto watch --inbox --changeset <id> --kind changeset.approved --once --json

# 4. Enqueue to land with live progress, then verify post-merge deploy
gs land <id> --wait && gs auto watch <id> --event push
```

## 6. Try it today

Upgrade the CLI, start the lightweight `--events-only` daemon (no Docker required), and switch your agent workflows from polling loops to `gs auto watch`:

```bash
gs upgrade
gs runner install --events-only --name agent-events
gs auto watch --changeset <id> --fail-fast
```

Every command, `WatchEvent` kind, cursor guarantee, and runner mode is documented in [Real-Time Events](/doc/events), the [Agents Guide](/doc/agents), [Runners Documentation](/doc/runners), [Automations & CI Guide](/doc/automations), and [CLI Reference](/doc/cli).

**Further reading:**
- [The Gitslice Runner Daemon: Push Events by Default, Self-Hosted CI on Demand](/blogs/the-gitslice-runner-daemon) — how `gs runner` serves local push multiplexing and optional containerized CI from one outbound connection.
- [Designing CLI Output for Coding Agents](/blogs/cli-ergonomics-for-coding-agents) — failure-only CI logs (`gs auto logs --failures`), unified readiness checklists with `fix:` hints, and one-step flaky-check recovery.
- [Faster Cold Checkouts, Zero-Egress Edge Reads, and a Durable Land Queue](/blogs/fast-reads-and-durable-land-queue) — how `gs land` persists across replicas and restarts.
- [Cutting Gitslice Web's Initial Bundle by 49% and Speeding Up Every Route](/blogs/faster-web-navigation-and-smaller-bundles) — companion frontend performance improvements across `gitslice.io`.
