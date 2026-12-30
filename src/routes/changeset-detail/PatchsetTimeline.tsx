import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent
} from "react";

import type { Patchset } from "../../api/types";
import { cn } from "../../lib/cn";
import {
  buildPatchsetTimeline,
  clamp,
  isBaseSelector,
  isMatchingTargetBase,
  patchsetOptionLabel,
  resolveEffectiveFromStepId,
  timelineIndexForValue,
  type TimelineHandle,
  type TimelineStep
} from "../../lib/patchsets";
import { Select } from "../../components/ui/Select";

export interface PatchsetCompareChange {
  from?: string;
  to?: string;
}

export function PatchsetTimeline({
  currentPatchsetId,
  fromPatchset,
  onCompareChange,
  patchsets,
  toPatchset
}: {
  currentPatchsetId?: string;
  fromPatchset: string;
  onCompareChange(next: PatchsetCompareChange): void;
  patchsets: Patchset[];
  toPatchset: string;
}) {
  const [pickHandle, setPickHandle] = useState<TimelineHandle>("to");
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const activeToStepRef = useRef<HTMLButtonElement | null>(null);
  const timeline = useMemo(() => buildPatchsetTimeline(patchsets), [patchsets]);
  const { steps, rebaseCount } = timeline;
  const selectablePatchsets = useMemo(
    () => patchsets.filter((patchset) => Boolean(patchset.id)),
    [patchsets]
  );
  const defaultToPatchset =
    currentPatchsetId || selectablePatchsets[selectablePatchsets.length - 1]?.id || "";
  const effectiveToId = toPatchset || defaultToPatchset;
  const effectiveFromId = resolveEffectiveFromStepId(
    timeline,
    fromPatchset,
    effectiveToId
  );

  const fromIndex = timelineIndexForValue(steps, effectiveFromId, 0);
  const toIndex = timelineIndexForValue(
    steps,
    effectiveToId,
    Math.max(0, steps.length - 1)
  );
  const maxIndex = Math.max(0, steps.length - 1);
  const rangeStart = Math.min(fromIndex, toIndex);
  const rangeEnd = Math.max(fromIndex, toIndex);
  const spansRebase = steps.some(
    (step, idx) =>
      step.stepKind === "rebase-base" &&
      ((idx > rangeStart && idx <= rangeEnd) || idx === fromIndex || idx === toIndex)
  );

  const isCustomRange =
    Boolean(fromPatchset) ||
    (Boolean(toPatchset) && toPatchset !== defaultToPatchset);

  const STEP_GAP_PX = 96;
  const trackWidth = maxIndex > 0 ? `${Math.max(maxIndex * STEP_GAP_PX, 220)}px` : undefined;
  const pct = (index: number) => (maxIndex <= 0 ? 0 : (index / maxIndex) * 100);

  // Keep the active target ("To") step visible inside horizontally scrollable
  // timelines without moving the outer document scroll position.
  useEffect(() => {
    const container = scrollContainerRef.current;
    const activeNode = activeToStepRef.current;
    if (!container || !activeNode || container.scrollWidth <= container.clientWidth) {
      return;
    }
    const containerRect = container.getBoundingClientRect();
    const nodeRect = activeNode.getBoundingClientRect();
    const padding = 16;
    if (nodeRect.right > containerRect.right - padding) {
      container.scrollLeft += nodeRect.right - containerRect.right + padding;
    } else if (nodeRect.left < containerRect.left + padding) {
      container.scrollLeft -= containerRect.left - nodeRect.left + padding;
    }
  }, [effectiveToId, steps.length]);

  const applyFromStep = (nextFromId: string) => {
    if (!nextFromId || isMatchingTargetBase(timeline, nextFromId, effectiveToId)) {
      onCompareChange({ from: "" });
      return;
    }
    onCompareChange({ from: nextFromId });
  };

  const applyToStep = (nextToId: string) => {
    if (!nextToId) {
      return;
    }
    const normalizedTo = nextToId === defaultToPatchset ? "" : nextToId;
    if (!fromPatchset) {
      // Keep auto-matched base behavior when `from` was not explicitly pinned.
      onCompareChange({ from: "", to: normalizedTo });
      return;
    }
    if (isMatchingTargetBase(timeline, effectiveFromId, nextToId)) {
      onCompareChange({ from: "", to: normalizedTo });
      return;
    }
    onCompareChange({ to: normalizedTo });
  };

  const selectStep = (index: number, shiftKey = false) => {
    const step = steps[clamp(index, 0, maxIndex)];
    if (!step) {
      return;
    }
    const isStepBase = step.stepKind === "base" || step.stepKind === "rebase-base";
    const explicitStartMode = shiftKey || pickHandle === "from";

    if (explicitStartMode) {
      applyFromStep(step.id);
      return;
    }

    // In default "End" mode, clicking a base/rebase checkpoint sets `From`
    // (unless it sits at or after the current `To`, in which case it moves `To`
    // so users can also diff Base 1 -> Rebase Base directly).
    if (isStepBase) {
      if (index < toIndex || !isBaseSelector(effectiveToId)) {
        applyFromStep(step.id);
      } else {
        applyToStep(step.id);
      }
      return;
    }

    // Clicking a patchset in default "End" mode switches `To`. If `From` was
    // following the previous target's own base, it automatically follows the
    // newly clicked patchset's base; if `From` was explicitly pinned to an
    // earlier step, preserve that start point.
    if (!fromPatchset || index <= fromIndex) {
      onCompareChange({
        from: "",
        to: step.id === defaultToPatchset ? "" : step.id
      });
      return;
    }
    applyToStep(step.id);
  };

  const handleStepClick = (
    index: number,
    event: MouseEvent<HTMLButtonElement>
  ) => {
    selectStep(index, event.shiftKey);
  };

  const handleKeyDown = (
    index: number,
    event: KeyboardEvent<HTMLButtonElement>
  ) => {
    if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
      event.preventDefault();
      selectStep(clamp(index - 1, 0, maxIndex), event.shiftKey);
    } else if (event.key === "ArrowRight" || event.key === "ArrowUp") {
      event.preventDefault();
      selectStep(clamp(index + 1, 0, maxIndex), event.shiftKey);
    }
  };

  if (!selectablePatchsets.length) {
    return (
      <p className="mt-2 rounded-md bg-slate-50 px-3 py-2 text-sm text-slate-600 dark:bg-zinc-950 dark:text-zinc-400">
        No patchsets returned.
      </p>
    );
  }

  return (
    <div className="min-w-0 max-w-full space-y-3">
      <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-end">
        <div className="grid min-w-0 flex-1 grid-cols-1 items-end gap-2 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
          <label className="flex min-w-0 flex-col gap-1 text-2xs font-medium text-slate-500 dark:text-zinc-400">
            <span>From (start)</span>
            <Select
              aria-label="Diff base"
              className="w-full min-w-0 max-w-full"
              size="sm"
              onChange={(event) => applyFromStep(event.target.value)}
              value={effectiveFromId}
            >
              {steps.map((step) => (
                <option key={`from-${step.id}`} value={step.id}>
                  {formatOptionLabel(step, currentPatchsetId)}
                </option>
              ))}
            </Select>
          </label>

          <span
            aria-hidden="true"
            className="hidden shrink-0 text-xs font-medium text-slate-400 dark:text-zinc-500 sm:mb-1.5 sm:inline"
          >
            →
          </span>

          <label className="flex min-w-0 flex-col gap-1 text-2xs font-medium text-slate-500 dark:text-zinc-400">
            <span>To (end)</span>
            <Select
              aria-label="Target patchset"
              className="w-full min-w-0 max-w-full"
              size="sm"
              onChange={(event) => applyToStep(event.target.value)}
              value={effectiveToId}
            >
              {steps.map((step) => (
                <option key={`to-${step.id}`} value={step.id}>
                  {formatOptionLabel(step, currentPatchsetId)}
                </option>
              ))}
            </Select>
          </label>
        </div>

        {isCustomRange ? (
          <button
            className="h-8 shrink-0 self-start rounded-md border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-100 hover:text-zinc-950 dark:border-zinc-700 dark:bg-zinc-800/80 dark:text-zinc-300 dark:hover:border-zinc-600 dark:hover:text-zinc-50 sm:self-end"
            onClick={() => onCompareChange({ from: "", to: "" })}
            type="button"
          >
            Reset
          </button>
        ) : null}
      </div>

      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 text-2xs text-slate-500 dark:text-zinc-400">
        <div
          aria-label="Timeline click target"
          className="inline-flex max-w-full flex-wrap items-center gap-1.5"
          role="group"
        >
          <span>Timeline click sets:</span>
          <div className="inline-flex shrink-0 rounded-md border border-slate-200 bg-slate-50 p-0.5 dark:border-zinc-800 dark:bg-zinc-950">
            {(
              [
                { id: "from", label: "From" },
                { id: "to", label: "To" }
              ] as const
            ).map((item) => (
              <button
                aria-pressed={pickHandle === item.id}
                className={cn(
                  "rounded px-2 py-0.5 text-2xs font-medium transition",
                  pickHandle === item.id
                    ? "bg-white text-zinc-950 shadow-xs dark:bg-zinc-800 dark:text-zinc-50"
                    : "text-slate-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
                )}
                key={item.id}
                onClick={() => setPickHandle(item.id)}
                type="button"
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-x-2.5 gap-y-1 text-2xs text-slate-500 dark:text-zinc-400">
          <span className="inline-flex items-center gap-1 whitespace-nowrap">
            <span
              aria-hidden="true"
              className="inline-block h-2 w-2 shrink-0 rounded-[2px] border border-slate-400 bg-white dark:border-zinc-500 dark:bg-zinc-900"
            />
            Base
          </span>
          {rebaseCount > 0 ? (
            <span className="inline-flex items-center gap-1 whitespace-nowrap text-amber-700 dark:text-amber-300">
              <span
                aria-hidden="true"
                className="inline-block h-2 w-2 shrink-0 rotate-45 rounded-[1px] border border-amber-500 bg-amber-100 dark:border-amber-400 dark:bg-amber-950"
              />
              Rebase checkpoint
            </span>
          ) : null}
          <span className="inline-flex items-center gap-1 whitespace-nowrap">
            <span
              aria-hidden="true"
              className="inline-block h-2 w-2 shrink-0 rounded-full border border-slate-400 bg-white dark:border-zinc-500 dark:bg-zinc-900"
            />
            Patchset
          </span>
        </div>
      </div>

      <div
        className="w-full min-w-0 max-w-full overflow-x-auto overscroll-x-contain pb-1"
        data-testid="patchset-timeline-scroll"
        ref={scrollContainerRef}
      >
        <div className="flex min-h-[4.25rem] w-max min-w-full justify-center px-3 sm:px-6">
          <div
            className="relative min-h-[4.25rem]"
            style={{ minWidth: trackWidth, width: trackWidth }}
          >
            {/* Base track line */}
            <div className="absolute inset-x-0 top-[25px] h-0.5 -translate-y-1/2 rounded-full bg-slate-200 dark:bg-zinc-700" />
            {/* Active range track */}
            <div
              aria-hidden="true"
              className={cn(
                "absolute top-[25px] h-0.5 -translate-y-1/2 rounded-full transition-all duration-150",
                spansRebase
                  ? "bg-amber-500 dark:bg-amber-400"
                  : "bg-zinc-900 dark:bg-zinc-100"
              )}
              style={{
                left: `${pct(rangeStart)}%`,
                width: `${pct(rangeEnd) - pct(rangeStart)}%`
              }}
            />

            <div className="relative flex items-start justify-between">
              {steps.map((step, index) => {
                const isFrom = index === fromIndex;
                const isTo = index === toIndex;
                const isEndpoint = isFrom || isTo;
                const inRange = index > rangeStart && index < rangeEnd;
                const isCurrent =
                  Boolean(currentPatchsetId) &&
                  step.stepKind !== "base" &&
                  step.stepKind !== "rebase-base" &&
                  step.id === currentPatchsetId;
                const isRebaseBase = step.stepKind === "rebase-base";
                const isInitialBase = step.stepKind === "base";
                const isRebasePs = step.stepKind === "rebase-patchset";

                const endpointTag =
                  isFrom && isTo ? "Same" : isFrom ? "From" : isTo ? "To" : null;

                return (
                  <button
                    aria-current={isTo ? "true" : undefined}
                    aria-label={stepAriaLabel(step)}
                    className={cn(
                      "group relative flex min-w-[3.5rem] flex-col items-center text-[10px] font-medium focus:outline-none",
                      isRebaseBase && "px-1"
                    )}
                    data-step-kind={step.stepKind}
                    key={step.id}
                    onClick={(event) => handleStepClick(index, event)}
                    onKeyDown={(event) => handleKeyDown(index, event)}
                    ref={isTo ? activeToStepRef : undefined}
                    title={stepTooltip(step, isCurrent)}
                    type="button"
                  >
                    {/* Subtle vertical dashed divider for rebase checkpoints */}
                    {isRebaseBase ? (
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-y-3 left-1/2 -z-0 -translate-x-1/2 border-l border-dashed border-amber-400/60 dark:border-amber-500/40"
                      />
                    ) : null}

                    {/* From / To pill lane */}
                    <span className="mb-1 flex h-4 items-center justify-center">
                      {endpointTag ? (
                        <span
                          className={cn(
                            "rounded px-1.5 py-px text-[9px] font-semibold uppercase tracking-wide",
                            isRebaseBase
                              ? "bg-amber-100 text-amber-800 dark:bg-amber-950/90 dark:text-amber-200"
                              : "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950"
                          )}
                        >
                          {endpointTag}
                        </span>
                      ) : null}
                    </span>

                    {/* Node glyph */}
                    <span className="relative z-10 flex h-4 w-4 items-center justify-center">
                      {isRebaseBase ? (
                        <span
                          className={cn(
                            "block rotate-45 rounded-[2px] border-2 transition group-focus-visible:ring-2 group-focus-visible:ring-sky-500",
                            isEndpoint
                              ? "h-3 w-3 border-amber-600 bg-amber-500 dark:border-amber-300 dark:bg-amber-400"
                              : inRange
                                ? "h-2.5 w-2.5 border-amber-500 bg-amber-400 dark:border-amber-400 dark:bg-amber-500"
                                : "h-2.5 w-2.5 border-amber-500 bg-amber-50 group-hover:border-amber-700 dark:border-amber-400 dark:bg-amber-950 dark:group-hover:border-amber-200"
                          )}
                        />
                      ) : isInitialBase ? (
                        <span
                          className={cn(
                            "block rounded-[3px] border-2 transition group-focus-visible:ring-2 group-focus-visible:ring-sky-500",
                            isEndpoint
                              ? "h-3.5 w-3.5 border-zinc-950 bg-zinc-950 dark:border-zinc-100 dark:bg-zinc-100"
                              : inRange
                                ? "h-3 w-3 border-zinc-800 bg-zinc-800 dark:border-zinc-200 dark:bg-zinc-200"
                                : "h-2.5 w-2.5 border-slate-400 bg-white group-hover:border-zinc-950 dark:border-zinc-600 dark:bg-zinc-900 dark:group-hover:border-zinc-200"
                          )}
                        />
                      ) : isRebasePs ? (
                        <span
                          className={cn(
                            "block rounded-full border-2 transition group-focus-visible:ring-2 group-focus-visible:ring-sky-500",
                            isEndpoint
                              ? "h-3.5 w-3.5 border-amber-600 bg-zinc-950 ring-2 ring-amber-200 dark:border-amber-400 dark:bg-zinc-100 dark:ring-amber-900/70"
                              : inRange
                                ? "h-3 w-3 border-amber-500 bg-amber-500/80 dark:border-amber-400 dark:bg-amber-400/80"
                                : "h-2.5 w-2.5 border-amber-500/80 bg-white group-hover:border-amber-700 dark:border-amber-400/80 dark:bg-zinc-900 dark:group-hover:border-amber-200",
                            isCurrent &&
                              !isEndpoint &&
                              !inRange &&
                              "ring-2 ring-emerald-200 dark:ring-emerald-900/60"
                          )}
                        />
                      ) : (
                        <span
                          className={cn(
                            "block rounded-full border-2 transition group-focus-visible:ring-2 group-focus-visible:ring-sky-500",
                            isEndpoint
                              ? "h-3.5 w-3.5 border-zinc-950 bg-zinc-950 dark:border-zinc-100 dark:bg-zinc-100"
                              : inRange
                                ? "h-3 w-3 border-zinc-900 bg-zinc-900 dark:border-zinc-200 dark:bg-zinc-200"
                                : "h-2.5 w-2.5 border-slate-300 bg-white group-hover:border-zinc-950 dark:border-zinc-700 dark:bg-zinc-900 dark:group-hover:border-zinc-200",
                            isCurrent &&
                              !isEndpoint &&
                              !inRange &&
                              "border-emerald-500 ring-2 ring-emerald-100 dark:ring-emerald-900/60"
                          )}
                        />
                      )}
                    </span>

                    {/* Primary label */}
                    <span
                      className={cn(
                        "mt-1 leading-tight",
                        isRebaseBase
                          ? "font-semibold text-amber-700 dark:text-amber-300"
                          : isEndpoint || inRange
                            ? "text-zinc-950 dark:text-zinc-50"
                            : "text-slate-600 dark:text-zinc-400",
                        isCurrent &&
                          !isEndpoint &&
                          !inRange &&
                          "text-emerald-700 dark:text-emerald-300"
                      )}
                    >
                      {step.label}
                    </span>

                    {/* Secondary metadata (commit hash or rebase kind) */}
                    {step.shortMeta ? (
                      <span
                        className={cn(
                          "mt-0.5 max-w-[4.5rem] truncate text-[9px] leading-tight",
                          isInitialBase || isRebaseBase
                            ? "font-mono text-slate-500 dark:text-zinc-400"
                            : "text-amber-700/90 dark:text-amber-300/90"
                        )}
                      >
                        {step.shortMeta}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function formatOptionLabel(step: TimelineStep, currentPatchsetId?: string): string {
  if (
    currentPatchsetId &&
    step.stepKind !== "base" &&
    step.stepKind !== "rebase-base" &&
    step.id === currentPatchsetId
  ) {
    return `${step.optionLabel} · latest`;
  }
  return step.optionLabel;
}

function stepAriaLabel(step: TimelineStep): string {
  switch (step.stepKind) {
    case "base":
      return `Select ${step.optionLabel}`;
    case "rebase-base":
      return `Select rebase checkpoint ${step.optionLabel}`;
    case "rebase-patchset":
      return `Compare ${step.optionLabel}`;
    default:
      return `Compare ${patchsetOptionLabel(step.patchset) || step.label}`;
  }
}

function stepTooltip(step: TimelineStep, isCurrent: boolean): string {
  const parts = [step.optionLabel];
  if (step.stepKind === "rebase-base" && step.patchset?.baseCommitId) {
    parts.push(`base ${step.patchset.baseCommitId}`);
  } else if (step.stepKind === "base" && step.patchset?.baseCommitId) {
    parts.push(`base ${step.patchset.baseCommitId}`);
  }
  if (isCurrent) {
    parts.push("current patchset");
  }
  return parts.join(" · ");
}
