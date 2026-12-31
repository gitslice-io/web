import { cn } from "../../lib/cn";
import { formatDepotPath, normalizeDepotPathInput } from "../../lib/repoPaths";

export function InheritanceBadge({
  currentFolder,
  sourceFolder
}: {
  currentFolder: string;
  sourceFolder: string;
}) {
  if (!sourceFolder) {
    return null;
  }
  const inherited = normalizeDepotPathInput(sourceFolder) !== normalizeDepotPathInput(currentFolder);
  return (
    <span
      className={cn(
        "shrink-0 rounded border px-1.5 py-px font-mono text-[11px] font-medium",
        inherited
          ? "border-slate-200 bg-slate-50 text-slate-600 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300"
          : "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
      )}
    >
      {inherited ? `Inherited from ${formatDepotPath(sourceFolder)}` : "Defined here"}
    </span>
  );
}
