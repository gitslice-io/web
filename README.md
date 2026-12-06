# Gitslice Web (`gitslice:web`)

The TanStack Start, React, Vite, and Nitro SSR web application for [gitslice.io](https://gitslice.io) — covering slice & source browsing, diffs, changesets, stacked reviews, automation logs, runner dashboards, documentation (`/doc`), and the engineering blog (`/blogs`).

- **Public slice:** [`gitslice:web`](https://gitslice.io/slices/gitslice/web) (`/gitslice/web`)
- **Package manager:** `pnpm` (`11.5.0`) — always use `pnpm`, never `npm`.

## Quick Start

Check out only the web slice (no Go toolchain or backend code required):

```bash
gs init gitslice:web ./gitslice-web
cd gitslice-web/gitslice/web
pnpm install --frozen-lockfile
pnpm run dev
```

Build and run the test suite:

```bash
pnpm run build
pnpm test
```

## Directory Layout

| Path | Responsibility |
| --- | --- |
| `src/routes/` | TanStack Router pages (`SliceOverviewPage`, `ChangesetDetailPage`, `DocPage`, `BlogPostPage`, account & runner pages) |
| `src/routes/doc/` | Interactive documentation pages, CLI reference (`cliReferenceData.ts`), and proto-generated `.gitslice/*.yaml` schema reference (`configReferenceData.generated.ts`) |
| `src/routes/blog/content/` | Engineering blog posts in Markdown (each post ships a matching `1200x630` PNG OG card under `public/blog/og/`) |
| `src/components/` | Reusable UI components (source viewer, blame, unified/split diff, review state, slice & runner panels) |
| `src/api/` | ConnectRPC client (`client.ts`, `generated.ts`) talking to `gitslice-server` |
| `src/gen/` | Generated TypeScript Protobuf / Connect descriptors from `proto/core/v1/*.proto` (never hand-edited) |
| `src/server/` | SSR loaders, sitemap generation, and dynamic OG social card rendering |
| `public/` | Static assets, `SKILL.md`, `llms.txt`, `install.sh`, and blog OG cards |
| `e2e/` | Playwright end-to-end tests (`pnpm run test:e2e:public`, `pnpm run test:e2e:selfhost`) |
| `Dockerfile` | Containerized Nitro Node SSR image used by self-hosted deployments ([`gitslice:deploy`](https://gitslice.io/slices/gitslice/deploy)) |

## Environment Variables

For hosted and self-hosted SSR deployments:

```text
PUBLIC_API_BASE_URL              # Public URL of gitslice-server (browser requests)
INTERNAL_API_BASE_URL            # Optional internal URL for SSR -> server calls
PUBLIC_GITSLICE_GIT_HTTP_BASE_URL # Base URL shown for git clone commands
PUBLIC_AUTH_PROVIDER             # "clerk" (hosted) or "oidc" (self-hosted)
PUBLIC_SELF_HOSTED               # "1" in self-hosted mode (hides SaaS-only chrome)
```

Optional analytics (no-op when unset):

```text
PUBLIC_POSTHOG_KEY               # Public PostHog project key
PUBLIC_POSTHOG_HOST              # First-party proxy URL (or default PostHog host)
```

## Codegen & Blog OG Cards

- **TypeScript protobuf stubs & config reference:** Regenerate from a `gitslice:home` checkout containing both `/gitslice/src` and `/gitslice/web`:
  ```bash
  cd gitslice/src && make proto
  ```
- **Blog OG cards:** After adding or editing a post in `src/routes/blog/content/`, regenerate its `1200x630` PNG card:
  ```bash
  node scripts/generate-blog-og.mjs
  ```

## CI, Hooks & Deploys

- **CI (`.gitslice/automations.yaml`):** `build` runs `pnpm run build && pnpm test` inside `ci/Dockerfile` on every changeset.
- **Local hook (`.gitslice/hooks.yaml`):** `blog-og-card` verifies every blog post has a non-empty `public/blog/og/<slug>.png`.
- **Production deploys:** `deploy-web` builds and deploys to `gitslice.io` on landings to `/gitslice/web`; `rollback-web` shifts production traffic to a prior version.

## Related Public Slices

- [`gitslice:gitslice`](https://gitslice.io/slices/gitslice/gitslice) — Go core, protobuf schemas, server, CLI, and self-hosting configs
- [`gitslice:workers`](https://gitslice.io/slices/gitslice/workers) — Edge Workers (`agents`, `automation-dispatch`, `doorbell`, `edge-cache`)
- [`gitslice:deploy`](https://gitslice.io/slices/gitslice/deploy) — Self-hosted Docker Compose + Caddy and Helm chart
- [`gitslice:plugins`](https://gitslice.io/slices/gitslice/plugins) — First-party coding-agent plugins & `SKILL.md`
