import type { CodeIntelLocation } from "../../../api/types";

export interface SymbolPopoverAnchor {
  col: number;
  line: number;
  rect: {
    bottom: number;
    height: number;
    left: number;
    right: number;
    top: number;
    width: number;
  };
  symbolHint?: string;
}

export type SymbolTab = "definitions" | "implementations" | "references";

export function precisionBadgeMeta(precision: string | undefined): {
  className: string;
  label: "Precise" | "Mapped" | "Heuristic";
  title: string;
} {
  switch (precision) {
    case "precise":
      return {
        label: "Precise",
        className:
          "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/55 dark:text-emerald-300",
        title: "Resolved from exact SCIP compiler index"
      };
    case "precise_mapped":
      return {
        label: "Mapped",
        className:
          "border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-800/70 dark:bg-sky-950/55 dark:text-sky-300",
        title: "Diff-mapped from ancestor SCIP compiler index"
      };
    default:
      return {
        label: "Heuristic",
        className:
          "border-slate-200 bg-slate-100 text-slate-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
        title: "Import- and scope-aware heuristic resolution"
      };
  }
}

export function formatDisplayPath(
  path: string | undefined,
  pathPrefix?: string
): { dir: string; file: string } {
  const raw = path ?? "";
  let trimmed = raw;
  if (pathPrefix && trimmed.startsWith(pathPrefix)) {
    trimmed = trimmed.slice(pathPrefix.length);
  }
  trimmed = trimmed.replace(/^\/+/, "");
  const slash = trimmed.lastIndexOf("/");
  if (slash === -1) {
    return { dir: "", file: trimmed || raw };
  }
  return {
    dir: trimmed.slice(0, slash + 1),
    file: trimmed.slice(slash + 1)
  };
}

export function groupReferencesByFile(
  references: readonly CodeIntelLocation[]
): Array<{ path: string; locations: CodeIntelLocation[] }> {
  const groups = new Map<string, CodeIntelLocation[]>();
  for (const ref of references) {
    const key = ref.path ?? "";
    const existing = groups.get(key);
    if (existing) {
      existing.push(ref);
    } else {
      groups.set(key, [ref]);
    }
  }
  return Array.from(groups.entries()).map(([path, locations]) => ({
    path,
    locations
  }));
}

export function shortSymbolLabel(symbol: string | undefined): string {
  if (!symbol) {
    return "";
  }
  const parts = symbol.split(/[\s/#.()]+/).filter(Boolean);
  return parts[parts.length - 1] ?? symbol;
}
