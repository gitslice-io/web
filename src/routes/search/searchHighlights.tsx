import type { ReactNode } from "react";

import type { SearchCodeMatch, SliceRef } from "../../api/types";

export interface FileMatchGroup {
  path: string;
  slice: SliceRef | undefined;
  matches: SearchCodeMatch[];
}

export function groupMatchesByFile(matches: readonly SearchCodeMatch[]): FileMatchGroup[] {
  const byPath = new Map<string, FileMatchGroup>();
  const groups: FileMatchGroup[] = [];
  for (const match of matches) {
    const filePath = match.path ?? "";
    if (!filePath) {
      continue;
    }
    let group = byPath.get(filePath);
    if (!group) {
      group = { path: filePath, slice: match.slice, matches: [] };
      byPath.set(filePath, group);
      groups.push(group);
    }
    if (!group.slice && match.slice) {
      group.slice = match.slice;
    }
    group.matches.push(match);
  }
  return groups;
}

export function splitFilePath(fullPath: string): { dir: string; name: string } {
  const idx = fullPath.lastIndexOf("/");
  if (idx < 0) {
    return { dir: "", name: fullPath };
  }
  return {
    dir: fullPath.slice(0, idx + 1),
    name: fullPath.slice(idx + 1)
  };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Reject patterns prone to catastrophic backtracking in JS's non-linear RegExp
// engine (the backend runs linear-time RE2): overly long patterns, backrefs,
// lookarounds, or nested quantifiers such as `(a+)+` or `(.*a){2,}`.
export function isSafeClientRegex(pattern: string): boolean {
  if (pattern.length > 200) {
    return false;
  }
  if (/\\[1-9]|\(\?[=!<]/.test(pattern)) {
    return false;
  }
  // Track parentheses nesting and reject any quantified group that itself
  // contains a quantifier or alternation with repeated tokens.
  const stack: Array<{ hasQuantifier: boolean; hasAlternation: boolean }> = [];
  let inCharClass = false;
  let escaped = false;
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === "\\") {
      escaped = true;
      continue;
    }
    if (inCharClass) {
      if (ch === "]") inCharClass = false;
      continue;
    }
    if (ch === "[") {
      inCharClass = true;
      continue;
    }
    if (ch === "(") {
      stack.push({ hasQuantifier: false, hasAlternation: false });
      continue;
    }
    if (ch === "|") {
      const top = stack[stack.length - 1];
      if (top) top.hasAlternation = true;
      continue;
    }
    if (ch === ")") {
      const closed = stack.pop();
      const next = pattern[i + 1];
      const quantified = next === "+" || next === "*" || next === "{";
      if (closed && quantified && (closed.hasQuantifier || closed.hasAlternation)) {
        return false;
      }
      const parent = stack[stack.length - 1];
      if (parent && closed && (closed.hasQuantifier || quantified)) {
        parent.hasQuantifier = true;
      }
      continue;
    }
    if (ch === "+" || ch === "*" || ch === "{") {
      const top = stack[stack.length - 1];
      if (top) top.hasQuantifier = true;
    }
  }
  return true;
}

// Highlight matched text safely as React nodes without innerHTML.
export function renderHighlightedSnippet(
  text: string,
  query: string,
  isRegex: boolean,
  caseSensitive: boolean
): ReactNode {
  if (!text || !query) {
    return text;
  }
  let matcher: RegExp | null = null;
  try {
    if (isRegex) {
      // Translate leading RE2 (?i) flag into JS RegExp "i" flag when present.
      let pattern = query;
      let ignoreCase = !caseSensitive;
      if (pattern.startsWith("(?i)")) {
        pattern = pattern.slice(4);
        ignoreCase = true;
      }
      if (!isSafeClientRegex(pattern)) {
        return text;
      }
      matcher = new RegExp(pattern, ignoreCase ? "gi" : "g");
    } else {
      matcher = new RegExp(escapeRegExp(query), caseSensitive ? "g" : "gi");
    }
  } catch {
    return text;
  }

  const parts: ReactNode[] = [];
  let lastIndex = 0;
  let matchCount = 0;
  for (const m of text.matchAll(matcher)) {
    const start = m.index ?? -1;
    const matched = m[0] ?? "";
    if (start < 0 || matched.length === 0) {
      break;
    }
    if (start > lastIndex) {
      parts.push(text.slice(lastIndex, start));
    }
    parts.push(
      <mark
        className="rounded-xs bg-amber-200/85 px-0.5 text-zinc-950 dark:bg-amber-500/35 dark:text-amber-100"
        key={`${start}-${matchCount}`}
      >
        {matched}
      </mark>
    );
    lastIndex = start + matched.length;
    matchCount++;
    if (matchCount >= 20) {
      break;
    }
  }
  if (matchCount === 0) {
    return text;
  }
  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

export function shortCommit(commitId: string | undefined): string {
  if (!commitId) {
    return "";
  }
  const clean = commitId.replace(/^sha256:/, "");
  return clean.slice(0, 8);
}
