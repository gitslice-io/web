import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { Link } from "@tanstack/react-router";

import { getPublicRuntimeConfig } from "../lib/runtimeConfig";
import { cliReleasesQuery, type NativeReleasePayload } from "../queries/changelog";
import cliReleasesData from "./cliReleases.json";
import {
  RELEASES_URL,
  SitePageHeader
} from "./site/SitePageChrome";
import type { DocSection } from "./doc/docData";

interface CliReleaseEntry {
  tag: string;
  date: string;
  commit?: string;
  summary: string;
  items: string[];
}

const historicalCliReleases: CliReleaseEntry[] = Array.isArray(cliReleasesData.releases)
  ? cliReleasesData.releases
  : [];

const PLAIN_SEMVER = /^v(\d+)\.(\d+)\.(\d+)$/;

function compareSemverDesc(a: string, b: string): number {
  const ma = PLAIN_SEMVER.exec(a.trim());
  const mb = PLAIN_SEMVER.exec(b.trim());
  if (ma && mb) {
    for (let i = 1; i <= 3; i++) {
      const diff = Number(mb[i]) - Number(ma[i]);
      if (diff !== 0) return diff;
    }
    return 0;
  }
  return b.localeCompare(a);
}

function parseNativeRelease(rel: NativeReleasePayload): CliReleaseEntry | null {
  if (!rel || rel.draft || rel.prerelease) {
    return null;
  }
  const tag = String(rel.tagName ?? rel.tag_name ?? "").trim();
  if (!PLAIN_SEMVER.test(tag)) {
    return null;
  }
  const rawDate = String(rel.publishedAt ?? rel.published_at ?? rel.createdAt ?? rel.created_at ?? "").trim();
  const date = rawDate.length >= 10 ? rawDate.slice(0, 10) : "";
  const rawCommit = String(rel.commitId ?? rel.commit_id ?? "").trim().replace(/^sha256:/, "");
  const commit = rawCommit ? rawCommit.slice(0, 12) : undefined;
  const body = String(rel.body ?? "").trim();
  const summaryParts: string[] = [];
  const items: string[] = [];
  for (const rawLine of body.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith("- ") || line.startsWith("* ")) {
      const item = line.slice(2).trim();
      if (item) items.push(item);
    } else if (items.length === 0) {
      summaryParts.push(line);
    }
  }
  const summary = summaryParts.join(" ").trim() || String(rel.title ?? "").trim() || `CLI release ${tag}`;
  return { tag, date, commit, summary, items };
}

function mergeCliReleases(live: CliReleaseEntry[], historical: CliReleaseEntry[]): CliReleaseEntry[] {
  const byTag = new Map<string, CliReleaseEntry>();
  for (const entry of historical) {
    if (entry?.tag) byTag.set(entry.tag, entry);
  }
  for (const entry of live) {
    if (entry?.tag) byTag.set(entry.tag, entry);
  }
  return Array.from(byTag.values()).sort((a, b) => compareSemverDesc(a.tag, b.tag));
}

interface ChangelogEntry {
  date: string;
  category: string;
  title: string;
  summary: string;
  items: string[];
  blogSlug?: string;
  docSection?: DocSection;
}

const entries: ChangelogEntry[] = [
  {
    date: "2027-01-02",
    category: "Agents & Build System",
    title: "Native multi-agent review loops, cross-model approval gates & standalone polyglot build engine",
    summary:
      "Shipped end-to-end multi-agent review collaboration (model-family approval rules, structured review threads with severity and repro patches, autonomous review loops, and escalations-only agent notifications) alongside the standalone polyglot build engine (gs build, gs verify, gs test).",
    items: [
      "Added model-family-aware owners.agent_approval rules (any, same_family, different_family, specific_family, require_trusted_attestation), require_resolved_p0_p1, and block_on_changes_requested in .gitslice/config.yaml, plus gs agent enroll --model and GS_AGENT_MODEL attribution.",
      "Shipped structured review threads (severity p0–p3/nit, --repro-patch, open → addressed → resolved lifecycle), autonomous review loops (gs cs loop start|status|pause|resume, gs cs review-context, gs cs apply-repro, gs cs review/comment/thread), changeset.reviewed/changeset.commented/changeset.escalated workflow triggers with verdicts/severities filters, per-user Notification Settings defaulting agent comments and reviews to escalations_only, and the web ReviewLoopBanner and model badges.",
      "Added the standalone zero-dependency polyglot build engine (gs build, gs build graph|explain|artifacts|stats|prune, gs verify, gs test) across 11 ecosystems backed by Action CAS, Linux kernel-isolated --sandbox execution, live dependency tracing (--trace-deps), and human-readable artifact bundles.",
      "Eliminated N+1 authorization and enrichment queries in WorkflowService.ListRuns, added runner superseded/abandoned run cancellation with draining slot capacity, stabilized lazy-loaded diff file-jump anchoring, and hardened gitimport environment sanitization and workspace symlink confinement."
    ],
    docSection: "agents"
  },
  {
    date: "2027-01-01",
    category: "Workflows & Code Review",
    title: "Auto-retries on transient workflow errors & deep-linked review comment notifications",
    summary:
      "Added bounded exponential-backoff auto-retries for transient workflow infrastructure errors, direct deep-linking from comment notifications to inline and discussion threads, and mobile-safe unified diff comment wrapping.",
    items: [
      "Scheduled policy-matched bounded exponential-backoff auto-retries (5s–60s) on transient infra_error workflow and pipeline step runs while excluding deterministic config, permission, or grant errors and superseded subjects/patchsets.",
      "Deep-linked changeset.commented notifications directly to ?file=<path>&thread=<threadID> for inline comments and ?tab=discussion&thread=<threadID> for general comments, automatically expanding target files and resolved threads and highlighting #review-thread-<id>.",
      "Fixed unified diff inline comment text wrapping on mobile and prefetched review threads and reviews in changeset detail loaders so initial Discussion tab counts render cleanly without flashing 0."
    ],
    docSection: "workflows"
  },
  {
    date: "2026-12-31",
    category: "Workflows & Governance",
    title: "Focused Folder Policy (merge & schema rules), fail-closed secrets & runner reconnect recovery",
    summary:
      "Refocused Folder Policy across gs policy and the web drawer on inherited governance rules, hardened workflow secret & runner reconnect reliability, and published our software-factory architecture guide.",
    items: [
      "Refocused GetFolderPolicy, gs policy, and the Folder Policy drawer onto a single scrollable view of inherited path owners, governing checks, merge policy (merge_on_submit & path rules), file schemas, and effective secrets.",
      "Hardened Workflows v2 and runner reliability: authorized runs now fail closed pre-launch when declared secrets are missing, runners recover active leases and capacity across reconnects/server restarts, errored/canceled verdicts map cleanly to failed with remediation, and BYOA agent runs honor falsy GITSLICE_LOCAL_CI, guard uncommitted edits on exit 0, and coalesce streamed agy logs with tool/error diagnostics.",
      "Published 'Version-Control the Software Factory, Not Just the Source Code' covering checked-in policy, least-privilege agent workflows, self-improving loops, and versioned deploy/rollback runbooks."
    ],
    blogSlug: "version-controlling-the-software-factory",
    docSection: "workflows"
  },
  {
    date: "2026-12-30",
    category: "Code Intelligence",
    title: "Semantic changeset impact, peer conflict overlaps & signature code maps",
    summary:
      "Added language-agnostic semantic impact analysis across 11 languages, opt-in cross-agent semantic conflict overlap detection, and directory signature code maps across the web UI, CLI, and MCP.",
    items: [
      "Added the compact semantic Impact card on changeset detail pages showing SCIP/syntax coverage, changed symbols with signature diffs and diff-jump buttons, downstream directories, and auto-expanded peer open-changeset reference overlap alerts.",
      "Added gs cs explain --impact [--no-conflicts] [--previews], opt-in gs push --semantic-warnings, and gs codeintel map [path] [--signatures] [--docs] [--public-only] for quick directory outlines.",
      "Exposed changeset_impact and code_map MCP tools backed by CodeIntelService.AnalyzeChangesetImpact and GetCodeMap with strict per-request authorization."
    ],
    docSection: "search"
  },
  {
    date: "2026-12-30",
    category: "Workflows & Checks",
    title: "Workflows & Checks v2: unified version: 2 YAML, gs workflow, CheckVerdicts & //gitslice/templates",
    summary:
      "Completed the Workflows & Checks v2 cutover unifying execution onto WorkflowRun (wrun_...) and immutable CheckVerdict / CheckEvidence gating with explicit placement, first-party templates, and upgraded CLI/MCP/web tooling.",
    items: [
      "Standardized folder configs and standalone workflows on version: 2 (.gitslice/config.yaml checks: + .gitslice/workflows/*.yaml) with top-level bash/worker/http/agent/uses/steps bodies, explicit runs_on placement (hosted, pool, or self_hosted), and gs validate --migrate.",
      "Replaced gs auto with gs workflow (alias gs wf), moved patchset gates to gs cs checks / gs cs approve-ci / gs cs allow-secrets, added 7 workflow MCP tools, emitted workflow.run.{failed,succeeded,recovered} inbox notifications, and published versioned v2 templates under gitslice/templates.",
      "Hardened production delivery with start-relative run deadlines, template revision digest carryover, SSD object diskcache + edge-cache hit optimization, real-browser Playwright CI gating, and Phase 3B global ref write freeze activation."
    ],
    docSection: "workflows"
  },
  {
    date: "2026-12-28",
    category: "Automations & Workflows",
    title: "Standalone .gitslice/workflows/*.yaml, Account Workflows Hub, push-driven gs auto & slice: bindings",
    summary:
      "Completed Stages 2–4 of the workflow platform: self-contained workflow files, account-wide discovery in the web UI and CLI, reliable push log streaming, operational inbox alerts, and admin-granted multi-folder slice bindings.",
    items: [
      "Added self-contained <folder>/.gitslice/workflows/<name>.yaml definitions (preserving canonical <folder>/<name> IDs without inheriting sibling config.yaml defaults) alongside the Account Workflows Hub (/accounts/<account>?tab=workflows), Workflow Detail (/accounts/<account>/workflows/<id>), and Cmd+K run/workflow lookup.",
      "Added the gs workflow alias, account catalog filtering (gs auto ls --all/--on/--scheduled/--manual/--slice/--search), push-driven gs auto run -f / logs -f / runs --watch with --jsonl, declared pipeline steps, and durable automation.run.{failed,succeeded,recovered} inbox notifications.",
      "Added explicitly authorized multi-folder slice: bindings with account-admin gs auto grant-slice / revoke-slice / slice-grants, pinned account_relative checkouts across runners and hosted bash containers, and gs init --at <commit>."
    ],
    docSection: "workflows"
  },
  {
    date: "2026-12-28",
    category: "Git Mirrors & Web",
    title: "Actionable push mirror reconciliation, pause/resume, inbox alerts & real-time Work Inbox",
    summary:
      "Made diverged push mirrors recoverable in place without force-pushing, surfaced dismissible mirror alerts in the inbox, and kept the signed-in Home Work Inbox synced in real time.",
    items: [
      "Added read-only diverged push mirror comparison (handling diverged branches, rewritten history, and no-prior-push states), matching-tree empty-commit reconciliation, confirmed fast-forward overwrite recovery, and gs slice mirror pause / resume.",
      "Surfaced actionable mirror failure alerts in the notification bell, notifications page, and home inbox with per-category dismissal, plus tree-digest verification for oversized inbound follow-only mirrors.",
      "Connected the Home Work Inbox to live WatchEvents with smooth exit animations for landed changesets and harmonized the web design system on Geist tokens and Lucide icons."
    ],
    docSection: "mirrors"
  },
  {
    date: "2026-12-28",
    category: "CI & Infrastructure",
    title: "Fail-fast required checks, 90s service startup resilience & per-account ref cutover",
    summary:
      "Improved CI submit feedback and sidecar container startup reliability while completing per-account target ref migration across all accounts.",
    items: [
      "Evaluated failed, errored, and timed-out required checks before pending checks in gs submit and gs land so failures surface immediately regardless of check order, with short changeset handle support in CheckService.ListCheckRuns.",
      "Raised the platform default sidecar service ready_timeout from 60s to 90s (15s probe timeout with exponential backoff) and auto-retried transient container startup and runtime lock-contention flakes.",
      "Completed per-account ref migration across all accounts (refs/accounts/<account>/main), fanned out cross-account SearchCode across authoritative account refs, and added explicit account defaults and global ref freeze readiness."
    ],
    docSection: "cli"
  },
  {
    date: "2026-12-27",
    category: "Automations & CLI",
    title: "Canonical /runs/<id> detail page, clickable CLI run links & Stage 1 automation hardening",
    summary:
      "Shipped a dedicated /runs/$runId page for automation and check runs, wired clickable run permalinks across the CLI and UI, and hardened schedules, draft previews, reruns, and run authorization.",
    items: [
      "Added the canonical /runs/<id> route supporting both automation runs (arun_...) and check runs (run_...) with live streaming logs, artifacts, inputs/outputs, pipeline step links, and Cancel/Rerun controls.",
      "Updated gs auto run/show/rerun to print clickable /runs/<id> URLs (and web_url in JSON), taught gs browse to open runs/<id> and bare arun_.../run_... IDs, added gs auto show run_..., gs auto watch <arun_...|run_...>, and gs auto logs -f --json.",
      "Hardened backend automations with centralized capability-based RunAccess, transactional schedule claiming, isolated --from-changeset draft previews, reauthorized reruns with rerun_of provenance, and disabled-check alignment."
    ],
    docSection: "workflows"
  },
  {
    date: "2026-12-26",
    category: "Real-Time Events",
    title: "Unified real-time event streaming & zero-token gs auto watch",
    summary:
      "Replaced polling loops across the web UI and CLI with durable push streaming, monotonic seq:<N> cursor catch-up, and hardened local runner socket multiplexing.",
    items: [
      "Extended NotificationService.WatchEvents with slice, runner, and live run-log streams, durable seq:<N> cursor replay, automatic resync recovery, and notification.updated live cache patching across open browser tabs.",
      "Hardened ~/.gitslice/runner-events.sock multiplexing with full filter parity, cursor-preserving failover, slow-subscriber eviction, inbox deduplication, and --direct override on gs auto watch.",
      "Published the practical /doc/events ('Real-Time Events') guide and developer announcement post."
    ],
    blogSlug: "real-time-events-for-coding-agents",
    docSection: "events"
  },
  {
    date: "2026-12-26",
    category: "CLI & Security",
    title: "Conflict-marker push guard, headless --agent-skip-permissions & per-account target refs",
    summary:
      "Added fast fail-closed CLI guardrails against committing unresolved merge markers, streamlined headless BYOA agent execution, and completed per-account target ref resolution.",
    items: [
      "Added an automatic unresolved merge-conflict marker guard on gs push / gs create / gs modify (with --allow-conflict-markers override for fixtures) and fixed gs cs list --status all.",
      "Added --agent-skip-permissions (GITSLICE_AGENT_SKIP_PERMISSIONS) to gs runner start|poll|install for headless agy/codex runs and switched onboarding claim links to opaque ?claim=<subject_id> URLs.",
      "Switched server, CLI, MCP, and web clients to resolve canonical refs/accounts/<account>/main target refs and added staged per-account ref migration and rollback tooling."
    ],
    docSection: "cli"
  },
  {
    date: "2026-12-23",
    category: "Web & Workflows",
    title: "Cross-account /changesets inbox, home-slice aggregation, linked issues & bulk agent claiming",
    summary:
      "Added a unified cross-account changesets inbox, account-wide home slice aggregation for changesets and issues, linked issues on changeset headers, and streamlined /claims onboarding.",
    items: [
      "Upgraded /changesets into a cross-account personal inbox (ListChangesets all_accessible) and aggregated changesets and issues across all readable slices on <account>/home (with ?exact=1 for home-only).",
      "Exposed linked issues (#N and Fixes #N) on Changeset RPCs and rendered an accessible Linked issues strip in the changeset header card.",
      "Added signed-out /claims onboarding with post-signup returnTo routing and Select all / Claim selected bulk agent claiming."
    ],
    docSection: "agents"
  },
  {
    date: "2026-12-21",
    category: "Web & Governance",
    title: "Work Inbox, guided GitHub setup, slice Access/Automations tabs & decoupled CI secrets",
    summary:
      "Simplified the homepage, review flow, and slice navigation while hardening CI secret isolation and least-privilege sharing defaults across web and CLI.",
    items: [
      "Launched the signed-in Work Inbox ('Needs your attention'), decision-first changeset review bar, Cmd+K Command + SCIP Symbol Palette, and guided 3-mode /connect/github setup.",
      "Added dedicated slice Access and Automations tabs with scoped workflow browsing, folder secret scope previews, and unified zero-shift tab headers.",
      "Decoupled code review approval from CI secret eligibility (requiring explicit gs auto allow / Allow secrets & rerun CI) and switched CLI defaults to least-privilege (reader for gs account invite; contributor for gs slice share and gs auth register-agent)."
    ],
    docSection: "secrets"
  },
  {
    date: "2026-12-21",
    category: "Code Intelligence",
    title: "CodeIntel v3 precise symbol search & zero-token SCIP templates for 5 ecosystems",
    summary:
      "Upgraded symbol search across /search, CLI, and MCP to query compiler-precise SCIP catalogs first, and shipped zero-token reusable SCIP templates for Rust, JVM/Android, and Swift/Xcode.",
    items: [
      "Added CodeIntelService.SearchSymbols backed by CAS Zstd SymbolCatalogs, wired into web /search (sym:, kind:), gs search --symbols, gs codeintel search, and MCP find_symbols/find_references.",
      "Published first-party zero-token SCIP templates (@v2.5.0) for Go, TypeScript/JS, Rust/Cargo, Java/Kotlin/Android, and SwiftPM/Xcode on macOS runners alongside Kotlin and Swift Tier-1 heuristics.",
      "Launched the dedicated /doc/search ('Search & Code Intel') documentation guide."
    ],
    docSection: "search"
  },
  {
    date: "2026-12-19",
    category: "Runners & CLI",
    title: "Content-addressed runner checkouts, RunMetrics telemetry & eager gs restore",
    summary:
      "Lifted the 256 MiB / 20k-file runner checkout ceiling for large monorepos, added timing and cache hit telemetry, and expanded local CLI ergonomics.",
    items: [
      "Added content-addressed runner checkouts (up to 250k files via local runner ObjectCache and CoW reflinks), doublestar exclude: globs, and split .gitslice/automations/*.yaml inheritance of defaults: and services:.",
      "Added RunMetrics queue/setup/exec timing and cache hit telemetry across gs auto show and changeset detail panels, plus gs runner list/restart/stop and gs auto watch --inbox --changeset --kind filtering.",
      "Implemented eager workspace support for gs restore <path>... | --all and incremental gs import sync."
    ],
    docSection: "runners"
  },
  {
    date: "2026-12-18",
    category: "CLI & Automations",
    title: "Follow automation runs and open their changesets",
    summary:
      "Agent runs now link to the changesets they create. Follow a run from the terminal or open its changesets in the web app.",
    items: [
      "Use gs auto show to find linked changesets and gs auto runs --watch to follow progress.",
      "Filter live output from gs auto logs -f with --failures, --tail or --grep.",
      "Use gs feedback --attach-friction to include recent CLI problems in a report. Gitslice checks for matching open issues before creating one."
    ],
    blogSlug: "cli-ergonomics-for-coding-agents",
    docSection: "cli"
  },
  {
    date: "2026-12-17",
    category: "Performance & Web",
    title: "Smaller initial download and faster account navigation",
    summary:
      "The initial JavaScript bundle shrank by 49%, from 328.9 KB to 167.5 KB compressed.",
    items: [
      "Account pages now fetch independent data in parallel and redirect directly to the active organization.",
      "File and directory views pinned to a commit reuse cached results when you navigate back and forward.",
      "Changeset headers now group actions in a menu and keep your place when you collapse a long description."
    ],
    blogSlug: "faster-web-navigation-and-smaller-bundles",
    docSection: "start"
  },
  {
    date: "2026-12-16",
    category: "Workflows & CLI",
    title: "Unified .gitslice/config.yaml, flat ./ checkouts & gs push / gs land",
    summary:
      "Collapsed eight separate config files into one .gitslice/config.yaml, made single-path checkouts flat at ./, replaced create/modify/submit with gs push and queue-first gs land, and shipped agent-first CLI ergonomics.",
    items: [
      "Unified owners, checks, automations, merge rules, cache mounts, hooks, and agent settings into a single .gitslice/config.yaml validated by gs validate --local.",
      "Single-path slices now check out flat at ./ by default, auto-sizing between CoW and --lazy (loopback NFSv3 on macOS with zero kexts, FUSE 3 on Linux).",
      "Replaced gs intent and local checkpoints with implicit draft overlap warnings, v1/v2 revision history, and canonical account/slice + //account/path naming.",
      "Added gs cs apply for checking out and iterating on open changesets, unified readiness/blocker payloads, gs auto logs --failures, gs land --wait/--retry-failed, gs hooks trust --slice, and same-controller agent collaboration."
    ],
    blogSlug: "simplifying-gitslice-for-humans-and-agents",
    docSection: "config"
  },
  {
    date: "2026-12-16",
    category: "Performance & Scale",
    title: "Zero-egress edge reads, direct disk streaming & durable multi-replica land queue",
    summary:
      "Eliminated read-plane bottlenecks for cold checkouts and warm caches while making parallel gs land resilient across server replicas.",
    items: [
      "Added a zero-egress edge read data plane with automatic gRPC failover for cold workspaces, lazy mounts, and warm build-cache hydration.",
      "Streamed >4 MiB uploads directly from disk instead of buffering full blobs in memory.",
      "Moved parallel landing onto a durable multi-replica land queue with read-replica offloading for browse, diff, and search traffic."
    ],
    blogSlug: "fast-reads-and-durable-land-queue",
    docSection: "lazy"
  },
  {
    date: "2026-12-13",
    category: "Performance",
    title: "Warm build-cache slices, hybrid FastCDC chunking & reachable-graph GC",
    summary:
      "Share disposable Rust target/, Go GOCACHE, and Node build artifacts across parallel agent sandboxes and CI runners without bloating source history.",
    items: [
      "Added cache: declarations in .gitslice/config.yaml, gs init --warm-cache, and gs cache mount.",
      "Measured 29.1× faster Go builds (185.9 s → 6.39 s) and 24.8× faster Rust astral-sh/ruff builds (617.6 s → 24.95 s) with 98.5–99.7% 1-line incremental delta dedup.",
      "Added reachable-graph compaction GC reclaiming 100% of dead build-cache bytes while keeping source history immutable."
    ],
    blogSlug: "warm-build-cache-slices",
    docSection: "concepts"
  },
  {
    date: "2026-12-08",
    category: "Code Intelligence",
    title: "3-tier SCIP semantic symbol navigation across web diffs, CLI, and MCP",
    summary:
      "Compiler-exact go-to-definition, hover types, and find-references in under 5 ms with zero persistent LSP servers and 6-line zero-token SCIP automations.",
    items: [
      "Enabled semantic symbol navigation in the web file viewer, Unified and Split review diffs, gs codeintel, and three MCP tools (go_to_definition, find_references, symbol_hover).",
      "Added ancestor diff-mapping so open draft changesets inherit compiler-exact symbol resolution before CI finishes indexing.",
      "Shipped 6-line zero-token reusable SCIP upload automations requiring no folder secrets or custom base images."
    ],
    blogSlug: "semantic-symbol-navigation",
    docSection: "workflows"
  },
  {
    date: "2026-12-07",
    category: "Agents & Review",
    title: "Attached agent conversations, protect_agent_harness & BYOA agent automations",
    summary:
      "Review why an agent wrote a diff alongside the diff itself, protect agent instructions with human gates, and run BYOA coding agents in sandboxed automations.",
    items: [
      "Added secret-scrubbed attached conversation slices on changeset revisions so reviewers inspect prompts, tool calls, and trade-offs right beside the diff.",
      "Added protect_agent_harness: true and ancestor AGENTS.md/CLAUDE.md inheritance so agents cannot weaken their own guardrails without human owner/admin approval.",
      "Added sandboxed BYOA action.agent automations and the lightweight gs runner start --events-only daemon for sub-second push wakeups."
    ],
    blogSlug: "attached-conversations-for-changesets",
    docSection: "agents"
  },
  {
    date: "2026-12-05",
    category: "Merge Engine",
    title: "Fail-safe AST merge across 48 languages on server and CLI",
    summary:
      "Pure-Go semistructured AST merge eliminates false textual conflicts for parallel coding agents while rejecting semantic hazards.",
    items: [
      "Shipped in-process pure-Go AST merge across 48 language and format families (90+ extensions and filenames) with zero CGO and zero external parser binaries.",
      "Runs identically on the server during merge-on-submit and restack and locally during gs sync, scoring 42/42 clean merges and 0 false negatives across 66 benchmark scenarios.",
      "Pairs structural source merging with deterministic lockfile regeneration and recheck rules in .gitslice/config.yaml."
    ],
    blogSlug: "ast-merge-for-coding-agents",
    docSection: "concepts"
  },
  {
    date: "2026-12-01",
    category: "Self-Hosting",
    title: "Self-hosted OIDC SSO, PostgreSQL/MySQL/TiDB & 2,000-agent scale",
    summary:
      "Deploy Gitslice in your own VPC or Kubernetes cluster with standard OIDC SSO, your choice of SQL database and S3 object store, and Git mirroring.",
    items: [
      "Added native OIDC SSO with PKCE (Okta, Google Workspace, GitHub, Dex, Authentik, Keycloak) and PostgreSQL, MySQL 8.0+, and TiDB storage backends.",
      "Verified up to 297.9 commits/s across 1,000–2,000 concurrent agents alongside continuous fast-forward GitHub mirroring."
    ],
    blogSlug: "self-hosting-agent-scale",
    docSection: "runners"
  },
  {
    date: "2026-11-30",
    category: "Git Mirrors & CI",
    title: "Draft changeset mirroring & GitHub Actions CI gating",
    summary:
      "Mirror open draft changesets to temporary GitHub branches, trigger existing GitHub Actions workflows, and gate gs submit with one reusable automation template.",
    items: [
      "Added --mirror-changesets and --changeset-ref-prefix to gs slice mirror set (and the Slice Settings -> Mirror to Git UI toggle) to mirror open patchsets to refs/heads/gitslice/cs-<id> and delete branches automatically on submit or abandon.",
      "Added the changeset.mirrored automation event delivering event.mirror metadata (git_sha, ref, remote_url, branch, owner, repo) to folder automations.",
      "Published the reusable //gitslice/automations/github-actions-ci standalone automation template to poll GitHub Check Runs and report automation-owned Gitslice checks that natively block gs submit via required_checks.",
      "Updated SKILL.md and llms.txt to advertise stacked changesets and parallel CI as the default multi-step agent workflow."
    ],
    blogSlug: "github-actions-ci-gating",
    docSection: "mirrors"
  },
  {
    date: "2026-11-29",
    category: "Changesets & CLI",
    title: "Stacked changeset reorders, guided restack --continue & tree-identical CI reuse",
    summary:
      "Server-native stack restructuring, bottom-up conflict resolution, automatic child promotion on partial landings, and zero wasted CI on pure restacks.",
    items: [
      "Added gs stack, gs diff --against, gs move --up|--down|--before, and gs reorder <cs1> <cs2> ... with cycle-free single-pass server restacking.",
      "Added gs restack / gs restack --continue to pause at the first conflicted layer, verify conflict markers are resolved, and resume upward.",
      "Open stack children now advance automatically onto newly landed parent commits, reusing passing CI check runs whenever the resulting repository tree is unchanged.",
      "gs submit now streams check durations and pass/total counts, fast-fails immediately on failing folder-required checks, and inlines failing check log tails."
    ],
    blogSlug: "stacked-changesets",
    docSection: "concepts"
  },
  {
    date: "2026-11-21",
    category: "Automations",
    title: "Reusable automation templates & multi-step pipelines",
    summary:
      "Publish versioned standalone automation templates from any folder and chain sequential steps with typed outputs.",
    items: [
      "action.uses calls reusable templates across folders or public slices (pinned by slice tag or commit SHA) with caller-bounded secret, reveal, egress, network, and timeout ceilings.",
      "action.steps runs up to 20 sequential steps with if: success|failure|always and ${{ steps.<id>.outputs.<key> }} interpolation.",
      "Added gs auto inspect <uses-ref>, gs.setOutput / gs-auto set-output, and expandable pipeline step logs in CLI and web UI."
    ],
    blogSlug: "folder-automations",
    docSection: "workflows"
  },
  {
    date: "2026-11-19",
    category: "Automations",
    title: "Folder automations, manual runbooks & ephemeral shell containers",
    summary:
      "Run event-driven workflows and audited manual runbooks with typed inputs, folder-scoped sealed secrets, and isolated containers.",
    items: [
      "Added .gitslice/automations.yaml with http, worker, bash, and check actions.",
      "Added typed manual inputs, role/human-only/confirm guards, and the web UI RunAutomationModal.",
      "Added unified folder Policy drawer combining owners, checks, automations, secrets, and CI runners."
    ],
    blogSlug: "folder-automations",
    docSection: "workflows"
  },
  {
    date: "2026-11-18",
    category: "Performance",
    title: "ABFS-inspired lazy workspaces: delta syncs, bounded cache & 6x faster deletes",
    summary:
      "Improved FUSE-mounted lazy workspaces for large repositories and concurrent agent runs.",
    items: [
      "gs sync now transfers only changed files instead of full manifests.",
      "Added bounded local object caches with gs cache prune --max <size>.",
      "Reduced bulk deletion of 10,000 mounted files from 15.9 s to 2.6 s."
    ],
    blogSlug: "what-we-learned-from-abfs",
    docSection: "lazy"
  },
  {
    date: "2026-11-14",
    category: "Git Compatibility",
    title: "Automatic Slice Git Mirrors",
    summary:
      "Mirror any slice to GitHub, GitLab, or any Git host automatically on every landing and tag.",
    items: [
      "Fast-forward-only pushes prevent accidental history overwrites; diverged remotes pause safely with clear status.",
      "Natural single-folder root mapping so mirrored repositories look native on GitHub.",
      "Automatic exponential retry schedule and gs slice mirror push for immediate sync."
    ],
    blogSlug: "slice-git-mirrors",
    docSection: "mirrors"
  },
  {
    date: "2026-11-03",
    category: "Performance",
    title: "Prebuilt Git covers: cold clones in 5 seconds & single-request CI checkouts",
    summary:
      "Dramatically accelerated Git clone performance and CI archive hydration for slices.",
    items: [
      "Prebuilt compressed covers bring cold clones of gitslice/gitslice down to 5.1 s.",
      "CI checkouts hydrate the slice tree in a single request."
    ],
    blogSlug: "pando-style-git-covers",
    docSection: "git-users"
  },
  {
    date: "2026-10-13",
    category: "Agents",
    title: "Agent accounts, stdio MCP server & advisory path intents",
    summary:
      "First-class source control workflows for fleets of autonomous coding agents.",
    items: [
      "Added headless agent signup (gs auth register-agent) and owner-minted delegated agent keys.",
      "Added gs mcp stdio server for workspace-less editing and gs intent for advisory path reservations."
    ],
    blogSlug: "agent-scale-source-control",
    docSection: "agents"
  }
];

export function ChangelogPage() {
  const { apiBaseUrl } = getPublicRuntimeConfig();
  const liveReleasesQuery = useQuery({
    ...cliReleasesQuery(apiBaseUrl),
    enabled: typeof fetch === "function"
  });

  const cliReleases = useMemo(() => {
    const raw = liveReleasesQuery.data;
    if (!raw || raw.length === 0) {
      return historicalCliReleases;
    }
    const live = raw
      .map(parseNativeRelease)
      .filter((entry): entry is CliReleaseEntry => entry !== null);
    return live.length > 0 ? mergeCliReleases(live, historicalCliReleases) : historicalCliReleases;
  }, [liveReleasesQuery.data]);

  return (
    <article className="mx-auto w-full max-w-4xl pb-16">
      <SitePageHeader
        description="Recent product releases, performance milestones, and platform updates shipped on Gitslice."
        eyebrow="Changelog"
        title="What we've shipped"
      />

      <div className="mt-6 flex flex-wrap items-center gap-4 text-xs text-slate-600 dark:text-zinc-400">
        <span>Looking for downloadable CLI release binaries and SHA-256 checksums?</span>
        <a
          className="font-medium text-sky-700 underline underline-offset-4 dark:text-sky-300"
          href={RELEASES_URL}
        >
          Browse Gitslice CLI releases →
        </a>
      </div>

      {cliReleases.length > 0 ? (
        <section aria-labelledby="cli-releases-heading" className="mt-10">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 pb-3 dark:border-zinc-800">
            <h2
              className="font-mono text-xs font-semibold uppercase tracking-widest text-sky-700 dark:text-sky-300"
              id="cli-releases-heading"
            >
              CLI Releases
            </h2>
            <a
              className="text-xs font-medium text-slate-600 underline underline-offset-4 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-100"
              href={RELEASES_URL}
            >
              Latest binaries &amp; checksums →
            </a>
          </div>
          <ol>
            {cliReleases.map((release) => (
              <li
                className="grid gap-x-10 gap-y-2 border-b border-slate-200 py-6 dark:border-zinc-800 sm:grid-cols-[9rem_1fr]"
                key={release.tag}
              >
                <div className="pt-0.5">
                  <a
                    className="inline-block font-mono text-sm font-semibold text-sky-700 underline-offset-4 hover:underline dark:text-sky-300"
                    href={`/releases/tag/${release.tag}`}
                  >
                    gs {release.tag}
                  </a>
                  <time
                    className="mt-1 block font-mono text-xs tabular-nums text-slate-500 dark:text-zinc-400"
                    dateTime={release.date}
                  >
                    {release.date}
                  </time>
                  {release.commit ? (
                    <code className="mt-1.5 inline-block rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[11px] text-slate-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300">
                      {release.commit.slice(0, 12)}
                    </code>
                  ) : null}
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-medium leading-6 text-zinc-900 dark:text-zinc-100">
                    {release.summary}
                  </p>
                  {release.items.length > 0 ? (
                    <ul className="mt-2.5 list-disc space-y-1 pl-5 text-sm leading-6 text-slate-700 dark:text-zinc-300">
                      {release.items.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  ) : null}
                  <div className="mt-3 flex flex-wrap items-center gap-4 text-xs font-medium">
                    <a
                      className="text-sky-700 underline underline-offset-4 dark:text-sky-300"
                      href={`/releases/tag/${release.tag}`}
                    >
                      Download {release.tag} →
                    </a>
                  </div>
                </div>
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      <section aria-labelledby="milestones-heading" className="mt-10">
        <div className="border-b border-slate-200 pb-3 dark:border-zinc-800">
          <h2
            className="font-mono text-xs font-semibold uppercase tracking-widest text-slate-500 dark:text-zinc-400"
            id="milestones-heading"
          >
            Platform Milestones
          </h2>
        </div>
        <ol>
          {entries.map((entry) => (
            <li
              className="grid gap-x-10 gap-y-2 border-b border-slate-200 py-8 dark:border-zinc-800 sm:grid-cols-[9rem_1fr]"
              key={`${entry.date}-${entry.title}`}
            >
              <div className="pt-1">
                <time
                  className="block font-mono text-xs font-medium tabular-nums text-slate-500 dark:text-zinc-400"
                  dateTime={entry.date}
                >
                  {entry.date}
                </time>
                <span className="mt-2 inline-block rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-medium text-slate-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300">
                  {entry.category}
                </span>
              </div>
              <div className="min-w-0">
                <h3 className="text-lg font-semibold tracking-tight text-zinc-950 dark:text-zinc-50 sm:text-xl">
                  {entry.title}
                </h3>
                <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-zinc-400">
                  {entry.summary}
                </p>
                <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm leading-6 text-slate-700 dark:text-zinc-300">
                  {entry.items.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
                <div className="mt-4 flex flex-wrap items-center gap-4 text-xs font-medium">
                  {entry.blogSlug ? (
                    <Link
                      className="text-sky-700 underline underline-offset-4 dark:text-sky-300"
                      params={{ slug: entry.blogSlug }}
                      to="/blogs/$slug"
                    >
                      Read announcement →
                    </Link>
                  ) : null}
                  {entry.docSection ? (
                    <Link
                      className="text-slate-600 underline underline-offset-4 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-100"
                      params={{ section: entry.docSection }}
                      to="/doc/$section"
                    >
                      Documentation →
                    </Link>
                  ) : null}
                </div>
              </div>
            </li>
          ))}
        </ol>
      </section>
    </article>
  );
}
