import type { CodeIntelOccurrence } from "../../api/types";

export const CODE_INTEL_TOKEN_CLASS =
  "cursor-pointer rounded-[2px] decoration-sky-500/80 underline-offset-2 transition-colors hover:bg-sky-500/10 hover:underline dark:hover:bg-sky-400/15";

const IDENTIFIER_CHAR_RE = /[A-Za-z0-9_$]/;
const IDENTIFIER_START_RE = /[A-Za-z_$]/;
const IDENTIFIER_GLOBAL_RE = /[A-Za-z_$][A-Za-z0-9_$]*/g;

// Common language keywords that are rarely useful jump targets in plain diff lines
// (in SourceCodeViewer, SCIP occurrences take precedence anyway).
const DIFF_IGNORED_KEYWORDS = new Set([
  "as",
  "async",
  "await",
  "bool",
  "break",
  "case",
  "catch",
  "chan",
  "class",
  "const",
  "continue",
  "def",
  "default",
  "defer",
  "do",
  "elif",
  "else",
  "enum",
  "export",
  "extends",
  "fallthrough",
  "false",
  "finally",
  "fn",
  "for",
  "from",
  "func",
  "function",
  "go",
  "goto",
  "if",
  "impl",
  "implements",
  "import",
  "in",
  "interface",
  "let",
  "loop",
  "map",
  "match",
  "mod",
  "mut",
  "new",
  "nil",
  "none",
  "None",
  "null",
  "of",
  "package",
  "pass",
  "private",
  "protected",
  "pub",
  "public",
  "raise",
  "range",
  "readonly",
  "return",
  "select",
  "self",
  "static",
  "struct",
  "super",
  "switch",
  "this",
  "throw",
  "trait",
  "true",
  "True",
  "try",
  "type",
  "typeof",
  "undefined",
  "use",
  "var",
  "void",
  "where",
  "while",
  "with",
  "yield"
]);

export interface DiffLineSegment {
  col: number;
  isIdentifier: boolean;
  text: string;
}

export interface ClickedCodeSymbol {
  col: number;
  line: number;
  rect: {
    bottom: number;
    height: number;
    left: number;
    right: number;
    top: number;
    width: number;
  };
  symbolHint: string;
}

function escapeAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function toRectBox(rect: DOMRect | DOMRectReadOnly): ClickedCodeSymbol["rect"] {
  return {
    top: rect.top,
    left: rect.left,
    bottom: rect.bottom,
    right: rect.right,
    width: rect.width,
    height: rect.height
  };
}

export function indexOccurrencesByLine(
  occurrences: readonly CodeIntelOccurrence[] | undefined
): Map<number, CodeIntelOccurrence[]> {
  const byLine = new Map<number, CodeIntelOccurrence[]>();
  if (!occurrences?.length) {
    return byLine;
  }
  for (const occ of occurrences) {
    const startLine = occ.startLine ?? 0;
    const startCol = occ.startCol ?? 0;
    const endLine = occ.endLine ?? startLine;
    const endCol = occ.endCol ?? 0;
    if (startLine < 1 || startCol < 1 || endLine !== startLine || endCol <= startCol) {
      continue;
    }
    const list = byLine.get(startLine);
    if (list) {
      list.push(occ);
    } else {
      byLine.set(startLine, [occ]);
    }
  }
  for (const list of byLine.values()) {
    list.sort((a, b) => (a.startCol ?? 0) - (b.startCol ?? 0));
  }
  return byLine;
}

/**
 * Decorate Shiki-highlighted HTML (`<span class="line">...</span>`) with
 * clickable inline spans for known CodeIntel occurrences while preserving
 * syntax colors and valid HTML tag nesting.
 */
export function annotateHighlightedHtmlWithOccurrences(
  html: string,
  occurrences: readonly CodeIntelOccurrence[] | undefined
): string {
  if (!html || !occurrences?.length) {
    return html;
  }
  const byLine = indexOccurrencesByLine(occurrences);
  if (byLine.size === 0) {
    return html;
  }

  const lineOpenMarker = '<span class="line">';
  if (!html.includes(lineOpenMarker)) {
    return html;
  }

  let out = "";
  let cursor = 0;
  let lineNumber = 0;

  while (cursor < html.length) {
    const startIdx = html.indexOf(lineOpenMarker, cursor);
    if (startIdx === -1) {
      out += html.slice(cursor);
      break;
    }
    lineNumber += 1;
    out += html.slice(cursor, startIdx + lineOpenMarker.length);
    const innerStart = startIdx + lineOpenMarker.length;

    // Find the matching closing </span> for this <span class="line">.
    let depth = 1;
    let pos = innerStart;
    let innerEnd = html.length;
    while (pos < html.length && depth > 0) {
      const nextTag = html.indexOf("<", pos);
      if (nextTag === -1) {
        break;
      }
      const tagEnd = html.indexOf(">", nextTag);
      if (tagEnd === -1) {
        break;
      }
      if (html.startsWith("<span", nextTag)) {
        depth += 1;
      } else if (html.startsWith("</span>", nextTag)) {
        depth -= 1;
        if (depth === 0) {
          innerEnd = nextTag;
          break;
        }
      }
      pos = tagEnd + 1;
    }

    const innerHtml = html.slice(innerStart, innerEnd);
    const lineOccurrences = byLine.get(lineNumber);
    if (lineOccurrences?.length) {
      out += annotateLineInnerHtml(innerHtml, lineNumber, lineOccurrences);
    } else {
      out += innerHtml;
    }
    out += "</span>";
    cursor = innerEnd + "</span>".length;
  }

  return out;
}

interface TextRun {
  html: string;
  startCol: number;
  endCol: number;
}

function splitHtmlIntoCharUnits(textHtml: string, startCol: number): TextRun[] {
  const units: TextRun[] = [];
  let i = 0;
  let col = startCol;
  while (i < textHtml.length) {
    if (textHtml[i] === "&") {
      const semi = textHtml.indexOf(";", i + 1);
      if (semi !== -1 && semi - i <= 12) {
        units.push({ html: textHtml.slice(i, semi + 1), startCol: col, endCol: col + 1 });
        col += 1;
        i = semi + 1;
        continue;
      }
    }
    // Handle surrogate pairs as 1 UTF-16 or codepoint unit? SCIP/UTF-16 cols in JS match code units.
    units.push({ html: textHtml[i], startCol: col, endCol: col + 1 });
    col += 1;
    i += 1;
  }
  return units;
}

function annotateLineInnerHtml(
  innerHtml: string,
  lineNumber: number,
  rawOccurrences: readonly CodeIntelOccurrence[]
): string {
  // Remove overlapping occurrences so spans stay clean and deterministic.
  const occurrences: Array<{ startCol: number; endCol: number; symbol: string; precision: string }> = [];
  let lastEnd = 0;
  for (const occ of rawOccurrences) {
    const startCol = occ.startCol ?? 0;
    const endCol = occ.endCol ?? 0;
    if (startCol < lastEnd || endCol <= startCol) {
      continue;
    }
    occurrences.push({
      startCol,
      endCol,
      symbol: occ.symbol ?? "",
      precision: occ.precision ?? ""
    });
    lastEnd = endCol;
  }
  if (occurrences.length === 0) {
    return innerHtml;
  }

  let out = "";
  let pos = 0;
  let col = 1; // 1-based visible column
  let occIdx = 0;

  while (pos < innerHtml.length) {
    if (innerHtml[pos] === "<") {
      const close = innerHtml.indexOf(">", pos);
      if (close === -1) {
        out += innerHtml.slice(pos);
        break;
      }
      out += innerHtml.slice(pos, close + 1);
      pos = close + 1;
      continue;
    }

    const nextTag = innerHtml.indexOf("<", pos);
    const textSlice = nextTag === -1 ? innerHtml.slice(pos) : innerHtml.slice(pos, nextTag);
    pos = nextTag === -1 ? innerHtml.length : nextTag;

    const units = splitHtmlIntoCharUnits(textSlice, col);
    if (units.length === 0) {
      continue;
    }
    const sliceEndCol = col + units.length;

    let unitCursor = 0;
    while (unitCursor < units.length) {
      const currentCol = units[unitCursor].startCol;
      while (occIdx < occurrences.length && occurrences[occIdx].endCol <= currentCol) {
        occIdx += 1;
      }
      const occ = occurrences[occIdx];
      if (!occ || occ.startCol >= sliceEndCol) {
        // Remaining text in this segment has no occurrence overlap.
        for (let k = unitCursor; k < units.length; k += 1) {
          out += units[k].html;
        }
        break;
      }
      if (currentCol < occ.startCol) {
        const plainUntil = Math.min(occ.startCol, sliceEndCol);
        while (unitCursor < units.length && units[unitCursor].startCol < plainUntil) {
          out += units[unitCursor].html;
          unitCursor += 1;
        }
        continue;
      }
      // Inside [occ.startCol, occ.endCol): wrap this portion inside the current HTML text node.
      const matchUntil = Math.min(occ.endCol, sliceEndCol);
      let chunk = "";
      while (unitCursor < units.length && units[unitCursor].startCol < matchUntil) {
        chunk += units[unitCursor].html;
        unitCursor += 1;
      }
      if (chunk) {
        const attrs = [
          `class="${CODE_INTEL_TOKEN_CLASS}"`,
          `data-ci-line="${lineNumber}"`,
          `data-ci-col="${occ.startCol}"`,
          occ.symbol ? `data-ci-symbol="${escapeAttr(occ.symbol)}"` : "",
          occ.precision ? `data-ci-precision="${escapeAttr(occ.precision)}"` : ""
        ]
          .filter(Boolean)
          .join(" ");
        out += `<span ${attrs}>${chunk}</span>`;
      }
    }

    col = sliceEndCol;
  }

  return out;
}

/**
 * Given a source line and a 1-based column, find the identifier covering that column.
 */
export function extractIdentifierAtColumn(
  lineText: string,
  col1Based: number
): { col: number; text: string } | null {
  if (!lineText || col1Based < 1) {
    return null;
  }
  const idx = Math.min(Math.max(0, col1Based - 1), lineText.length - 1);
  let probe = idx;
  if (!IDENTIFIER_CHAR_RE.test(lineText[probe] ?? "")) {
    // Also check immediately preceding char when caret lands at the right edge of a token.
    if (probe > 0 && IDENTIFIER_CHAR_RE.test(lineText[probe - 1] ?? "")) {
      probe -= 1;
    } else {
      return null;
    }
  }
  let start = probe;
  while (start > 0 && IDENTIFIER_CHAR_RE.test(lineText[start - 1] ?? "")) {
    start -= 1;
  }
  let end = probe + 1;
  while (end < lineText.length && IDENTIFIER_CHAR_RE.test(lineText[end] ?? "")) {
    end += 1;
  }
  const text = lineText.slice(start, end);
  if (!text || !IDENTIFIER_START_RE.test(text[0])) {
    return null;
  }
  return { col: start + 1, text };
}

/**
 * Tokenize a diff line's source content into clickable identifier spans + plain text.
 */
export function tokenizeDiffLineIdentifiers(content: string): DiffLineSegment[] {
  if (!content) {
    return [];
  }
  const segments: DiffLineSegment[] = [];
  let lastIndex = 0;
  IDENTIFIER_GLOBAL_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = IDENTIFIER_GLOBAL_RE.exec(content)) !== null) {
    const token = match[0];
    const start = match.index;
    if (start > lastIndex) {
      segments.push({
        col: lastIndex + 1,
        isIdentifier: false,
        text: content.slice(lastIndex, start)
      });
    }
    const clickable = token.length >= 2 && !DIFF_IGNORED_KEYWORDS.has(token);
    segments.push({
      col: start + 1,
      isIdentifier: clickable,
      text: token
    });
    lastIndex = start + token.length;
  }
  if (lastIndex < content.length) {
    segments.push({
      col: lastIndex + 1,
      isIdentifier: false,
      text: content.slice(lastIndex)
    });
  }
  return segments;
}

function caretTextOffset(
  lineEl: HTMLElement,
  clientX: number,
  clientY: number
): number | null {
  if (typeof document === "undefined") {
    return null;
  }
  let targetNode: Node | null = null;
  let targetOffset = 0;

  const doc = document as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offset: number; offsetNode: Node } | null;
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
  };

  if (typeof doc.caretPositionFromPoint === "function") {
    const pos = doc.caretPositionFromPoint(clientX, clientY);
    if (pos) {
      targetNode = pos.offsetNode;
      targetOffset = pos.offset;
    }
  } else if (typeof doc.caretRangeFromPoint === "function") {
    const range = doc.caretRangeFromPoint(clientX, clientY);
    if (range) {
      targetNode = range.startContainer;
      targetOffset = range.startOffset;
    }
  }

  if (!targetNode || !lineEl.contains(targetNode)) {
    return null;
  }

  const walker = document.createTreeWalker(lineEl, NodeFilter.SHOW_TEXT);
  let total = 0;
  let node = walker.nextNode();
  while (node) {
    if (node === targetNode) {
      return total + targetOffset;
    }
    total += node.textContent?.length ?? 0;
    node = walker.nextNode();
  }
  return null;
}

function elementTextOffsetInLine(lineEl: HTMLElement, targetEl: HTMLElement): number {
  const walker = document.createTreeWalker(lineEl, NodeFilter.SHOW_TEXT);
  let total = 0;
  let node = walker.nextNode();
  while (node) {
    if (targetEl.contains(node)) {
      return total;
    }
    total += node.textContent?.length ?? 0;
    node = walker.nextNode();
  }
  return 0;
}

/**
 * Determine which symbol (1-based line, col, hint, and bounding rect) was
 * clicked inside SourceCodeViewer's code container. Returns null if the user
 * dragged a text selection or clicked non-identifier whitespace/punctuation.
 */
export function detectClickedSymbolInCode(
  event: {
    clientX: number;
    clientY: number;
    target: EventTarget | null;
  },
  code: string,
  occurrencesByLine: Map<number, CodeIntelOccurrence[]>
): ClickedCodeSymbol | null {
  if (typeof window !== "undefined") {
    const selectedText = window.getSelection?.()?.toString().trim() ?? "";
    if (selectedText.length > 0) {
      return null;
    }
  }

  const targetEl = event.target instanceof HTMLElement ? event.target : null;
  if (!targetEl) {
    return null;
  }

  // Fast path: clicked an occurrence-annotated token span.
  const ciToken = targetEl.closest<HTMLElement>("[data-ci-line][data-ci-col]");
  if (ciToken) {
    const line = Number(ciToken.dataset.ciLine);
    const col = Number(ciToken.dataset.ciCol);
    if (Number.isFinite(line) && line >= 1 && Number.isFinite(col) && col >= 1) {
      const textHint = ciToken.textContent?.trim() ?? "";
      return {
        line,
        col,
        symbolHint: textHint || ciToken.dataset.ciSymbol || "",
        rect: toRectBox(ciToken.getBoundingClientRect())
      };
    }
  }

  // Fallback path: clicked inside a Shiki `<span class="line">` (even when
  // occurrences are still loading or not returned for this line).
  const lineEl = targetEl.closest<HTMLElement>("code > span.line");
  if (!lineEl || !lineEl.parentElement) {
    return null;
  }
  const lineElements = Array.from(lineEl.parentElement.children).filter(
    (child) => child.tagName === "SPAN" && child.classList.contains("line")
  );
  const lineIndex = lineElements.indexOf(lineEl);
  if (lineIndex === -1) {
    return null;
  }
  const lineNumber = lineIndex + 1;
  const lines = code.split(/\r\n|\r|\n/);
  const lineText = lines[lineIndex] ?? lineEl.textContent ?? "";

  let offset0 = caretTextOffset(lineEl, event.clientX, event.clientY);
  if (offset0 === null && targetEl !== lineEl) {
    const baseOffset = elementTextOffsetInLine(lineEl, targetEl);
    const tokenText = targetEl.textContent ?? "";
    const leadingSpaces = tokenText.length - tokenText.trimStart().length;
    offset0 = baseOffset + leadingSpaces;
  }
  if (offset0 === null) {
    return null;
  }

  const col1 = offset0 + 1;
  const lineOccs = occurrencesByLine.get(lineNumber);
  if (lineOccs) {
    const hit = lineOccs.find(
      (occ) => (occ.startCol ?? 0) <= col1 && col1 < (occ.endCol ?? 0)
    );
    if (hit && hit.startCol) {
      const textHint = lineText.slice(hit.startCol - 1, (hit.endCol ?? hit.startCol) - 1).trim();
      return {
        line: lineNumber,
        col: hit.startCol,
        symbolHint: textHint || hit.symbol || "",
        rect: toRectBox(targetEl.getBoundingClientRect())
      };
    }
  }

  const ident = extractIdentifierAtColumn(lineText, col1);
  if (!ident || ident.text.length < 2 || DIFF_IGNORED_KEYWORDS.has(ident.text)) {
    return null;
  }

  const rect = targetEl.getBoundingClientRect();
  return {
    line: lineNumber,
    col: ident.col,
    symbolHint: ident.text,
    rect:
      rect.width > 0 || rect.height > 0
        ? toRectBox(rect)
        : {
            top: event.clientY,
            left: event.clientX,
            bottom: event.clientY + 18,
            right: event.clientX + 80,
            width: 80,
            height: 18
          }
  };
}
