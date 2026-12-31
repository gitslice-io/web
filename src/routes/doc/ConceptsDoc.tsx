import { Link } from "@tanstack/react-router";

import {
  BulletPoint,
  CommandBlock,
  DocLink,
  DocSectionCard,
  DocTable,
  InlineCode,
  PageHeader,
  docTextLinkClass
} from "./DocParts";
import { conceptCards, lifecycleSteps, mergePolicyRows, sliceRoles } from "./conceptsData";

export function ConceptsDoc() {
  return (
    <div>
      <PageHeader
        description="One unified monorepo per account, named slices for teams and agents, branchless workspaces, and server-side changesets — with full Git and GitHub compatibility."
        section="concepts"
        title="Concepts"
      />

      <DocSectionCard id="core-primitives" title="Core primitives">
        <div className="grid gap-4 md:grid-cols-2">
          {conceptCards.map((concept) => (
            <article
              className="rounded-lg border border-slate-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900"
              key={concept.title}
            >
              <h3 className="text-[0.9375rem] font-semibold text-zinc-950 dark:text-zinc-50">
                {concept.title}
              </h3>
              <p className="mt-1.5 text-sm leading-6 text-slate-600 dark:text-zinc-400">
                {concept.description}
              </p>
            </article>
          ))}
        </div>
      </DocSectionCard>

      <DocSectionCard id="how-pieces-line-up" title="How the pieces line up">
        <p>
          One mental model covers every command: global paths live under an account, a slice picks
          the paths a person or agent needs, and a workspace checks out or mounts only that slice.
          Commit-exact search works across the same graph from the web UI (
          <InlineCode>/search</InlineCode>), CLI (<InlineCode>gs search</InlineCode>), and{" "}
          <DocLink hash="mcp" section="agents">
            MCP
          </DocLink>{" "}
          without cloning everything locally. Clicking any
          symbol (or <InlineCode>Cmd/Ctrl+Click</InlineCode> to jump directly) in web File View or
          Diff Views opens{" "}
          <Link
            className={docTextLinkClass}
            params={{ slug: "semantic-symbol-navigation" }}
            to="/blogs/$slug"
          >
            3-tier semantic symbol navigation
          </Link>{" "}
          (hover docs, definitions, implementations, and references)—zero-config out of the box and
          upgraded to compiler-exact SCIP via zero-token{" "}
          <DocLink hash="code-intelligence" section="workflows">
            reusable automations
          </DocLink>
          .
        </p>
        <CommandBlock label="object hierarchy example" lang="text" title="Source graph hierarchy">{`Global source graph:  //acme/services/payments/...
                      //acme/libs/money/...

Single-path slice acme/billing:
                      includes //acme/services/billing
Workspace (flat):     ~/work/billing/
                        charge.go                  (pass --preserve-root for acme/services/billing/charge.go)

Multi-path slice acme/payments:
                      includes //acme/services/payments and //acme/libs/money
Workspace:            ~/work/payments/
                        acme/services/payments/charge.go
                        acme/libs/money/currency.go
Changeset:            edits inside acme/payments -> v1, v2, ... -> gs land -> native commit on refs/accounts/acme/main`}</CommandBlock>
      </DocSectionCard>

      <DocSectionCard id="slice-config" title="File-backed slice configuration">
        <p>
          Gitslice keeps declarative folder configuration in a single version-controlled{" "}
          <InlineCode>.gitslice/config.yaml</InlineCode> (and slice manifests under{" "}
          <InlineCode>.gitslice/slices/</InlineCode>) so humans and agents can review, diff, and
          validate changes (<InlineCode>gs validate</InlineCode>) alongside code, while keeping
          security boundaries and runtime state in Slice Settings:
        </p>
        <ul className="space-y-2.5">
          <BulletPoint label="Unified folder config (<dir>/.gitslice/config.yaml):">
            Governs every changeset that touches a path under that folder, regardless of authoring
            slice: <InlineCode>checks:</InlineCode> (CI checks, shared{" "}
            <InlineCode>defaults:</InlineCode> &amp; <InlineCode>services:</InlineCode>),{" "}
            <InlineCode>cache:</InlineCode> (warm build-cache mounts),{" "}
            <InlineCode>owners:</InlineCode>, <InlineCode>hooks:</InlineCode>,{" "}
            <InlineCode>agent:</InlineCode>, <InlineCode>schemas:</InlineCode>, and{" "}
            <InlineCode>merge:</InlineCode> (including{" "}
            <InlineCode>merge_on_submit: true | false</InlineCode>). Full multi-step pipelines,
            deploys, schedules, webhooks, and BYOA agent workflows live in{" "}
            <InlineCode>.gitslice/workflows/*.yaml</InlineCode>.
          </BulletPoint>
          <BulletPoint label="Slice manifest (//<account>/.gitslice/slices/<slice>.yaml):">
            Lives at the account root in <InlineCode>&lt;account&gt;/home</InlineCode> and declares
            the slice&apos;s <InlineCode>description</InlineCode>, <InlineCode>paths</InlineCode>,
            and optional <InlineCode>mirror</InlineCode> (referencing secret names only). Keeping
            manifests at the account root gives multi-directory slices one unambiguous config file
            without leaking into sub-slice checkouts or Git mirrors.
          </BulletPoint>
          <BulletPoint label="Custom slice path boundary:">
            Custom (non-<InlineCode>home</InlineCode>) slices must target subdirectories under{" "}
            <InlineCode>//&lt;account&gt;/&lt;dir&gt;</InlineCode> and cannot include the account
            root <InlineCode>//&lt;account&gt;</InlineCode> or{" "}
            <InlineCode>//&lt;account&gt;/.gitslice/**</InlineCode> — both are reserved for{" "}
            <InlineCode>&lt;account&gt;/home</InlineCode> so public or shared slices never expose
            account-root manifests or sibling private folders.
          </BulletPoint>
          <BulletPoint label="Control plane (Slice Settings):">
            Visibility (<InlineCode>private</InlineCode>/<InlineCode>public</InlineCode>), member
            roles, encrypted secret values, runner registrations, slice lifecycle (rename, archive,
            delete), and read-only mirror sync status stay in the server database for instant access
            control and revocation. Slice Settings links directly to{" "}
            <InlineCode>.gitslice/config.yaml</InlineCode> and the slice manifest.
          </BulletPoint>
          <BulletPoint label="Security gates on manifest edits:">
            All <InlineCode>.gitslice/**</InlineCode> edits require account owner or admin approval.
            Additionally, widening <InlineCode>paths</InlineCode> on a{" "}
            <InlineCode>public</InlineCode> or shared slice — or adding/changing{" "}
            <InlineCode>mirror.url</InlineCode>, <InlineCode>mirror.mode</InlineCode>,{" "}
            <InlineCode>mirror.token_secret</InlineCode>, or{" "}
            <InlineCode>mirror.webhook_secret</InlineCode> — requires at least one{" "}
            <span className="font-semibold text-zinc-950 dark:text-zinc-50">
              human account owner or admin
            </span>{" "}
            as author or approver.
          </BulletPoint>
        </ul>
        <CommandBlock
          label="slice manifest example"
          lang="yaml"
          title="//acme/.gitslice/slices/payments.yaml"
        >{`version: 1
description: Payments service and shared money library
paths:
  - //acme/services/payments
  - //acme/libs/money
mirror:
  mode: push
  url: https://github.com/acme/payments.git
  branch: main
  token_secret: GITHUB_MIRROR_TOKEN`}</CommandBlock>
        <p>
          See the full schema in{" "}
          <DocLink hash="config" section="config">
            Config Reference (.gitslice/config.yaml)
          </DocLink>
          .
        </p>
      </DocSectionCard>

      <DocSectionCard id="warm-build-caches" title="Warm build-cache slices (.gitslice/config.yaml)">
        <p>
          Source checkouts stay fast because Gitslice separates durable source history from
          ephemeral build artifacts. Declare warm build-cache mounts (such as Rust{" "}
          <InlineCode>target/</InlineCode>, JavaScript <InlineCode>node_modules/</InlineCode>, or Go
          build caches) under <InlineCode>cache:</InlineCode> in{" "}
          <InlineCode>.gitslice/config.yaml</InlineCode> so local workspaces, coding agent
          sandboxes, and <DocLink hash="warm-build-caches" section="runners">gs runner</DocLink> CI
          jobs hydrate pre-warmed artifact trees on checkout without polluting source commits:
        </p>
        <CommandBlock
          label="config.yaml warm build-cache example"
          lang="yaml"
          title=".gitslice/config.yaml"
        >{`version: 2
cache:
  mounts:
    - name: cargo-target
      mount_path: target
      key: "rust-{{os}}-{{arch}}-{{hash('Cargo.lock')}}"
      fallback_keys:
        - "rust-{{os}}-{{arch}}-"
      retention: 7d
      max_snapshots: 20
      write_on: [pass, manual]`}</CommandBlock>
        <ul className="space-y-2.5">
          <BulletPoint label="Key templates & fallback prefixes:">
            <InlineCode>key</InlineCode> and <InlineCode>fallback_keys</InlineCode> support{" "}
            <InlineCode>{"{{os}}"}</InlineCode>, <InlineCode>{"{{arch}}"}</InlineCode>, and{" "}
            <InlineCode>{"{{hash('path')}}"}</InlineCode> (SHA-256 of any workspace-relative
            lockfile). Resolution checks the exact expanded <InlineCode>key</InlineCode> first, then
            walks <InlineCode>fallback_keys</InlineCode> in order and picks the newest matching
            prefix snapshot.
          </BulletPoint>
          <BulletPoint label="Draft-vs-main cache-poisoning isolation:">
            Build-cache snapshots are scoped by branch/draft state. Draft changesets resolve against
            their own <InlineCode>draft:&lt;changeset-id&gt;</InlineCode> scope with read-only
            fallback to <InlineCode>main</InlineCode>, and write back only to{" "}
            <InlineCode>draft:&lt;changeset-id&gt;</InlineCode> — untrusted drafts can never pollute
            shared <InlineCode>main</InlineCode> caches or read another draft&apos;s outputs. Only
            landed commits on <InlineCode>main</InlineCode> (or authorized{" "}
            <InlineCode>main</InlineCode>-scope pushes) update shared <InlineCode>main</InlineCode>{" "}
            snapshots.
          </BulletPoint>
          <BulletPoint label="Retention, ACLs & secret safety:">
            Each mount enforces <InlineCode>retention</InlineCode> (default{" "}
            <InlineCode>7d</InlineCode>, up to <InlineCode>365d</InlineCode>) and{" "}
            <InlineCode>max_snapshots</InlineCode> (default <InlineCode>20</InlineCode>); expired
            snapshots are reclaimed by{" "}
            <DocLink hash="cache-and-gc" section="lazy">
              object-store GC
            </DocLink>
            . Snapshots inherit the owning slice&apos;s read/write ACLs, never cross account
            boundaries, and never record injected CI secrets or env vars in cache keys or metadata.
          </BulletPoint>
        </ul>
        <CommandBlock label="warm build-cache CLI commands" lang="bash">{`# Hydrate cache mounts from .gitslice/config.yaml automatically during workspace init
gs init acme/app ./work-app --warm-cache

# Or hydrate / upload / inspect / delete warm build-cache snapshots inside a workspace
gs cache mount
gs cache push --name cargo-target
gs cache list
gs cache delete <snapshot-id>`}</CommandBlock>
        <p>
          Disposable{" "}
          <DocLink hash="agent-workflows" section="workflows">
            agent
          </DocLink>{" "}
          workspaces automatically hydrate warm build caches via{" "}
          <InlineCode>gs init --warm-cache</InlineCode> by default (disable per workflow with{" "}
          <InlineCode>warm_cache: false</InlineCode>). See every field and default in{" "}
          <DocLink hash="config" section="config">
            Config Reference (.gitslice/config.yaml)
          </DocLink>
          , or learn how <DocLink hash="warm-build-caches" section="runners">Runners</DocLink>{" "}
          automate hydration and green-build writeback.
        </p>
      </DocSectionCard>

      <DocSectionCard id="submit-lifecycle" title="Submit lifecycle">
        <div className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
          {lifecycleSteps.map(([title, description]) => (
            <div
              className="rounded-lg border border-slate-200 bg-white p-3.5 dark:border-zinc-800 dark:bg-zinc-900"
              key={title}
            >
              <h3 className="font-semibold text-zinc-950 dark:text-zinc-50">{title}</h3>
              <p className="mt-1.5 leading-6 text-slate-600 dark:text-zinc-400">{description}</p>
            </div>
          ))}
        </div>
        <ul className="mt-2 space-y-2.5">
          <BulletPoint label="Queue-first landing & moving bases:">
            Run <InlineCode>gs land</InlineCode> to push any local edits and enqueue your changeset
            in the server land queue so it lands automatically as soon as required checks and
            approvals pass. Set <InlineCode>merge.merge_on_submit: true</InlineCode> in{" "}
            <InlineCode>.gitslice/config.yaml</InlineCode> to let the server merge non-overlapping
            stale changesets automatically as a new revision (re-running checks and approvals).
            Across multi-directory changesets, strictest wins (any touched path resolving to{" "}
            <InlineCode>merge_on_submit: false</InlineCode> disables auto-merge).
          </BulletPoint>
          <BulletPoint label="Automatic draft overlap warnings:">
            When multiple people or agents edit the same slice in parallel, Gitslice automatically
            detects overlapping paths against open peer draft changesets and prints warnings in{" "}
            <InlineCode>gs status</InlineCode>, <InlineCode>gs diff</InlineCode>,{" "}
            <InlineCode>gs sync</InlineCode>, and <InlineCode>gs push</InlineCode> — with zero
            manual reservation commands needed.
          </BulletPoint>
        </ul>
        <p>
          Configure per-folder and per-path merge strategies under <InlineCode>merge:</InlineCode>{" "}
          in <InlineCode>.gitslice/config.yaml</InlineCode> (nearest file wins, first matching rule
          applies; add <InlineCode>recheck_on_base_change: true</InlineCode> to force a rebase and
          CI re-run whenever a matching file moves on <InlineCode>main</InlineCode>). See the full
          schema in <DocLink hash="config" section="config">Config Reference</DocLink>:
        </p>
        <DocTable
          ariaLabel="Supported merge strategies in .gitslice/config.yaml"
          firstColMono
          head={["Strategy", "Behavior"]}
          rows={mergePolicyRows}
        />
      </DocSectionCard>

      <DocSectionCard id="stacked-changesets" title="Stacked changeset workflow">
        <p>
          Running <InlineCode>gs push</InlineCode> creates a changeset (<InlineCode>v1</InlineCode>)
          when none is active, or uploads a new revision (<InlineCode>v2</InlineCode>,{" "}
          <InlineCode>v3</InlineCode>, …) onto the active changeset. Pass{" "}
          <InlineCode>gs push --new</InlineCode> to stack a new child changeset on top of the active
          draft (single-changeset workspaces stay clean without redundant stack headers). Dependency
          relationships live on the server, not in local Git branch names:
        </p>
        <CommandBlock label="stacked changeset commands" lang="bash">{`gs init --changeset <cs> [dir]          # materialize an open changeset into a fresh workspace
gs push -m "base layer"                 # create changeset (v1), or push v2 onto active changeset
gs push --new -m "next layer"           # stack a child changeset onto the active draft
gs stack                                # inspect titles, v1/v2 revisions, check tallies, and links
gs up | gs down | gs top | gs bottom    # switch layers cleanly in the workspace
gs cs diff [changeset]                  # diff only this layer against its parent changeset
gs diff --against <other-cs>            # compare overlapping paths against another open changeset
gs move --down | --up | --before <cs>   # swap or splice changesets in one server restack
gs move [cs] --onto <cs-in-other-stack> # reparent a subtree across open stacks on the same slice
gs reorder <cs1> <cs2> <cs3>            # reorder a chain from base to top in a single pass
gs restack                              # replay dependents; stops at the first conflicted layer
gs restack --continue                   # upload resolved conflict edits and resume upward
gs land --wait                          # enqueue landing and stream progress until merged`}</CommandBlock>
        <ul className="mt-2 space-y-2.5">
          <BulletPoint label="Cross-workspace & cross-stack composition:">
            Agents and teammates can spin up a fresh workspace directly on an open changeset with{" "}
            <InlineCode>gs init --changeset &lt;id-or-handle&gt;</InlineCode>, attach a new child to
            any open changeset via <InlineCode>gs push --new</InlineCode> (or{" "}
            <InlineCode>gs create --base &lt;cs&gt;</InlineCode>), or reparent a subtree onto
            another open stack in the same slice with{" "}
            <InlineCode>gs move [cs] --onto &lt;cs&gt;</InlineCode>.
          </BulletPoint>
          <BulletPoint label="Automatic promotion on partial landings:">
            When the bottom changeset of a stack lands, open children automatically advance onto the
            landed commit. Running <InlineCode>gs sync</InlineCode> updates the workspace to the
            next open changeset without manual detaching.
          </BulletPoint>
          <BulletPoint label="Zero wasted CI on pure restacks:">
            When a child changeset restacks onto its newly landed parent and produces the exact same
            repository tree, passing check results carry forward automatically instead of running CI
            a second time.
          </BulletPoint>
        </ul>
      </DocSectionCard>

      <DocSectionCard id="slice-roles" title="Slice roles and approver groups">
        <p>
          Share any slice with a user, agent, or account group (<InlineCode>@account/name</InlineCode>
          ) without adding them to the owning account:
        </p>
        <DocTable
          ariaLabel="Slice roles and permissions"
          firstColMono
          head={["Role", "Permissions"]}
          rows={sliceRoles}
        />
        <p>
          Web and CLI invitations start at reader for accounts (<InlineCode>gs account invite</InlineCode>)
          and contributor for slices (<InlineCode>gs slice share</InlineCode>,{" "}
          <InlineCode>gs auth register-agent --request-slice</InlineCode>). Choose writer
          explicitly for trusted collaborators who need to submit changes, run permitted manual
          automations or use secrets in eligible checks. A lower slice role does not reduce
          existing account or group access.
        </p>
        <p>
          Slice owners can also require distinct non-author approvals (
          <InlineCode>--required-approvals</InlineCode>), distinct human approvals (
          <InlineCode>--required-human-approvals</InlineCode>), or restrict eligible approvers to
          an account group (<InlineCode>--approvers @acme/reviewers</InlineCode>).
        </p>
        <p>
          For folder-scoped governance under <InlineCode>owners:</InlineCode> in{" "}
          <InlineCode>.gitslice/config.yaml</InlineCode>, set{" "}
          <InlineCode>require_human_review_for_agents: true</InlineCode> (at section or rule level)
          so agent-authored changesets require at least one human approval while leaving
          human-authored changesets unaffected, and set{" "}
          <InlineCode>protect_agent_harness: true</InlineCode> to require human owner approval on
          agent guides (<InlineCode>AGENTS.md</InlineCode>, <InlineCode>CLAUDE.md</InlineCode>),
          skill directories (<InlineCode>.claude/**</InlineCode>,{" "}
          <InlineCode>.agents/**</InlineCode>, <InlineCode>.codex/**</InlineCode>,{" "}
          <InlineCode>.agent/**</InlineCode>, <InlineCode>.gemini/**</InlineCode>,{" "}
          <InlineCode>.opencode/**</InlineCode>, <InlineCode>.pi/**</InlineCode>), and{" "}
          <InlineCode>.gitslice/config.yaml</InlineCode> /{" "}
          <InlineCode>.gitslice/workflows/**</InlineCode>.
        </p>
        <CommandBlock label="config.yaml owners governance example" lang="yaml" title=".gitslice/config.yaml">{`version: 2
owners:
  require_human_review_for_agents: true
  protect_agent_harness: true
  rules:
    - paths: ["billing/**"]
      owners: ["@acme/billing", "alice"]
      require: 1
      require_human_review_for_agents: true`}</CommandBlock>
      </DocSectionCard>

      <DocSectionCard id="groups" title="Account groups">
        <p>
          An account group (<InlineCode>@account/&lt;name&gt;</InlineCode>) is a reusable named list
          of people and/or agents managed from an account&apos;s{" "}
          <span className="font-semibold text-zinc-950 dark:text-zinc-50">Groups</span> tab or via{" "}
          <InlineCode>gs group</InlineCode>. Both organizations and personal accounts can create
          groups.
        </p>
        <ul className="space-y-2">
          <BulletPoint label="Grants nothing on its own:">
            Adding someone to <InlineCode>@acme/reviewers</InlineCode> does not grant organization
            membership or access to any slice until that handle is referenced by a slice, rule, or
            automation.
          </BulletPoint>
          <BulletPoint label="Independent of org People:">
            Group members do not have to belong to the owning organization. You can group external
            collaborators or agents into <InlineCode>@acme/contractors</InlineCode> and share a
            single slice with them without adding them to the org&apos;s{" "}
            <span className="font-semibold text-zinc-950 dark:text-zinc-50">People</span> list.
          </BulletPoint>
          <BulletPoint label="Where groups are used:">
            Reference <InlineCode>@account/&lt;name&gt;</InlineCode> in{" "}
            <InlineCode>gs slice share</InlineCode> (or Slice Settings → People) for slice access,
            and in <InlineCode>--approvers</InlineCode> and{" "}
            <DocLink hash="config" section="config">owners: in .gitslice/config.yaml</DocLink> for
            code review rules. (For targeting self-hosted runners in{" "}
            <DocLink hash="runs-on-targeting" section="runners">
              runs_on
            </DocLink>
            , use server-trusted runner labels via <InlineCode>gs runner label</InlineCode>.)
          </BulletPoint>
        </ul>
        <CommandBlock label="Account group commands" lang="bash">{`# Create a group and add people or agents
gs group create acme/reviewers --description "Code reviewers and approvers"
gs group add acme/reviewers alice bob

# Reuse @acme/reviewers for slice access or approval rules
gs slice share acme/payments @acme/reviewers --role writer
gs slice policy set acme/payments --approvers @acme/reviewers`}</CommandBlock>
      </DocSectionCard>
    </div>
  );
}
