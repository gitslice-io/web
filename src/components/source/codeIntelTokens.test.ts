import { describe, expect, it } from "vitest";

import {
  annotateHighlightedHtmlWithOccurrences,
  extractIdentifierAtColumn,
  tokenizeDiffLineIdentifiers
} from "./codeIntelTokens";

describe("annotateHighlightedHtmlWithOccurrences", () => {
  it("wraps exact 1-based column spans inside Shiki HTML while preserving syntax spans and HTML entities", () => {
    const shikiHtml =
      '<pre class="shiki"><code>' +
      '<span class="line"><span style="color:#d73a49">func</span><span> Handle&lt;T&gt;(req Request) {</span></span>\n' +
      '<span class="line"><span>  return process(req)</span></span>' +
      "</code></pre>";

    const annotated = annotateHighlightedHtmlWithOccurrences(shikiHtml, [
      // Line 1: "Handle" starts at col 6, ends at col 12 (exclusive)
      {
        startLine: 1,
        startCol: 6,
        endLine: 1,
        endCol: 12,
        symbol: "scip-go Handle",
        precision: "precise"
      },
      // Line 1: "Request" starts at col 20 (after "func Handle<T>(req ") and ends at col 27
      {
        startLine: 1,
        startCol: 20,
        endLine: 1,
        endCol: 27,
        symbol: "scip-go Request",
        precision: "precise"
      },
      // Line 2: "process" starts at col 10, ends at col 17
      {
        startLine: 2,
        startCol: 10,
        endLine: 2,
        endCol: 17,
        symbol: "scip-go process",
        precision: "precise_mapped"
      }
    ]);

    const matches = Array.from(
      annotated.matchAll(
        /<span[^>]*data-ci-line="(\d+)"[^>]*data-ci-col="(\d+)"[^>]*data-ci-symbol="([^"]*)"[^>]*data-ci-precision="([^"]*)"[^>]*>([^<]*)<\/span>/g
      )
    ).map((m) => ({
      line: m[1],
      col: m[2],
      symbol: m[3],
      precision: m[4],
      text: m[5]
    }));

    expect(matches).toEqual([
      { text: "Handle", line: "1", col: "6", symbol: "scip-go Handle", precision: "precise" },
      { text: "Request", line: "1", col: "20", symbol: "scip-go Request", precision: "precise" },
      { text: "process", line: "2", col: "10", symbol: "scip-go process", precision: "precise_mapped" }
    ]);

    // Stripping HTML tags leaves the exact original source text intact.
    const plain = annotated
      .replace(/<[^>]+>/g, "")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">");
    expect(plain).toBe("func Handle<T>(req Request) {\n  return process(req)");
  });

  it("skips overlapping occurrences cleanly without duplicating characters", () => {
    const shikiHtml = '<pre><code><span class="line"><span>fooBar()</span></span></code></pre>';
    const annotated = annotateHighlightedHtmlWithOccurrences(shikiHtml, [
      { startLine: 1, startCol: 1, endLine: 1, endCol: 7, symbol: "fooBar", precision: "precise" },
      { startLine: 1, startCol: 4, endLine: 1, endCol: 7, symbol: "Bar", precision: "heuristic" }
    ]);

    expect(annotated.replace(/<[^>]+>/g, "")).toBe("fooBar()");
    expect(annotated.match(/data-ci-line=/g)).toHaveLength(1);
  });
});

describe("extractIdentifierAtColumn & tokenizeDiffLineIdentifiers", () => {
  it("extracts the identifier covering a 1-based column", () => {
    expect(extractIdentifierAtColumn("  res := svc.ResolveSymbol(ctx)", 16)).toEqual({
      col: 14,
      text: "ResolveSymbol"
    });
    expect(extractIdentifierAtColumn("  res := svc.ResolveSymbol(ctx)", 9)).toBeNull();
  });

  it("tokenizes diff code lines with exact 1-based columns and skips keywords", () => {
    const segs = tokenizeDiffLineIdentifiers("return svc.ResolveSymbol(ctx)");
    const clickable = segs.filter((s) => s.isIdentifier);
    expect(clickable).toEqual([
      { col: 8, isIdentifier: true, text: "svc" },
      { col: 12, isIdentifier: true, text: "ResolveSymbol" },
      { col: 26, isIdentifier: true, text: "ctx" }
    ]);
    expect(segs.map((s) => s.text).join("")).toBe("return svc.ResolveSymbol(ctx)");
  });
});
