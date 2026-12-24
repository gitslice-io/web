import { useEffect, useRef, useState } from "react";

import { formatDepotPath } from "../../lib/repoPaths";
import { SlicePanel } from "./SlicePageParts";
import { AddPathCombobox } from "./definition-form/AddPathCombobox";
import { EditablePathsList, LockedPathsList } from "./definition-form/IncludedPathsList";
import { VisibilitySection } from "./definition-form/VisibilitySection";
import {
  VISIBILITY_OPTIONS,
  toVisibilityOption,
  validateIncludedPaths,
  type NamedTreeEntry,
  type VisibilityOption
} from "./definition-form/pathValidation";
import { useSlicePathInspector } from "./definition-form/useSlicePathInspector";

export { VISIBILITY_OPTIONS, toVisibilityOption, validateIncludedPaths, type VisibilityOption };

interface SliceDefinitionFormProps {
  account?: string;
  allowNewDirs?: boolean;
  visibility: VisibilityOption;
  onVisibilityChange(v: VisibilityOption): void;
  includedPaths: string[];
  onIncludedPathsChange(paths: string[]): void;
  onPendingPathDraftChange?(draft: string): void;
  disabled?: boolean;
  includedPathsLocked?: boolean;
}

export function SliceDefinitionForm({
  account,
  allowNewDirs = false,
  visibility,
  onVisibilityChange,
  includedPaths,
  onIncludedPathsChange,
  onPendingPathDraftChange,
  disabled = false,
  includedPathsLocked = false
}: SliceDefinitionFormProps) {
  const cleanAccount = account?.trim().replace(/^\/+|\/+$/g, "") ?? "";
  const defaultPathDraft = cleanAccount ? `//${cleanAccount}/` : "//";
  const previousDefaultPathDraft = useRef(defaultPathDraft);
  const [pathDraft, setPathDraft] = useState(defaultPathDraft);
  const trimmedPathDraft = pathDraft.trim();

  useEffect(() => {
    setPathDraft((currentDraft) => {
      if (
        currentDraft === previousDefaultPathDraft.current ||
        currentDraft.trim() === "" ||
        currentDraft === "/" ||
        currentDraft === "//"
      ) {
        return defaultPathDraft;
      }

      return currentDraft;
    });
    previousDefaultPathDraft.current = defaultPathDraft;
  }, [defaultPathDraft]);

  const { dirPath, draftIsNewDir, newDirPaths, pathStatusByPath, pathSuggestions } =
    useSlicePathInspector({
      account: cleanAccount,
      allowNewDirs,
      includedPaths,
      pathDraft
    });

  const canAddPath =
    !disabled && trimmedPathDraft !== "" && trimmedPathDraft !== "/" && trimmedPathDraft !== "//";
  const normalizedDefaultDraft = defaultPathDraft.replace(/\/+$/, "") || "//";
  const hasUnaddedDraft =
    canAddPath &&
    trimmedPathDraft !== defaultPathDraft &&
    trimmedPathDraft !== normalizedDefaultDraft;

  useEffect(() => {
    onPendingPathDraftChange?.(hasUnaddedDraft ? trimmedPathDraft : "");
  }, [hasUnaddedDraft, onPendingPathDraftChange, trimmedPathDraft]);

  function addPath() {
    if (disabled) {
      return;
    }

    const nextPath = trimmedPathDraft;
    if (!nextPath || nextPath === "/" || nextPath === "//") {
      return;
    }

    onIncludedPathsChange([...includedPaths, nextPath]);
    setPathDraft(defaultPathDraft);
  }

  function selectPathSuggestion(entry: NamedTreeEntry) {
    const basePath = dirPath === "/" ? "//" : `${formatDepotPath(dirPath)}/`;
    const suffix = entry.kind === "ENTRY_KIND_DIRECTORY" ? "/" : "";
    setPathDraft(`${basePath}${entry.name}${suffix}`);
  }

  function updatePath(index: number, value: string) {
    onIncludedPathsChange(
      includedPaths.map((path, pathIndex) => (pathIndex === index ? value : path))
    );
  }

  function removePath(index: number) {
    onIncludedPathsChange(includedPaths.filter((_, pathIndex) => pathIndex !== index));
  }

  return (
    <>
      <VisibilitySection
        disabled={disabled}
        onVisibilityChange={onVisibilityChange}
        visibility={visibility}
      />

      <SlicePanel className="space-y-4">
        <div>
          <h2 className="text-base font-semibold text-zinc-950 dark:text-zinc-50">
            Included paths
          </h2>
          <p className="mt-1 text-sm leading-6 text-slate-600 dark:text-zinc-400">
            {includedPathsLocked
              ? "Home slice paths are managed automatically."
              : allowNewDirs
                ? "Account-rooted paths (e.g. //acme/payment). Missing paths are created with the slice."
                : "Account-rooted paths (e.g. //acme/payment)."}
          </p>
        </div>

        {includedPathsLocked ? (
          <LockedPathsList includedPaths={includedPaths} />
        ) : (
          <>
            <EditablePathsList
              allowNewDirs={allowNewDirs}
              disabled={disabled}
              includedPaths={includedPaths}
              newDirPaths={newDirPaths}
              onRemovePath={removePath}
              onUpdatePath={updatePath}
              pathStatusByPath={pathStatusByPath}
            />

            <AddPathCombobox
              canAddPath={canAddPath}
              disabled={disabled}
              draftIsNewDir={draftIsNewDir}
              hasUnaddedDraft={hasUnaddedDraft}
              onAddPath={addPath}
              onPathDraftChange={setPathDraft}
              onSelectSuggestion={selectPathSuggestion}
              pathDraft={pathDraft}
              pathSuggestions={pathSuggestions}
              trimmedPathDraft={trimmedPathDraft}
            />
          </>
        )}
      </SlicePanel>
    </>
  );
}
