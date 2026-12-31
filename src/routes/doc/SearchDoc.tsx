import { Link } from "@tanstack/react-router";

import {
  BulletPoint,
  CommandBlock,
  DocLink,
  DocSectionCard,
  DocTable,
  InlineCode,
  NextDocCard,
  PageHeader,
  docTextLinkClass
} from "./DocParts";

const querySyntaxRows: Array<[string, string, string]> = [
  [
    "Literal substring",
    "ResolveSymbol",
    "Case-insensitive by default; fast trigram-shard lookup with commit-exact delta overlay."
  ],
  [
    "RE2 regular expression",
    'gs search --regex "func\\s+Handle\\w+"',
    "Enable Regex in web /search or pass --regex on the CLI."
  ],
  [
    "Structured symbol query",
    'sym:MainActivity kind:class',
    "Queries compiler-precise SCIP symbol catalogs first ([codeintel]), automatically falling back to syntax-extracted symbols ([searchshard-symbols])."
  ],
  [
    "CLI symbol flags",
    "gs search --symbols --kind fn is_localhost",
    "Shorthand (-s / --symbols, --kind) that rewrites to sym:<query> [kind:<kind>]."
  ],
  [
    "Markdown frontmatter",
    'fm:status=blocked fm:owner=ops-agent',
    "Matches YAML frontmatter keys in .md/.mdx files, optionally combined with free-text terms."
  ],
  [
    "Path & glob filters",
    '--path server/service --glob "*.go"',
    "Narrows matches to a directory prefix and/or file glob; add --include-ignored to include vendor/ or lockfiles."
  ]
];

const precisionTierRows: Array<[string, string, string]> = [
  [
    "precise (exact SCIP)",
    "Indexed commit matches the queried commit",
    "Compiler-exact definitions, type signatures, hover docs, implementations, reference counts, and ranked symbol search from CodeIntel v3 CAS shards."
  ],
  [
    "precise_mapped (ancestor SCIP)",
    "Newer commit or open draft changeset",
    "Reuses the latest ancestor SCIP index and diff-maps line numbers onto the new commit or draft patchset automatically."
  ],
  [
    "searchshard-symbols / heuristic",
    "No SCIP index uploaded yet (or unindexed language)",
    "Zero-config fallback using syntax-extracted symbol shards and import-aware heuristic resolution."
  ]
];

const scipTemplateRows: Array<[string, string, string]> = [
  [
    "Go",
    "//gitslice/templates/codeintel-scip@v3.0.0",
    "scip-go · Go toolchain container · network: [proxy.golang.org, sum.golang.org, storage.googleapis.com]"
  ],
  [
    "TypeScript / JavaScript",
    "//gitslice/templates/codeintel-scip-ts@v3.0.0",
    "scip-typescript · Node.js 22 container · network: [registry.npmjs.org]"
  ],
  [
    "Rust / Cargo",
    "//gitslice/templates/codeintel-scip-rust@v3.0.0",
    "rust-analyzer scip · Rust container on runs_on: pool with memory-bounded indexing & workspace/crate support"
  ],
  [
    "Java / Kotlin / Android",
    "//gitslice/templates/codeintel-scip-jvm@v3.0.0",
    "scip-java · Gradle / Maven / Bazel / Android SDK support (runs_on: pool, egress: direct)"
  ],
  [
    "Swift / Xcode",
    "//gitslice/templates/codeintel-scip-swift@v3.0.0",
    "scip-swift · SwiftPM & Xcode (iOS / macOS) via IndexStoreDB + SwiftSyntax · macOS host runner (self_hosted: [macos], host_exec: true)"
  ]
];

const mcpToolRows: Array<[string, string, string]> = [
  [
    "search_code",
    "Full-text literal/regex search & fm: frontmatter queries",
    "Uses commit-exact trigram shards ([searchshard]). Supports path_prefix, glob, regex, case_sensitive."
  ],
  [
    "find_symbols",
    "Locate symbol definitions by name, kind, or path",
    "Queries CodeIntelService.SearchSymbols first (index_source: \"codeintel\" with precision, signature, total_references, indexer_name), falling back to searchshard/live scan."
  ],
  [
    "go_to_definition",
    "Jump from a 1-based file:line:col cursor to definitions & implementations",
    "3-tier precision (exact SCIP, diff-mapped draft SCIP, or import-aware fallback); supports changeset_id/patchset_id."
  ],
  [
    "symbol_hover",
    "Inspect compiler type signature, docstrings, and reference count at a cursor",
    "Returns hover_markdown, kind, definitions[], and total_references in one call."
  ],
  [
    "find_references",
    "Find all callers and usages of a symbol",
    "Cursor-based (path, line, col) uses exact SCIP; name-only symbol resolves unambiguous exact SCIP definitions via SearchSymbols → ResolveSymbol before falling back."
  ],
  [
    "changeset_impact",
    "Inspect semantic symbol diffs, downstream callers, and open-changeset conflicts",
    "Computes language-agnostic signature/body changes across 11 languages, SCIP/searchshard downstream callers, and peer open-changeset reference overlaps."
  ],
  [
    "code_map",
    "Generate a directory declaration outline with signatures and docs",
    "Extracts declarations (with optional --signatures, --docs, and --public-only filtering) enriched with exact-commit SCIP symbols."
  ],
  [
    "codebase_map",
    "Orient quickly in an unfamiliar slice",
    "Returns directory summary, language counts, and spotted AGENTS.md / CLAUDE.md / README.md / .gitslice/ guides."
  ]
];

const BASIC_SEARCH_SNIPPET = `# Search the current workspace slice (or pass --slice, --account, or --all)
gs search "SearchSymbols"
gs search --slice acme/payments --glob "*.go" --regex "func\\s+Handle\\w+"

# Search structured symbol definitions (compiler-precise SCIP when available)
gs search --slice acme/monorepo "sym:MainActivity kind:class"
gs search --slice acme/monorepo --symbols --kind fn is_localhost

# Direct CodeIntel catalog search (returns SCIP symbol ID, kind, signature, ref count, indexer)
gs codeintel search --slice acme/monorepo --kind fn --path crates is_localhost

# Resolve definitions, implementations, references & hover at a 1-based cursor
gs codeintel resolve //acme/monorepo/crates/net/src/endpoint.rs:7:4 --slice acme/monorepo

# Inspect semantic changeset impact, downstream directories, and peer conflict overlaps
gs cs explain <changeset> --impact
gs push -m "Tighten backoff" --semantic-warnings

# Print a directory declaration & signature code map
gs codeintel map server/service --signatures --public-only

# Search Markdown YAML frontmatter alongside code
gs search 'fm:status=blocked fm:owner=ops-agent'`;

const SINGLE_STACK_SCIP_SNIPPET = `# .gitslice/workflows/codeintel-go.yaml
version: 2
on:
  push:
    paths: ["**/*.go", "**/go.mod", "**/go.sum"]
  manual:
    roles: [admin, writer]
network: [proxy.golang.org, sum.golang.org, storage.googleapis.com]
capabilities: [codeintel_publish]
uses: //gitslice/templates/codeintel-scip@v3.0.0`;

const POLYGLOT_MONOREPO_SNIPPET = `# .gitslice/workflows/codeintel-ts.yaml (TypeScript workspace under turbo/)
version: 2
on:
  push:
    paths: ["turbo/**/*.ts", "turbo/**/*.tsx", "turbo/package.json", "turbo/pnpm-lock.yaml"]
  manual:
    roles: [admin, writer]
network: [registry.npmjs.org]
capabilities: [codeintel_publish]
runs_on: pool
uses: //gitslice/templates/codeintel-scip-ts@v3.0.0
with:
  workdir: turbo
  path_prefix: turbo
  install_command: "pnpm install --frozen-lockfile"

---
# .gitslice/workflows/codeintel-rust.yaml (Rust workspace under crates/)
version: 2
on:
  push:
    paths: ["crates/**/*.rs", "crates/**/Cargo.toml", "crates/Cargo.lock"]
  manual:
    roles: [admin, writer]
egress: direct
capabilities: [codeintel_publish]
runs_on: pool
uses: //gitslice/templates/codeintel-scip-rust@v3.0.0
with:
  workdir: crates
  path_prefix: crates

---
# .gitslice/workflows/codeintel-kotlin.yaml (Kotlin / Android app under android/)
version: 2
on:
  push:
    paths: ["android/**/*.kt", "android/**/*.kts", "android/**/build.gradle*"]
  manual:
    roles: [admin, writer]
egress: direct
capabilities: [codeintel_publish]
runs_on: pool
uses: //gitslice/templates/codeintel-scip-jvm@v3.0.0
with:
  workdir: android
  path_prefix: android

---
# .gitslice/workflows/codeintel-swift.yaml (Swift / Xcode iOS app under ios/)
version: 2
on:
  push:
    paths: ["ios/**/*.swift", "ios/**/Package.swift", "ios/**/*.xcodeproj/project.pbxproj"]
  manual:
    roles: [admin, writer]
egress: direct
capabilities: [codeintel_publish]
runs_on:
  self_hosted: [macos]
  host_exec: true
uses: //gitslice/templates/codeintel-scip-swift@v3.0.0
with:
  workdir: ios
  path_prefix: ios
  build_tool: xcodebuild
  scheme: MyApp
  destination: "generic/platform=iOS Simulator"`;

const EXTERNAL_CI_SNIPPET = `# Generate a .scip file with any SCIP indexer (scip-python, scip-clang, scip-ruby, etc.)
scip-python index --output index.scip

# Upload to Gitslice (auto-gzips uncompressed .scip; --commit defaults to GITSLICE_COMMIT or slice head)
gs codeintel upload index.scip \\
  --slice acme/ml \\
  --indexer scip-python \\
  --path-prefix services/ml

# Inspect or prune uploaded indexes for a slice
gs codeintel list --slice acme/ml --limit 20
gs codeintel delete <index-id>`;

export function SearchDoc() {
  return (
    <div>
      <PageHeader
        description="Search source code, Markdown frontmatter, and compiler-precise SCIP symbols across slices—from the web UI, gs CLI, and MCP—with zero-token indexing for Go, TypeScript, Rust, Java, Kotlin, and Swift."
        section="search"
        title="Search & Code Intel"
      />

      <DocSectionCard id="how-search-works" title="How search works">
        <p>
          Full-text code search and syntax-level symbol search work out of the box on every slice
          with <span className="font-semibold text-zinc-950 dark:text-zinc-50">zero setup</span>.
          Gitslice serves commit-exact queries over stateless trigram shards (
          <InlineCode>searchshard</InlineCode>) overlaid with live commit deltas, so results always
          reflect the exact commit at{" "}
          <InlineCode>refs/accounts/&lt;account&gt;/main</InlineCode> (or any commit you
          pin with <InlineCode>--commit</InlineCode>).
        </p>
        <ul className="space-y-2.5">
          <BulletPoint label="Strict slice RBAC on every query:">
            Every search is filtered through the caller&apos;s authorized slice boundaries—whether
            scoped to a single slice, an account (<InlineCode>--account</InlineCode>), or all
            accessible accounts (<InlineCode>--all</InlineCode>). Narrow sub-slices never leak paths
            from sibling directories.
          </BulletPoint>
          <BulletPoint label="Three consistent surfaces:">
            Use{" "}
            <Link className={docTextLinkClass} to="/search">
              /search
            </Link>{" "}
            in the web UI, <InlineCode>gs search</InlineCode> /{" "}
            <InlineCode>gs codeintel</InlineCode> in the terminal, or zero-checkout{" "}
            <DocLink hash="mcp" section="agents">
              MCP tools
            </DocLink>{" "}
            for coding agents.
          </BulletPoint>
          <BulletPoint label="Upgradeable to compiler precision:">
            Uploading a SCIP index (automatically via zero-token{" "}
            <DocLink hash="setup-scip" section="search">
              reusable workflows
            </DocLink>{" "}
            or <InlineCode>gs codeintel upload</InlineCode>) upgrades symbol search, hover,
            go-to-definition, implementations, references, and changeset impact analysis to exact
            compiler resolution.
          </BulletPoint>
        </ul>
      </DocSectionCard>

      <DocSectionCard id="query-syntax" title="Query syntax & filters">
        <p>
          The same query grammar works in the web{" "}
          <Link className={docTextLinkClass} to="/search">
            /search
          </Link>{" "}
          bar, <InlineCode>gs search</InlineCode>, and the MCP <InlineCode>search_code</InlineCode>{" "}
          tool:
        </p>
        <DocTable
          ariaLabel="Search query syntax and filters"
          head={["Mode", "Example", "Behavior"]}
          rows={querySyntaxRows}
        />
        <CommandBlock label="CLI code and symbol search examples" lang="bash">
          {BASIC_SEARCH_SNIPPET}
        </CommandBlock>
        <p>
          Supported <InlineCode>kind:</InlineCode> filters normalize common aliases automatically:{" "}
          <InlineCode>fn</InlineCode>/<InlineCode>function</InlineCode>,{" "}
          <InlineCode>method</InlineCode>, <InlineCode>class</InlineCode>,{" "}
          <InlineCode>struct</InlineCode>, <InlineCode>interface</InlineCode>,{" "}
          <InlineCode>trait</InlineCode>, <InlineCode>enum</InlineCode>,{" "}
          <InlineCode>type</InlineCode>, <InlineCode>const</InlineCode>,{" "}
          <InlineCode>var</InlineCode>, <InlineCode>field</InlineCode>,{" "}
          <InlineCode>module</InlineCode>, and <InlineCode>package</InlineCode>.
        </p>
      </DocSectionCard>

      <DocSectionCard id="symbol-search" title="Symbol search & 3-tier precision">
        <p>
          Structured symbol queries (<InlineCode>sym:&lt;query&gt;</InlineCode>,{" "}
          <InlineCode>gs search --symbols</InlineCode>, <InlineCode>gs codeintel search</InlineCode>
          , and MCP <InlineCode>find_symbols</InlineCode>) rank matches by exact name,
          case-insensitive exact match, prefix, camelCase/snake_case word boundary, substring, and
          qualified <InlineCode>Enclosing.Name</InlineCode>—breaking ties by reference count so the
          canonical definition surfaces first.
        </p>
        <DocTable
          ariaLabel="Code intelligence precision tiers"
          head={["Precision / source", "When used", "Capabilities"]}
          rows={precisionTierRows}
        />
        <ul className="space-y-2.5">
          <BulletPoint label="Interactive web navigation:">
            In File View and Unified/Split Changeset Diffs, click any identifier (or{" "}
            <InlineCode>Cmd/Ctrl+Click</InlineCode> to jump directly) for hover docs, definitions,
            implementations, and references—with automatic line diff-mapping on open drafts (read
            the{" "}
            <Link
              className={docTextLinkClass}
              params={{ slug: "semantic-symbol-navigation" }}
              to="/blogs/$slug"
            >
              Semantic Symbol Navigation post
            </Link>
            ).
          </BulletPoint>
          <BulletPoint label="Semantic changeset impact & signature code maps:">
            Every changeset detail page displays a compact semantic Impact card summarizing
            changed symbols with signature diffs, downstream directories, and auto-expanded peer
            open-changeset reference overlap alerts across 11 languages. Inspect the same analysis
            from the CLI with <InlineCode>gs cs explain --impact</InlineCode>, opt into push-time
            advisory warnings with <InlineCode>gs push --semantic-warnings</InlineCode>, or print a
            directory declaration outline with <InlineCode>gs codeintel map</InlineCode>.
          </BulletPoint>
          <BulletPoint label="Sub-slice inheritance without leakage:">
            If a narrow sub-slice (such as <InlineCode>acme/crates</InlineCode>) has no direct SCIP
            index of its own, Gitslice reuses active indexes from authorized overlapping parent
            slices in the same account while filtering every result to paths inside the queried
            slice.
          </BulletPoint>
        </ul>
      </DocSectionCard>

      <DocSectionCard id="setup-scip" title="Set up SCIP code intelligence">
        <p>
          <span className="font-semibold text-zinc-950 dark:text-zinc-50">
            Zero tokens, zero folder secrets, zero custom upload scripts:
          </span>{" "}
          add one of the official first-party reusable SCIP workflow templates in{" "}
          <InlineCode>.gitslice/workflows/*.yaml</InlineCode> with{" "}
          <InlineCode>capabilities: [codeintel_publish]</InlineCode>. Every workflow run
          authenticates SCIP uploads automatically over its scoped per-run bridge token bound
          strictly to that run&apos;s account, folder/slice, and exact commit, promoting staged
          indexes atomically only on fenced success.
        </p>
        <DocTable
          ariaLabel="Official reusable SCIP code intelligence templates"
          head={["Language stack", "Reusable template", "Indexer & runtime"]}
          rows={scipTemplateRows}
        />
        <p>
          For a single-language repository, adding compiler-precise search and navigation takes less
          than 10 lines of YAML:
        </p>
        <CommandBlock
          label="single-language Go SCIP workflow config"
          lang="yaml"
          title=".gitslice/workflows/codeintel-go.yaml"
        >
          {SINGLE_STACK_SCIP_SNIPPET}
        </CommandBlock>
        <ul className="space-y-2.5">
          <BulletPoint label="Automatic slice resolution:">
            When <InlineCode>with.slice</InlineCode> is omitted, the template resolves the most
            specific slice covering the workflow&apos;s folder automatically.
          </BulletPoint>
          <BulletPoint label="Self-hosted runners for heavy builds:">
            Small Go or TypeScript repos can run on managed cloud containers; large Rust workspaces,
            Gradle/Android builds, or monorepos benefit from adding{" "}
            <InlineCode>runs_on: pool</InlineCode> to run on your{" "}
            <DocLink section="runners">self-hosted runner pool</DocLink> with warm build caches.
          </BulletPoint>
          <BulletPoint label="Verify after the first run:">
            Run <InlineCode>gs codeintel list --slice &lt;account&gt;/&lt;slice&gt;</InlineCode> to
            confirm the indexed commit, document/symbol counts, and indexer version, then test with{" "}
            <InlineCode>gs search --slice &lt;account&gt;/&lt;slice&gt; &quot;sym:&lt;Name&gt;&quot;</InlineCode>{" "}
            and verify <InlineCode>[codeintel]</InlineCode> in the summary.
          </BulletPoint>
        </ul>
      </DocSectionCard>

      <DocSectionCard id="monorepo-deltas" title="Polyglot monorepos & incremental deltas">
        <p>
          Gitslice&apos;s CodeIntel v3 storage retains one active index per distinct{" "}
          <InlineCode>(indexer_name, path_prefix)</InlineCode> pair on a slice, so a polyglot
          monorepo can run TypeScript, Rust, and Kotlin/Java indexers side by side on the same
          slice—and <InlineCode>sym:</InlineCode>, <InlineCode>gs codeintel search</InlineCode>, and
          MCP <InlineCode>find_symbols</InlineCode> search across all of them in parallel:
        </p>
        <CommandBlock
          label="polyglot monorepo SCIP workflow configs"
          lang="yaml"
          title=".gitslice/workflows/codeintel-*.yaml"
        >
          {POLYGLOT_MONOREPO_SNIPPET}
        </CommandBlock>
        <ul className="space-y-2.5">
          <BulletPoint label="Scoped triggers with paths: + path_prefix:">
            Pair <InlineCode>paths:</InlineCode> with matching <InlineCode>workdir</InlineCode> and{" "}
            <InlineCode>path_prefix</InlineCode> inputs so a Rust-only commit only re-indexes{" "}
            <InlineCode>crates/</InlineCode> without touching the TypeScript or Kotlin indexes.
          </BulletPoint>
          <BulletPoint label="Early-cutoff fast-forward & O(changed) deltas:">
            Commits that only touch non-code assets (like <InlineCode>README.md</InlineCode> or
            images) fast-forward existing manifests by reference without re-uploading shards. When
            code changes, Gitslice computes <InlineCode>O(changed)</InlineCode> content-addressed
            Zstd shard and symbol-catalog deltas rather than rewriting unchanged files.
          </BulletPoint>
          <BulletPoint label="Path-prefix pruning at query time:">
            Passing <InlineCode>--path crates</InlineCode> (or{" "}
            <InlineCode>path_prefix: &quot;crates&quot;</InlineCode> in RPC/MCP) skips unrelated
            language catalogs entirely before scanning.
          </BulletPoint>
        </ul>
      </DocSectionCard>

      <DocSectionCard id="external-ci" title="External CI & custom indexers">
        <p>
          Using another language (<InlineCode>scip-python</InlineCode>,{" "}
          <InlineCode>scip-clang</InlineCode>, <InlineCode>scip-ruby</InlineCode>,{" "}
          <InlineCode>scip-php</InlineCode>, Swift) or running builds in GitHub Actions / Buildkite?
          Generate a standard <InlineCode>.scip</InlineCode> file and upload it with{" "}
          <InlineCode>gs codeintel upload</InlineCode> authenticated via{" "}
          <InlineCode>GS_TOKEN</InlineCode> (or your signed-in <InlineCode>gs</InlineCode>{" "}
          session):
        </p>
        <CommandBlock label="external CI SCIP upload commands" lang="bash">
          {EXTERNAL_CI_SNIPPET}
        </CommandBlock>
      </DocSectionCard>

      <DocSectionCard id="mcp-agents" title="Search & code intel via MCP">
        <p>
          Both the hosted MCP endpoint (<InlineCode>https://gitslice.io/mcp</InlineCode>) and local{" "}
          <InlineCode>gs mcp</InlineCode> expose full-text search and compiler-precise code
          intelligence without checking out a workspace:
        </p>
        <DocTable
          ariaLabel="MCP search and code intelligence tools"
          head={["MCP tool", "Best for", "How it resolves"]}
          rows={mcpToolRows}
        />
        <p>
          Check <InlineCode>stats.index_source</InlineCode> (or <InlineCode>precision</InlineCode>)
          in tool responses: <InlineCode>&quot;codeintel&quot;</InlineCode> with{" "}
          <InlineCode>&quot;precise&quot;</InlineCode> or{" "}
          <InlineCode>&quot;precise_mapped&quot;</InlineCode> confirms compiler-backed SCIP
          resolution, while <InlineCode>&quot;searchshard&quot;</InlineCode> indicates syntax/trigram
          fallback.
        </p>

        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          <NextDocCard
            description="Configure zero-token SCIP workflows, path triggers, caches, and checks in .gitslice/config.yaml and .gitslice/workflows/*.yaml."
            section="workflows"
            title="Workflows & Checks"
          />
          <NextDocCard
            description="Connect coding agents via hosted /mcp or local gs mcp with commit-exact code intel tools."
            section="agents"
            title="Agents & MCP"
          />
        </div>
      </DocSectionCard>
    </div>
  );
}
