import { queryOptions } from "@tanstack/react-query";

import {
  isNotFoundError,
  isPermissionDeniedError,
  isUnauthenticatedError,
  isUnimplementedError
} from "../api/rpcError";
import type {
  AnalyzeChangesetImpactResponse,
  CodeIntelIndex,
  GetFileCodeIntelResponse,
  ResolveSymbolResponse,
  SliceRef
} from "../api/types";
import type { ApiClient } from "../api/useApi";

export interface CodeIntelDraftContext {
  changesetId?: string;
  patchsetId?: string;
  rootTreeId?: string;
}

export interface FileCodeIntelParams extends CodeIntelDraftContext {
  commitId?: string;
  path: string;
  slice?: SliceRef;
}

export interface ResolveSymbolParams extends CodeIntelDraftContext {
  col: number;
  commitId?: string;
  line: number;
  path: string;
  referenceLimit?: number;
  slice?: SliceRef;
  symbolHint?: string;
}

function refParts(ref: SliceRef | undefined) {
  return [ref?.account ?? "", ref?.slice ?? ""] as const;
}

function isGracefulNoOpError(error: unknown): boolean {
  return (
    isUnimplementedError(error) ||
    isNotFoundError(error) ||
    isUnauthenticatedError(error) ||
    isPermissionDeniedError(error)
  );
}

export function fileCodeIntelQueryKey(params: FileCodeIntelParams) {
  return [
    "codeIntel",
    "file",
    ...refParts(params.slice),
    params.commitId ?? "",
    params.path,
    params.changesetId ?? "",
    params.patchsetId ?? "",
    params.rootTreeId ?? ""
  ] as const;
}

export function resolveSymbolQueryKey(params: ResolveSymbolParams) {
  return [
    "codeIntel",
    "symbol",
    ...refParts(params.slice),
    params.commitId ?? "",
    params.path,
    params.line,
    params.col,
    params.symbolHint ?? "",
    params.changesetId ?? "",
    params.patchsetId ?? "",
    params.rootTreeId ?? "",
    params.referenceLimit ?? 100
  ] as const;
}

export function codeIntelIndexesQueryKey(ref: SliceRef | undefined, commitId = "", limit = 20) {
  return ["codeIntel", "indexes", ...refParts(ref), commitId, limit] as const;
}

export function fileCodeIntelQuery(
  api: Partial<Pick<ApiClient, "getFileCodeIntel">>,
  params: FileCodeIntelParams
) {
  return queryOptions({
    queryKey: fileCodeIntelQueryKey(params),
    queryFn: async ({ signal }): Promise<GetFileCodeIntelResponse | null> => {
      if (typeof api.getFileCodeIntel !== "function") {
        return null;
      }
      try {
        return await api.getFileCodeIntel(
          {
            changesetId: params.changesetId || undefined,
            commitId: params.commitId || undefined,
            patchsetId: params.patchsetId || undefined,
            path: params.path,
            rootTreeId: params.rootTreeId || undefined,
            slice: params.slice
          },
          signal
        );
      } catch (error) {
        if (isGracefulNoOpError(error)) {
          return null;
        }
        throw error;
      }
    },
    retry: false,
    staleTime: Infinity
  });
}

export function resolveSymbolQuery(
  api: Partial<Pick<ApiClient, "resolveSymbol">>,
  params: ResolveSymbolParams
) {
  return queryOptions({
    queryKey: resolveSymbolQueryKey(params),
    queryFn: async ({ signal }): Promise<ResolveSymbolResponse | null> => {
      if (typeof api.resolveSymbol !== "function") {
        return null;
      }
      try {
        return await api.resolveSymbol(
          {
            changesetId: params.changesetId || undefined,
            col: params.col,
            commitId: params.commitId || undefined,
            line: params.line,
            patchsetId: params.patchsetId || undefined,
            path: params.path,
            referenceLimit: params.referenceLimit ?? 100,
            rootTreeId: params.rootTreeId || undefined,
            slice: params.slice,
            symbolHint: params.symbolHint || undefined
          },
          signal
        );
      } catch (error) {
        if (isGracefulNoOpError(error)) {
          return null;
        }
        throw error;
      }
    },
    retry: false,
    staleTime: 5 * 60_000
  });
}

export function listCodeIntelIndexesQuery(
  api: Partial<Pick<ApiClient, "listCodeIntelIndexes">>,
  slice: SliceRef | undefined,
  commitId = "",
  limit = 20
) {
  return queryOptions({
    queryKey: codeIntelIndexesQueryKey(slice, commitId, limit),
    queryFn: async ({ signal }): Promise<CodeIntelIndex[]> => {
      if (typeof api.listCodeIntelIndexes !== "function" || !slice?.account || !slice?.slice) {
        return [];
      }
      try {
        const res = await api.listCodeIntelIndexes(
          {
            commitId: commitId || undefined,
            limit,
            slice
          },
          signal
        );
        return res.indexes ?? [];
      } catch (error) {
        if (isGracefulNoOpError(error)) {
          return [];
        }
        throw error;
      }
    },
    retry: false,
    staleTime: 60_000
  });
}

export interface ChangesetImpactParams {
  changesetId: string;
  includeOpenConflicts?: boolean;
  patchsetId?: string;
  viewerKey?: string;
}

export function changesetImpactQueryKey(params: ChangesetImpactParams) {
  return [
    "codeIntel",
    "impact",
    params.changesetId,
    params.patchsetId ?? "",
    params.includeOpenConflicts ? "conflicts" : "static",
    params.viewerKey ?? "anon"
  ] as const;
}

export function changesetImpactQuery(
  api: Partial<Pick<ApiClient, "analyzeChangesetImpact">>,
  params: ChangesetImpactParams
) {
  return queryOptions({
    queryKey: changesetImpactQueryKey(params),
    queryFn: async ({ signal }): Promise<AnalyzeChangesetImpactResponse | null> => {
      if (typeof api.analyzeChangesetImpact !== "function" || !params.changesetId) {
        return null;
      }
      try {
        return await api.analyzeChangesetImpact(
          {
            changesetId: params.changesetId,
            includeOpenConflicts: Boolean(params.includeOpenConflicts),
            includePreviews: false,
            maxChangedSymbols: 40,
            maxReferencesPerSymbol: 15,
            patchsetId: params.patchsetId || undefined
          },
          signal
        );
      } catch (error) {
        if (isGracefulNoOpError(error)) {
          return null;
        }
        throw error;
      }
    },
    retry: false,
    staleTime: 30_000
  });
}
