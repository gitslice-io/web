# Blog posts

Every post is a single Markdown file at `content/<slug>.md` with YAML frontmatter, auto-discovered by `postIndex.ts` (sorted newest-first) and published at `https://gitslice.io/blogs/<slug>`.

## Creating a new post

```bash
cd web
pnpm run blog:new my-post-slug --title "My Post Title" --category "Performance"
# edit src/routes/blog/content/my-post-slug.md
pnpm run blog:og
pnpm exec vitest run src/routes/blog src/lib/socialMeta.test.ts
```

### Frontmatter schema

Required YAML frontmatter fields (validated in CI):

- `title`: Post title (≤ 120 chars).
- `dek`: 1–2 sentence summary (80–340 chars; used for meta description and OG/X preview).
- `date`: Publish date in `YYYY-MM-DD`.
- `category`: Section label (e.g. `Self-Hosting`, `CI & GitHub`, `Workflows`, `Automations`, `Performance`, `Git Compatibility`, `Benchmarks`, `Agents`, `Architecture`).
- `tags`: 1–3 short tags.
- `keywords`: At least 5 search keywords for `<meta name="keywords">` and JSON-LD.
- `imageAlt`: Descriptive alt text for the 1200×630 social thumbnail.
- `highlights`: 2–3 short chips rendered on the 1200×630 OG card.
- `readingMinutes` *(optional)*: Auto-estimated from word count if omitted.
- `image` *(optional)*: Defaults to `/blog/og/<slug>.png`.

## Audience: users, not us

Write for people who use Gitslice (what a feature does, how to use it, and what to expect), not how we build or run the service:

- **No hosting or infrastructure:** Cloud Run, Cloudflare Workers, R2, Neon, Cloud Build, instances, CPU throttling, scale to zero, etc.
- **No server internals:** internal endpoints/self-requests, queues, leases, migrations, table names, cache directories, internal source paths, or design doc numbers.
- **Keep user-visible behavior:** commands, settings, limits, retry schedules, error messages, what is pushed/stored, and security guarantees (stated as guarantees, not implementation).

Details that only make sense to someone reading our source belong in `docs/design/`, not a post; cut anything a user cannot act on.

## Style and reusable visual blocks

Use plain, direct sentences, numbered `##` sections, and fenced code blocks with an explicit language (`bash`, `yaml`, `go`, ...; append `title=<file>` to label a file, e.g. `yaml title=.gitslice/config.yaml`). Link to `/doc/...` for reference material instead of repeating it.

For consistent, theme-aware visuals without hand-coding SVGs, use:

- ```` ```mermaid ```` — flowcharts and architecture diagrams.
- ```` ```metrics ```` — KPI stat cards (`title`, `items: [{ label, value, detail, accent }]`) strictly for **quantitative numbers, measurements, or counts** (e.g. `42 / 42`, `35.6 MiB`, `-49.1%`, `865x`, `3 Tiers`) — never for feature lists, CLI flags, or prose phrases (use bullets, ```` ```compare ````, or ```` ```mermaid ```` instead).
- ```` ```bar-chart ```` — proportional horizontal bar chart (`title`, `subtitle`, `scale: linear|log`, `items: [{ label, value, display, highlight, note }]`).
- ```` ```callout ```` — highlighted callout (`type: note|tip|warning|benchmark`, `title`, `body`).
- ```` ```compare ```` — structured comparison table (`title`, `columns`, `rows`).

`renderPost.ts` renders posts on the server; `renderPost.test.ts` enforces frontmatter, SEO lengths, `/doc/...` links, image alt text, internal-term rules, and 1200×630 PNG thumbnails in CI.
