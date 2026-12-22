import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import type { Patchset } from "../../api/types";
import { cn } from "../../lib/cn";
import {
  buildPatchsetTimeline,
  findPatchset,
  patchsetOptionLabel,
  resolveEffectiveFromStepId
} from "../../lib/patchsets";
import type { PatchsetCompareChange } from "./PatchsetTimeline";

const LazyPatchsetTimeline = lazy(() =>
  import("./PatchsetTimeline").then((mod) => ({ default: mod.PatchsetTimeline }))
);

function formatVersionOptionLabel(label: string): string {
  return label.replace(/\bPatchset\b/g, "Version");
}

export function PatchsetComparePanel({
  align = "left",
  currentPatchsetId,
  fromPatchset,
  isRefreshing = false,
  onCompareChange,
  onFromPatchsetChange,
  onToPatchsetChange,
  patchsets,
  toPatchset
}: {
  align?: "left" | "right";
  currentPatchsetId?: string;
  fromPatchset: string;
  isRefreshing?: boolean;
  onCompareChange?(next: PatchsetCompareChange): void;
  onFromPatchsetChange?(value: string): void;
  onToPatchsetChange?(value: string): void;
  patchsets: Patchset[];
  toPatchset: string;
}) {
  // The timeline lives behind the summary on every breakpoint: collapsed by
  // default so it stops eating vertical space, opened on demand. On mobile it
  // expands inline; on desktop it floats as a popover anchored under the bar.
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  const timeline = useMemo(() => buildPatchsetTimeline(patchsets), [patchsets]);
  const effectiveFromId = resolveEffectiveFromStepId(
    timeline,
    fromPatchset,
    toPatchset
  );
  const fromStep = timeline.steps.find((step) => step.id === effectiveFromId);
  const toStep = timeline.steps.find((step) => step.id === toPatchset);

  const rawFromLabel =
    fromStep?.optionLabel ||
    (fromPatchset
      ? patchsetOptionLabel(findPatchset(patchsets, fromPatchset))
      : "Base");
  const rawToLabel =
    toStep?.optionLabel ||
    patchsetOptionLabel(findPatchset(patchsets, toPatchset));
  const fromLabel = formatVersionOptionLabel(rawFromLabel);
  const toLabel = formatVersionOptionLabel(rawToLabel);

  const handleCompareChange = (next: PatchsetCompareChange) => {
    if (onCompareChange) {
      onCompareChange(next);
      return;
    }
    if (next.from !== undefined) {
      onFromPatchsetChange?.(next.from);
    }
    if (next.to !== undefined) {
      onToPatchsetChange?.(next.to);
    }
  };

  useEffect(() => {
    if (!open) {
      return;
    }

    const onPointerDown = (event: globalThis.MouseEvent) => {
      const target = event.target;
      if (
        target instanceof Node &&
        !triggerRef.current?.contains(target) &&
        !panelRef.current?.contains(target)
      ) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };

    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);

    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div className="relative">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <h2 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-zinc-400">
            Versions
          </h2>
          <button
            aria-controls="patchset-timeline"
            aria-expanded={open}
            aria-haspopup="true"
            className="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2 py-1 text-left transition hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-zinc-700 dark:hover:bg-zinc-800/80"
            onClick={() => setOpen((value) => !value)}
            ref={triggerRef}
            title="Compare versions"
            type="button"
          >
            <span className="min-w-0 truncate text-xs font-medium text-zinc-950 dark:text-zinc-50">
              <span
                className={cn(
                  fromStep?.stepKind === "rebase-base"
                    ? "text-amber-700 dark:text-amber-300"
                    : "text-slate-500 dark:text-zinc-400"
                )}
              >
                {fromLabel}
              </span>
              <span className="mx-1 text-slate-400 dark:text-zinc-500">→</span>
              <span
                className={cn(
                  toStep?.stepKind === "rebase-base" &&
                    "text-amber-700 dark:text-amber-300"
                )}
              >
                {toLabel || "Latest version"}
              </span>
            </span>
            {isRefreshing ? (
              <span
                aria-label="Updating diff"
                className="inline-block h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-sky-500"
              />
            ) : null}
            <span
              aria-hidden="true"
              className={cn(
                "inline-block shrink-0 text-[10px] text-slate-400 transition-transform dark:text-zinc-500",
                open && "rotate-180"
              )}
            >
              ▾
            </span>
          </button>

          {timeline.rebaseCount > 0 ? (
            <span
              className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-200"
              title="This changeset has rebase checkpoints; open Compare versions to diff across bases."
            >
              <span
                aria-hidden="true"
                className="inline-block h-1.5 w-1.5 rotate-45 rounded-[1px] bg-amber-500 dark:bg-amber-400"
              />
              {timeline.rebaseCount}{" "}
              {timeline.rebaseCount === 1 ? "rebase" : "rebases"}
            </span>
          ) : null}
        </div>
      </div>
      <div
        className={cn(
          "mt-2 rounded-lg border border-slate-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900 lg:absolute lg:top-full lg:z-30 lg:mt-1.5 lg:w-max lg:min-w-[28rem] lg:max-w-[min(48rem,calc(100vw-2rem))] lg:rounded-xl lg:border-0 lg:p-3.5 lg:surface-popover",
          align === "right" ? "lg:right-0 lg:left-auto" : "lg:left-0",
          open ? "block" : "hidden"
        )}
        id="patchset-timeline"
        ref={panelRef}
      >
        {open ? (
          <>
            <div className="mb-2.5 flex items-center justify-between gap-2 border-b border-slate-100 pb-2 dark:border-zinc-800">
              <span className="text-xs font-semibold text-zinc-950 dark:text-zinc-50">
                Compare versions
              </span>
              <button
                aria-label="Close version comparison"
                className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-400 transition hover:bg-slate-100 hover:text-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                onClick={() => setOpen(false)}
                type="button"
              >
                <span aria-hidden="true">×</span>
              </button>
            </div>
            <Suspense fallback={null}>
              <LazyPatchsetTimeline
                currentPatchsetId={currentPatchsetId}
                fromPatchset={fromPatchset}
                onCompareChange={handleCompareChange}
                patchsets={patchsets}
                toPatchset={toPatchset}
              />
            </Suspense>
          </>
        ) : null}
      </div>
    </div>
  );
}
