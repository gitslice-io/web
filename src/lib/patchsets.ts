import type { Changeset, Patchset } from "../api/types";
import { shortHash, shortPatchsetId } from "./objectId";

export { shortPatchsetId };

export const FULL_DIFF_PATH_LIMIT = 20;
export const BASE_SELECTOR_PREFIX = "base:";

export type TimelineHandle = "from" | "to";

export type TimelineStepKind =
  | "base"
  | "rebase-base"
  | "patchset"
  | "rebase-patchset";

export interface TimelineStep {
  id: string;
  label: string;
  shortMeta?: string;
  optionLabel: string;
  stepKind: TimelineStepKind;
  patchset?: Patchset;
  baseKey?: string;
}

export interface ParsedDiffEndpoint {
  raw: string;
  patchsetId: string;
  isBase: boolean;
}

export interface PatchsetTimelineModel {
  steps: TimelineStep[];
  baseStepIdByPatchsetId: Map<string, string>;
  rebaseCount: number;
}

export function baseSelectorForPatchset(patchsetId: string): string {
  return patchsetId ? `${BASE_SELECTOR_PREFIX}${patchsetId}` : "";
}

export function isBaseSelector(selector: string | undefined): boolean {
  return Boolean(selector && selector.startsWith(BASE_SELECTOR_PREFIX));
}

export function parseDiffEndpointSelector(
  selector: string | undefined,
  patchsetIds: ReadonlySet<string>
): ParsedDiffEndpoint | undefined {
  if (!selector) {
    return undefined;
  }
  if (selector.startsWith(BASE_SELECTOR_PREFIX)) {
    const patchsetId = selector.slice(BASE_SELECTOR_PREFIX.length);
    if (patchsetId && patchsetIds.has(patchsetId)) {
      return { raw: selector, patchsetId, isBase: true };
    }
    return undefined;
  }
  if (patchsetIds.has(selector)) {
    return { raw: selector, patchsetId: selector, isBase: false };
  }
  return undefined;
}

export function isRebasePatchsetKind(kind?: string): boolean {
  return (
    kind === "restack" ||
    kind === "sync" ||
    kind === "submit_merge" ||
    kind === "submit_regenerate" ||
    kind === "conflict"
  );
}

export function rebaseKindLabel(kind?: string): string {
  switch (kind) {
    case "restack":
      return "rebased";
    case "sync":
      return "synced";
    case "submit_merge":
      return "merged";
    case "submit_regenerate":
      return "regenerated";
    case "conflict":
      return "conflict";
    default:
      return "";
  }
}

export function patchsetBaseKey(patchset?: Patchset): string {
  if (!patchset) {
    return "";
  }
  if (patchset.baseTreeId) {
    return `tree:${patchset.baseTreeId}`;
  }
  if (patchset.basePatchsetId) {
    return `ps:${patchset.basePatchsetId}`;
  }
  if (patchset.baseCommitId) {
    return `commit:${patchset.baseCommitId}`;
  }
  return "";
}

export function patchsetBaseTag(patchset?: Patchset): string {
  if (!patchset) {
    return "";
  }
  if (patchset.basePatchsetId) {
    return shortPatchsetId(patchset.basePatchsetId).slice(0, 7);
  }
  if (patchset.baseCommitId) {
    return shortHash(patchset.baseCommitId, 7);
  }
  return "";
}

export function buildPatchsetTimeline(patchsets: Patchset[]): PatchsetTimelineModel {
  const selectable = patchsets.filter((patchset) => Boolean(patchset.id));
  const baseStepIdByPatchsetId = new Map<string, string>();
  if (selectable.length === 0) {
    return { steps: [], baseStepIdByPatchsetId, rebaseCount: 0 };
  }

  const steps: TimelineStep[] = [];
  const first = selectable[0];
  const firstBaseKey = patchsetBaseKey(first);
  const firstBaseTag = patchsetBaseTag(first);
  const initialBaseId = baseSelectorForPatchset(first.id || "");
  steps.push({
    id: initialBaseId,
    label: "Base",
    shortMeta: firstBaseTag || undefined,
    optionLabel: firstBaseTag ? `Base (${firstBaseTag})` : "Base",
    stepKind: "base",
    patchset: first,
    baseKey: firstBaseKey
  });

  let lastBaseKey = firstBaseKey;
  let currentBaseStepId = initialBaseId;
  let rebaseCount = 0;

  for (let i = 0; i < selectable.length; i++) {
    const patchset = selectable[i];
    const id = patchset.id || "";
    const currBaseKey = patchsetBaseKey(patchset);
    const baseTag = patchsetBaseTag(patchset);
    const kindLabel = rebaseKindLabel(patchset.kind);

    if (i > 0 && currBaseKey !== "" && lastBaseKey !== "" && currBaseKey !== lastBaseKey) {
      rebaseCount += 1;
      const rebaseBaseId = baseSelectorForPatchset(id);
      steps.push({
        id: rebaseBaseId,
        label: "Rebase",
        shortMeta: baseTag || undefined,
        optionLabel: baseTag
          ? `Rebase base (${baseTag})`
          : `Rebase base (before ${patchsetDotLabel(patchset)})`,
        stepKind: "rebase-base",
        patchset,
        baseKey: currBaseKey
      });
      lastBaseKey = currBaseKey;
      currentBaseStepId = rebaseBaseId;
    }

    baseStepIdByPatchsetId.set(id, currentBaseStepId);

    const isRebasePs = isRebasePatchsetKind(patchset.kind);
    const baseOptionLabel = patchsetOptionLabel(patchset);
    steps.push({
      id,
      label: patchsetDotLabel(patchset),
      shortMeta: isRebasePs ? kindLabel || "rebased" : undefined,
      optionLabel: isRebasePs && kindLabel ? `${baseOptionLabel} (${kindLabel})` : baseOptionLabel,
      stepKind: isRebasePs ? "rebase-patchset" : "patchset",
      patchset,
      baseKey: currBaseKey
    });
  }

  return { steps, baseStepIdByPatchsetId, rebaseCount };
}

export function resolveEffectiveFromStepId(
  timeline: PatchsetTimelineModel,
  fromValue: string,
  toValue: string
): string {
  if (!timeline.steps.length) {
    return "";
  }
  if (fromValue) {
    // Map a base:<psId> pointing to a patchset that shares its base with an
    // earlier base step onto that canonical step ID so the timeline highlights
    // the right checkpoint.
    if (timeline.steps.some((step) => step.id === fromValue)) {
      return fromValue;
    }
    if (fromValue.startsWith(BASE_SELECTOR_PREFIX)) {
      const innerId = fromValue.slice(BASE_SELECTOR_PREFIX.length);
      const mapped = timeline.baseStepIdByPatchsetId.get(innerId);
      if (mapped) {
        return mapped;
      }
    }
  }
  if (isBaseSelector(toValue)) {
    return timeline.steps[0]?.id ?? "";
  }
  return timeline.baseStepIdByPatchsetId.get(toValue) ?? timeline.steps[0]?.id ?? "";
}

export function isMatchingTargetBase(
  timeline: PatchsetTimelineModel,
  fromStepId: string,
  toValue: string
): boolean {
  if (!toValue || isBaseSelector(toValue)) {
    return false;
  }
  const expectedBaseId = timeline.baseStepIdByPatchsetId.get(toValue);
  return Boolean(expectedBaseId && fromStepId === expectedBaseId);
}

export function changedPathsForDiff(from?: Patchset, to?: Patchset) {
  const paths = new Set<string>();
  [from, to].forEach((patchset) => {
    patchset?.fileEdits?.forEach((edit) => {
      if (edit.path) {
        paths.add(edit.path);
      }
      if (edit.oldPath) {
        paths.add(edit.oldPath);
      }
    });
  });
  return Array.from(paths).sort();
}

export function sortedPatchsets(changeset?: Changeset) {
  return [...(changeset?.patchsets || [])].sort((left, right) => {
    const leftNumber = numericPatchsetNumber(left);
    const rightNumber = numericPatchsetNumber(right);
    if (leftNumber !== rightNumber) {
      return leftNumber - rightNumber;
    }

    return patchsetKey(left).localeCompare(patchsetKey(right));
  });
}

export function numericPatchsetNumber(patchset: Patchset) {
  const number = Number(patchset.number);
  return Number.isFinite(number) ? number : Number.MAX_SAFE_INTEGER;
}

export function patchsetKey(patchset: Patchset) {
  return (
    patchset.id ||
    `${patchset.number || "unknown"}-${patchset.createdAt || ""}-${
      patchset.baseCommitId || patchset.basePatchsetId || ""
    }`
  );
}

export function findPatchset(patchsets: Patchset[], patchsetId: string) {
  return patchsets.find((patchset) => patchset.id === patchsetId);
}

export function patchsetOptionLabel(patchset?: Patchset) {
  if (!patchset) {
    return "";
  }
  if (patchset.number !== undefined && patchset.number !== "") {
    return `Patchset ${patchset.number}`;
  }

  const shortId = shortPatchsetId(patchset.id || "");
  return shortId ? `Patchset ${shortId}` : "Patchset";
}

export function patchsetDotLabel(patchset: Patchset) {
  if (patchset.number !== undefined && patchset.number !== "") {
    return `P${patchset.number}`;
  }

  const shortId = shortPatchsetId(patchset.id || "");
  return shortId ? `P${shortId}` : "P";
}

export function shortCommit(commitId: string) {
  return shortHash(commitId);
}

export function timelineIndexForValue(
  steps: Pick<TimelineStep, "id">[],
  value: string,
  fallback: number
) {
  if (!value) {
    return 0;
  }

  const index = steps.findIndex((step) => step.id === value);
  return index >= 0 ? index : fallback;
}

export function timelinePosition(index: number, maxIndex: number) {
  if (maxIndex <= 0) {
    return "0%";
  }
  return `${(index / maxIndex) * 100}%`;
}

export function handleTransform(index: number, maxIndex: number) {
  if (index <= 0) {
    return "translateX(0)";
  }
  if (maxIndex > 0 && index >= maxIndex) {
    return "translateX(-100%)";
  }
  return "translateX(-50%)";
}

export function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}
