---
title: "Semantic Symbol Navigation for Humans & Coding Agents — With Zero Tokens"
dek: "Plain text search breaks on interfaces, re-exports, and draft diffs. Gitslice ships 3-tier SCIP semantic code intelligence with 6-line zero-token automations across web, CLI, and MCP."
date: 2026-12-08
category: Architecture
tags:
  - code-intelligence
  - scip
  - mcp
keywords:
  - Gitslice
  - semantic symbol navigation
  - SCIP code intelligence
  - go to definition in code review diffs
  - MCP go_to_definition symbol_hover
  - scip-go scip-typescript automation
  - zero-token SCIP upload
  - coding agents code intelligence
  - find references coding agents
imageAlt: "Semantic Symbol Navigation for Humans & Coding Agents — 3-tier SCIP code intelligence, ancestor diff-mapping for draft diffs, and 6-line zero-token automations in Gitslice"
highlights:
  - 3-Tier SCIP · <5 ms Lookups
  - Zero Tokens · 6-Line YAML
  - Web Diffs + CLI + MCP
---

Open a real Go or TypeScript code review and try answering a basic question: *"If I change `Store.Get` here, which concrete implementations and callers are affected?"*

Plain text search collapses immediately:

- **Interface dispatch:** Grepping for `Get(` in a service monorepo returns 140 unrelated methods across HTTP clients, caches, maps, and mocks — none of which tell you which concrete types satisfy `Store`.
- **Barrel re-exports & generics:** A React component imports `formatMoney` from `@acme/ui`, which re-exports it through two barrel `index.ts` files and wraps a generic helper. Text matching loses the chain on hop one.
- **Overloaded & shadowed identifiers:** Identical method names across packages, shadowed local variables, and aliased imports turn syntactic heuristics into coin flips.
- **Review diffs & agent loops:** Human reviewers either jump back to a local IDE or guess from diff context; coding agents burn thousands of context tokens grepping candidate names and opening fifteen files just to confirm a single receiver type.

Today, Gitslice ships **3-tier semantic symbol navigation** across the web file viewer, Unified and Split code review diffs, the `gs` CLI, and MCP — paired with **zero-token, zero-secret reusable SCIP automations** that turn on compiler-exact code intelligence in six lines of YAML.

```metrics
title: Semantic Code Intelligence at a Glance
items:
  - label: Index Lookup Latency
    value: "<5 ms"
    detail: "Content-addressed per-file + 64-bucket symbol shards; zero persistent LSP servers"
    accent: emerald
  - label: Resolution Tiers
    value: "3 Tiers"
    detail: "Exact SCIP, ancestor diff-mapped SCIP for open drafts, zero-config fallback"
    accent: sky
  - label: Automation Setup
    value: "6 Lines"
    detail: "Zero user tokens, zero folder secrets, zero custom container base images"
    accent: violet
  - label: Unified Surfaces
    value: "Web · CLI · MCP"
    detail: "File View, Unified/Split Diffs, gs codeintel, and 3 semantic MCP tools"
    accent: amber
```

## 1. Three-tier semantic linking (with zero persistent LSP servers)

Running live language servers per commit per slice is operationally brutal: every active branch or draft changeset wants gigabytes of RAM, cold-start indexing takes tens of seconds, and half-edited review diffs often fail to compile while a reviewer is reading them.

Gitslice takes a different approach. Every symbol lookup runs through a **three-tier resolution pipeline** over the content-addressed source graph, always returning the highest precision available for that exact commit or draft patchset and labeling the result transparently:

```mermaid
flowchart LR
  Query["Symbol Query\n(slice, commit / draft, path:line:col)"] --> T2{"SCIP index\non exact commit?"}
  T2 -- "yes" --> Precise["Tier 2 · Precise\nCompiler-exact SCIP\nper-file + 64-bucket shards (<5 ms)"]
  T2 -- "no (draft or fresh push)" --> T3{"SCIP index on\nnearest ancestor?"}
  T3 -- "yes" --> Mapped["Tier 3 · Mapped\nAncestor diff-mapping\nline offsets mapped into live diff"]
  T3 -- "no SCIP yet" --> Heuristic["Tier 1 · Heuristic\nZero-config AST & import-aware\nGo go/ast + go.mod · TS/JS/Py/Rust"]
```

### Tier 2 — Compiler-exact SCIP (`Precise`)

Upload a standard [SCIP](https://github.com/sourcegraph/scip) index produced by `scip-go`, `scip-typescript`, `scip-python`, `rust-analyzer scip`, or any custom SCIP compiler frontend. On ingestion, Gitslice compiles the index into immutable, content-addressed **per-file occurrence tables** and **64-bucket symbol shards**. Lookups touch only the target file's occurrence blob and one symbol shard, answering definitions, interface implementations, type signatures, hover documentation, and cross-file references in **under 5 ms** with zero persistent language servers to babysit.

### Tier 3 — Ancestor diff-mapping (`Mapped`)

Most code reading happens on **open draft changesets** and brand-new pushes — before a compiler indexing job has finished for that exact commit. Rather than degrading to text matching the moment a file is edited, Gitslice locates the nearest SCIP-indexed ancestor commit and maps line offsets forward through the diff. Reviewers inspecting an open changeset diff keep compiler-grade definitions, implementations, hover docs, and cross-file references right away.

### Tier 1 — Zero-config import- and scope-aware fallback (`Heuristic`)

Every slice gets usable symbol navigation on day one, before you configure a single SCIP job. For Go, Gitslice parses files with Go's standard `go/ast` package to resolve local scopes and `go.mod` imports; for TypeScript, JavaScript, Python, and Rust, it ranks definitions and references using file imports and module structure.

```compare
title: "Gitslice's 3-Tier Semantic Resolution"
columns: [Tier, Badge, How It Resolves, When It Applies]
rows:
  - ["**Tier 2: Exact SCIP**", "`Precise`", "Compiler-emitted SCIP compiled into per-file + 64-bucket symbol shards (`<5 ms`)", "Any commit with an uploaded SCIP index"]
  - ["**Tier 3: Ancestor Diff-Mapping**", "`Mapped`", "Maps line offsets from the nearest SCIP-indexed ancestor commit through the live diff", "Open draft changesets, patchsets, and freshly pushed commits"]
  - ["**Tier 1: Import & Scope Fallback**", "`Heuristic`", "Live `go/ast` + `go.mod` scope analysis for Go; import-ranked resolution for TS/JS, Python, and Rust", "Every slice immediately — zero configuration required"]
```

## 2. Six lines of YAML: zero tokens, zero secrets, zero custom images

Traditionally, enabling compiler-grade code intelligence meant creating a bot account, minting a long-lived upload token, storing it as a CI secret in every repository, rotating it before expiry, and maintaining custom Docker images with pinned indexers.

Gitslice eliminates all of that with two official first-party reusable templates published in `//gitslice/automations`:

- **`//gitslice/automations/codeintel-scip@v2.1.0`** — Go runtime default (`scip-go`), also supporting `indexer: typescript | python | rust | custom`.
- **`//gitslice/automations/codeintel-scip-ts@v2.1.0`** — Node.js 22 runtime (`@sourcegraph/scip-typescript`), also supporting `indexer: python | custom`.

Add compiler-exact SCIP indexing to a Go folder with **zero `secrets:`**, **zero `GS_CODEINTEL_TOKEN`**, and **zero custom images**:

```yaml title=.gitslice/automations.yaml
version: 1
automations:
  codeintel-go:
    on: [push, manual]
    paths: ["**/*.go", "**/go.mod", "**/go.sum"]
    network: [proxy.golang.org, sum.golang.org]
    action:
      uses: //gitslice/automations/codeintel-scip@v2.1.0
```

For TypeScript or JavaScript projects, use `codeintel-scip-ts`:

```yaml title=.gitslice/automations.yaml
version: 1
automations:
  codeintel-ts:
    on: [push, manual]
    paths: ["**/*.ts", "**/*.tsx", "package.json", "tsconfig.json"]
    network: [registry.npmjs.org]
    action:
      uses: //gitslice/automations/codeintel-scip-ts@v2.1.0
      with:
        install_command: "pnpm install --frozen-lockfile"
```

Working in a monorepo subproject or running a custom indexer (such as `rust-analyzer scip`, `scip-python`, or a Bazel target)? Pass `workdir`, `path_prefix`, `slice`, `indexer`, `indexer_version`, `scip_args`, `command`, or `scip_file` under `with:`. When `slice` is omitted, Gitslice automatically resolves the most specific slice covering the automation's folder. Each run also emits structured outputs (`index_id`, `slice`, `commit_id`, `indexer_name`, `document_count`, `symbol_count`, and `occurrence_count`) for downstream pipeline steps.

```callout
type: note
title: Zero-token security boundaries
body: "Every Gitslice automation run authenticates SCIP uploads automatically with a short-lived, per-run scoped credential — no long-lived `GS_CODEINTEL_TOKEN` secret to mint or rotate. Uploads are strictly bound to the run's account, folder/slice, and commit: cross-account targets, sibling slices outside the run's folder, and `path_prefix` or `workdir` path escapes are rejected. Untrusted external draft runs cannot upload indexes unless CI-approved, and non-admins cannot use unlanded `--from-changeset` automation definitions to publish indexes."
```

### External CI and local uploads

Already running builds in GitHub Actions, Buildkite, or locally? You don't need a special Gitslice base image there either. Run any standard SCIP indexer and upload the `.scip` file with the `gs` CLI (using `GS_TOKEN`):

```bash
# Generate a SCIP index with any standard indexer
scip-go --output index.scip
# (or: scip-typescript index --output index.scip / scip-python index . / rust-analyzer scip .)

# Upload from external CI or a local machine (auto-gzips; --commit defaults to GITSLICE_COMMIT or slice head)
gs codeintel upload index.scip --slice acme/payments

# Inspect, query, or clean up uploaded indexes
gs codeintel list --slice acme/payments --limit 20
gs codeintel resolve //acme/payments/store.go:42:10 --slice acme/payments
gs codeintel delete <index-id>
```

Full setup instructions and input references live in [Automations & CI: Code intelligence (SCIP uploads)](/doc/automations#code-intelligence) and the [CLI Reference](/doc/cli#history).

## 3. Built for human code review: File View and Unified/Split Diffs

Code intelligence only pays off if it shows up where engineers actually read code — both browsing landed files and reviewing changeset diffs:

- **Click any symbol** in File View or Unified/Split Diff View to open the symbol popover. It displays the symbol name, kind, a clear precision badge (**`Precise`**, **`Mapped`**, or **`Heuristic`**), rendered type signatures and documentation comments, and tabbed **Definitions**, **Implementations**, and **References** grouped by file.
- **`Cmd+Click` (macOS) / `Ctrl+Click` (Linux & Windows)** jumps directly to the definition line (`#L<line>`) when a single target resolves, or opens the popover picker when multiple definitions or interface implementations exist.
- **Instant diff review without leaving the browser:** Because Tier 3 diff-mapping projects ancestor SCIP data onto open changesets and patchsets, clicking an interface method or imported helper on an added diff line resolves its real definition, concrete implementations, and callers across the slice — no local checkout required.

## 4. Built for coding agents: exact callers and types in one MCP call

Human reviewers lose minutes to noisy grep results; coding agents lose entire context windows. When an agent refactors a shared interface or investigates a bug across a large slice, blind text search forces a multi-turn loop: grep for a method name, guess which of 80 matches belong to the right type, read a dozen irrelevant files, and hope no aliased caller was missed.

Gitslice exposes the exact same **3-tier semantic code-intelligence graph** over both hosted Streamable HTTP MCP (`https://gitslice.io/mcp`) and local stdio (`gs mcp`) with three tools:

- **`go_to_definition`** — takes `path`, `line` (1-based), and `col` (1-based), plus optional `slice`, `commit`, `symbol_hint`, `changeset_id`, and `patchset_id`. Returns `precision`, `indexed_commit_id`, `symbol`, `display_name`, `kind`, `hover_markdown`, `definitions[]`, and `implementations[]`.
- **`symbol_hover`** — takes the same coordinates and returns type signatures, docstrings, definitions, and `total_references` so an agent can gauge blast radius before pulling every caller.
- **`find_references`** — upgraded to support **both** position-aware `(path, line, col)` semantic 3-tier lookup (including `changeset_id` and `patchset_id` for open drafts) **and** legacy name-based `symbol` lookup.

Instead of grepping `Get(` across the repo, an agent resolves the exact interface, its concrete implementations, and its type contract in a single call:

```json title=mcp-go_to_definition.json
// Request
{
  "tool": "go_to_definition",
  "arguments": {
    "slice": "acme/payments",
    "path": "//acme/payments/handler.go",
    "line": 84,
    "col": 21
  }
}

// Response (trimmed)
{
  "precision": "precise",
  "indexed_commit_id": "sha256:9f2c...",
  "display_name": "Store.Get",
  "kind": "method",
  "hover_markdown": "```go\nfunc (Store) Get(ctx context.Context, id string) (*Charge, error)\n```",
  "definitions": [
    { "path": "//acme/payments/store.go", "start_line": 18, "start_col": 2 }
  ],
  "implementations": [
    { "path": "//acme/payments/postgres_store.go", "start_line": 64, "start_col": 24 },
    { "path": "//acme/payments/memory_store.go", "start_line": 31, "start_col": 22 }
  ]
}
```

```callout
type: tip
title: Semantic navigation on open draft changesets
body: Pass `changeset_id` (and optionally `patchset_id`) to `go_to_definition`, `symbol_hover`, `find_references`, or `gs codeintel resolve` to resolve symbols inside an unsubmitted draft using Tier 3 ancestor diff-mapping — ideal for automated code review agents and multi-layer stacked changesets.
```

Combined with Gitslice's [commit-exact codebase maps and agent harnesses](/blogs/agent-harnesses-in-large-codebases) and [fail-safe 48-language AST merge](/blogs/ast-merge-for-coding-agents), coding agents can orient themselves, trace exact semantic dependencies, make targeted edits, and land changes in parallel without burning context on raw grep output.

## 5. Try it on your slice today

1. **Try Tier 1 right now:** Open any source file or changeset diff in your Gitslice slice and click a symbol (or `Cmd/Ctrl+Click` to jump straight to its definition).
2. **Turn on Tier 2 + Tier 3 with zero secrets:** Add `//gitslice/automations/codeintel-scip@v2.1.0` or `//gitslice/automations/codeintel-scip-ts@v2.1.0` to your folder's `.gitslice/automations.yaml`, verify with `gs auto validate`, and land it.
3. **Give your coding agents exact symbol resolution:** Point your MCP client at `https://gitslice.io/mcp` (or `gs mcp --slice <account>/<slice>`) and call `go_to_definition`, `symbol_hover`, and `find_references`.

Read [Automations & CI: Code intelligence (SCIP uploads)](/doc/automations#code-intelligence), [Agents: MCP server](/doc/agents#mcp), [Folder automations](/blogs/folder-automations), and the [CLI Reference](/doc/cli#history) for complete configuration and command details — and if you want a first-party SCIP template for another language ecosystem, let us know with `gs feedback`.
