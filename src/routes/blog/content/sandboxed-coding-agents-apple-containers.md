---
title: "Sandboxed Coding Agents: Apple Silicon MicroVMs, Egress Proxies & Scoped Slices"
dek: "Running autonomous coding agents locally shouldn't mean handing them your host filesystem, raw LLM API keys, and unrestricted internet access. Gitslice now runs BYOA agents inside disposable Apple Silicon microVMs or Docker/Podman containers behind a host-side credential and egress proxy."
date: 2026-12-13
category: Agents
tags:
  - Agents
  - Security
  - Runners
keywords:
  - sandboxed coding agents
  - Apple container macOS microVM
  - Claude Code container sandbox
  - Codex sandbox runner
  - coding agent egress proxy
  - credential injecting LLM proxy
  - least privilege coding agent VCS
  - Gitslice action.agent
imageAlt: "Gitslice sandboxed coding agents architecture: Apple Silicon microVMs, host-side credential-injecting egress proxy, and path-confined slice tokens"
highlights:
  - "Apple Silicon MicroVMs (~70 MB Idle)"
  - "Zero Raw API Keys Inside Sandbox"
  - "Path-Confined Slice Tokens"
---

Letting an autonomous coding agent run `npm test`, edit source files, and open a draft changeset while you are away is genuinely useful—right up until you realize what a host-level agent process can read if a prompt injection or rogue dependency goes sideways:

- **Your host `~/.ssh`, `~/.aws`, and `.env` files** sitting outside the repository.
- **Raw LLM API keys** (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`) sitting in process environment variables that any shell command or build script can print or exfiltrate.
- **Unrestricted outbound network access** to arbitrary paste sites or webhooks.
- **Repo-wide Git credentials** that let a bug-fix agent touch CI workflows, deployment manifests, or unrelated services.

Today, Gitslice ships **sandboxed BYOA agent execution** (`--agent-sandbox container`) across **Apple Silicon microVMs** (via Apple's native `container` runtime), **Docker**, and **rootless Podman**—paired with a **host-side credential-injecting egress proxy** (`--agent-proxy`) and **slice-confined ephemeral tokens**. You keep using your own coding-agent harnesses (`claude`, `codex`, `opencode`, `agy`, or custom commands) on your own hardware, with zero LLM hosting or markup on Gitslice.

```metrics
title: Four Isolation Boundaries Enforced Per Agent Run
items:
  - label: Compute Isolation
    value: "MicroVM"
    detail: "Apple container (~70 MB idle) on Apple Silicon · Docker/Podman on Linux"
    accent: emerald
  - label: API Key Exposure
    value: "0 Keys"
    detail: "Raw LLM keys stay on host; sandbox only sees ephemeral proxy token"
    accent: sky
  - label: Network Egress
    value: "Deny-All"
    detail: "Only Gitslice API, LLM endpoints, and explicit allowlisted hosts"
    accent: violet
  - label: VCS Blast Radius
    value: "1 Slice"
    detail: "Short-lived contributor token confined to folder & write_paths"
    accent: amber
```

## 1. Defense in depth: microVM, host proxy, and confined slice

Most agent sandboxes only solve one layer—either they drop the agent in a container while still passing `ANTHROPIC_API_KEY` into the container environment, or they rely on prompt instructions to keep the agent inside a directory. Gitslice enforces all three boundaries together on every `action.agent` run:

```mermaid
flowchart LR
  subgraph Host["Your Mac or Linux Runner"]
    Daemon["gs runner (--agent-sandbox container)"]
    Proxy["Host Egress & Credential Proxy\n(holds real LLM keys · checks host allowlist)"]
    subgraph Sandbox["Disposable Container / Apple Silicon MicroVM"]
      Agent["Coding Agent Harness\n(claude · codex · opencode · custom)"]
      Tree["Disposable Workspace\n(--cap-drop ALL · VirtioFS-safe mounts)"]
    end
  end

  Gitslice["Gitslice API\n(single-slice GS_TOKEN · write_paths)"]
  LLM["LLM Provider API\n(Anthropic · OpenAI · Gemini · OpenRouter)"]

  Daemon -- "ephemeral proxy token\n+ scoped GS_TOKEN" --> Sandbox
  Agent -- "HTTP_PROXY / *_BASE_URL" --> Proxy
  Proxy -- "injects real API key" --> LLM
  Proxy -- "scoped changeset upload" --> Gitslice
```

1. **Zero raw LLM keys inside the sandbox (`--agent-proxy`):** Enabled by default whenever `--agent-sandbox container` is active. Your real provider keys (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, `GOOGLE_API_KEY`, `OPENROUTER_API_KEY`) stay strictly on the host. Inside the container or microVM, the agent receives an ephemeral per-run proxy token, `*_BASE_URL` overrides, and `HTTP_PROXY`/`HTTPS_PROXY` pointing at the host proxy. The proxy injects the real credentials only on upstream calls to the matching LLM provider and blocks all non-allowlisted outbound hosts.
2. **Strict egress allowlisting:** Outbound network access is limited to `api.gitslice.io` (or your self-hosted server), your LLM provider endpoints, and hosts explicitly allowlisted via `--agent-egress-allow` on the runner or `allowed_hosts` in `.gitslice/automations.yaml` (supporting exact domains like `registry.npmjs.org` and wildcards like `*.github.com`).
3. **Hardened disposable runtime:** Workspaces, config, and run metadata are mounted as directories (VirtioFS-safe for Apple `container`), containers drop all Linux capabilities (`--cap-drop ALL`), enforce optional `--agent-memory` and `--agent-cpus` limits, never inherit your host environment, and are forcibly removed on completion, timeout, or cancellation.
4. **VCS-layer slice & path confinement:** For every claimed run, Gitslice mints a short-lived single-slice `GS_TOKEN` (default role `contributor`, so the agent can create draft changesets and trigger CI while a human still approves before landing). Target slices must belong to the owning account and overlap the automation's folder, and `write_paths` entries are confined strictly inside that folder.

## 2. Picking the right runtime: Apple `container`, OrbStack, or Docker/Podman

Gitslice decouples your CI check runtime (`--container-runtime`) from your coding-agent sandbox runtime (`--agent-runtime`) so each workload gets the best trade-off automatically:

```compare
title: Recommended Container Runtimes by Host Platform
columns: [Platform & Runtime, Best For, Default Auto-Selection Behavior]
rows:
  - ["**macOS + Apple `container`** (Apple Silicon)", "Hardware microVM-per-container isolation (~70 MB idle) with no Docker Desktop required", "Default for `--agent-sandbox container` on Apple Silicon (`container -> docker -> podman`)"]
  - ["**macOS + OrbStack** (or Docker / Colima)", "Fastest local CI checks and bind-mount I/O on developer laptops", "Default for CI checks (`--container-runtime auto`: `docker -> podman -> container`)"]
  - ["**Linux + Docker or rootless Podman**", "Always-on Software Factories and high-density parallel CI + agent fleets", "Default for both CI checks and `--agent-sandbox container` (`docker -> podman -> container`)"]
```

```callout
type: note
title: When to keep --agent-sandbox host
body: Host mode remains the default for `gs runner start --agent-harness ...` because trusted personal workstations often need host-installed toolchains, Xcode, or local simulators. Switch to `--agent-sandbox container` for unattended automations, shared team runners, or any workflow touching untrusted inputs.
```

## 3. Start a sandboxed agent runner in one command

Built-in `claude`, `codex`, and `opencode` harnesses automatically build and cache a sandbox image the first time you run them (`agy` and custom `--agent-cmd` harnesses take an explicit `--agent-image` or `action.agent.image`).

Start a foreground sandboxed runner on macOS Apple Silicon or Linux:

```bash
gs runner start --account acme --name my-sandbox-agent \
  --agent-harness claude,codex,opencode \
  --agent-sandbox container \
  --agent-runtime auto \
  --agent-egress-allow registry.npmjs.org \
  --agent-memory 4g --agent-cpus 2 \
  --label coding-agent
```

Or install it as a persistent user service with a custom OCI image and wildcard host allowlist:

```bash
gs runner install --account acme --name my-sandbox-agent \
  --agent-harness claude,codex \
  --agent-sandbox container \
  --agent-image ghcr.io/acme/agent-sandbox:latest \
  --agent-egress-allow "*.github.com" \
  --label coding-agent
```

Need a specific host environment variable inside the sandbox (for example an internal tool token)? Opt it in explicitly with `--agent-pass-env CUSTOM_TOOL_TOKEN` instead of exposing your whole shell environment. If you ever need to bypass the proxy and forward allowlisted keys directly via `--env-file`, pass `--agent-proxy=false`.

## 4. Pair with `action.agent` and warm build-cache slices

In `.gitslice/automations.yaml`, declare what the agent is allowed to touch, which extra hosts it can reach, and whether to hydrate a [warm build-cache slice](/blogs/warm-build-cache-slices) before the agent starts:

```yaml title=.gitslice/automations.yaml
version: 1
automations:
  - name: nightly-flaky-test-triage
    on:
      schedule: "0 3 * * *"
    runs_on: [coding-agent]
    action:
      agent:
        harness: claude
        prompt: "Investigate recent test failures, fix the root cause, and open a draft changeset."
        write_paths:
          - "services/billing/**"
        max_changesets: 1
        allowed_hosts:
          - "proxy.golang.org"
        warm_cache: true
```

While the run executes, harness output streams live to `gs auto logs --follow` with automatic secret redaction (including captured provider API keys and ephemeral proxy tokens), and the agent's transcript attaches automatically to any draft changeset it opens. Your account's **Runners** tab shows advertised harnesses (`harness:claude`, `harness:codex`) and sandbox mode (`sandbox:container`) directly on each runner row.

Full flag tables, proxy details, and automation schemas live in the [Runners Guide](/doc/runners#agent-runners), [Automations Reference](/doc/automations), and [CLI Reference](/doc/cli#runner).
