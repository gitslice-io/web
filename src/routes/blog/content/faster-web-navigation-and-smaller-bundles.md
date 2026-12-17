---
title: "Cutting Gitslice Web's Initial Bundle by 49% and Speeding Up Every Route"
dek: "Three waves of frontend performance work cut the main JavaScript bundle nearly in half, trimmed heavy code-review and account routes by up to 57%, and made commit-pinned browsing instant."
date: "2026-12-17"
category: "Performance"
tags:
  - "Performance"
  - "Web"
  - "Developer Experience"
keywords:
  - "Gitslice"
  - "web performance"
  - "bundle size optimization"
  - "code review ui performance"
  - "instant monorepo browsing"
  - "ssr performance"
  - "react code splitting"
imageAlt: "Gitslice web performance summary showing 49.1% smaller main bundle, up to 56.9% lighter app routes, and instant commit-pinned browsing."
highlights:
  - "-49.1% main bundle (gz)"
  - "-56.9% account route (gz)"
  - "Instant ?at= commit browsing"
---

When you click a changeset link from CI or jump into a repository directory on mobile, every extra hundred kilobytes of JavaScript and every sequential data waterfall shows up immediately as sluggish navigation.

Over the past few releases we shipped three waves of web performance improvements across `gitslice.io`—cutting the initial bundle nearly in half, splitting heavy code-review and account screens so unused panels stay off the critical path, and making commit-pinned browsing instant.

```metrics
title: Measured web bundle reductions (gzipped)
items:
  - label: Main initial bundle
    value: "-49.1%"
    detail: "328.9 KB -> 167.5 KB gzipped"
    accent: emerald
  - label: Account page
    value: "-56.9%"
    detail: "41.5 KB -> 17.9 KB gzipped"
    accent: sky
  - label: File & tree reader
    value: "-56.2%"
    detail: "36.3 KB -> 15.9 KB gzipped"
    accent: violet
```

## 1. Nearly half the JavaScript on initial load

Reading documentation, a changelog, or a blog post should not require downloading the entire signed-in application shell or every other blog post on the site.

In Wave 1, we moved blog content and syntax-highlighted post chunks to on-demand route loading, moved blog styles out of the global stylesheet, and deferred signed-in navigation chrome and authentication scripts on anonymous public pages.

- **Main entry bundle:** `1,009 KB` (`328.9 KB` gzipped) down to **`541 KB`** (**`167.5 KB`** gzipped)—a **49.1% reduction** in transferred JavaScript.
- **Public documentation & blog pages:** Anonymous visitors get cached server-rendered responses immediately without waiting for auth scripts to mount, and marketing query parameters (`utm_*`, `fbclid`) no longer bust page caches.
- **Faster directory reads:** Directory listings and README previews now prefetch in parallel during server rendering, eliminating multi-second waits when opening a folder link directly.

## 2. Lighter code-review, reader, and account screens

In Wave 2, we audited the heaviest interactive routes and split out drawers, viewers, and secondary tabs so the browser only downloads what you actually open:

```bar-chart
title: Route bundle sizes before vs. after (KB gzipped)
subtitle: Lower is faster to download, parse, and hydrate on mobile and desktop
scale: linear
items:
  - label: Main entry bundle (before)
    value: 328.9
    display: "328.9 KB"
  - label: Main entry bundle (after)
    value: 167.5
    display: "167.5 KB (-49.1%)"
    highlight: true
  - label: Changeset detail (before)
    value: 125.2
    display: "125.2 KB"
  - label: Changeset detail (after)
    value: 88.0
    display: "~88.0 KB (-29.7%)"
    highlight: true
  - label: Account page (before)
    value: 41.5
    display: "41.5 KB"
  - label: Account page (after)
    value: 17.9
    display: "17.9 KB (-56.9%)"
    highlight: true
  - label: File reader (before)
    value: 36.3
    display: "36.3 KB"
  - label: File reader (after)
    value: 15.9
    display: "15.9 KB (-56.2%)"
    highlight: true
```

- **Code review (`/cs/<id>`):** File-version drawers, conversation drawers, expanded approval/check panels, patchset timelines, and symbol popovers now load lazily on interaction, and short-ID links no longer trigger duplicate review requests.
- **Account settings (`/accounts/<account>`):** Secondary tabs (Agents, Runners, Groups, People, Secrets) and the profile editor load on demand, while the slice list prefetches before navigation settles.
- **File reader (`/read/...`):** Source, image, and binary viewers load only when rendering that file type, and clicking an extensionless folder no longer fires a speculative file read.
- **Home vs. landing split:** The root route now ships a `3.3 KB` shell that loads only the signed-in home workspace or the public landing page—never both.

## 3. Instant commit-pinned browsing and snappier secondary routes

Navigating historical commits (`?at=<commit>`) points to immutable content. Once your browser has loaded a directory or file at a pinned commit, it now stays cached for the session instead of re-fetching on every back/forward click—and we fixed a bug where commit-pinned views could stall on an unnecessary ref lookup.

In Wave 3, we extended the same prefetching and deduplication polish to every secondary route:

- **Hover preloading & route loaders:** Issues, issue details, releases, slice settings, changesets lists, code search, and runner stats now prefetch data on hover and during navigation instead of waiting for components to mount.
- **Zero duplicate inbox fetches:** Opening the notifications page reuses data already loaded by the top-bar notification bell so lists appear immediately without a loading flash.
- **Instant legacy redirects:** Visiting legacy account secret URLs redirects immediately before downloading unused page code.

```callout
type: note
title: Mobile navigation & reliability
body: Alongside the three performance waves, we fixed horizontal layout shift in the top navigation bar, eliminated blank profile avatars while signed-in controls load, and hardened recovery when navigating across freshly deployed versions.
```

## 4. Try it yourself

Browse any public slice, inspect a changeset diff, or jump through `/doc`—everything is live on [gitslice.io](https://gitslice.io) now. If you are new to Gitslice, the [Start Here](/doc/start) guide walks through installing `gs` and landing your first changeset in under two minutes.

**Further reading:**
- [Faster Cold Checkouts, Zero-Egress Edge Reads, and a Durable Land Queue](/blogs/fast-reads-and-durable-land-queue) — matching the web speedups with faster CLI checkouts and a durable multi-replica land queue.
- [Designing CLI Output for Coding Agents](/blogs/cli-ergonomics-for-coding-agents) — failure-only CI logs, unified readiness checklists, and one-step flaky-check recovery.
- [Hardening Go Diff and Blame Against OOM Under Concurrent Load](/blogs/hardening-go-diff-and-blame-oom) — how we made large web diffs fast and memory-safe under load.
- [Gitslice vs. Git Worktrees](/doc/vs-worktrees) — concrete trade-offs, benchmarks, and when plain Git is simpler.
