import { Link } from "@tanstack/react-router";

import {
  BulletPoint,
  CommandBlock,
  DocLink,
  DocSectionCard,
  DocTable,
  docTextLinkClass,
  InlineCode,
  PageHeader
} from "./DocParts";
import { getDocSectionMeta } from "./docData";

const comparisonRows: Array<[string, string, string]> = [
  [
    "Parallel workspaces",
    "Each worktree duplicates the full working tree and index on disk and requires its own unique branch.",
    "Branchless workspaces share one local object cache via OS copy-on-write (no FUSE required), or mount on demand with --lazy (kext-less local NFSv3 on macOS, FUSE3 on Linux)."
  ],
  [
    "Stacked changes & mid-stack edits",
    "One branch per layer; fixing Layer 1 means switching worktrees, amending, force-pushing, then running git rebase --onto and force-pushing every child branch.",
    "Stack in one workspace (or across workspaces with --base); gs down -> edit -> gs push --all uploads a new revision (v2) and auto-restacks descendants on the server with zero force-pushes."
  ],
  [
    "CI turnaround & check reuse",
    "Wait serially between PRs or re-run full CI after every merge because rebasing onto main changes each child PR's commit SHA.",
    "CI runs concurrently across every layer as you keep coding; gs land reuses passing checks when landing produces an identical tree, and gs ci caches verified local container runs across stacked gs push revisions."
  ],
  [
    "Concurrent edits & lockfiles",
    "Line-based diff3 and raw <<<<<<< conflict markers; parallel agents retry on main and hot lockfiles.",
    "Built-in 48-language AST auto-merge, server-side merge on submit, per-path merge: lockfile rules in .gitslice/config.yaml, and structured symbol-level conflicts when resolution is genuinely needed."
  ],
  [
    "Workspace & branch hygiene",
    "Every task leaves behind worktree directories plus local and remote branches to prune manually (git worktree remove, git branch -D, remote delete).",
    "One disposable slice-scoped workspace per task hydrates from the shared local cache in seconds and cleans up in a single gs workspace delete — zero stale branches."
  ],
  [
    "Access & blast radius",
    "Repo-wide SSH keys or Git tokens shared across every checkout.",
    "Path-scoped slices, safe contributor roles, and short-lived capability leases bounded to exact path globs and changeset quotas."
  ],
  [
    "Large-repo search & context",
    "Full clone or manual sparse-checkout per worktree; local grep or external indexes that drift behind main.",
    "Path-scoped slices with automatic ancestor guide inheritance, commit-exact code search (gs search, web UI, and MCP), plus zero-checkout MCP tools for small edits."
  ],
  [
    "GitHub compatibility",
    "Native GitHub workflow.",
    "Optional follower mode with auto-opened GitHub PRs (hydrating LFS & submodules), push mirroring back to GitHub, and read-only Git smart-HTTP clones."
  ],
  [
    "Offline simplicity",
    "Built into Git; works 100% offline with zero external services.",
    "Requires a Gitslice server (hosted or self-hosted) to coordinate sync, checks, and landings."
  ]
];

const stackedWorkflowRows: Array<[string, string, string]> = [
  [
    "Workspaces & branches",
    "3 worktrees + 3 unique branches (or 1 giant unreviewable PR)",
    "1 branchless workspace (gs push --new stacks on the active draft)"
  ],
  [
    "While CI runs (~5 min suite)",
    "Idle serially between PRs, or juggle worktrees and PR base targets manually",
    "Keep editing Layer 2 & Layer 3 immediately; CI runs concurrently across all 3 layers"
  ],
  [
    "Fixing a bug in Layer 1",
    "Switch to wt-1, amend, force-push, then rebase --onto and force-push wt-2 and wt-3",
    "gs down 2 -> edit -> gs push --all (server restacks Layers 2 & 3) -> gs top"
  ],
  [
    "Landing all 3 layers",
    "Merge PR 1 -> rebase PR 2 -> wait 5 min CI -> merge -> rebase PR 3 -> wait 5 min CI (~15+ min)",
    "gs land --wait lands the green stack base-to-top in seconds, reusing tree-identical passing checks"
  ],
  [
    "End-of-task cleanup",
    "git worktree remove x3 + git branch -D x3 + prune remote branches",
    "gs workspace delete ./work-feature (1 command, 0 stale branches)"
  ]
];

const benchmarkRows: Array<[string, string, string]> = [
  [
    "100 Linux workspaces",
    "238.93 GiB across 100 git worktree checkouts (97,390 files each)",
    "5.68 GiB CoW (97.6% less) · 6.84 GiB lazy (gs status 29 ms)"
  ],
  [
    "100 GiB cold sandbox",
    "Full or partial clone scales with repo size before first read",
    "~203 ms cold --lazy mount (~3 MiB local footprint; streams only opened files)"
  ],
  [
    "Hot lockfiles (12 agents)",
    "330 client retries across 160 landings (strict base, hot p95 3.98 s)",
    "0 client retries · 108 automatic rechecks · 30.1 landings/s (disjoint p50 93 ms)"
  ],
  [
    "AST merge (66 scenarios)",
    "0/42 clean on concurrent edits · 22/24 semantic hazards caught (2 false negatives)",
    "42/42 (100%) clean · 24/24 (0 false negatives) hazards caught across 15 formats"
  ],
  [
    "1M-file monorepo",
    "Clone and git status degrade linearly with working-tree size",
    "read_file p50 1.70 ms · slice_list_files 2.98 ms · 11.4 landings/s on PostgreSQL"
  ]
];

export function VsWorktreesDoc() {
  const faqItems = getDocSectionMeta("vs-worktrees").faq ?? [];

  return (
    <div>
      <PageHeader
        description="Git was designed for one developer working on a few local branches at a time. Gitslice is built for stacked changes with parallel CI, parallel coding agents, large repositories, and scoped safety — while keeping GitHub in the loop whenever you want."
        section="vs-worktrees"
        title="vs. Git"
      />

      <DocSectionCard id="quick-answer" title="Quick answer: git worktree vs. Gitslice workspace">
        <p>
          <strong>TL;DR:</strong> A <InlineCode>git worktree</InlineCode> is a second full working
          copy of your repository tied to its own unique branch. A{" "}
          <strong>Gitslice workspace</strong> is a branchless, path-scoped checkout backed by a
          shared local copy-on-write object cache (or on-demand <InlineCode>--lazy</InlineCode>{" "}
          mount), server-side stacked changesets, and optional{" "}
          <Link
            className={docTextLinkClass}
            params={{ slug: "warm-build-cache-slices" }}
            to="/blogs/$slug"
          >
            warm build-cache mounts
          </Link>{" "}
          for Rust <InlineCode>target/</InlineCode>, Go <InlineCode>.gocache</InlineCode>, and{" "}
          <InlineCode>node_modules/</InlineCode>.
        </p>
        <ul className="space-y-2">
          <BulletPoint label="Use plain git worktree">
            when you have a small repo, 1–2 independent branches, fast CI, or need 100% offline
            local commits.
          </BulletPoint>
          <BulletPoint label="Use Gitslice workspaces">
            when you stack dependent changes against multi-minute CI, run 5–100+ parallel coding
            agents, want path-scoped slices (<InlineCode>gs init</InlineCode>) with least-privilege
            write leases, or want warm build caches shared across every agent sandbox.
          </BulletPoint>
        </ul>
      </DocSectionCard>

      <DocSectionCard id="the-shift" title="Why Git hurts at agent scale">
        <p>
          Git and <InlineCode>git worktree</InlineCode> are extraordinary tools for their original
          shape: a developer juggling a couple of branches locally, offline-first. Nothing in
          Gitslice tries to fight that.
        </p>
        <p>
          What changed is concurrency and iteration speed. Even a single developer or coding agent
          splitting a feature into reviewable layers — and especially a team running 10 to 100+
          parallel agents — runs into five daily Git taxes:
        </p>
        <ul className="space-y-2.5">
          <BulletPoint label="Serial CI and rebase-invalidates-CI loops:">
            In Git + GitHub, dependent PRs force a choice between idling serially for CI/review or
            maintaining a chain of branches. Every time PR 1 merges, rebasing PR 2 onto{" "}
            <InlineCode>main</InlineCode> changes its commit SHA and re-triggers full CI from
            scratch — even when the resulting repository tree is byte-for-byte identical.
          </BulletPoint>
          <BulletPoint label="Checkout duplication and branch sprawl:">
            Every <InlineCode>git worktree</InlineCode> duplicates the entire checked-out tree and
            index on disk, demands a unique branch name per session, and leaves branches and
            worktrees to clean up afterward.
          </BulletPoint>
          <BulletPoint label="Rebase and merge-queue churn:">
            Fixing an earlier layer in a stack means manual{" "}
            <InlineCode>git rebase --onto</InlineCode>, force-pushes, and PR base retargeting. When
            many agents land against <InlineCode>main</InlineCode>, line-based{" "}
            <InlineCode>diff3</InlineCode> and hot lockfiles trap them in retry loops.
          </BulletPoint>
          <BulletPoint label="Repo-wide credentials:">
            Standard Git tokens and SSH keys grant write access to the whole repository, widening
            the blast radius of any autonomous agent mistake.
          </BulletPoint>
          <BulletPoint label="Clone-first code search:">
            Inspecting symbols or editing a single folder still pushes humans and agents to clone
            and index the whole repository locally.
          </BulletPoint>
        </ul>
        <p>
          You do not need a flag-day migration off GitHub to solve these problems. Gitslice can{" "}
          <DocLink hash="follower-mode" section="mirrors">
            follow an existing GitHub repository
          </DocLink>{" "}
          so agents get fast, scoped workspaces while your team keeps reviewing and merging normal
          GitHub PRs — or you can land natively on Gitslice and fast-forward mirror back to GitHub.
        </p>
      </DocSectionCard>

      <DocSectionCard id="comparison" title="Side-by-side comparison">
        <p>
          How standard Git and <InlineCode>git worktree</InlineCode> compare against Gitslice across
          workspaces, stacking, CI turnaround, merging, permissions, and search:
        </p>
        <DocTable
          ariaLabel="Git and git worktree versus Gitslice comparison"
          head={["Area", "Git / git worktree", "Gitslice"]}
          rows={comparisonRows}
        />
      </DocSectionCard>

      <DocSectionCard id="stacked-workflow" title="Stacked changes and parallel CI">
        <p>
          You do not need 50 agents or a 100k-file monorepo to feel the difference. Consider one
          developer or one coding agent shipping a 3-layer feature (schema → service → UI) against a
          5-minute CI suite:
        </p>
        <CommandBlock
          label="git worktree 3-layer stack workflow"
          lang="bash"
          title="Git + git worktree (3 directories, 3 branches, manual rebases, 3x CI runs)"
        >{`# 1. Create a worktree and branch per layer (or wait serially for PR 1 to merge)
git worktree add ../wt-1 -b feat/1-schema
git worktree add ../wt-2 -b feat/2-service feat/1-schema
git worktree add ../wt-3 -b feat/3-ui feat/2-service

# 2. CI catches a bug in Layer 1 — amend, force-push, and rebase every child worktree
git -C ../wt-1 commit --amend --no-edit && git -C ../wt-1 push --force-with-lease
git -C ../wt-2 rebase --onto feat/1-schema main && git -C ../wt-2 push --force-with-lease
git -C ../wt-3 rebase --onto feat/2-service main && git -C ../wt-3 push --force-with-lease

# 3. Merging PR 1 changes main; PR 2 & PR 3 must rebase and re-run full CI from scratch
gh pr merge 101 --rebase
# ...rebase PR 102, wait 5 min CI, merge; rebase PR 103, wait 5 min CI, merge...
git worktree remove ../wt-1 ../wt-2 ../wt-3 && git branch -D feat/1-schema feat/2-service feat/3-ui`}</CommandBlock>
        <CommandBlock
          label="Gitslice single-workspace stack workflow"
          lang="bash"
          title="Gitslice (1 workspace, 0 branches, overlapping CI, queue-first landing)"
        >{`# 1. Open one disposable workspace (flat at ./ for single-path slices, hydrates in seconds)
gs init acme/app ./work-feature && cd ./work-feature

# 2. Stack layers continuously — never idle while CI runs on earlier layers
gs push --all -m "part 1: schema & storage"          # opens v1 & starts CI immediately
# ...keep editing layer 2 in the same directory...
gs push --new --all -m "part 2: service & CLI"       # stacks layer 2 & runs CI concurrently
# ...keep editing layer 3 in the same directory...
gs push --new --all -m "part 3: UI & docs"           # by now layer 1 & 2 CI are already green

# 3. Need to fix layer 1? Step down, push v2, and let the server auto-restack upper layers
gs down 2
# ...fix layer 1...
gs push --all && gs top

# 4. Enqueue the green stack to land (reuses tree-identical passing CI) and clean up
gs land --wait && cd .. && gs workspace delete ./work-feature`}</CommandBlock>
        <DocTable
          ariaLabel="Everyday 3-layer stacked feature comparison"
          head={["Step (3-layer feature, 5-min CI)", "Git / git worktree", "Gitslice"]}
          rows={stackedWorkflowRows}
        />
        <ul className="space-y-2.5">
          <BulletPoint label="Zero serial CI idling:">
            Running <InlineCode>gs push</InlineCode> (and <InlineCode>gs push --new</InlineCode> for
            dependent layers) kicks off CI immediately while you keep coding the next layer in the
            exact same directory.
          </BulletPoint>
          <BulletPoint label="Tree-identical CI reuse on land:">
            When Layer 1 lands, Layer 2 advances onto the landed commit and carries forward its
            passing checks whenever the resulting tree is identical — eliminating GitHub&apos;s
            rebase-and-retest penalty.
          </BulletPoint>
          <BulletPoint label="Local container CI cache across stacks:">
            Running <InlineCode>gs ci</InlineCode> caches verified containerized results keyed to
            your cumulative workspace tree, so stacked <InlineCode>gs push</InlineCode> revisions
            attach passing local container runs at zero extra cost.
          </BulletPoint>
        </ul>
      </DocSectionCard>

      <DocSectionCard id="multi-workspace-workflow" title="Parallel workflow, side by side">
        <p>
          When multiple agents run simultaneously on independent or cross-dependent tasks, Gitslice
          replaces worktree duplication and repo-wide tokens with disposable, branchless workspaces:
        </p>
        <CommandBlock
          label="git worktree multi-agent workflow"
          lang="bash"
          title="Git + git worktree (full copy per agent, manual branch & PR coordination)"
        >{`# 1. Create a unique branch and full working-tree copy per agent
git worktree add ../wt-a -b agent/a
git worktree add ../wt-b -b agent/b

# 2. Stack Agent B onto Agent A manually and retarget its PR base
git -C ../wt-b rebase --onto agent/a main
git -C ../wt-b push --force-with-lease -u origin agent/b
gh pr edit --base agent/a

# 3. Push, open PR, watch CI, loop on rebases/diff3 conflicts, merge, clean up
git -C ../wt-a push -u origin agent/a && gh pr create --fill
gh pr checks --watch && gh pr merge --rebase
git worktree remove ../wt-a && git branch -D agent/a`}</CommandBlock>
        <CommandBlock
          label="Gitslice multi-workspace workflow"
          lang="bash"
          title="Gitslice (branchless parallel workspaces, server stacking, scoped leases)"
        >{`# 1. Open branchless parallel workspaces (CoW cache or --lazy mount — no branch names)
gs init acme/app ./work-a
gs init acme/app ./work-b

# 2. Stack or reparent changesets across workspaces on the server
gs -C ./work-b push --new --all -m "Add billing retries"
gs move <cs-b> --onto <cs-a>

# 3. Optional: enroll an account-owned agent bounded to one path glob and short TTL
gs agent enroll --account acme --name auth-bot --slice acme:app --write-path "app/auth/**" --max-changesets 1 --expires 30m

# 4. Push & enqueue landing (server AST merge + required CI) and delete the disposable workspace
gs -C ./work-a push --all -m "Harden token validation" --land && gs workspace delete ./work-a`}</CommandBlock>
        <ul className="space-y-2.5">
          <BulletPoint label="No branch choreography:">
            Multiple workspaces check out the same slice without inventing branch names, and any
            open draft can be materialized directly into a fresh directory with{" "}
            <InlineCode>gs init --changeset &lt;id&gt;</InlineCode>.
          </BulletPoint>
          <BulletPoint label="Fast cross-slice follow-ups:">
            Opening a fresh narrow slice (such as a docs or web slice) hydrates hundreds of files
            from the shared local object cache in seconds, and{" "}
            <InlineCode>gs workspace delete</InlineCode> removes it cleanly once landed.
          </BulletPoint>
          <BulletPoint label="Least-privilege guardrails by default:">
            Bind an agent&apos;s key to specific path globs, changeset limits, and short TTLs — or
            assign the <InlineCode>contributor</InlineCode> role so agents can upload patchsets and
            run CI while a human still approves before submit.
          </BulletPoint>
          <BulletPoint label="Skip local checkouts for small edits:">
            For targeted lookups, config changes, or surgical patches that do not need a local
            build, use commit-exact <InlineCode>gs search</InlineCode> or the zero-checkout{" "}
            <DocLink hash="mcp" section="agents">
              MCP server
            </DocLink>{" "}
            without initializing a workspace at all.
          </BulletPoint>
        </ul>
      </DocSectionCard>

      <DocSectionCard id="benchmarks" title="What it looks like at scale">
        <p>
          Numbers below come from reproducible runs on the 97,390-file Linux kernel tree (
          <InlineCode>sandbox/linux</InlineCode>), real PostgreSQL, and a 66-scenario multi-language
          merge corpus. Full methodology:{" "}
          <Link
            className={docTextLinkClass}
            params={{ slug: "cow-shared-storage-workspaces" }}
            to="/blogs/$slug"
          >
            Copy-on-Write Shared-Storage Workspaces
          </Link>
          ,{" "}
          <Link
            className={docTextLinkClass}
            params={{ slug: "self-hosting-agent-scale" }}
            to="/blogs/$slug"
          >
            Self-Hosting Gitslice at Agent Scale
          </Link>
          , and{" "}
          <Link
            className={docTextLinkClass}
            params={{ slug: "ast-merge-for-coding-agents" }}
            to="/blogs/$slug"
          >
            Fail-Safe AST Merge Across 48 Languages
          </Link>
          .
        </p>
        <DocTable
          ariaLabel="Measured workspace, startup, merge, and scale benchmarks"
          head={["Workload", "Git / strict base", "Gitslice"]}
          rows={benchmarkRows}
        />
      </DocSectionCard>

      <DocSectionCard id="when-git-worktree" title="When plain Git is better">
        <p>
          Not every repository needs another layer of infrastructure. Stick with plain Git and{" "}
          <InlineCode>git worktree</InlineCode> when:
        </p>
        <ul className="space-y-2.5">
          <BulletPoint label="Small repo with independent single-PR changes:">
            If your repo is a few thousand files, CI finishes in seconds, and you only open
            independent single-commit PRs across 1–2 sessions,{" "}
            <InlineCode>git worktree</InlineCode> has zero setup and negligible overhead. (Once you
            start stacking dependent layers or waiting on multi-minute CI, Gitslice pays off even
            for a single developer or agent.)
          </BulletPoint>
          <BulletPoint label="Strictly offline or local-only work:">
            Gitslice uses a central server (hosted or self-hosted) to coordinate slices, stacks, and
            landings. If you need disconnected local commit trees without a server, Git is the right
            tool.
          </BulletPoint>
          <BulletPoint label="Tooling that reads .git/ internals directly:">
            Gitslice workspaces intentionally omit <InlineCode>.git/</InlineCode> (using{" "}
            <InlineCode>hooks:</InlineCode> in <InlineCode>.gitslice/config.yaml</InlineCode> for
            local hooks and Git smart-HTTP for Git clients). If a build script inspects{" "}
            <InlineCode>.git/HEAD</InlineCode> directly and cannot be adapted, keep a standard Git
            clone for that step.
          </BulletPoint>
          <BulletPoint label="Your current PR workflow is already fast:">
            If you are not hitting stacked-PR rebase churn, worktree bloat, merge-queue retries, or
            agent permission limits, plain Git and GitHub are simpler.
          </BulletPoint>
        </ul>
      </DocSectionCard>

      <DocSectionCard id="side-by-side" title="Start alongside GitHub">
        <p>
          You can try Gitslice in 60 seconds without moving a single repository, or follow an
          existing GitHub repo so teammates keep reviewing normal GitHub PRs:
        </p>
        <CommandBlock label="try Gitslice alongside GitHub" lang="bash">{`# 1. Install gs + the official Agent Skill
curl -fsSL https://gitslice.io/install.sh | GS_INSTALL_SKILL=1 sh

# 2. Try a CoW or --lazy workspace on the 97k-file Linux kernel slice
gs init sandbox/linux ~/work/linux-cow
gs init --lazy sandbox/linux ~/work/linux-lazy

# 3. Or follow an existing GitHub repo and keep landing through GitHub PRs
gs slice mirror set acme/app --url https://github.com/acme/app.git --mode follow --open-prs`}</CommandBlock>
        <p>
          Next: map your Git habits in <DocLink section="git-users">For Git Users</DocLink>, pick a
          GitHub rollout mode in <DocLink section="mirrors">Git Mirrors</DocLink>, configure agent
          guardrails and MCP in <DocLink section="agents">Agents</DocLink>, or read{" "}
          <Link
            className={docTextLinkClass}
            params={{ slug: "agent-harnesses-in-large-codebases" }}
            to="/blogs/$slug"
          >
            Coding Agents in Large Codebases
          </Link>
          .
        </p>
      </DocSectionCard>

      {faqItems.length > 0 ? (
        <DocSectionCard id="faq" title="Frequently asked questions">
          <dl className="space-y-4">
            {faqItems.map((item) => (
              <div key={item.question} className="space-y-1">
                <dt className="text-[14px] font-semibold text-zinc-900 dark:text-zinc-100">
                  {item.question}
                </dt>
                <dd className="text-[14px] leading-relaxed text-zinc-600 dark:text-zinc-300">
                  {item.answer}
                </dd>
              </div>
            ))}
          </dl>
        </DocSectionCard>
      ) : null}
    </div>
  );
}
