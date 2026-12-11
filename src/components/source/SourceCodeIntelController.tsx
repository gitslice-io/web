import { QueryClientContext, useQuery } from "@tanstack/react-query";
import { useContext, useEffect, type MutableRefObject } from "react";

import type {
  CodeIntelLocation,
  GetFileCodeIntelResponse,
  SliceRef
} from "../../api/types";
import { useApi } from "../../api/useApi";
import { AppAuthContext } from "../../auth/AppAuthProvider";
import { fileCodeIntelQuery, resolveSymbolQuery } from "../../queries/codeintel";
import type { ClickedCodeSymbol } from "./codeIntelTokens";
import { SymbolPopover, type SymbolPopoverAnchor } from "./SymbolPopover";

export interface SourceCodeIntelControllerProps {
  anchor: SymbolPopoverAnchor | null;
  changesetId?: string;
  commitId: string;
  directJumpRef: MutableRefObject<((clicked: ClickedCodeSymbol) => void) | null>;
  onClosePopover(): void;
  onFileIntelChange(data: GetFileCodeIntelResponse | null): void;
  onJumpToLocation(location: CodeIntelLocation): void;
  onOpenPopover(anchor: SymbolPopoverAnchor): void;
  patchsetId?: string;
  path: string;
  rootTreeId?: string;
  slice: SliceRef;
}

export function SourceCodeIntelController({
  anchor,
  changesetId,
  commitId,
  directJumpRef,
  onClosePopover,
  onFileIntelChange,
  onJumpToLocation,
  onOpenPopover,
  patchsetId,
  path,
  rootTreeId,
  slice
}: SourceCodeIntelControllerProps) {
  const api = useApi();
  const auth = useContext(AppAuthContext);
  const queryClient = useContext(QueryClientContext);
  const isLoaded = Boolean(auth?.isLoaded);

  const fileIntelQuery = useQuery({
    ...fileCodeIntelQuery(api, {
      changesetId,
      commitId,
      patchsetId,
      path,
      rootTreeId,
      slice
    }),
    enabled: Boolean(typeof window !== "undefined" && isLoaded && path && slice.account && slice.slice)
  });

  useEffect(() => {
    onFileIntelChange(fileIntelQuery.data ?? null);
  }, [fileIntelQuery.data, onFileIntelChange]);

  const symbolQuery = useQuery({
    ...resolveSymbolQuery(api, {
      changesetId,
      col: anchor?.col ?? 1,
      commitId,
      line: anchor?.line ?? 1,
      patchsetId,
      path,
      rootTreeId,
      slice,
      symbolHint: anchor?.symbolHint
    }),
    enabled: Boolean(anchor && typeof window !== "undefined" && isLoaded)
  });

  useEffect(() => {
    let active = true;
    let jumpSeq = 0;
    directJumpRef.current = (clicked: ClickedCodeSymbol) => {
      if (!queryClient || !isLoaded) {
        onOpenPopover(clicked);
        return;
      }
      const seq = ++jumpSeq;
      void queryClient
        .fetchQuery(
          resolveSymbolQuery(api, {
            changesetId,
            col: clicked.col,
            commitId,
            line: clicked.line,
            patchsetId,
            path,
            rootTreeId,
            slice,
            symbolHint: clicked.symbolHint
          })
        )
        .then((result) => {
          if (!active || seq !== jumpSeq) {
            return;
          }
          const primary = result?.definitions?.[0];
          if (primary?.path) {
            onJumpToLocation(primary);
            return;
          }
          onOpenPopover(clicked);
        })
        .catch(() => {
          if (!active || seq !== jumpSeq) {
            return;
          }
          onOpenPopover(clicked);
        });
    };
    return () => {
      active = false;
      directJumpRef.current = null;
    };
  }, [
    api,
    changesetId,
    commitId,
    directJumpRef,
    isLoaded,
    onJumpToLocation,
    onOpenPopover,
    patchsetId,
    path,
    queryClient,
    rootTreeId,
    slice
  ]);

  const pathPrefix =
    slice.account && slice.slice ? `/${slice.account}/${slice.slice}/` : undefined;

  return (
    <SymbolPopover
      anchor={anchor}
      data={symbolQuery.data}
      error={symbolQuery.error}
      isLoading={symbolQuery.isPending}
      onClose={onClosePopover}
      onJumpToLocation={onJumpToLocation}
      pathPrefix={pathPrefix}
    />
  );
}
