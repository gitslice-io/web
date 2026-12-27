import { QueryClientContext, useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent
} from "react";
import { createPortal } from "react-dom";

import type { AutomationDefinition, Slice } from "../api/types";
import { useApi } from "../api/useApi";
import { useAppAuth } from "../auth/AppAuthProvider";
import { classifyRunId } from "../lib/checkStatus";
import { cn } from "../lib/cn";
import { fuzzyMatch } from "../lib/fuzzy";
import type { SearchPageSearch } from "../lib/searchQuery";
import { isHomeSlice } from "../lib/sliceOrder";
import { toSliceRouteParams } from "../lib/sliceRoutes";
import { parseBareRunId, workflowDisplayTitle, workflowRouteParams } from "../lib/workflows";
import { accountWorkflowsCatalogQuery } from "../queries/automations";
import { accountSlicesListQuery } from "../queries/inbox";
import { useHomeTarget } from "../state/homeTarget";
import { useSelection } from "../state/selection";

export interface CommandPaletteScope {
  slice?: string;
  account?: string;
}

export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  scope?: CommandPaletteScope;
}

type PaletteGroup = "Run" | "Search" | "Workflows" | "Slices" | "Quick actions";

interface PaletteItem {
  id: string;
  group: PaletteGroup;
  label: string;
  description?: string;
  badge?: string;
  icon: "search" | "symbol" | "slice" | "workflow" | "run" | "inbox" | "changesets" | "github" | "new" | "bell" | "docs";
  onSelect: () => void;
}

const MAX_SLICES_EMPTY_QUERY = 6;
const MAX_SLICES_FILTERED = 8;
const MAX_WORKFLOWS_FILTERED = 6;

function PaletteIcon({ kind, className }: { kind: PaletteItem["icon"]; className?: string }) {
  const common = {
    "aria-hidden": true as const,
    className: cn("size-4 shrink-0", className),
    fill: "none",
    stroke: "currentColor",
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    strokeWidth: 1.8,
    viewBox: "0 0 24 24"
  };

  switch (kind) {
    case "search":
      return (
        <svg {...common}>
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
      );
    case "symbol":
      return (
        <svg {...common}>
          <polyline points="16 18 22 12 16 6" />
          <polyline points="8 6 2 12 8 18" />
          <line x1="14" x2="10" y1="4" y2="20" />
        </svg>
      );
    case "slice":
      return (
        <svg {...common}>
          <path d="M12 3 4 7.5 12 12l8-4.5Z" />
          <path d="m4 12 8 4.5 8-4.5" />
          <path d="m4 16.5 8 4.5 8-4.5" />
        </svg>
      );
    case "workflow":
      return (
        <svg {...common}>
          <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
        </svg>
      );
    case "run":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" />
          <polygon points="10 8 16 12 10 16 10 8" />
        </svg>
      );
    case "inbox":
      return (
        <svg {...common}>
          <path d="M3 12h4l2 3h6l2-3h4" />
          <path d="M5.45 5.11 3 12v6a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-6l-2.45-6.89A2 2 0 0 0 16.67 4H7.33a2 2 0 0 0-1.88 1.11Z" />
        </svg>
      );
    case "changesets":
      return (
        <svg {...common}>
          <circle cx="6" cy="6" r="2.5" />
          <circle cx="18" cy="18" r="2.5" />
          <path d="M6 8.5v7a2 2 0 0 0 2 2h4.5" />
          <path d="M18 15.5v-7a2 2 0 0 0-2-2h-4.5" />
          <polyline points="14 4 11.5 6.5 14 9" />
        </svg>
      );
    case "github":
      return (
        <svg {...common}>
          <path d="M9 19c-4.3 1.4-4.3-2.5-6-3m12 5v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 0 0-1.3-3.2 4.2 4.2 0 0 0-.1-3.2s-1.1-.3-3.5 1.3a12.3 12.3 0 0 0-6.2 0C6.5 2.8 5.4 3.1 5.4 3.1a4.2 4.2 0 0 0-.1 3.2A4.6 4.6 0 0 0 4 9.5c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2V21" />
        </svg>
      );
    case "new":
      return (
        <svg {...common}>
          <path d="M12 5v14" />
          <path d="M5 12h14" />
        </svg>
      );
    case "bell":
      return (
        <svg {...common}>
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>
      );
    case "docs":
      return (
        <svg {...common}>
          <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
          <path d="M14 3v5h5" />
          <path d="M9 13h6" />
          <path d="M9 17h6" />
        </svg>
      );
  }
}

function useSafeSelectionAccount(): string {
  try {
    const selection = useSelection();
    return (selection?.activeAccount || selection?.account || "").trim();
  } catch {
    return "";
  }
}

function SlicesQueryBridge({
  account,
  enabled,
  onSlices
}: {
  account: string;
  enabled: boolean;
  onSlices: (slices: Slice[]) => void;
}) {
  const api = useApi();
  const query = useQuery({
    ...accountSlicesListQuery(api, account),
    enabled: Boolean(enabled && account)
  });

  useEffect(() => {
    if (query.data) {
      onSlices(query.data);
    }
  }, [query.data, onSlices]);

  return null;
}

function WorkflowsQueryBridge({
  account,
  enabled,
  onWorkflows
}: {
  account: string;
  enabled: boolean;
  onWorkflows: (workflows: AutomationDefinition[]) => void;
}) {
  const api = useApi();
  const hasApi = typeof api?.listAutomations === "function";
  const query = useQuery({
    ...accountWorkflowsCatalogQuery(api, account, false),
    enabled: Boolean(enabled && account && hasApi)
  });

  useEffect(() => {
    if (query.data?.automations) {
      onWorkflows(query.data.automations);
    }
  }, [query.data?.automations, onWorkflows]);

  return null;
}

function filterWorkflows(
  workflows: readonly AutomationDefinition[],
  query: string
): AutomationDefinition[] {
  if (!query) {
    return [];
  }
  const lower = query.toLowerCase();
  const scored: Array<{ workflow: AutomationDefinition; score: number }> = [];
  for (const workflow of workflows) {
    const id = (workflow.id ?? "").trim();
    if (!id) continue;
    const title = workflowDisplayTitle(workflow);
    const desc = (workflow.description ?? "").trim();
    const idMatch = fuzzyMatch(query, id);
    const titleMatch = title !== id ? fuzzyMatch(query, title) : null;
    if (idMatch || titleMatch) {
      scored.push({
        workflow,
        score: Math.max(idMatch?.score ?? 0, titleMatch?.score ?? 0) + 10
      });
      continue;
    }
    if (
      (desc && desc.toLowerCase().includes(lower)) ||
      (workflow.folder ?? "").toLowerCase().includes(lower)
    ) {
      scored.push({ workflow, score: 1 });
    }
  }
  scored.sort(
    (left, right) =>
      right.score - left.score || (left.workflow.id ?? "").localeCompare(right.workflow.id ?? "")
  );
  return scored.slice(0, MAX_WORKFLOWS_FILTERED).map((entry) => entry.workflow);
}

function filterSlices(slices: readonly Slice[], query: string): Slice[] {
  const valid = slices.filter((slice) => Boolean(slice.ref?.account && slice.ref?.slice));
  if (!query) {
    const nonHome = valid.filter((slice) => !isHomeSlice(slice));
    const home = valid.filter((slice) => isHomeSlice(slice));
    return [...nonHome, ...home].slice(0, MAX_SLICES_EMPTY_QUERY);
  }

  const lower = query.toLowerCase();
  const scored: Array<{ slice: Slice; score: number }> = [];
  for (const slice of valid) {
    const slug = `${slice.ref?.account}/${slice.ref?.slice}`;
    const desc = (slice.description ?? "").trim();
    const match = fuzzyMatch(query, slug);
    if (match) {
      scored.push({ slice, score: match.score + 10 });
      continue;
    }
    if (desc && desc.toLowerCase().includes(lower)) {
      scored.push({ slice, score: 1 });
    }
  }
  scored.sort(
    (left, right) =>
      right.score - left.score ||
      `${left.slice.ref?.account}/${left.slice.ref?.slice}`.localeCompare(
        `${right.slice.ref?.account}/${right.slice.ref?.slice}`
      )
  );
  return scored.slice(0, MAX_SLICES_FILTERED).map((entry) => entry.slice);
}

export function CommandPalette({ open, onClose, scope }: CommandPaletteProps) {
  const navigate = useNavigate();
  const home = useHomeTarget();
  const { isLoaded, isSignedIn } = useAppAuth();
  const queryClient = useContext(QueryClientContext);
  const effectiveAccount = useSafeSelectionAccount();

  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [slices, setSlices] = useState<Slice[]>([]);
  const [workflows, setWorkflows] = useState<AutomationDefinition[]>([]);
  const [mounted, setMounted] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const listboxId = useId();
  const itemIdPrefix = useId();

  const workflowAccount = (scope?.account || effectiveAccount).trim();

  useEffect(() => {
    setWorkflows([]);
  }, [workflowAccount]);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) {
      return;
    }
    setQuery("");
    setActiveIndex(0);
    const frame = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  const trimmed = query.trim();

  const items = useMemo<PaletteItem[]>(() => {
    const out: PaletteItem[] = [];
    const baseSearch: SearchPageSearch = {
      ...(scope?.slice ? { slice: scope.slice } : {}),
      ...(!scope?.slice && scope?.account ? { account: scope.account } : {})
    };
    const scopeHint = scope?.slice
      ? `Scoped to ${scope.slice}`
      : scope?.account
        ? `Scoped to @${scope.account}`
        : "Across accessible slices";

    const bareRunId = parseBareRunId(trimmed);
    if (bareRunId) {
      const runKind = classifyRunId(bareRunId);
      out.push({
        id: `jump-run-${bareRunId}`,
        group: "Run",
        label: `Open run ${bareRunId}`,
        description:
          runKind === "check"
            ? "Jump straight to check run logs and annotations"
            : "Jump straight to automation run logs, provenance, and outputs",
        badge: runKind === "check" ? "CHECK RUN" : "RUN",
        icon: "run",
        onSelect: () => {
          onClose();
          void navigate({ to: "/runs/$runId", params: { runId: bareRunId } });
        }
      });
    }

    if (trimmed) {
      const symbolQuery = trimmed.toLowerCase().startsWith("sym:") ? trimmed : `sym:${trimmed}`;
      out.push({
        id: "search-code",
        group: "Search",
        label: `Search code for "${trimmed}"`,
        description: scopeHint,
        icon: "search",
        onSelect: () => {
          onClose();
          void navigate({ to: "/search", search: { ...baseSearch, q: trimmed } });
        }
      });
      out.push({
        id: "search-symbols",
        group: "Search",
        label: `Search symbols ${symbolQuery}`,
        description: "Compiler-precise SCIP definitions & references",
        badge: "SCIP",
        icon: "symbol",
        onSelect: () => {
          onClose();
          void navigate({ to: "/search", search: { ...baseSearch, q: symbolQuery } });
        }
      });
    }

    const workflowAccount = (scope?.account || effectiveAccount).trim();
    if (trimmed && workflowAccount && workflows.length > 0) {
      for (const workflow of filterWorkflows(workflows, trimmed)) {
        const wfId = workflow.id ?? "";
        if (!wfId) continue;
        const title = workflowDisplayTitle(workflow);
        out.push({
          id: `workflow-${workflowAccount}-${wfId}`,
          group: "Workflows",
          label: title,
          description:
            (workflow.description ?? "").trim() ||
            (title !== wfId ? wfId : (workflow.on ?? []).join(", ")),
          badge: workflow.schedule?.cron
            ? "SCHEDULED"
            : (workflow.on ?? []).includes("manual")
              ? "MANUAL"
              : undefined,
          icon: "workflow",
          onSelect: () => {
            onClose();
            void navigate({
              to: "/accounts/$account/workflows/$",
              params: workflowRouteParams(workflowAccount, wfId)
            });
          }
        });
      }
    }

    if (isSignedIn && slices.length > 0) {
      for (const slice of filterSlices(slices, trimmed)) {
        const params = toSliceRouteParams(slice.ref);
        if (!params) {
          continue;
        }
        const slug = `${params.account}/${params.slice}`;
        out.push({
          id: `slice-${slice.id || slug}`,
          group: "Slices",
          label: slug,
          description: (slice.description ?? "").trim() || (isHomeSlice(slice) ? "Home monorepo slice" : undefined),
          badge: slice.definition?.visibility === "public" ? "public" : undefined,
          icon: "slice",
          onSelect: () => {
            onClose();
            void navigate({ to: "/slices/$account/$slice", params });
          }
        });
      }
    }

    const actions: Array<Omit<PaletteItem, "group"> & { keywords: string }> = [
      {
        id: "action-inbox",
        label: "Open Work Inbox",
        description: "Review open changesets, CI status, and alerts",
        keywords: "home work inbox attention dashboard overview",
        icon: "inbox",
        onSelect: () => {
          onClose();
          void navigate({ to: home.to as never, params: home.params as never });
        }
      },
      ...(workflowAccount
        ? [
            {
              id: "action-workflows",
              label: `Open @${workflowAccount} Workflows`,
              description: "Browse scheduled jobs, manual runbooks, checks, and recent runs",
              keywords: "workflows automations cron schedules runbooks manual runs ci checks",
              icon: "workflow" as const,
              onSelect: () => {
                onClose();
                void navigate({
                  to: "/accounts/$account",
                  params: { account: workflowAccount },
                  search: { tab: "workflows" }
                });
              }
            }
          ]
        : []),
      {
        id: "action-changesets",
        label: "Browse Changesets",
        description: "Inspect open, stacked, and landed changesets",
        keywords: "changesets cs pr pull requests review stack",
        icon: "changesets",
        onSelect: () => {
          onClose();
          void navigate({ to: "/changesets" });
        }
      },
      {
        id: "action-connect-github",
        label: "Connect a GitHub repository",
        description: "Mirror a GitHub repo read-only or open PRs from slices",
        keywords: "connect github repo repository mirror sync import",
        icon: "github",
        onSelect: () => {
          onClose();
          void navigate({ to: "/connect/github" });
        }
      },
      {
        id: "action-new-slice",
        label: "Create a new slice",
        description: "Scope a folder view, checkout, or agent workspace",
        keywords: "new slice create workspace sparse checkout",
        icon: "new",
        onSelect: () => {
          onClose();
          void navigate({
            to: "/slices/new",
            search: effectiveAccount ? { account: effectiveAccount } : {}
          });
        }
      },
      {
        id: "action-notifications",
        label: "Notifications",
        description: "View approvals, CI reviews, and pending claims",
        keywords: "notifications alerts inbox unread mentions",
        icon: "bell",
        onSelect: () => {
          onClose();
          void navigate({ to: "/notifications" });
        }
      },
      {
        id: "action-doc-search",
        label: "Search & Code Intel Docs",
        description: "Learn SCIP symbol search, sym: queries, and filters",
        keywords: "docs search code intel scip symbols reference help",
        icon: "docs",
        onSelect: () => {
          onClose();
          void navigate({ to: "/doc/$section", params: { section: "search" } });
        }
      }
    ];

    const lowerQuery = trimmed.toLowerCase();
    for (const action of actions) {
      if (
        !lowerQuery ||
        action.label.toLowerCase().includes(lowerQuery) ||
        (action.description?.toLowerCase().includes(lowerQuery) ?? false) ||
        action.keywords.includes(lowerQuery) ||
        Boolean(fuzzyMatch(trimmed, action.label))
      ) {
        out.push({
          id: action.id,
          group: "Quick actions",
          label: action.label,
          description: action.description,
          icon: action.icon,
          onSelect: action.onSelect
        });
      }
    }

    return out;
  }, [effectiveAccount, home.params, home.to, isSignedIn, navigate, onClose, scope?.account, scope?.slice, slices, trimmed, workflows]);

  const clampedIndex = items.length > 0 ? Math.min(activeIndex, items.length - 1) : -1;

  function handleKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
      return;
    }
    if (items.length === 0) {
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((prev) => (prev + 1) % items.length);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((prev) => (prev - 1 + items.length) % items.length);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const target = items[clampedIndex >= 0 ? clampedIndex : 0];
      target?.onSelect();
    }
  }

  if (!open || !mounted || typeof document === "undefined") {
    return null;
  }

  const groups: Array<{ group: PaletteGroup; entries: Array<{ item: PaletteItem; index: number }> }> = [];
  items.forEach((item, index) => {
    const last = groups[groups.length - 1];
    if (last && last.group === item.group) {
      last.entries.push({ item, index });
    } else {
      groups.push({ group: item.group, entries: [{ item, index }] });
    }
  });

  const activeItemId = clampedIndex >= 0 ? `${itemIdPrefix}-${clampedIndex}` : undefined;

  return createPortal(
    <>
      {queryClient ? (
        <>
          <SlicesQueryBridge
            account={effectiveAccount}
            enabled={Boolean(open && isLoaded && isSignedIn && effectiveAccount)}
            onSlices={setSlices}
          />
          <WorkflowsQueryBridge
            account={(scope?.account || effectiveAccount).trim()}
            enabled={Boolean(open && isLoaded && isSignedIn && (scope?.account || effectiveAccount))}
            onWorkflows={setWorkflows}
          />
        </>
      ) : null}
      <div
        aria-hidden="true"
        className="fixed inset-0 z-[110] bg-slate-950/35 backdrop-blur-[2px] dark:bg-black/65"
        data-testid="command-palette-backdrop"
        onClick={onClose}
      />
      <div className="pointer-events-none fixed inset-0 z-[115] flex items-start justify-center px-3 pt-[10vh] sm:px-4 sm:pt-[12vh]">
        <div
          aria-label="Command palette"
          aria-modal="true"
          className="pointer-events-auto flex max-h-[76vh] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl shadow-slate-950/15 dark:border-zinc-800 dark:bg-zinc-900 dark:shadow-black/60"
          role="dialog"
        >
          <div className="flex items-center gap-2 border-b border-slate-200/80 px-3.5 py-2.5 dark:border-zinc-800">
            <PaletteIcon className="text-slate-400 dark:text-zinc-500" kind="search" />
            <input
              aria-activedescendant={activeItemId}
              aria-autocomplete="list"
              aria-controls={listboxId}
              aria-expanded={true}
              aria-label="Command palette search"
              autoCapitalize="none"
              autoComplete="off"
              autoCorrect="off"
              className="min-w-0 flex-1 bg-transparent text-sm text-zinc-950 placeholder:text-slate-400 focus:outline-none dark:text-zinc-50 dark:placeholder:text-zinc-500"
              onChange={(event) => {
                setQuery(event.target.value);
                setActiveIndex(0);
              }}
              onKeyDown={handleKeyDown}
              placeholder="Jump to slice, workflow, run ID (arun_…), or search code…"
              ref={inputRef}
              role="combobox"
              spellCheck={false}
              type="text"
              value={query}
            />
            <button
              aria-label="Close command palette"
              className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-slate-400 transition hover:bg-slate-100 hover:text-zinc-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
              onClick={onClose}
              type="button"
            >
              <svg
                aria-hidden="true"
                className="size-4"
                fill="none"
                stroke="currentColor"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1.8}
                viewBox="0 0 24 24"
              >
                <path d="M18 6 6 18" />
                <path d="m6 6 12 12" />
              </svg>
            </button>
          </div>

          <div
            aria-label="Command results"
            className="min-h-0 flex-1 overflow-y-auto p-2"
            id={listboxId}
            role="listbox"
          >
            {groups.length === 0 ? (
              <p className="px-3 py-8 text-center text-sm text-slate-500 dark:text-zinc-400">
                No matching slices or actions.
              </p>
            ) : (
              groups.map((section, sectionIndex) => (
                <div className={cn(sectionIndex > 0 && "mt-2 border-t border-slate-100 pt-2 dark:border-zinc-800/80")} key={section.group}>
                  <p className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400 dark:text-zinc-500">
                    {section.group}
                  </p>
                  <div className="space-y-0.5">
                    {section.entries.map(({ item, index }) => {
                      const selected = index === clampedIndex;
                      return (
                        <button
                          aria-selected={selected}
                          className={cn(
                            "flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500",
                            selected
                              ? "bg-sky-50 text-zinc-950 dark:bg-sky-950/50 dark:text-zinc-50"
                              : "text-slate-700 hover:bg-slate-50 dark:text-zinc-300 dark:hover:bg-zinc-800/70"
                          )}
                          id={`${itemIdPrefix}-${index}`}
                          key={item.id}
                          onClick={item.onSelect}
                          onMouseEnter={() => setActiveIndex(index)}
                          role="option"
                          type="button"
                        >
                          <span
                            className={cn(
                              "inline-flex size-7 shrink-0 items-center justify-center rounded-md border",
                              selected
                                ? "border-sky-200 bg-white text-sky-600 dark:border-sky-800/70 dark:bg-zinc-900 dark:text-sky-400"
                                : "border-slate-200/80 bg-slate-50 text-slate-500 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400"
                            )}
                          >
                            <PaletteIcon kind={item.icon} />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium">{item.label}</span>
                            {item.description ? (
                              <span className="block truncate text-xs text-slate-500 dark:text-zinc-400">
                                {item.description}
                              </span>
                            ) : null}
                          </span>
                          {item.badge ? (
                            <span className="shrink-0 rounded border border-sky-200/80 bg-sky-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-sky-700 dark:border-sky-900/60 dark:bg-sky-950/50 dark:text-sky-300">
                              {item.badge}
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 bg-slate-50/80 px-3.5 py-2 text-[11px] text-slate-500 dark:border-zinc-800 dark:bg-zinc-950/70 dark:text-zinc-400">
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1">
                <kbd className="rounded border border-slate-200 bg-white px-1 py-0.5 font-mono text-[10px] dark:border-zinc-700 dark:bg-zinc-900">
                  ↑↓
                </kbd>
                Navigate
              </span>
              <span className="inline-flex items-center gap-1">
                <kbd className="rounded border border-slate-200 bg-white px-1 py-0.5 font-mono text-[10px] dark:border-zinc-700 dark:bg-zinc-900">
                  ↵
                </kbd>
                Open
              </span>
              <span className="inline-flex items-center gap-1">
                <kbd className="rounded border border-slate-200 bg-white px-1 py-0.5 font-mono text-[10px] dark:border-zinc-700 dark:bg-zinc-900">
                  Esc
                </kbd>
                Close
              </span>
            </div>
            <span className="font-mono text-[11px] text-slate-400 dark:text-zinc-500">
              Tip: prefix with sym: for SCIP symbols
            </span>
          </div>
        </div>
      </div>
    </>,
    document.body
  );
}
