import type { FileChangeKind } from "../../components/diff/parseDiff";

export type FileVersionSide = "original" | "changed";

export interface FileVersionTarget {
  /** The file's path in the diff, with or without a leading slash. */
  path: string;
  /** The path before a rename. */
  oldPath?: string;
  changeKind?: FileChangeKind;
}

/** Which sides a file has: an added file has no original, a deleted one no changed version. */
export function fileVersionSides(changeKind: FileChangeKind | undefined) {
  return {
    original: changeKind !== "added",
    changed: changeKind !== "deleted"
  };
}
