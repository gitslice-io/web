---
title: "Real-Time Events for Coding Agents: Zero Polling and Zero-Token Waiting"
dek: "Stop burning LLM tokens on sleep loops while waiting for CI, deploys, or human approvals. Gitslice pushes live updates straight to your coding agents, CLI, and browser—so agents wait at zero tokens and react the instant something changes."
date: "2026-12-26"
category: "Agents"
tags:
  - "Coding Agents"
  - "Real-Time Events"
  - "Workflows"
keywords:
  - "Gitslice"
  - "coding agents"
  - "real-time events"
  - "gs auto watch"
  - "zero-token waiting"
  - "CI push notifications"
  - "agent workflows"
imageAlt: "Gitslice real-time events for coding agents showing zero-token waiting with gs auto watch, instant CI failure wakeups, and live human approval handoffs."
highlights:
  - "Zero-token gs auto watch"
  - "Instant CI failure logs"
  - "One shared --events-only connection"
---

Ask a coding agent to fix a bug and ship it. It reads the codebase, writes the patch, and pushes in 30 seconds—and then spends the next ten minutes running `sleep 30 && check status` over and over while waiting for CI checks, post-merge deploys, or your code review.

Polling is a minor annoyance for a human glancing at a terminal, but it hurts coding agents in every direction. Every `"still running..."` check burns another LLM turn and clutters the context window with repeated status output. Every fixed sleep interval adds dead latency before the agent notices a red test. And when you run several agents in parallel, dozens of polling loops pile up noisy traffic and still risk timing out before a reviewer gets back from lunch.

Gitslice replaces polling loops with **real-time push events** across the CLI and web UI—so coding agents wait at zero tokens and wake up the moment something actually happens.

```metrics
title: Waiting on CI, deploys, and reviews with live push
items:
  - label: LLM tokens while waiting
    value: "0"
    detail: "Block in a single command until a check finishes or an approval arrives"
    accent: emerald
  - label: Failure reaction
    value: "Instant"
    detail: "Exit immediately on the first red check with the failing log tail"
    accent: sky
  - label: Local listener overhead
    value: "No Docker"
    detail: "One lightweight --events-only connection shared across local agents"
    accent: amber
```

## 1. Real-time push instead of polling loops

Instead of asking `"are we done yet?"` every 30 seconds, Gitslice pushes updates straight to your terminal and browser the moment a check fails, a build passes, a deploy finishes, or a teammate clicks **Approve**.

For coding agents and scripts, that turns fragile polling loops into three clean, single-command waits with `gs auto watch`:

### Fail fast on CI with logs ready to act on

```bash
gs auto watch --fail-fast
```

While CI runs, `gs auto watch --fail-fast` blocks in the shell at **zero LLM tokens**. If everything passes, it exits `0`. The moment any required check fails, it exits non-zero right away—instead of waiting out the rest of a slow test matrix—and prints the failing log tail so your agent can start fixing the bug on its very next turn. (Pass `--json` for structured output, or follow up with `gs auto logs --changeset <id> --failures` when you want compact failure excerpts across a full matrix.)

### Wait for post-merge deploys

```bash
gs auto watch <cs> --event push
```

After a changeset lands, filter by `--event push` to wait cleanly for post-merge rollouts and deploy automations without mixing in earlier pre-merge check runs.

### Pause for human approval at zero tokens

```bash
gs auto watch --inbox --changeset <id> \
  --kind changeset.approved,changeset.ci_approved --once --json
```

Human-in-the-loop gates are where polling loops break down worst: either the script gives up too early, or the agent burns tokens endlessly while a teammate is in a meeting. With `--inbox` and `--once`, your agent pauses at zero tokens until the exact approval arrives (add `changeset.changes_requested` if you want it to wake on feedback too), then exits `0` with clean JSON so the agent can immediately continue and land.

You don't even have to change your everyday landing habits to get live updates: `gs submit` and `gs land --wait` already listen for live push events automatically, and open Gitslice browser tabs stay live across checks, reviews, logs, and inbox badges without manual refreshes.

## 2. One lightweight connection for all local agents (`--events-only`)

Every `gs auto watch`, `gs land --wait`, and `gs submit` command works out of the box with zero setup. When you run multiple coding agents or terminal tabs on a laptop or agent sandbox, you can do even better by starting a lightweight local event listener once:

```bash
# Run in the foreground (no Docker or Podman required)
gs runner start --events-only

# Or install as a background service (systemd on Linux, launchd on macOS)
gs runner install --events-only --name my-events
```

Running with `--events-only` requires **no Docker or Podman** and never executes CI jobs. It keeps a single persistent connection open to Gitslice and shares it safely across all local `gs` commands for your account on that machine. If the listener isn't running—or if a command targets a different account—`gs` falls back automatically to a direct connection. And if you already run a full self-hosted CI runner with `gs runner start`, it already gives your local commands this shared connection automatically.

## 3. Built so agents don't hang or miss approvals

Push streams are only useful for autonomous agents if you can trust them not to stall mid-task. Gitslice's live event delivery is designed around three practical guarantees:

- **Automatic reconnect and catch-up:** If your Wi-Fi drops, your laptop goes to sleep, or the local listener restarts, active watches reconnect automatically and pick up right where they left off—without missing an approval or printing duplicate notifications.
- **Self-healing delivery:** There are no silent drops. If a connection gets backed up or interrupted during a busy CI burst, Gitslice automatically resyncs against authoritative state rather than leaving an agent hanging until timeout.
- **Strictly scoped to your permissions:** Event streams only deliver updates for accounts, repos, and slices you can already read, and only your own inbox notifications.

## 4. Before vs. after for agent velocity

Switching from polling scripts to live push cuts both wasted tokens and wall-clock turnaround across every edit-test-review cycle:

```compare
title: "Coding-agent waits: polling loop vs. real-time push"
columns: ["Dimension", "Polling loop", "Real-time push (`gs auto watch`)"]
rows:
  - ["**Reaction time**", "Waits for the next 15–60s sleep timer", "**Instant** wakeup on pass, fail, or approval"]
  - ["**LLM tokens while waiting**", "1 turn + status output per poll", "**0 tokens** while blocked in one command"]
  - ["**Failure recovery**", "Detect red status, then fetch logs in extra turns", "**Immediate exit + failing log tail** (`--fail-fast`)"]
  - ["**Concurrent agents**", "Noisy repeated status traffic across agents", "**One shared `--events-only` connection** on the machine"]
  - ["**Human handoffs**", "Brittle timeouts or idle token burn while waiting", "**Zero-token `--inbox --once`** wait until approved"]
```

## 5. Get started

Upgrade the CLI, optionally install the lightweight `--events-only` listener, and replace your polling loops with `gs auto watch`:

```bash
gs upgrade
gs runner install --events-only --name my-events
gs auto watch --fail-fast
```

For full flag tables, inbox notification kinds, and JSON scripting examples, read the [Real-Time Events docs](/doc/events), the [Agents Guide](/doc/agents), and the [Runners Documentation](/doc/runners).

**Further reading:**
- [The Gitslice Runner Daemon: Push Events by Default, Self-Hosted CI on Demand](/blogs/the-gitslice-runner-daemon) — how `gs runner` handles local push sharing and optional containerized CI.
- [Designing CLI Output for Coding Agents](/blogs/cli-ergonomics-for-coding-agents) — failure-only CI logs (`gs auto logs --failures`), readiness checklists with `fix:` hints, and one-step flaky-check recovery.
