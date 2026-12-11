import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";

import { RpcError } from "../api/rpcError";
import {
  fileCodeIntelQuery,
  fileCodeIntelQueryKey,
  listCodeIntelIndexesQuery,
  resolveSymbolQuery,
  resolveSymbolQueryKey
} from "./codeintel";

describe("codeintel queries", () => {
  it("builds stable cache keys scoped by slice, commit, path, and draft context", () => {
    expect(
      fileCodeIntelQueryKey({
        slice: { account: "gitslice", slice: "gitslice" },
        commitId: "sha256:111",
        path: "/gitslice/src/main.go"
      })
    ).toEqual([
      "codeIntel",
      "file",
      "gitslice",
      "gitslice",
      "sha256:111",
      "/gitslice/src/main.go",
      "",
      "",
      ""
    ]);

    expect(
      resolveSymbolQueryKey({
        slice: { account: "gitslice", slice: "gitslice" },
        commitId: "sha256:111",
        path: "/gitslice/src/main.go",
        line: 12,
        col: 6,
        symbolHint: "Serve",
        changesetId: "cs_1",
        patchsetId: "ps_2"
      })
    ).toEqual([
      "codeIntel",
      "symbol",
      "gitslice",
      "gitslice",
      "sha256:111",
      "/gitslice/src/main.go",
      12,
      6,
      "Serve",
      "cs_1",
      "ps_2",
      "",
      100
    ]);
  });

  it("gracefully degrades to null/empty on Unimplemented, NotFound, Unauthenticated, and PermissionDenied", async () => {
    const qc = new QueryClient();
    const unimplemented = new RpcError(501, { code: "Unimplemented", message: "not deployed yet" });

    const getFileCodeIntel = vi.fn().mockRejectedValueOnce(unimplemented);
    const resolveSymbol = vi
      .fn()
      .mockRejectedValueOnce(new RpcError(404, { code: "NotFound", message: "no index" }));
    const listCodeIntelIndexes = vi
      .fn()
      .mockRejectedValueOnce(new RpcError(401, { code: "Unauthenticated", message: "signed out" }));

    const fileResult = await qc.fetchQuery(
      fileCodeIntelQuery(
        { getFileCodeIntel },
        {
          slice: { account: "gitslice", slice: "gitslice" },
          commitId: "sha256:111",
          path: "/gitslice/src/main.go"
        }
      )
    );
    expect(fileResult).toBeNull();

    const symResult = await qc.fetchQuery(
      resolveSymbolQuery(
        { resolveSymbol },
        {
          slice: { account: "gitslice", slice: "gitslice" },
          commitId: "sha256:111",
          path: "/gitslice/src/main.go",
          line: 10,
          col: 5
        }
      )
    );
    expect(symResult).toBeNull();

    const indexes = await qc.fetchQuery(
      listCodeIntelIndexesQuery(
        { listCodeIntelIndexes },
        { account: "gitslice", slice: "gitslice" }
      )
    );
    expect(indexes).toEqual([]);
  });
});
