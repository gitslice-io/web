# Web App Agent Guide (`web/`)

Scoped rules and commands for the Gitslice TanStack Start / Vite / Nitro SSR web frontend.

## Package Manager & Layout

- **Always use `pnpm`** (pinned `pnpm@11.5.0`, `pnpm-lock.yaml`). Never run `npm` or commit `package-lock.json`.
- `src/routes/` — routed pages; `src/routes/doc/` holds docs pages + `docData.ts` + `cliReferenceData.ts`; `src/routes/changeset-detail/` holds changeset detail panels; `src/routes/blog/content/` holds blog markdown posts.
- `src/components/` — shared UI components.
- `src/api/types.ts` — proto-derived domain API types (type-only imports from `src/gen/proto/core/v1/*_pb` via `./generated`).
- `src/gen/` & `src/routes/doc/configReferenceData.generated.ts` — generated Connect/Protobuf-ES v2 stubs and config reference data from `gitslice/src/proto/{core/v1,config/v1,config/v2}/*.proto` (never edit by hand; regenerate via `make proto` from the sibling `gitslice/src/` slice — see `gitslice/src/.agents/skills/proto-change/SKILL.md`).
- `public/vendor/` & `.output/` — copied vendor assets (`scripts/copy-vendor.mjs` via `predev`/`prebuild`) and Nitro build output; do not hand-edit or search inside them.

## UI Primitives & Library Reuse

Before writing custom overlay positioning, toast banners, or sortable/filterable tables, check `package.json` and `src/components/ui/` first and reuse the existing primitives so keyboard/a11y behavior and theme tokens stay consistent:

- **Floating overlays & popovers (`@floating-ui/react`):** Use `PortalMenu`, `SelectMenu`, or `InfoPopover` from `src/components/ui/`. For new custom popovers (like `SymbolPopover`), use `useFloating` (`offset`, `flip`, `shift`, `autoUpdate`, and `transform: false` when paired with `POPOVER_ENTER_CLASS` so CSS `transform` enter animations don't override Floating UI's positioning) + `topLayerPortalContainer()` from `src/components/ui/OverlaySurface.tsx` instead of manual `getBoundingClientRect()` math.
- **Toast notifications (`sonner`):** Import `toast` from `src/components/ui/toast` (`<Toaster />` is mounted once in `src/routes/root.tsx` and stays synced with `src/theme.ts`). Use toasts for transient async confirmation (`Changeset approved`, `Secrets allowed`, `Started automation`); keep inline `Alert` banners for persistent validation/load errors.
- **Sortable/filterable tables (`@tanstack/react-table` v9):** Use `DataGrid` (`src/components/ui/DataGrid.tsx`) for dense app tables (Automations, Runs, Secrets, Audit), or `useTable` + `tableFeatures` directly for custom layouts like `src/components/source/DataTable.tsx`. Always verify v9 APIs against `node_modules/@tanstack/react-table/dist/` and keep `features`, `columns`, and fallback `data` stable across renders.
- **Dialogs, drawers, command palette, and form controls:** Reuse `ModalDialog`, `Drawer`, `Button`, `IconButton`, `Input`, `Select`, `Textarea`, `CopyButton`, `Alert`, `Card` / `CardHeader`, `Badge`, and `PageContainer` (`src/components/ui/`), plus `ConfirmDialog` and `CommandPalette` (`src/components/`). Do not install duplicate UI/dialog/toast/table packages without removing the overlapping one.
- **Design system tokens (spacing, borders, typography, icons):**
  - **Control heights:** Share the 3-tier scale across `Button`, `IconButton`, `Input`, and `SelectMenu`: `xs` = `h-7` (28px, inline/table), `sm` = `h-8` (32px, toolbars/headers), `md` = `h-9` (36px, forms/primary CTAs).
  - **Borders & radii:** Interactive controls use `border-slate-300 dark:border-zinc-700`, `rounded-md` (6px), `shadow-2xs`, and unified `sky-500` focus rings; static cards/surfaces use `border-slate-200 dark:border-zinc-800` and `rounded-lg` (8px); floating popovers and modal dialogs use `rounded-xl` (12px); non-interactive status pills use `<Badge>` (`rounded-full`).
  - **Typography (Disciplined Geist scale):** Use `Geist` + `Geist Mono` with Tailwind's semantic scale including `text-2xs` (`11px/16px`) for micro badges/eyebrows instead of arbitrary `text-[11px]`/`text-[10px]`/`text-[13px]` values; uppercase eyebrows/table headers use `text-2xs font-semibold uppercase tracking-wider`; headings use `tracking-tight`; numeric counters use `tabular-nums`.
  - **Icons (`lucide-react`):** Use `<Icon icon={...} size="xs" | "sm" | "md" />` (`src/components/ui/Icon.tsx`, `24x24` grid, `strokeWidth={1.75}`) instead of hand-coding inline SVGs or Unicode UI control glyphs (`⋮`, `▾`, `×`, `✓`, `▲`/`▼`). Keep `BrandMark` and bespoke brand marks/diagrams custom.

## Scoped Build & Test Commands

Run from `gitslice/web/`:

```bash
# Type-check, copy vendor assets, and build SSR + client bundles
pnpm run build

# Full Vitest unit suite (always set TZ=UTC to avoid local-timezone flakiness)
TZ=UTC pnpm test

# Scoped single-file Vitest run
TZ=UTC pnpm exec vitest run src/architecture.test.ts
TZ=UTC pnpm exec vitest run src/routes/routerChunks.test.ts
TZ=UTC pnpm exec vitest run src/routes/DocPage.test.tsx
TZ=UTC pnpm exec vitest run src/routes/blog/renderPost.test.ts
```

## Key Invariants & Local Gotchas

- **Architecture boundaries (`src/architecture.test.ts`):**
  - Keep all React Query `queryKey: [...]` arrays inside `src/queries/` (export prefix constants for `invalidateQueries`), isolate `@connectrpc/connect`, `src/api/client`, and `src/gen/` inside `src/api/`, and never cross-import between sibling `src/routes/<feature>/` directories.
- **Main-chunk bundle budget (`src/routes/routerChunks.test.ts`):**
  - Never statically import routed pages at the top of `src/routes/router.tsx`; load them through `lazyRouteComponent(() => import("./FooPage"), "FooPage")`.
  - Only `ChooseUsernamePage`, `NotFoundPage`, and `RouteErrorPage` belong in `stayInMainChunk`.
  - Never import helper functions from a `*Page.tsx` file into `router.tsx` (e.g. `sortedPatchsets` from `ChangesetDetailPage`) — extract shared helpers into their own module so they don't drag the page into the main chunk.
- **SSR hydration (`React #418` / `#422`):**
  - Do not render time-dependent strings (`Date.now()`, `"3h ago"`) on initial SSR if client hydration can compute a different value.
  - Keep SSR and client auth initialization aligned: in `src/auth/AppAuthProvider.tsx`, `initialOidcSession !== undefined` (including explicit `null` from `rootData?.oidcSession`) counts as loaded so signed-out SSR does not mismatch or fire a redundant `401` probe to `/auth/oidc/token`.
  - Guard `window`, `document`, and `localStorage` access inside effects or client-only branches.
- **Docs & blog parity:**
  - Any new doc page or heading under `src/routes/doc/` must match `docData.ts` (`DocPage.test.tsx`); for CLI or `.gitslice/*.yaml` doc changes, also check `public/SKILL.md`, `public/llms.txt`, `src/routes/doc/cliReferenceData.ts`, `src/routes/doc/AgentsDoc.tsx`, and `src/routes/doc/WorkflowsDoc.tsx` / `WorkflowsDocData.ts`.
  - Public blog posts (`src/routes/blog/content/`) must use user-facing language — `renderPost.test.ts` rejects internal infra terms (`Cloud Run`, `Cloudflare Workers`, `Cloud Build`, `scale to zero`) and broken doc links.
- **Testing & container gotchas:**
  - Re-run timed-out Vitest UI tests sequentially/in isolation under CPU contention (inject DOM targets for Node-env listener tests).
  - In Podman CI containers, clean up any `/deps/node_modules` symlink on exit (`trap 'rm -f node_modules' EXIT`); on the host use `corepack pnpm install --frozen-lockfile --prefer-offline` inside `web/` (or `corepack pnpm@11.5.0 --dir web install --frozen-lockfile --prefer-offline` from repo root to avoid `ERR_PNPM_BAD_PM_VERSION`).

## Playwright E2E Scripts

```bash
# Public SSR/navigation/stale-chunk smoke (desktop + mobile)
E2E_BASE_URL=http://localhost:8080 E2E_TARGET=selfhost pnpm run test:e2e:public

# Full self-hosted browser E2E (OIDC SSO, gs auth login approval, slice/diff, logout)
E2E_BASE_URL=http://localhost:8080 E2E_SERVER_ADDR=localhost:8080 E2E_TARGET=selfhost pnpm run test:e2e:selfhost

# Production read-only smoke
pnpm run test:smoke:prod
```

For full Docker Compose + browser E2E setup, load `gitslice/src/.agents/skills/selfhost-e2e/SKILL.md` (lives in the sibling `gitslice/src/` slice).
