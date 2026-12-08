import { Fragment, useMemo } from "react";

import type { CodeIntelLocation, SliceRef } from "../../api/types";
import {
  CODE_INTEL_TOKEN_CLASS,
  tokenizeDiffLineIdentifiers
} from "../source/codeIntelTokens";
import type { SymbolPopoverAnchor } from "../source/SymbolPopover";

export interface DiffCodeIntelConfig {
  changedTreeId?: string;
  changesetId?: string;
  commitId?: string;
  onOpenLocation?(location: CodeIntelLocation): void;
  originalTreeId?: string;
  patchsetId?: string;
  slice?: SliceRef;
}

export interface DiffSymbolSelection {
  col: number;
  line: number;
  metaKey: boolean;
  path: string;
  rect: SymbolPopoverAnchor["rect"];
  side: "new" | "old";
  symbolHint: string;
}

export function InteractiveDiffCodeLine({
  content,
  lineNumber,
  onSymbolClick,
  path,
  prefix = "",
  side
}: {
  content: string;
  lineNumber: number;
  onSymbolClick(selection: DiffSymbolSelection): void;
  path: string;
  prefix?: string;
  side: "new" | "old";
}) {
  const segments = useMemo(() => tokenizeDiffLineIdentifiers(content), [content]);

  if (segments.length === 0) {
    return <>{prefix || " "}</>;
  }

  return (
    <>
      {prefix}
      {segments.map((seg, idx) =>
        seg.isIdentifier ? (
          <span
            className={CODE_INTEL_TOKEN_CLASS}
            data-ci-col={seg.col}
            data-ci-line={lineNumber}
            data-ci-side={side}
            data-ci-symbol={seg.text}
            key={`${idx}-${seg.col}`}
            onClick={(event) => {
              if (event.defaultPrevented || event.button !== 0 || event.altKey || event.shiftKey) {
                return;
              }
              if (
                typeof window !== "undefined" &&
                (window.getSelection?.()?.toString().trim().length ?? 0) > 0
              ) {
                return;
              }
              event.stopPropagation();
              const isDirectJump = event.metaKey || event.ctrlKey;
              if (isDirectJump) {
                event.preventDefault();
              }
              const box = event.currentTarget.getBoundingClientRect();
              onSymbolClick({
                col: seg.col,
                line: lineNumber,
                metaKey: isDirectJump,
                path,
                rect: {
                  top: box.top,
                  left: box.left,
                  bottom: box.bottom,
                  right: box.right,
                  width: box.width,
                  height: box.height
                },
                side,
                symbolHint: seg.text
              });
            }}
          >
            {seg.text}
          </span>
        ) : (
          <Fragment key={`${idx}-${seg.col}`}>{seg.text}</Fragment>
        )
      )}
    </>
  );
}
