import type { TreeEntry } from "../../../api/types";

export const VISIBILITY_OPTIONS = ["private", "public"] as const;

export type VisibilityOption = (typeof VISIBILITY_OPTIONS)[number];

export type PathExistence = "existing-dir" | "existing-file" | "new-dir" | "unknown";

export type NamedTreeEntry = TreeEntry & { name: string };

export function isCheckableNewDirPath(raw: string): boolean {
  const trimmed = raw.trim();
  if (
    !trimmed ||
    !trimmed.startsWith("/") ||
    trimmed === "/" ||
    trimmed.endsWith("/") ||
    trimmed.includes("//") ||
    trimmed.includes("\0")
  ) {
    return false;
  }
  const segments = trimmed.split("/").filter(Boolean);
  return segments.length >= 2 && !segments.some((s) => s === "." || s === "..");
}

export function filterAndSortPathSuggestions(
  entries: readonly TreeEntry[] | undefined,
  partial: string
): NamedTreeEntry[] {
  const partialLower = partial.toLowerCase();

  return (entries ?? [])
    .filter((entry): entry is NamedTreeEntry => {
      if (!entry.name) {
        return false;
      }

      return (
        partialLower === "" ||
        entry.name.toLowerCase().startsWith(partialLower)
      );
    })
    .sort((left, right) => {
      const leftIsDirectory = left.kind === "ENTRY_KIND_DIRECTORY";
      const rightIsDirectory = right.kind === "ENTRY_KIND_DIRECTORY";

      if (leftIsDirectory !== rightIsDirectory) {
        return leftIsDirectory ? -1 : 1;
      }

      return left.name.localeCompare(right.name);
    })
    .slice(0, 8);
}

export function toVisibilityOption(value?: string): VisibilityOption {
  if (value === "private" || value === "public") {
    return value;
  }

  return "private";
}

export function validateIncludedPaths(paths: string[]) {
  const errors: string[] = [];
  const normalizedPaths = paths.map((path) => path.trim()).filter(Boolean);
  const seen = new Set<string>();

  if (paths.some((path) => !path.trim())) {
    errors.push("Included paths cannot be blank.");
  }

  if (normalizedPaths.length === 0) {
    errors.push("At least one included path is required.");
  }

  normalizedPaths.forEach((path) => {
    if (!path.startsWith("/")) {
      errors.push(`${path} must start with /.`);
    }

    if (path === "/") {
      errors.push("/ must include an account segment.");
    }

    if (path.length > 1 && path.endsWith("/")) {
      errors.push(`${path} must not end with /.`);
    }

    if (path.includes("//")) {
      errors.push(`${path} must not contain empty path segments.`);
    }

    if (path.includes("\0")) {
      errors.push(`${path} contains an invalid null character.`);
    }

    const segments = path.split("/").filter(Boolean);
    if (segments.some((segment) => segment === "." || segment === "..")) {
      errors.push(`${path} must not contain . or .. path segments.`);
    }

    if (segments.length === 1) {
      errors.push(
        `${path} must include a folder under /${segments[0]} (the account root is reserved for the home slice).`
      );
    }

    if (segments.length >= 2 && segments[1] === ".gitslice") {
      errors.push(`${path} cannot target account-root .gitslice configuration.`);
    }

    if (seen.has(path)) {
      errors.push(`${path} is duplicated.`);
    }

    seen.add(path);
  });

  return {
    errors: Array.from(new Set(errors)),
    paths: normalizedPaths
  };
}
