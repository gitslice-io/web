import type { ReactNode } from "react";
import { useEffect, useState } from "react";

import {
  InlineRenameForm,
  NewFileForm,
  NewFolderForm,
  parentRepositoryPath,
  repositoryPathName,
  type PendingEdit
} from "../../components/source/SliceEditing";
import { ActionMenu, type ActionMenuItem } from "../../components/source/ActionMenu";
import { canCreateInPath, canModifyPath } from "../../components/source/sourceUtils";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { Button, buttonClassName } from "../../components/ui/Button";
import { shortHash } from "../../lib/objectId";
import { cn } from "../../lib/cn";
import { useMobileDetailsClass } from "../../components/MobileDetails";
import { copyMoveMenuItems, useCopyMove } from "./CopyMove";

interface DirectoryHeaderProps {
  commitId: string;
  createDirectory?: string;
  headingAs?: "h1" | "h2";
  includedPaths: string[];
  onOpenHistory?: () => void;
  onOpenPolicy?: () => void;
  onOpenReader?: () => void;
  onStageEdit?: (edit: PendingEdit) => void;
  readerUrl?: string;
  selectedPath: string;
  // compact leaves out the commit line (it stays in the heading's tooltip), for
  // pages whose content, such as a README, should come first.
  compact?: boolean;
  actions?: ReactNode;
  children?: ReactNode;
}

const TOP_LEVEL_SLICE_FOLDER_TITLE =
  "Top-level slice folders are managed in the slice definition (Settings).";

type DirectoryActionMode = "" | "rename" | "new-file" | "new-folder";

export function DirectoryHeader({
  commitId,
  createDirectory,
  headingAs = "h2",
  includedPaths,
  onOpenHistory,
  onOpenPolicy,
  onOpenReader,
  onStageEdit,
  readerUrl,
  selectedPath,
  compact = false,
  actions,
  children
}: DirectoryHeaderProps) {
  const [mode, setMode] = useState<DirectoryActionMode>("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const copyMove = useCopyMove();
  const foldedOnPhone = useMobileDetailsClass();
  const targetCreateDir = createDirectory ?? selectedPath;
  const canCreate = Boolean(
    onStageEdit && targetCreateDir && canCreateInPath(includedPaths, targetCreateDir)
  );
  const canRename = Boolean(selectedPath && onStageEdit);
  const canModifySelectedPath = canModifyPath(includedPaths, selectedPath);
  const modifyDisabledTitle = canModifySelectedPath
    ? undefined
    : TOP_LEVEL_SLICE_FOLDER_TITLE;

  useEffect(() => {
    setMode("");
    setConfirmDelete(false);
  }, [selectedPath, targetCreateDir]);

  function stageRename(name: string) {
    if (!onStageEdit) {
      return;
    }
    onStageEdit({
      kind: "rename",
      oldPath: selectedPath,
      path: joinRepositoryPath(parentRepositoryPath(selectedPath), name)
    });
    setMode("");
  }

  function stageCreate(edit: PendingEdit) {
    if (!onStageEdit) {
      return;
    }
    onStageEdit(edit);
    setMode("");
  }

  const hasEditActions = canCreate || canRename;
  const menuItems: ActionMenuItem[] = hasEditActions
    ? [
        ...(readerUrl
          ? [
              {
                label: "Reader",
                onSelect: () => {
                  if (onOpenReader) {
                    onOpenReader();
                  } else if (typeof window !== "undefined") {
                    window.location.assign(readerUrl);
                  }
                },
                phoneOnly: true
              }
            ]
          : []),
        ...(onOpenPolicy ? [{ label: "Folder policy", onSelect: onOpenPolicy, phoneOnly: true }] : []),
        ...(onOpenHistory ? [{ label: "History", onSelect: onOpenHistory, phoneOnly: true }] : []),
        ...(canCreate
          ? [
              { label: "New file", onSelect: () => setMode("new-file") },
              { label: "New folder", onSelect: () => setMode("new-folder") }
            ]
          : []),
        ...(canRename
          ? [
              {
                label: "Rename",
                disabled: !canModifySelectedPath,
                onSelect: () => setMode("rename"),
                title: modifyDisabledTitle
              },
              ...copyMoveMenuItems(
                copyMove,
                { path: selectedPath, isDirectory: true },
                {
                  canModifySource: canModifySelectedPath,
                  disabledTitle: TOP_LEVEL_SLICE_FOLDER_TITLE
                }
              ),
              {
                label: "Delete",
                disabled: !canModifySelectedPath,
                onSelect: () => setConfirmDelete(true),
                title: modifyDisabledTitle,
                tone: "danger" as const
              }
            ]
          : [])
      ]
    : [];

  const ownMenu =
    menuItems.length > 0 ? (
      <ActionMenu items={menuItems} label="Directory actions" />
    ) : null;
  const rightActions = actions !== undefined ? actions : ownMenu;
  const hideActionOnPhone = hasEditActions && actions === undefined ? "max-sm:hidden" : "";
  const readerButton = readerUrl ? (
    <a
      className={buttonClassName({
        className: cn("min-h-8 px-2 py-1.5 font-medium", hideActionOnPhone),
        size: "sm",
        variant: "ghost"
      })}
      href={readerUrl}
      onClick={(event) => {
        if (
          !onOpenReader ||
          event.defaultPrevented ||
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        ) {
          return;
        }
        event.preventDefault();
        onOpenReader();
      }}
      title="Open distraction-free reader view"
    >
      Reader
    </a>
  ) : null;
  const policyButton = onOpenPolicy ? (
    <Button
      className={cn("min-h-8 px-2 py-1.5 font-medium", hideActionOnPhone)}
      onClick={onOpenPolicy}
      size="sm"
      title="Owners, checks, automations, and secrets for this folder"
      variant="ghost"
    >
      Policy
    </Button>
  ) : null;
  const historyButton = onOpenHistory ? (
    <Button
      className={cn("min-h-8 px-2 py-1.5 font-medium", hideActionOnPhone)}
      onClick={onOpenHistory}
      size="sm"
      variant="ghost"
    >
      History
    </Button>
  ) : null;
  const Heading = headingAs;

  return (
    <div className={cn("border-b border-slate-200 dark:border-zinc-800 px-3 py-2 sm:px-4 sm:py-2.5", selectedPath && mode === "" && foldedOnPhone)}>
      <div className="flex flex-wrap items-center justify-between gap-1">
        <div className="min-w-0 flex-[1_1_5rem]">
          <Heading
            className="[overflow-wrap:anywhere] text-sm font-semibold text-zinc-950 dark:text-zinc-50"
            title={compact ? `Commit ${commitId}` : undefined}
          >
            {selectedPath || "Slice root"}
          </Heading>
          {compact ? null : (
            <p className="mt-1 hidden text-xs text-slate-500 dark:text-zinc-400 sm:block">
              Commit{" "}
              <span className="font-mono text-slate-700 dark:text-zinc-300" title={commitId}>
                {shortHash(commitId)}
              </span>
            </p>
          )}
        </div>
        {readerButton || policyButton || historyButton || rightActions ? (
          <div className="flex max-w-full flex-wrap items-center gap-0.5">
            {readerButton}
            {policyButton}
            {historyButton}
            {rightActions}
          </div>
        ) : null}
      </div>
      <ConfirmDialog
        confirmLabel="Stage delete"
        message={
          <>
            This stages deletion of the folder{" "}
            <code className="font-mono text-xs">{selectedPath}</code> and its contents into your
            draft changeset. Nothing changes on main until you submit.
          </>
        }
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => {
          onStageEdit?.({ kind: "delete", path: selectedPath });
          setConfirmDelete(false);
        }}
        open={confirmDelete}
        title={`Delete ${selectedPath}?`}
        tone="danger"
      />
      {children}
      {actions === undefined && mode === "rename" && canModifySelectedPath ? (
        <div className="mt-3">
          <InlineRenameForm
            directoryPath={parentRepositoryPath(selectedPath)}
            onCancel={() => setMode("")}
            onSave={stageRename}
            originalName={repositoryPathName(selectedPath)}
          />
        </div>
      ) : null}
      {actions === undefined && mode === "new-file" && canCreate ? (
        <NewFileForm
          directoryPath={targetCreateDir}
          onCancel={() => setMode("")}
          onCreate={stageCreate}
        />
      ) : null}
      {actions === undefined && mode === "new-folder" && canCreate ? (
        <NewFolderForm
          directoryPath={targetCreateDir}
          onCancel={() => setMode("")}
          onCreate={stageCreate}
        />
      ) : null}
    </div>
  );
}

export { canModifyPath } from "../../components/source/sourceUtils";

export function joinRepositoryPath(...parts: string[]) {
  return "/" + parts.filter(Boolean).join("/");
}