import { cn } from "../../../lib/cn";
import { SlicePanel } from "../SlicePageParts";
import { VISIBILITY_OPTIONS, type VisibilityOption } from "./pathValidation";

export function VisibilitySection({
  disabled,
  onVisibilityChange,
  visibility
}: {
  disabled: boolean;
  onVisibilityChange(v: VisibilityOption): void;
  visibility: VisibilityOption;
}) {
  return (
    <SlicePanel className="space-y-4">
      <h2 className="text-base font-semibold text-zinc-950 dark:text-zinc-50">
        Visibility
      </h2>
      <div className="grid gap-3 sm:grid-cols-2">
        {VISIBILITY_OPTIONS.map((option) => {
          const selected = visibility === option;
          return (
            <label
              className={cn(
                "flex cursor-pointer items-start gap-3 rounded-md border px-3 py-2.5 text-sm transition",
                selected
                  ? "border-zinc-950 bg-white ring-1 ring-zinc-950/10 dark:border-zinc-100 dark:bg-zinc-900 dark:ring-zinc-100/15"
                  : "border-slate-200 bg-slate-50 hover:border-slate-300 dark:border-zinc-800 dark:bg-zinc-950 dark:hover:border-zinc-700",
                disabled && "cursor-not-allowed opacity-60"
              )}
              key={option}
            >
              <input
                checked={selected}
                className="mt-0.5 h-4 w-4 shrink-0 accent-zinc-950 disabled:cursor-not-allowed dark:accent-zinc-100"
                disabled={disabled}
                name="visibility"
                onChange={() => onVisibilityChange(option)}
                type="radio"
                value={option}
              />
              <span className="min-w-0">
                <span className="block font-medium capitalize text-zinc-950 dark:text-zinc-50">
                  {option}
                </span>
                <span className="mt-0.5 block text-xs font-normal text-slate-500 dark:text-zinc-400">
                  {option === "public"
                    ? "Anyone can browse and read files in this slice."
                    : "Only account members and people you share with can view."}
                </span>
              </span>
            </label>
          );
        })}
      </div>
    </SlicePanel>
  );
}
