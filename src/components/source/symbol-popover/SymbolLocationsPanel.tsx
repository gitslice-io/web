import type {
  CodeIntelLocation,
  ResolveSymbolResponse
} from "../../../api/types";
import { cn } from "../../../lib/cn";
import { HoverMarkdown } from "./HoverMarkdown";
import {
  formatDisplayPath,
  precisionBadgeMeta,
  type SymbolPopoverAnchor,
  type SymbolTab
} from "./symbolHelpers";

export function SymbolHeaderBadges({
  data
}: {
  data: ResolveSymbolResponse | null | undefined;
}) {
  const precision = data ? precisionBadgeMeta(data.precision) : null;
  return (
    <div className="mt-1 flex flex-wrap items-center gap-1.5">
      {data?.kind ? (
        <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-600 dark:border-zinc-700 dark:bg-zinc-800/80 dark:text-zinc-300">
          {data.kind}
        </span>
      ) : null}
      {precision ? (
        <span
          className={cn(
            "inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold tracking-wide",
            precision.className
          )}
          title={
            data?.indexerName
              ? `${precision.title} (${data.indexerName}${data.indexerVersion ? ` ${data.indexerVersion}` : ""})`
              : precision.title
          }
        >
          {precision.label}
        </span>
      ) : null}
      {data?.indexerName ? (
        <span className="truncate font-mono text-[10px] text-slate-400 dark:text-zinc-500">
          {data.indexerName}
          {data.indexerVersion ? ` ${data.indexerVersion}` : ""}
        </span>
      ) : null}
    </div>
  );
}

interface SymbolLocationsPanelProps {
  activeTab: SymbolTab;
  anchor: SymbolPopoverAnchor;
  data: ResolveSymbolResponse | null | undefined;
  definitions: readonly CodeIntelLocation[];
  error?: unknown;
  groupedRefs: ReadonlyArray<{ path: string; locations: CodeIntelLocation[] }>;
  implementations: readonly CodeIntelLocation[];
  isLoading: boolean;
  onSelectLocation(location: CodeIntelLocation): void;
  onSelectTab(tab: SymbolTab): void;
  pathPrefix?: string;
  referencesCount: number;
  totalReferences: number;
}

export function SymbolLocationsPanel({
  activeTab,
  anchor,
  data,
  definitions,
  error,
  groupedRefs,
  implementations,
  isLoading,
  onSelectLocation,
  onSelectTab,
  pathPrefix,
  referencesCount,
  totalReferences
}: SymbolLocationsPanelProps) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {isLoading ? (
        <div
          aria-live="polite"
          className="space-y-2.5 px-3.5 py-3.5"
          data-testid="symbol-popover-loading"
        >
          <div className="h-3.5 w-2/3 animate-pulse rounded bg-slate-200 dark:bg-zinc-800" />
          <div className="h-12 w-full animate-pulse rounded bg-slate-100 dark:bg-zinc-800/70" />
          <div className="h-3 w-1/2 animate-pulse rounded bg-slate-100 dark:bg-zinc-800/70" />
        </div>
      ) : error ? (
        <div className="px-3.5 py-3 text-xs text-rose-700 dark:text-rose-300">
          Unable to resolve symbol details.
        </div>
      ) : !data ||
        (!data.hoverMarkdown &&
          definitions.length === 0 &&
          implementations.length === 0 &&
          referencesCount === 0) ? (
        <div className="px-3.5 py-3 text-xs text-slate-500 dark:text-zinc-400">
          No semantic symbol information available at line {anchor.line}, col {anchor.col}.
        </div>
      ) : (
        <>
          {data.hoverMarkdown ? (
            <div className="border-b border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 dark:border-zinc-800 dark:bg-zinc-950/60">
              <HoverMarkdown markdown={data.hoverMarkdown} />
            </div>
          ) : null}

          <div
            aria-label="Symbol navigation sections"
            className="flex shrink-0 items-center gap-1 border-b border-slate-200/80 px-2.5 py-1.5 text-xs dark:border-zinc-800"
            role="tablist"
          >
            <TabButton
              active={activeTab === "definitions"}
              count={definitions.length}
              label="Definitions"
              onClick={() => onSelectTab("definitions")}
            />
            {implementations.length > 0 ? (
              <TabButton
                active={activeTab === "implementations"}
                count={implementations.length}
                label="Implementations"
                onClick={() => onSelectTab("implementations")}
              />
            ) : null}
            <TabButton
              active={activeTab === "references"}
              count={totalReferences}
              label="References"
              onClick={() => onSelectTab("references")}
            />
          </div>

          <div
            className="min-h-0 flex-1 overflow-y-auto px-2 py-2"
            role="tabpanel"
          >
            {activeTab === "definitions" ? (
              definitions.length > 0 ? (
                <ul className="space-y-1">
                  {definitions.map((loc, idx) => (
                    <LocationRow
                      key={`def-${loc.path}-${loc.startLine}-${loc.startCol}-${idx}`}
                      location={loc}
                      onSelect={onSelectLocation}
                      pathPrefix={pathPrefix}
                    />
                  ))}
                </ul>
              ) : (
                <p className="px-2 py-2 text-xs text-slate-500 dark:text-zinc-400">
                  No definitions found in this slice.
                </p>
              )
            ) : activeTab === "implementations" ? (
              <ul className="space-y-1">
                {implementations.map((loc, idx) => (
                  <LocationRow
                    key={`impl-${loc.path}-${loc.startLine}-${loc.startCol}-${idx}`}
                    location={loc}
                    onSelect={onSelectLocation}
                    pathPrefix={pathPrefix}
                  />
                ))}
              </ul>
            ) : groupedRefs.length > 0 ? (
              <div className="space-y-2.5">
                {totalReferences > referencesCount ? (
                  <p className="px-1.5 text-[11px] text-slate-500 dark:text-zinc-400">
                    Showing {referencesCount} of {totalReferences} references
                  </p>
                ) : null}
                {groupedRefs.map((group) => {
                  const { dir, file } = formatDisplayPath(group.path, pathPrefix);
                  return (
                    <div className="space-y-0.5" key={group.path}>
                      <div className="flex items-center justify-between gap-2 px-1.5 py-0.5 font-mono text-[11px]">
                        <span className="min-w-0 truncate" title={group.path}>
                          {dir ? (
                            <span className="text-slate-400 dark:text-zinc-500">{dir}</span>
                          ) : null}
                          <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                            {file}
                          </span>
                        </span>
                        <span className="shrink-0 rounded-full bg-slate-100 px-1.5 py-0.2 text-[10px] font-medium tabular-nums text-slate-600 dark:bg-zinc-800 dark:text-zinc-400">
                          {group.locations.length}
                        </span>
                      </div>
                      <ul className="space-y-0.5">
                        {group.locations.map((loc, idx) => (
                          <li key={`ref-${loc.path}-${loc.startLine}-${loc.startCol}-${idx}`}>
                            <button
                              className="flex w-full items-baseline gap-2 rounded-md px-2 py-1 text-left font-mono text-xs transition hover:bg-slate-100 dark:hover:bg-zinc-800/80"
                              onClick={() => onSelectLocation(loc)}
                              type="button"
                            >
                              <span className="shrink-0 text-[11px] font-semibold tabular-nums text-sky-700 dark:text-sky-300">
                                L{loc.startLine ?? 1}
                              </span>
                              <span className="min-w-0 flex-1 truncate text-slate-700 dark:text-zinc-300">
                                {loc.linePreview?.trim() || loc.enclosingSymbol || group.path}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="px-2 py-2 text-xs text-slate-500 dark:text-zinc-400">
                No references found in this slice.
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function TabButton({
  active,
  count,
  label,
  onClick
}: {
  active: boolean;
  count: number;
  label: string;
  onClick(): void;
}) {
  return (
    <button
      aria-selected={active}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium transition",
        active
          ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950"
          : "text-slate-600 hover:bg-slate-100 hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-50"
      )}
      onClick={onClick}
      role="tab"
      type="button"
    >
      <span>{label}</span>
      <span
        className={cn(
          "rounded-full px-1.5 text-[10px] font-semibold tabular-nums",
          active
            ? "bg-white/20 text-white dark:bg-zinc-900/15 dark:text-zinc-950"
            : "bg-slate-200/80 text-slate-700 dark:bg-zinc-800 dark:text-zinc-300"
        )}
      >
        {count}
      </span>
    </button>
  );
}

function LocationRow({
  location,
  onSelect,
  pathPrefix
}: {
  location: CodeIntelLocation;
  onSelect(location: CodeIntelLocation): void;
  pathPrefix?: string;
}) {
  const { dir, file } = formatDisplayPath(location.path, pathPrefix);
  const line = location.startLine ?? 1;
  return (
    <li>
      <button
        className="w-full rounded-md px-2 py-1.5 text-left transition hover:bg-slate-100 dark:hover:bg-zinc-800/80"
        onClick={() => onSelect(location)}
        type="button"
      >
        <div className="flex items-baseline justify-between gap-2 font-mono text-xs">
          <span className="min-w-0 truncate" title={location.path}>
            {dir ? <span className="text-slate-400 dark:text-zinc-500">{dir}</span> : null}
            <span className="font-semibold text-zinc-900 dark:text-zinc-100">{file}</span>
          </span>
          <span className="shrink-0 font-semibold tabular-nums text-sky-700 dark:text-sky-300">
            :{line}
          </span>
        </div>
        {location.linePreview?.trim() ? (
          <div className="mt-0.5 truncate font-mono text-[11px] text-slate-600 dark:text-zinc-400">
            {location.linePreview.trim()}
          </div>
        ) : null}
      </button>
    </li>
  );
}
