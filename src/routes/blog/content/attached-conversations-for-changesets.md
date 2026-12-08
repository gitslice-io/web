---
title: "Attached Agent Conversations for Changesets: Reviewing the Why, Not Just the Diff"
dek: Diffs alone hide the prompt, constraints, and trade-offs behind agent-authored code. Attach strictly the patchset-generating conversation slice — scrubbed for secrets — right beside the diff.
date: 2026-12-07
category: Agents
tags:
  - agents
  - code-review
  - workflows
keywords:
  - Gitslice
  - attached conversations
  - coding agent code review
  - Agent Context
  - Claude Code
  - Codex CLI
  - Cursor
  - OpenCode
  - Antigravity
  - patchset provenance
imageAlt: "Gitslice Attached Agent Conversations: scoped patchset transcripts, secret redaction, and the Agent Context review drawer."
highlights:
  - "5 agent harnesses"
  - "Scoped per patchset"
  - "Auto secret redaction"
---

Code review used to assume a human typed every line of a diff — and therefore carried the full mental model of why it was written that way. When something looked surprising on line 142, you left a comment and the author recalled the trade-off from memory.

Coding agents broke that assumption.

An engineer can now steer Claude Code, Codex CLI, Cursor, OpenCode, or Antigravity through a 400-line refactor across nine files in a few minutes. The resulting diff tells reviewers *what* changed, and almost nothing about *why* it changed:

- What prompt and constraints did the author actually give the agent?
- Which alternative designs were discussed and rejected?
- Did that unusual fallback come from a deliberate requirement — or an unprompted guess by the model?
- Which model and harness version generated this patchset, and what did it verify before stopping?

Without that context, reviewers either burn time reverse-engineering intent from raw lines of code, or rubber-stamp diffs that look clean on the surface while missing subtle assumptions underneath.

That is why we added **attached conversations for changesets**. Gitslice lets you attach strictly the conversation slice that produced a patchset — automatically scrubbed for secrets and annotated with harness, version, model, and token metadata — so reviewers can open the **Agent Context** drawer right next to the diff.

## 1. Why we added this feature

When we started reviewing high volumes of agent-authored changesets on our own codebase, we noticed three recurring review failures:

1. **Changeset descriptions lag behind reality.** Even disciplined authors summarize the final outcome, not the intermediate constraints, edge cases, or course corrections that actually shaped the code.
2. **Reviewing code without reviewing the prompt misses half the bugs.** Many agent mistakes are not syntax errors or obvious logic bugs — they are subtle mismatches between what the author asked for and what the model inferred. Reading the author's three-sentence prompt often surfaces a misunderstanding in ten seconds that would take twenty minutes to spot in the diff alone.
3. **Pasting raw transcripts into comments does not scale.** A single coding-agent session often spans hours and touches three unrelated tasks. Dumping an entire session log onto a changeset buries reviewers in noise and leaks context from earlier work that has nothing to do with the diff in front of them.

The real unit of provenance is not "the whole session." It is **the exact slice of the conversation that generated this patchset**.

## 2. Strictly the slice that produced the patchset

Developers rarely restart their coding agent between every patchset or feature. You finish one changeset, stay in the same session, and ask the agent to tackle the next fix or address review feedback.

Gitslice handles multi-feature sessions cleanly by scoping each attachment to the turns that actually produced that patchset:

```mermaid
flowchart LR
  subgraph S["Single long-running coding-agent session"]
    T1["Turns 1-6<br/>Feature A initial work"] --> W1(["Watermark after gs create"])
    W1 --> T2["Turns 7-11<br/>Review fixes for Feature A"] --> W2(["Watermark after gs modify"])
    W2 --> T3["Turns 12-16<br/>Unrelated Feature B"] --> W3(["Watermark after next gs create"])
  end
  T1 -. "Attached to" .-> P1["Changeset A · Patchset 1"]
  T2 -. "Attached to" .-> P2["Changeset A · Patchset 2"]
  T3 -. "Attached to" .-> P3["Changeset B · Patchset 1"]
```

- **Workspace cursor watermarks:** Each time you attach a conversation during `gs create`, `gs modify`, or `gs cs attach-conversation`, Gitslice records a transcript cursor watermark for that workspace. The next patchset starts cleanly right after the previous watermark.
- **Earliest-relevant-edit fallback:** If there is no prior watermark yet — for example, you have been chatting in a long session before running your first `gs create` — Gitslice locates the earliest edit turn touching files in the patchset and slices from there rather than dragging in unrelated earlier chatter.
- **Explicit override when you want one:** Pass `--from-cursor <event-id>` whenever you want to start the slice from a specific event ID in the transcript.

Each attachment binds to a specific **patchset**, not just the changeset as a whole, so Patchset 1 carries the original implementation conversation and Patchset 2 carries the follow-up review-fix conversation.

## 3. Works across five coding-agent harnesses

Teams rarely standardize on a single coding agent. Gitslice auto-detects and parses transcripts across five harnesses out of the box, recording both the harness version and the exact model used on each assistant reply (even when a session switches models mid-stream):

```compare
title: Supported coding-agent harnesses
columns: [Harness, CLI flag value, What Gitslice extracts]
rows:
  - ["Claude Code", "`claude`", "User prompts, assistant replies, tool calls, harness version, per-reply model & tokens"]
  - ["Codex CLI", "`codex`", "User prompts, assistant replies, tool calls, harness version, per-reply model & tokens"]
  - ["Cursor", "`cursor`", "User prompts, assistant replies, tool calls, harness version, per-reply model & tokens"]
  - ["OpenCode", "`opencode`", "User prompts, assistant replies, tool calls, harness version, per-reply model & tokens"]
  - ["Antigravity", "`agy`", "User prompts, assistant replies, tool calls, harness version, per-reply model & tokens"]
```

In most workspaces, you do not need to pass `--harness` or `--transcript` — `gs` detects the active harness session automatically. When you run multiple agents side by side or want to point at a specific session file, `--harness` and `--transcript` let you override detection explicitly.

## 4. Two capture modes: `messages` vs. `full`

Not every team wants the same level of detail in review, so Gitslice offers two capture modes:

```compare
title: Conversation capture modes
columns: [Mode, Included content, Ideal use case]
rows:
  - ["`messages` (default)", "User prompts and assistant replies, plus harness/model metadata", "Everyday code review: crisp signal on intent, constraints, and reasoning with zero tool noise"]
  - ["`full`", "Everything in `messages`, plus tool calls, tool inputs/outputs, and token usage", "Auditing complex refactors, verifying which commands ran, or studying agent behavior"]
```

We made `messages` the default deliberately. For most reviews, reading the human prompts and the agent's explanations gives 90% of the context in a tenth of the scroll height. When you do want the complete execution trace, `full` mode captures every tool call — and the review UI keeps it readable.

## 5. Turning it on: installer, config, or one-off CLI

Attached conversations are **opt-in**, and you can adopt them at whatever granularity fits your workflow.

### Enable during installation

The `gs` installer prompts interactively to choose `[M]essages (default)`, `[f]ull`, or `[n]o` — and supports non-interactive flags or environment variables for dotfiles and CI images:

```bash
# Interactive install (prompts for conversation attachment mode)
curl -fsSL https://gitslice.io/install.sh | sh

# Scripted install with messages mode enabled
curl -fsSL https://gitslice.io/install.sh | sh -s -- --attach-conversation=messages

# Or via environment variable (messages, full, or 0)
GS_ATTACH_CONVERSATION=full curl -fsSL https://gitslice.io/install.sh | sh
```

### Enable as your default in `gs config`

Turn automatic scoped attachment on or off anytime:

```bash
gs config set attach_conversation true
gs config set conversation_mode messages   # or full
```

When enabled, `gs create` and `gs modify` automatically attach the scoped conversation slice for each new patchset. You can always skip attachment on a single command with `--no-attach-conversation`.

### Attach inline or after the fact

If you prefer manual attachment per changeset:

```bash
# Attach inline while creating or updating a changeset
gs create --all --attach-conversation -m "auth: tighten token refresh lock"
gs modify --attach-conversation --conversation-mode full

# Preview the exact extracted slice locally without uploading or moving the cursor
gs cs attach-conversation --dry-run

# Attach to an existing changeset or a specific patchset
gs cs attach-conversation cs_abc123 --patchset 2 --mode messages
```

## 6. Privacy and secret redaction by default

Developer transcripts routinely pass near API keys, bearer tokens, private keys, and connection strings. We designed attached conversations with conservative defaults so you never have to choose between review context and secret hygiene:

```callout
type: tip
title: Opt-in, previewable, and redacted before upload
body: Conversation attachment is strictly opt-in. Run `gs cs attach-conversation --dry-run` anytime to inspect the exact turns that would be uploaded without touching the server or advancing your cursor. Before anything leaves your machine, `gs` automatically scrubs common credentials, tokens, and secrets — and marks the attached transcript with a **Secrets redacted** badge in the UI.
```

Visibility follows your changeset's slice read permissions: only people and agents who can read the changeset can view its attached conversation.

## 7. Reviewing with the Agent Context drawer

On the changeset detail page, attached conversations open in the **Agent Context** drawer right beside the diff — never forcing you to jump to another tab or lose your place in the code.

At the top of the drawer, reviewers see the exact provenance at a glance:

- **Harness and version** (for example, `Claude Code`, `Codex CLI`, `Cursor`, `OpenCode`, or `Antigravity`)
- **Capture mode** (`Messages` or `Full capture`), **turn count**, and **input/output token totals**
- **Secrets redacted** badge confirming automated scrubbing ran before storage
- **Patchset selector and cursor range**, so you always know which patchset's slice you are reading
- **Per-reply model badges**, making it obvious when a cheaper model handled mechanical edits and a larger reasoning model handled the core design

When a patchset is uploaded in `full` mode, coding agents often execute long bursts of pure tool calls — reading a dozen files, running grep searches, and invoking test suites before writing the next explanation. Rather than making reviewers scroll past twenty consecutive tool bubbles, the Agent Context drawer automatically collapses any run of two or more consecutive pure tool-call turns into a single compact summary card showing:

- How many turns and total tool calls ran in the burst
- Top tool counts at a glance (such as `read_file ×14`, `run_command ×4`)
- An error indicator if any tool call failed along the way
- Clickable file links that jump straight to the matching file in the changeset diff

Expand the summary card whenever you want to inspect the exact command output or tool payload, and keep it collapsed when you just want the narrative arc of the change.

## 8. Reviewing intent, not just syntax

As coding agents take on more of the typing, the bottleneck in software engineering shifts squarely to **review and verification**. Good review tooling should not make humans play detective on 500-line diffs when the exact prompts, trade-offs, and constraints already exist on the author's machine.

Attach the slice of the conversation that created the patchset, keep it cleanly isolated per changeset, scrub secrets automatically, and put it right next to the diff. You end up with faster reviews, fewer misunderstandings, and a permanent record of *why* the code looks the way it does.

Learn more about Gitslice's agent workflows in the [Agents guide](/doc/agents), explore every flag in the [CLI Reference](/doc/cli), or read how we bring agent harnesses into source control in [Coding Agents in Large Codebases](/blogs/agent-harnesses-in-large-codebases).
