import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";

import { RpcError } from "../api/rpcError";
import type { ApiClient } from "../api/useApi";
import { accountProfileQuery, accountSlicesQuery } from "./accounts";
import {
  authStatusQuery,
  ownedAgentsKey,
  ownedAgentsQuery,
  pendingClaimsKey,
  pendingClaimsQuery,
  sharedSlicesQuery,
  usernameAvailableQuery
} from "./auth";
import { changesetDiffQuery, changesetQuery } from "./changesets";
import {
  changesetRunsKey,
  changesetRunsKeyPrefix,
  changesetRunsQuery,
  checkEvidenceLogKey,
  checkEvidenceLogQuery,
  checksKeyPrefix,
  checksQuery
} from "./checks";
import {
  accountRunnerPoolKey,
  accountRunnerPoolQuery,
  accountRunnersQuery,
  runnersKey,
  runnersQuery,
  sliceRunnersQuery
} from "./runners";
import {
  accountSecretsQuery,
  secretsKey,
  sliceSecretsKeyPrefix,
  sliceSecretsQuery
} from "./secrets";
import {
  accountTargetRefQuery,
  sliceBlameQuery,
  sliceGitMirrorKey,
  sliceGitMirrorQuery,
  sliceRefQuery,
  sliceRenderedFileQueryKey,
  sliceTargetRefQuery
} from "./slices";
import {
  inspectTemplateQuery,
  WORKFLOW_LOG_PAGE_SIZE,
  workflowDetailQuery,
  workflowRunLogsKey,
  workflowRunLogsQuery,
  workflowSliceBindingsQuery
} from "./workflows";

// The query modules own each key and the shape cached under it; these pin the
// keys that other code invalidates by prefix, and what the fetchers unwrap.

function run<T>(options: { queryFn?: unknown }, context: Record<string, unknown> = {}) {
  return (options.queryFn as (context: Record<string, unknown>) => Promise<T>)(context);
}

describe("query options", () => {
  it("unwraps v2 list responses, so caches hold canonical shapes", async () => {
    const api = {
      listRunners: vi.fn().mockResolvedValue({ runners: [{ id: "r1" }] }),
      getAccountRunnerPool: vi.fn().mockResolvedValue({
        account: "okou-ai",
        runnerIds: ["r1"],
        runnerNames: ["mac-ci"]
      }),
      listChecks: vi.fn().mockResolvedValue({
        requirementSetId: "rs_1",
        checks: [{ checkKey: "web/build", status: "passed" }]
      }),
      getCheckEvidenceLog: vi.fn().mockResolvedValue({
        content: "local test passed\n",
        truncated: false
      }),
      listRuns: vi.fn().mockResolvedValue({ runs: [{ id: "run_1" }], nextCursor: "" }),
      listRunLogs: vi.fn().mockResolvedValue({ logs: [{ seq: "1", chunk: "ok\n" }], hasMore: false }),
      getWorkflow: vi.fn().mockResolvedValue({ id: "web/build", name: "build" }),
      listSliceBindings: vi.fn().mockResolvedValue({ grants: [{ id: "g1" }] }),
      inspectTemplate: vi.fn().mockResolvedValue({ ref: "//gitslice/templates/slack@v2" }),
      listSharedSlices: vi.fn().mockResolvedValue({ slices: [{ role: "writer" }] }),
      listOwnedAgents: vi.fn().mockResolvedValue({ agents: [{ account: "bot" }] }),
      listSecrets: vi.fn().mockResolvedValue({ secrets: [{ id: "s1", name: "TOKEN" }] }),
      listSliceSecrets: vi.fn().mockResolvedValue({ secrets: [{ name: "TOKEN" }] })
    } as unknown as ApiClient;

    await expect(run(runnersQuery(api))).resolves.toEqual([{ id: "r1" }]);
    await expect(run(accountRunnersQuery(api, "okou-ai"))).resolves.toEqual([{ id: "r1" }]);
    expect(api.listRunners).toHaveBeenCalledWith({ forAccount: "okou-ai" });
    await expect(run(accountRunnerPoolQuery(api, "okou-ai"))).resolves.toEqual({
      account: "okou-ai",
      runnerIds: ["r1"],
      runnerNames: ["mac-ci"]
    });
    await expect(run(checksQuery(api, "cs_1", "ps_1"))).resolves.toEqual({
      requirementSetId: "rs_1",
      checks: [{ checkKey: "web/build", status: "passed" }]
    });
    expect(api.listChecks).toHaveBeenCalledWith({ changesetId: "cs_1", patchsetId: "ps_1" });
    await expect(run(checkEvidenceLogQuery(api, "ev_1"))).resolves.toEqual({
      content: "local test passed\n",
      truncated: false
    });
    await expect(run(changesetRunsQuery(api, "cs_1", "ps_1"))).resolves.toEqual([{ id: "run_1" }]);
    expect(api.listRuns).toHaveBeenCalledWith({
      changesetId: "cs_1",
      patchsetId: "ps_1",
      limit: 100
    });
    await expect(run(workflowRunLogsQuery(api, "run_1"))).resolves.toEqual([{ seq: "1", chunk: "ok\n" }]);
    expect(api.listRunLogs).toHaveBeenCalledWith({
      runId: "run_1",
      afterSeq: "0",
      limit: WORKFLOW_LOG_PAGE_SIZE
    });
    await expect(run(workflowDetailQuery(api, "acme", "web/build"))).resolves.toEqual({
      id: "web/build",
      name: "build"
    });
    await expect(run(workflowSliceBindingsQuery(api, "acme", "web/build"))).resolves.toEqual([
      { id: "g1" }
    ]);
    await expect(run(inspectTemplateQuery(api, "//gitslice/templates/slack@v2", "acme"))).resolves.toEqual({
      ref: "//gitslice/templates/slack@v2"
    });
    await expect(run(sharedSlicesQuery(api))).resolves.toEqual([{ role: "writer" }]);
    await expect(run(sharedSlicesQuery({}))).resolves.toEqual([]);
    await expect(run(ownedAgentsQuery(api))).resolves.toEqual([{ account: "bot" }]);
    await expect(run(accountSecretsQuery(api, "acme"))).resolves.toEqual([{ id: "s1", name: "TOKEN" }]);
    await expect(run(sliceSecretsQuery(api, { account: "acme", slice: "shop" }))).resolves.toEqual([
      { name: "TOKEN" }
    ]);
  });

  it("keeps keys the callers invalidate by prefix", () => {
    const slice = { account: "acme", slice: "shop" };
    expect(accountRunnersQuery({} as ApiClient, "acme").queryKey.slice(0, 1)).toEqual(runnersKey);
    expect(sliceRunnersQuery({} as ApiClient, slice).queryKey.slice(0, 1)).toEqual(runnersKey);
    expect(accountRunnerPoolQuery({} as ApiClient, "acme").queryKey).toEqual(accountRunnerPoolKey("acme"));
    expect(checksQuery({} as ApiClient, "cs_1", "ps_2").queryKey).toEqual([
      ...checksKeyPrefix("cs_1"),
      "ps_2"
    ]);
    expect(checkEvidenceLogQuery({} as ApiClient, "ev_2").queryKey).toEqual(
      checkEvidenceLogKey("ev_2")
    );
    expect(changesetRunsQuery({} as ApiClient, "cs_1", "ps_2").queryKey).toEqual(
      changesetRunsKey("cs_1", "ps_2")
    );
    expect(changesetRunsKey("cs_1", "ps_2").slice(0, 2)).toEqual(changesetRunsKeyPrefix("cs_1"));
    expect(workflowRunLogsQuery({} as ApiClient, "run_7").queryKey).toEqual(workflowRunLogsKey("run_7"));
    expect(authStatusQuery({} as ApiClient).queryKey).toEqual(["authStatus"]);
    expect(pendingClaimsQuery({} as ApiClient).queryKey).toEqual(pendingClaimsKey);
    expect(ownedAgentsQuery({} as ApiClient).queryKey).toEqual(ownedAgentsKey);
    expect(usernameAvailableQuery({} as ApiClient, "mira").queryKey).toEqual(["usernameAvailable", "mira"]);
    expect(accountProfileQuery({} as ApiClient, "acme").queryKey).toEqual(["accountProfile", "acme"]);
    expect(accountSecretsQuery({} as ApiClient, "acme").queryKey).toEqual(secretsKey("acme"));
    expect(sliceSecretsQuery({} as ApiClient, slice).queryKey).toEqual([
      ...sliceSecretsKeyPrefix,
      "acme",
      "shop"
    ]);
    expect(sliceGitMirrorQuery({} as ApiClient, slice).queryKey).toEqual(sliceGitMirrorKey(slice));
    const blameOptions = sliceBlameQuery({} as ApiClient, slice, "c1", "/acme/shop/main.go");
    expect(blameOptions.queryKey).toEqual(["blame", "acme", "shop", "c1", "/acme/shop/main.go"]);
    expect(blameOptions.staleTime).toBe(Infinity);
    expect(accountSlicesQuery({} as ApiClient, "acme", "owner").queryKey).toEqual([
      "accountSlices",
      "acme",
      "owner",
      "name"
    ]);
    expect(accountSlicesQuery({} as ApiClient, "acme", "owner", "active").queryKey).toEqual([
      "accountSlices",
      "acme",
      "owner",
      "active"
    ]);
    expect(sliceRenderedFileQueryKey(slice, "c1", "/acme/shop/README.md")).toEqual([
      "sliceRenderedFile",
      "acme",
      "shop",
      "c1",
      "/acme/shop/README.md"
    ]);
  });

  it("asks for the changeset, its diff and the slice as the loaders and pages do", async () => {
    const api = {
      getChangeset: vi.fn().mockResolvedValue({ id: "cs_1" }),
      diffChangeset: vi.fn().mockResolvedValue({ diff: "" }),
      resolveSlice: vi.fn().mockResolvedValue({ id: "slice_1" }),
      blameFile: vi.fn().mockResolvedValue({ lineCount: 3 }),
      checkUsernameAvailable: vi.fn().mockResolvedValue({ available: true }),
      listPendingClaims: vi.fn().mockResolvedValue({ claims: [] }),
      getSliceGitMirror: vi
        .fn()
        .mockResolvedValueOnce({ url: "https://github.com/acme/shop.git" })
        .mockRejectedValueOnce(new RpcError(404, { code: "not_found", message: "missing" }))
    } as unknown as ApiClient;
    await run(changesetQuery(api, "cs_1"));
    expect(api.getChangeset).toHaveBeenCalledWith({ changesetId: "cs_1" });
    const diff = changesetDiffQuery(api, "cs_1", "", "ps_2");
    expect(diff.queryKey).toEqual(["changesetDiff", "cs_1", "", "ps_2"]);
    await run(diff);
    expect(api.diffChangeset).toHaveBeenCalledWith(
      { changesetId: "cs_1", fromPatchset: undefined, toPatchset: "ps_2" },
      undefined
    );
    await run(sliceRefQuery(api, "acme", "shop"));
    expect(api.resolveSlice).toHaveBeenCalledWith({ ref: { account: "acme", slice: "shop" } });
    await run(sliceBlameQuery(api, { account: "acme", slice: "shop" }, "c1", "/acme/shop/a.go"));
    expect(api.blameFile).toHaveBeenCalledWith(
      { path: "/acme/shop/a.go", slice: { account: "acme", slice: "shop" } },
      undefined
    );
    await expect(run(usernameAvailableQuery(api, "mira"))).resolves.toEqual({ available: true });
    await expect(run(pendingClaimsQuery(api))).resolves.toEqual({ claims: [] });
    await expect(run(sliceGitMirrorQuery(api, { account: "acme", slice: "shop" }))).resolves.toEqual({
      url: "https://github.com/acme/shop.git"
    });
    await expect(run(sliceGitMirrorQuery(api, { account: "acme", slice: "shop" }))).resolves.toBeNull();
  });

  it("refuses a target ref without a commit, and a cache write goes through the typed key", async () => {
    const api = {
      getRef: vi.fn().mockResolvedValue({ name: "refs/accounts/acme/main" })
    } as unknown as ApiClient;
    await expect(run(sliceTargetRefQuery(api, { account: "acme", slice: "shop" }))).rejects.toThrow(
      /commit id/
    );
    await expect(run(accountTargetRefQuery(api, "acme"))).rejects.toThrow(/commit id/);

    const client = new QueryClient();
    const options = sliceRunnersQuery({} as ApiClient, { account: "acme", slice: "shop" });
    client.setQueryData(options.queryKey, [{ id: "r1" }]);
    expect(client.getQueryData(options.queryKey)).toEqual([{ id: "r1" }]);
  });

  it("resolves slice and account target refs through getRef without hardcoding refs/global/main", async () => {
    const getRef = vi.fn().mockResolvedValue({
      name: "refs/accounts/arvoredo/main",
      commitId: "commit_arv_1"
    });
    const api = { getRef } as unknown as ApiClient;

    await expect(
      run(sliceTargetRefQuery(api, { account: "arvoredo", slice: "home" }))
    ).resolves.toEqual({ name: "refs/accounts/arvoredo/main", commitId: "commit_arv_1" });
    expect(getRef).toHaveBeenCalledWith({ slice: { account: "arvoredo", slice: "home" } });

    await expect(run(accountTargetRefQuery(api, "arvoredo"))).resolves.toEqual({
      name: "refs/accounts/arvoredo/main",
      commitId: "commit_arv_1"
    });
    expect(getRef).toHaveBeenCalledWith({ account: "arvoredo" });
  });

  it("pages through large changeset run lists across cursors without 50-run truncation", async () => {
    const listRuns = vi
      .fn()
      .mockResolvedValueOnce({
        runs: [{ id: "run_1" }, { id: "run_2" }],
        nextCursor: "cur_page2"
      })
      .mockResolvedValueOnce({
        runs: [{ id: "run_3" }],
        nextCursor: ""
      });
    const api = { listRuns } as unknown as ApiClient;
    const runs = await run(changesetRunsQuery(api, "cs_big", "ps_9"));

    expect(runs).toEqual([{ id: "run_1" }, { id: "run_2" }, { id: "run_3" }]);
    expect(listRuns).toHaveBeenNthCalledWith(1, {
      changesetId: "cs_big",
      patchsetId: "ps_9",
      limit: 100
    });
    expect(listRuns).toHaveBeenNthCalledWith(2, {
      changesetId: "cs_big",
      patchsetId: "ps_9",
      limit: 100,
      cursor: "cur_page2"
    });
  });

  it("pages through large completed workflow run logs beyond 1,000 entries without truncation", async () => {
    const page1 = Array.from({ length: 1000 }, (_, i) => ({
      seq: String(i + 1),
      stream: "stdout",
      chunk: `line ${i + 1}\n`
    }));
    const page2 = Array.from({ length: 1000 }, (_, i) => ({
      seq: String(i + 1001),
      stream: i % 10 === 0 ? "stderr" : "stdout",
      chunk: `line ${i + 1001}\n`
    }));
    const page3 = Array.from({ length: 250 }, (_, i) => ({
      seq: String(i + 2001),
      stream: "stdout",
      chunk: `line ${i + 2001}\n`
    }));

    const listRunLogs = vi
      .fn()
      .mockResolvedValueOnce({ logs: page1, nextAfterSeq: "1000", hasMore: true })
      .mockResolvedValueOnce({ logs: page2, nextAfterSeq: "2000", hasMore: true })
      .mockResolvedValueOnce({ logs: page3, nextAfterSeq: "2250", hasMore: false });

    const api = { listRunLogs } as unknown as ApiClient;
    const logs = await run<Array<{ seq?: string; chunk?: string }>>(
      workflowRunLogsQuery(api, "run_large_check")
    );

    expect(logs).toHaveLength(2250);
    expect(logs[0]?.seq).toBe("1");
    expect(logs[2249]?.seq).toBe("2250");
    expect(listRunLogs).toHaveBeenCalledTimes(3);
    expect(listRunLogs).toHaveBeenNthCalledWith(1, {
      runId: "run_large_check",
      afterSeq: "0",
      limit: WORKFLOW_LOG_PAGE_SIZE
    });
    expect(listRunLogs).toHaveBeenNthCalledWith(2, {
      runId: "run_large_check",
      afterSeq: "1000",
      limit: WORKFLOW_LOG_PAGE_SIZE
    });
    expect(listRunLogs).toHaveBeenNthCalledWith(3, {
      runId: "run_large_check",
      afterSeq: "2000",
      limit: WORKFLOW_LOG_PAGE_SIZE
    });
  });
});
