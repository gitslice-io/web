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

const runtimeRecommendationRows: Array<[string, string, string]> = [
  [
    "Linux + Docker or rootless Podman",
    "Always-on Software Factories & high-density parallel CI checks and sandboxed agents.",
    "Auto-selected as docker -> podman -> container for both CI checks and --agent-sandbox container."
  ],
  [
    "macOS + OrbStack (or Docker / Colima)",
    "Fastest local CI checks and bind-mount I/O on developer laptops.",
    "CI checks (--container-runtime auto) prefer docker -> podman -> container so OrbStack/Docker wins automatically."
  ],
  [
    "macOS + Apple container (Apple Silicon)",
    "Zero-bloat (~70 MB idle) hardware microVM-per-container isolation with no Docker Desktop required.",
    "Default auto-selected runtime on macOS Apple Silicon for --agent-sandbox container (--agent-runtime auto: container -> docker -> podman), while CI checks keep preferring docker -> podman -> container."
  ]
];

const agentSandboxFlagRows: Array<[string, string, string, string]> = [
  [
    "--agent-sandbox host|container",
    "GITSLICE_AGENT_SANDBOX",
    "host",
    "Execution mode for BYOA agent runs: direct host subprocess or isolated container/microVM."
  ],
  [
    "--agent-runtime auto|container|docker|podman",
    "GITSLICE_AGENT_CONTAINER_RUNTIME",
    "auto",
    "Container runtime for --agent-sandbox container, decoupled from --container-runtime. On macOS Apple Silicon, auto prefers Apple container -> docker -> podman; elsewhere docker -> podman -> container."
  ],
  [
    "--agent-image <ref>",
    "GITSLICE_AGENT_IMAGE",
    "auto-built per harness",
    "Custom OCI image for --agent-sandbox container (overridden by agent.image). Built-in claude, codex, and opencode harnesses auto-build a cached image; agy and custom require an explicit image."
  ],
  [
    "--agent-pass-env <KEY>",
    "GITSLICE_AGENT_PASS_ENV",
    "LLM provider keys",
    "Repeatable or comma-separated extra host env keys permitted for sandboxed agents (in addition to default LLM keys: ANTHROPIC_API_KEY, OPENAI_API_KEY, GEMINI_API_KEY, GOOGLE_API_KEY, OPENROUTER_API_KEY)."
  ],
  [
    "--agent-egress-allow <host>",
    "GITSLICE_AGENT_EGRESS_ALLOW",
    "(none)",
    "Repeatable or comma-separated extra egress hosts allowed through the sandbox proxy (exact domains like registry.npmjs.org or wildcards like *.github.com), merged with agent.allowed_hosts."
  ],
  [
    "--agent-proxy",
    "GITSLICE_AGENT_PROXY",
    "true",
    "Enables the host-side credential-injecting and egress-allowlist proxy in container sandbox mode so raw LLM API keys never enter the container/microVM. Pass --agent-proxy=false to forward allowlisted keys directly via --env-file."
  ],
  [
    "--agent-memory <size>",
    "GITSLICE_AGENT_MEMORY",
    "4g",
    "Memory limit applied to each sandboxed agent container or microVM."
  ],
  [
    "--agent-cpus <n>",
    "GITSLICE_AGENT_CPUS",
    "2",
    "CPU quota applied to each sandboxed agent container or microVM."
  ],
  [
    "--agent-skip-permissions",
    "GITSLICE_AGENT_SKIP_PERMISSIONS",
    "false",
    "Pass harness-native permission bypass flags (e.g. agy --dangerously-skip-permissions, codex --dangerously-bypass-approvals-and-sandbox) on trusted headless host runners; enabled automatically for agy inside --agent-sandbox container."
  ]
];

export function RunnersDoc() {
  return (
    <div>
      <PageHeader
        description="Run the Gitslice runner daemon on Linux or macOS for instant local push events (--events-only) and optional self-hosted containerized CI checks and runs_on workflow jobs."
        section="runners"
        title="Runners"
      />

      <DocSectionCard id="runner-daemon" title="The runner daemon: how it works">
        <p>
          The <InlineCode>gs runner</InlineCode> daemon is a lightweight background process on a
          developer workstation, agent sandbox, or CI machine that maintains a single outbound-only
          bidirectional connection (<InlineCode>RunnerService.Connect</InlineCode>) to Gitslice. It
          serves two complementary roles:
        </p>
        <ul className="space-y-2.5">
          <BulletPoint label="1. Event-listener mode (--events-only — recommended default for agents):">
            Runs with zero Docker/Podman requirement and{" "}
            <span className="font-semibold text-zinc-950 dark:text-zinc-50">
              never executes CI checks or accesses slice secrets
            </span>
            . It holds one keepalive-protected connection and exposes a user-private Unix socket (
            <InlineCode>~/.gitslice/runner-events.sock</InlineCode>, mode{" "}
            <InlineCode>0600</InlineCode>). Local <InlineCode>gs workflow watch</InlineCode> and{" "}
            <InlineCode>gs submit</InlineCode> commands automatically multiplex onto that socket for
            sub-second check, deploy, and inbox approval push wakeups — eliminating polling loops
            and redundant edge connections.
          </BulletPoint>
          <BulletPoint label="2. Full CI & workflow runner mode (label-first within your account):">
            Omit <InlineCode>--events-only</InlineCode> on a machine with Docker or Podman to
            register the machine as a self-hosted CI executor alongside local event multiplexing.
            Runners registered under <InlineCode>--account &lt;account&gt;</InlineCode> with{" "}
            <InlineCode>--label</InlineCode> match <InlineCode>runs_on</InlineCode> jobs across that
            account&apos;s slices automatically without per-slice{" "}
            <InlineCode>gs runner expose</InlineCode> (<InlineCode>expose</InlineCode> is only
            needed to share a runner across account boundaries).
          </BulletPoint>
          <BulletPoint label="Strict authorization separation:">
            Event subscriptions are always authorized strictly against the connecting principal&apos;s
            own read permissions — exposing a shared runner for CI execution never grants it
            visibility into private slice events. Local socket clients must also match the runner&apos;s
            server address and token fingerprint; otherwise the CLI transparently falls back to a
            direct authenticated <InlineCode>WatchEvents</InlineCode> stream. See{" "}
            <DocLink section="events">Real-Time Events</DocLink> for the full{" "}
            <InlineCode>WatchEvent</InlineCode> catalog, durable{" "}
            <InlineCode>seq:&lt;N&gt;</InlineCode> cursor replay, and local socket details.
          </BulletPoint>
        </ul>
        <CommandBlock label="Runner daemon modes" lang="bash">{`# Default for coding agents & workstations: event push listener only (no Docker needed)
gs runner start --events-only
# Or install it as a persistent user service (systemd / launchd):
gs runner install --events-only --name my-events

# Label-first CI & workflow runner (auto-discovers your accounts & exposed orgs, or pin one/more with --account)
gs runner install --name my-runner --label ci --concurrency 4
gs runner install --account acme --account okou-ai --name my-runner --label ci --concurrency 4`}</CommandBlock>
      </DocSectionCard>

      <DocSectionCard id="how-runners-work" title="How CI & workflow execution works">
        <ul className="space-y-2.5">
          <BulletPoint label="One unified process:">
            A single <InlineCode>gs runner start --name my-runner --label ci</InlineCode> process
            executes both containerized CI checks (<InlineCode>image</InlineCode> /{" "}
            <InlineCode>build</InlineCode> / <InlineCode>services</InlineCode> in{" "}
            <DocLink hash="check-actions" section="workflows">
              .gitslice/config.yaml
            </DocLink>
            ) and self-hosted <InlineCode>runs_on</InlineCode> workflow jobs — automatically
            serving your own account plus any org account or slice the runner is added or exposed
            to (or pass repeatable <InlineCode>--account</InlineCode> flags to scope explicitly).
          </BulletPoint>
          <BulletPoint label="Docker or Podman isolation:">
            Checks run inside isolated containers as the runner&apos;s user (supporting rootful
            Docker, rootless Docker, and rootless Podman with{" "}
            <InlineCode>--userns=keep-id</InlineCode>). Outbound network access is denied by
            default unless a workflow sets <InlineCode>egress: http-gate</InlineCode> with an
            explicit <InlineCode>network: [hosts...]</InlineCode> allowlist or{" "}
            <InlineCode>egress: direct</InlineCode>, and <InlineCode>caches</InlineCode> directories
            stay under the runner&apos;s local cache folder so they are writable and easy to prune.
          </BulletPoint>
          <BulletPoint label="Outbound-only behind NAT:">
            Runners connect out to Gitslice over HTTPS/gRPC — no inbound ports, firewall holes, or
            SSH keys are required on build machines or deploy VMs.
          </BulletPoint>
        </ul>
      </DocSectionCard>

      <DocSectionCard id="runtime-recommendations" title="Choosing a container runtime">
        <p>
          Gitslice runners support Docker, rootless Podman, and Apple&apos;s native{" "}
          <InlineCode>container</InlineCode> CLI on macOS Apple Silicon. CI checks (
          <InlineCode>--container-runtime</InlineCode>) and sandboxed agents (
          <InlineCode>--agent-runtime</InlineCode>) are configured independently so you can pair the
          fastest local CI runtime with hardware-isolated agent microVMs on the same machine:
        </p>
        <DocTable
          ariaLabel="Software Factory container runtime recommendations"
          head={["Environment & runtime", "Best for", "Auto-detection order"]}
          rows={runtimeRecommendationRows}
        />
        <p>
          Pin runtimes explicitly whenever needed: pass{" "}
          <InlineCode>--container-runtime auto|docker|podman|container</InlineCode> (
          <InlineCode>GITSLICE_CONTAINER_RUNTIME</InlineCode>) for CI checks, and{" "}
          <InlineCode>--agent-runtime auto|container|docker|podman</InlineCode> (
          <InlineCode>GITSLICE_AGENT_CONTAINER_RUNTIME</InlineCode>) for{" "}
          <InlineCode>--agent-sandbox container</InlineCode> runs.
        </p>
      </DocSectionCard>

      <DocSectionCard id="install-runner" title="Install and start a runner">
        <p>
          Install <InlineCode>gs</InlineCode> (and Docker or Podman for containerized checks) on any
          Linux or macOS machine, verify host prerequisites with{" "}
          <InlineCode>gs runner doctor</InlineCode>, then install it as a persistent background user
          service (systemd on Linux, LaunchAgent on macOS):
        </p>
        <CommandBlock label="Runner installation commands" lang="bash">{`# 1. Authenticate (use a scoped account/runner API key or gs auth login)
gs auth login

# 2. Verify auth, container runtime, free disk, and host toolchains
gs runner doctor

# 3. Install as a background user service (auto-restarts on reboot)
#    Event-listener only (no Docker required, recommended default for coding agents):
gs runner install --events-only --name my-events

#    Or label-first CI + workflow runner (auto-discovers accounts & exposed orgs, or pass repeatable --account):
gs runner install --name my-runner --label ci --concurrency 4
gs runner install --account <account-a> --account <account-b> --name my-runner --label ci --concurrency 4

# Optional: pin Docker, Podman, or Apple container explicitly, keep persistent connection, or preview the unit file first
gs runner install --name my-runner --container-runtime podman --detach-after 0 --print
gs runner install --name my-mac-runner --container-runtime container --print

# Or test interactively in the foreground
gs runner start --events-only
gs runner start --name my-runner --label ci

# Inspect connected runners, throughput/latency stats, and remove a service when no longer needed
gs runner status
gs runner status --account <account>
gs runner stats my-runner --window 24h
gs runner uninstall my-runner`}</CommandBlock>
        <p>
          On macOS, <InlineCode>gs runner install</InlineCode> writes a LaunchAgent under{" "}
          <InlineCode>~/Library/LaunchAgents/io.gitslice.runner.&lt;name&gt;.plist</InlineCode>{" "}
          and supports Docker, OrbStack, Podman, and Apple&apos;s native{" "}
          <InlineCode>container</InlineCode> CLI on Apple Silicon (lightweight Linux VM per
          container, no Docker Desktop required); on Linux, it installs{" "}
          <InlineCode>~/.config/systemd/user/gs-runner-&lt;name&gt;.service</InlineCode>.
        </p>
      </DocSectionCard>

      <DocSectionCard id="pools-and-exposure" title="Account pools, failover & cross-account exposure">
        <p>
          Runners belonging to an account automatically match label-targeted jobs for any slice in
          that account without per-slice <InlineCode>expose</InlineCode>. You can also pin an
          account-wide default runner pool (inherited by every slice under{" "}
          <InlineCode>//&lt;account&gt;</InlineCode>), override a specific slice, or add backup
          runners for automatic failover. Adding a runner you own to an org&apos;s pool via{" "}
          <InlineCode>gs account set-runner</InlineCode> (or the web UI) automatically shares it
          with that account in one step. Use <InlineCode>gs runner expose</InlineCode> to share a
          runner across account boundaries (pass a bare account name to share across the whole
          account, or <InlineCode>&lt;account&gt;/&lt;slice&gt;</InlineCode> for a single slice,
          with optional <InlineCode>--label</InlineCode> to tag it at the same time):
        </p>
        <CommandBlock label="Runner pool and exposure commands" lang="bash">{`# List your runners (or every runner eligible for an account or slice)
gs runner status
gs runner status --account <account>
gs runner status --slice <account>/<slice>

# Cross-account sharing: share with an entire org account (or one slice) + optional --label
gs runner expose my-runner <other-account> --label ci
gs runner expose my-runner <other-account>/<slice>
gs runner unexpose my-runner <other-account>

# Set an account-wide default runner pool (auto-shares owned runners with <account>)
gs account set-runner <account> <runner-id>
gs account set-runner <account> <backup-runner-id> --add

# Or configure a per-slice pool
gs slice set-runner <account>/<slice> <runner-id>
gs slice set-runner <account>/<slice> <backup-runner-id> --add

# Give a runner a friendly display name shown in the web UI and check runs
gs runner rename <runner-id> "Mac Studio CI"`}</CommandBlock>
        <p>
          With backup runners configured, each run dispatches to the first online runner in the
          pool, and queued runs waiting on a disconnected runner move automatically to the next one.
          When a run stays queued, the web UI, <InlineCode>gs workflow runs</InlineCode>,{" "}
          <InlineCode>gs workflow show</InlineCode>, and <InlineCode>gs land --wait</InlineCode>{" "}
          surface a diagnostic <InlineCode>queue_reason</InlineCode> explaining why (for example,
          missing <InlineCode>runs_on</InlineCode> labels or all matching runners offline).
        </p>
      </DocSectionCard>

      <DocSectionCard id="runs-on-targeting" title="Labels & targeted runs_on jobs">
        <p>
          Target specific runners in <InlineCode>.gitslice/config.yaml</InlineCode> or{" "}
          <InlineCode>.gitslice/workflows/*.yaml</InlineCode> using explicit{" "}
          <InlineCode>runs_on</InlineCode> placement (for example{" "}
          <InlineCode>{"runs_on: { pool: true, labels: [ci] }"}</InlineCode> or{" "}
          <InlineCode>{"runs_on: { self_hosted: [prod-vm], host_exec: true }"}</InlineCode>). Any
          runner registered in your account carrying a matching label executes the job directly with
          no per-slice <InlineCode>expose</InlineCode> needed:
        </p>
        <CommandBlock label="Runner label and runs_on commands" lang="bash">{`# Assign trusted purpose labels without restarting the runner
gs runner label <runner-id> ci linux prod-vm
gs runner label <runner-id> gpu --add
gs runner label <runner-id> prod-vm --remove
gs runner label <runner-id> --clear`}</CommandBlock>
        <CommandBlock label="runs_on targeting example" lang="yaml" title=".gitslice/config.yaml & .gitslice/workflows/deploy-prod.yaml">{`# .gitslice/config.yaml
version: 2
checks:
  unit:
    runs_on:
      pool: true
      labels: [ci]
    run: go test ./...

---
# .gitslice/workflows/deploy-prod.yaml
version: 2
on: [push, manual]
runs_on:
  self_hosted: [prod-vm]
  host_exec: true
bash:
  checkout: none
  run: |
    gs-run artifact download api-server /opt/acme/api-server
    /opt/acme/bin/activate.sh "$GITSLICE_COMMIT"`}</CommandBlock>
        <p>
          Start your runner with <InlineCode>--account &lt;account&gt; --label prod-vm</InlineCode>{" "}
          to poll <InlineCode>runs_on</InlineCode> jobs alongside containerized CI checks in the
          same process. For disposable VMs or autoscaled containers (including macOS or Windows VMs
          managed externally), pass <InlineCode>--once</InlineCode> so the runner executes a single
          check batch or <InlineCode>runs_on</InlineCode> job, waits for server acknowledgement,
          and exits cleanly. On Windows hosts without POSIX <InlineCode>sh</InlineCode>/
          <InlineCode>bash</InlineCode>, host-mode jobs automatically fall back to{" "}
          <InlineCode>pwsh</InlineCode>, <InlineCode>powershell.exe</InlineCode>, or{" "}
          <InlineCode>cmd.exe</InlineCode> (override with{" "}
          <InlineCode>GITSLICE_HOST_SHELL</InlineCode>) and clean up child process trees with a
          Windows Job Object. For minimal deploy-only VMs without Docker or Podman, run{" "}
          <InlineCode>
            gs runner start --account &lt;account&gt; --label prod-vm --allow-host-exec
          </InlineCode>{" "}
          (or install it with <InlineCode>gs runner install</InlineCode>).
        </p>
      </DocSectionCard>

      <DocSectionCard id="byoa-agent-runners" title="Bring-Your-Own-Agent (BYOA) & sandboxed agent runners">
        <p>
          Opt a local runner into executing <InlineCode>agent:</InlineCode> workflows on
          your own workstation or VM using your existing coding-agent harnesses — with zero LLM
          hosting or billing on Gitslice. Runners never claim <InlineCode>agent:</InlineCode>{" "}
          jobs unless explicitly started with <InlineCode>--agent-harness</InlineCode>. Pass{" "}
          <InlineCode>--agent-sandbox container</InlineCode> to isolate every agent run inside a
          disposable container or Apple Silicon microVM behind a host-side credential-injecting and
          egress-allowlist proxy:
        </p>
        <CommandBlock label="BYOA agent runner commands" lang="bash">{`# Host mode (default): opt in with built-in harnesses (claude, codex, opencode, agy) or custom (--agent-cmd)
gs runner start --account <account> --name my-coding-agent \\
  --agent-harness claude,codex,opencode,agy \\
  --label coding-agent

# Sandboxed mode: hardware microVM on macOS Apple Silicon (Apple container auto-selected) or Docker/Podman on Linux
gs runner start --account <account> --name my-sandbox-agent \\
  --agent-harness claude,codex,opencode \\
  --agent-sandbox container \\
  --agent-runtime auto \\
  --agent-egress-allow registry.npmjs.org \\
  --agent-memory 4g --agent-cpus 2 \\
  --label coding-agent

# Install as a persistent user service with a custom image and extra pass-through env key
gs runner install --account <account> --name my-sandbox-agent \\
  --agent-harness claude,codex \\
  --agent-sandbox container \\
  --agent-image ghcr.io/acme/agent-sandbox:latest \\
  --agent-pass-env CUSTOM_TOOL_TOKEN \\
  --agent-egress-allow "*.github.com" \\
  --label coding-agent`}</CommandBlock>
        <DocTable
          ariaLabel="Sandboxed agent execution flags"
          firstColMono
          head={["Flag", "Env var", "Default", "Behavior"]}
          rows={agentSandboxFlagRows}
        />
        <ul className="space-y-2.5">
          <BulletPoint label="Host-side credential-injecting & egress-allowlist proxy (--agent-proxy):">
            Enabled by default (<InlineCode>--agent-proxy</InlineCode>) in{" "}
            <InlineCode>--agent-sandbox container</InlineCode> mode. Raw LLM API keys (
            <InlineCode>ANTHROPIC_API_KEY</InlineCode>, <InlineCode>OPENAI_API_KEY</InlineCode>,{" "}
            <InlineCode>GEMINI_API_KEY</InlineCode>, <InlineCode>GOOGLE_API_KEY</InlineCode>,{" "}
            <InlineCode>OPENROUTER_API_KEY</InlineCode>) stay on the host and never enter the
            container or microVM. The sandbox receives an ephemeral per-run proxy token,{" "}
            <InlineCode>*_BASE_URL</InlineCode> overrides, and{" "}
            <InlineCode>HTTP_PROXY</InlineCode>/<InlineCode>HTTPS_PROXY</InlineCode> routed through
            the host proxy, which injects real credentials on upstream LLM calls and restricts
            outbound traffic to <InlineCode>api.gitslice.io</InlineCode> (or your configured server),
            LLM APIs, and explicit allowlisted hosts (<InlineCode>--agent-egress-allow</InlineCode>{" "}
            and <InlineCode>agent.allowed_hosts</InlineCode>). Pass{" "}
            <InlineCode>--agent-proxy=false</InlineCode> to forward allowlisted keys directly via{" "}
            <InlineCode>--env-file</InlineCode>.
          </BulletPoint>
          <BulletPoint label="Least-privilege environment, hardening & cleanup:">
            For each claimed run, Gitslice mints a short-lived single-slice{" "}
            <InlineCode>GS_TOKEN</InlineCode> (default role <InlineCode>contributor</InlineCode>,
            bounded by <InlineCode>write_paths</InlineCode> and{" "}
            <InlineCode>max_changesets</InlineCode>) and launches the harness in a disposable
            workspace with an isolated <InlineCode>GS_CONFIG_DIR</InlineCode>. Container sandboxes
            never inherit full host environment variables — only scoped run metadata, allowlisted{" "}
            <InlineCode>--agent-pass-env</InlineCode> keys, and job env/secrets are passed via{" "}
            <InlineCode>--env-file</InlineCode>. Workspaces, config, and metadata are mounted as
            directories (VirtioFS-safe on Apple <InlineCode>container</InlineCode>), hardened with{" "}
            <InlineCode>--cap-drop ALL</InlineCode>, and forcibly cleaned up if a run is canceled or
            times out.
          </BulletPoint>
          <BulletPoint label="Live streaming, exit guards & transcripts:">
            Harness output streams to <InlineCode>gs workflow logs --follow</InlineCode> with
            coalesced line formatting, tool/error diagnostics, and secret redaction (including
            captured provider API keys and proxy tokens). Setting{" "}
            <InlineCode>GITSLICE_LOCAL_CI: &quot;0&quot;</InlineCode> in{" "}
            <InlineCode>agent.env</InlineCode> disables local container CI cleanly, cancellation
            terminates the subprocess group or container immediately, runs fail closed if an agent
            exits 0 with uncommitted edits and no changeset, and generated conversation transcripts
            attach automatically to any draft changeset opened during the run.
          </BulletPoint>
          <BulletPoint label="Visible on the Runners tab:">
            Advertised harnesses (<InlineCode>harness:claude</InlineCode>,{" "}
            <InlineCode>harness:codex</InlineCode>, etc.) and sandbox mode (
            <InlineCode>sandbox:host</InlineCode> / <InlineCode>sandbox:container</InlineCode>)
            appear directly as badges on each runner row in your account&apos;s{" "}
            <span className="font-semibold text-zinc-950 dark:text-zinc-50">Runners</span> tab.
          </BulletPoint>
        </ul>
      </DocSectionCard>

      <DocSectionCard id="warm-build-caches" title="Warm build-cache hydration & writeback">
        <p>
          When a slice or folder declares{" "}
          <DocLink hash="config" section="config">
            cache: in .gitslice/config.yaml
          </DocLink>
          , <InlineCode>gs runner</InlineCode> automatically hydrates warm build-cache directories
          before executing checks — and hydrates disposable <InlineCode>agent:</InlineCode>{" "}
          workspaces via <InlineCode>gs init --warm-cache</InlineCode> by default (toggleable with{" "}
          <InlineCode>agent.warm_cache</InlineCode>) — then commits updated build outputs
          back on green builds, keeping ephemeral (<InlineCode>--once</InlineCode>) and autoscaled
          runners fast even on first boot:
        </p>
        <ul className="space-y-2.5">
          <BulletPoint label="Automatic pre-check hydration:">
            Before running checks, the runner expands each mount&apos;s{" "}
            <InlineCode>key</InlineCode> (<InlineCode>{"{{os}}"}</InlineCode>,{" "}
            <InlineCode>{"{{arch}}"}</InlineCode>,{" "}
            <InlineCode>{"{{hash('...')}}"}</InlineCode>) and <InlineCode>fallback_keys</InlineCode>
            , resolves the newest matching snapshot, and materializes it into{" "}
            <InlineCode>mount_path</InlineCode> inside the workspace (best-effort on cache miss).
          </BulletPoint>
          <BulletPoint label="Automatic container visibility:">
            Because hydrated mounts live at their declared relative{" "}
            <InlineCode>mount_path</InlineCode> inside the job workspace (for example{" "}
            <InlineCode>target</InlineCode> or <InlineCode>node_modules</InlineCode>), containerized
            checks running under Docker, Podman, or Apple <InlineCode>container</InlineCode> see
            warmed build artifacts immediately with zero extra bind-mount configuration.
          </BulletPoint>
          <BulletPoint label="Green-build writeback & cleanup safety:">
            After checks pass, mounts whose <InlineCode>write_on</InlineCode> list includes{" "}
            <InlineCode>pass</InlineCode> diff and upload only changed blobs/chunks as a new
            snapshot (benefiting from{" "}
            <DocLink hash="cache-and-gc" section="lazy">
              FastCDC chunk-level deduplication
            </DocLink>
            ). Writeback flushes cleanly before ephemeral runner workspace teardown so updated caches
            are never lost on <InlineCode>--once</InlineCode> exits.
          </BulletPoint>
          <BulletPoint label="Draft-vs-main isolation & secret hygiene:">
            Landed <InlineCode>main</InlineCode> runs read and write the shared{" "}
            <InlineCode>main</InlineCode> cache scope. Draft changeset runs resolve{" "}
            <InlineCode>draft:&lt;changeset-id&gt;</InlineCode> with read-only fallback to{" "}
            <InlineCode>main</InlineCode> and write back strictly to{" "}
            <InlineCode>draft:&lt;changeset-id&gt;</InlineCode>, preventing cache poisoning across
            drafts or into <InlineCode>main</InlineCode>. Injected CI secrets and environment
            variables are never included in cache keys or snapshot metadata.
          </BulletPoint>
        </ul>
        <p>
          Read the full design and local workflow in{" "}
          <DocLink hash="warm-build-caches" section="concepts">
            Concepts: Warm build-cache slices
          </DocLink>
          .
        </p>
      </DocSectionCard>

      <DocSectionCard id="standby-doorbell" title="Idle standby & wake signals">
        <p>
          In full CI mode, an idle runner detaches its stream after two minutes (when no checks or
          local event watchers are active) and sleeps on a lightweight server wake signal (doorbell)
          that wakes it immediately when a check is queued — or when a local{" "}
          <InlineCode>gs workflow watch</InlineCode> / <InlineCode>gs submit</InlineCode> connects to{" "}
          <InlineCode>~/.gitslice/runner-events.sock</InlineCode> — polling once an hour as a safety
          net (or every 30 seconds on deployments without wake signals). In{" "}
          <InlineCode>--events-only</InlineCode> mode, the daemon defaults to{" "}
          <InlineCode>--detach-after 0</InlineCode> so local push wakeups have zero reconnect
          latency.
        </p>
        <p>
          Pass <InlineCode>--detach-after 0</InlineCode> (or set{" "}
          <InlineCode>GITSLICE_RUNNER_DETACH_AFTER=0</InlineCode>) on a CI runner to keep a
          persistent connection, or <InlineCode>--events-socket none</InlineCode> (
          <InlineCode>GITSLICE_RUNNER_EVENTS_SOCK=none</InlineCode>) to disable local socket
          multiplexing. Release builds automatically check for newer{" "}
          <InlineCode>gs</InlineCode> versions every hour while idle, verify checksums/signatures,
          atomically replace the binary, and restart cleanly (via{" "}
          <InlineCode>launchd</InlineCode>/<InlineCode>systemd</InlineCode> or in-place{" "}
          <InlineCode>exec</InlineCode>). Pass <InlineCode>--no-auto-upgrade</InlineCode> or set{" "}
          <InlineCode>GS_RUNNER_AUTO_UPGRADE=0</InlineCode> (or{" "}
          <InlineCode>GS_DISABLE_SELF_UPDATE=1</InlineCode>) to disable; local{" "}
          <InlineCode>dev</InlineCode> builds skip auto-upgrade by default. Stop a foreground runner
          with <InlineCode>Ctrl-C</InlineCode>, stop or restart an installed background service with{" "}
          <InlineCode>gs runner stop [name]</InlineCode> /{" "}
          <InlineCode>gs runner restart [name]</InlineCode>, or remove it with{" "}
          <InlineCode>gs runner uninstall &lt;name&gt;</InlineCode>.
        </p>
        <div className="mt-4">
          <NextDocCard
            description="Folder scoping, precedence, role access, masking, and filling local env files."
            section="secrets"
            title="Secrets"
          />
        </div>
      </DocSectionCard>
    </div>
  );
}
