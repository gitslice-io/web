import type { FileEdit, Patchset } from "../../api/types";
import {
  diffFileId,
  parseDiff,
  type DiffFile,
  type FileChangeKind
} from "../../components/diff/parseDiff";
export { changedPathsForDiff } from "../../lib/patchsets";

export function samePath(a: string, b: string) {
  return a.replace(/^\/+/, "") === b.replace(/^\/+/, "");
}

export function fileMetadataForPath(
  path: string,
  from?: Patchset,
  to?: Patchset
): { changeKind?: FileChangeKind; oldPath?: string } {
  const edit =
    findEditForPath(to?.fileEdits, path) ??
    findEditForPath(from?.fileEdits, path);
  if (!edit) {
    return {};
  }

  return {
    changeKind: changeKindForEdit(edit),
    oldPath:
      edit.op === "rename" && edit.path === path ? edit.oldPath : undefined
  };
}

function findEditForPath(edits: FileEdit[] | undefined, path: string) {
  return edits?.find((edit) => edit.path === path || edit.oldPath === path);
}

function changeKindForEdit(edit: FileEdit): FileChangeKind | undefined {
  switch (edit.op) {
    case "delete":
      return "deleted";
    case "rename":
      return "renamed";
    default:
      return undefined;
  }
}

export function diffFileForResponse(
  path: string,
  metadataKind: FileChangeKind | undefined,
  diff: string | undefined
): DiffFile {
  const parsed = parseDiff(diff ?? "", [path])[0];
  return normalizeParsedDiffFile(path, metadataKind, parsed);
}

export function diffFilesForResponse(
  paths: readonly string[],
  metadataByPath: ReadonlyMap<string, { changeKind?: FileChangeKind }>,
  diff: string | undefined
): Map<string, DiffFile> {
  const parsedList = parseDiff(diff ?? "", [...paths]);
  const parsedByNormPath = new Map<string, DiffFile>();
  for (const file of parsedList) {
    parsedByNormPath.set(file.path.replace(/^\/+/, ""), file);
  }
  const result = new Map<string, DiffFile>();
  for (const path of paths) {
    const parsed = parsedByNormPath.get(path.replace(/^\/+/, ""));
    result.set(
      path,
      normalizeParsedDiffFile(path, metadataByPath.get(path)?.changeKind, parsed)
    );
  }
  return result;
}

function normalizeParsedDiffFile(
  path: string,
  metadataKind: FileChangeKind | undefined,
  parsed: DiffFile | undefined
): DiffFile {
  if (!parsed) {
    return {
      additions: 0,
      changeKind: metadataKind ?? "modified",
      deletions: 0,
      id: diffFileId(path),
      lines: [],
      path,
      rows: []
    };
  }

  return {
    ...parsed,
    changeKind: parsed.changeKind,
    id: diffFileId(path),
    path
  };
}
