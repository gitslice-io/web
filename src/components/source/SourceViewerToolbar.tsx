import { QueryClientContext } from "@tanstack/react-query";
import { useContext } from "react";

import type { SliceRef } from "../../api/types";
import { useApi } from "../../api/useApi";
import { cn } from "../../lib/cn";
import { sliceBlameQuery } from "../../queries/slices";
import type { PreviewKind } from "./sourceUtils";

export type SourceViewMode = "preview" | "raw";

export interface SourcePrecisionBadge {
  className: string;
  label: string;
  title: string;
}

export interface SourceViewerToolbarProps {
  blameControlled: boolean;
  blaming: boolean;
  canBlame: boolean;
  commitId?: string;
  filePrecisionBadge: SourcePrecisionBadge | null;
  foldedOnPhone: string;
  hasCode: boolean;
  hidePath: boolean;
  isHighlighting: boolean;
  language: string;
  lineCount: number;
  onLocalBlameChange(value: boolean): void;
  onViewModeChange(value: SourceViewMode): void;
  path: string;
  previewKind: PreviewKind | null;
  shouldRenderRaw: boolean;
  slice?: SliceRef;
  viewMode: SourceViewMode;
}

export function SourceViewerToolbar({
  blameControlled,
  blaming,
  canBlame,
  commitId,
  filePrecisionBadge,
  foldedOnPhone,
  hasCode,
  hidePath,
  isHighlighting,
  language,
  lineCount,
  onLocalBlameChange,
  onViewModeChange,
  path,
  previewKind,
  shouldRenderRaw,
  slice,
  viewMode
}: SourceViewerToolbarProps) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 px-4 py-3 text-xs text-slate-500 dark:text-zinc-400",
        hidePath && "justify-end py-2",
        foldedOnPhone && (previewKind ? "max-lg:justify-end max-lg:py-2" : foldedOnPhone)
      )}
    >
      {/* A page that owns the blame state shows the path above already. */}
      {!hidePath ? (
        <div
          className={cn(
            "min-w-0 truncate font-mono text-slate-600 dark:text-zinc-400",
            foldedOnPhone,
            blameControlled && "max-sm:hidden"
          )}
        >
          {path}
        </div>
      ) : null}
      <div className="flex flex-wrap items-center justify-end gap-3">
        {previewKind && !blaming ? (
          <ViewModeToggle onChange={onViewModeChange} value={viewMode} />
        ) : null}
        {canBlame && !blameControlled && slice ? (
          <BlameToggle
            commitId={commitId ?? ""}
            onChange={onLocalBlameChange}
            path={path}
            slice={slice}
            value={blaming}
          />
        ) : null}
        <div className={cn("flex items-center gap-3", foldedOnPhone)}>
          {filePrecisionBadge ? (
            <span
              className={cn(
                "inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold",
                filePrecisionBadge.className
              )}
              title={`${filePrecisionBadge.title} — click any symbol for hover & references, or Cmd/Ctrl+Click to jump`}
            >
              {filePrecisionBadge.label}
            </span>
          ) : null}
          {shouldRenderRaw && isHighlighting && hasCode ? (
            <span className="text-slate-400 dark:text-zinc-500">highlighting…</span>
          ) : null}
          <span>{language}</span>
          <span>{lineCount} lines</span>
        </div>
      </div>
    </div>
  );
}

function ViewModeToggle({
  onChange,
  value
}: {
  onChange(value: SourceViewMode): void;
  value: SourceViewMode;
}) {
  return (
    <div className="inline-flex h-8 w-fit overflow-hidden rounded-md border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 p-0.5">
      {(["preview", "raw"] as const).map((mode) => (
        <button
          aria-pressed={value === mode}
          className={cn(
            "rounded px-2.5 text-xs font-medium capitalize transition",
            value === mode
              ? "bg-white dark:bg-zinc-900 text-zinc-950 dark:text-zinc-50 shadow-sm"
              : "text-slate-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-50"
          )}
          key={mode}
          onClick={() => onChange(mode)}
          type="button"
        >
          {mode}
        </button>
      ))}
    </div>
  );
}

function BlameToggle({
  commitId,
  onChange,
  path,
  slice,
  value
}: {
  commitId: string;
  onChange(value: boolean): void;
  path: string;
  slice: SliceRef;
  value: boolean;
}) {
  const api = useApi();
  const queryClient = useContext(QueryClientContext);
  const prefetch =
    !value && queryClient && commitId
      ? () => {
          void queryClient.prefetchQuery(sliceBlameQuery(api, slice, commitId, path));
        }
      : undefined;

  return (
    <button
      aria-pressed={value}
      className={cn(
        "h-8 rounded-md border px-2.5 text-xs font-medium transition",
        value
          ? "border-slate-300 dark:border-zinc-600 bg-white dark:bg-zinc-900 text-zinc-950 dark:text-zinc-50 shadow-sm"
          : "border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 text-slate-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-50"
      )}
      onClick={() => onChange(!value)}
      onFocus={prefetch}
      onMouseEnter={prefetch}
      type="button"
    >
      Blame
    </button>
  );
}
