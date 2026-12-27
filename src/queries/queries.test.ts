import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";

import { RpcError } from "../api/rpcError";
import type { ApiClient } from "../api/useApi";
import { accountProfileQuery, accountSlicesQuery } from "./accounts";
import {
  accountRunnersQuery,
  runnersKey,
  runnersQuery,
  sliceRunnersQuery
} from "./runners";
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
  checkRunsKeyPrefix,
  checkRunsQuery,
  automationRunLogsQuery,
  automationRunsQuery
} from "./checks";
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

// The query modules own each key and the shape cached under it; these pin the
// keys that other code invalidates by prefix, and what the fetchers unwrap.

function run<T>(options: { queryFn?: unknown }, context: Record<string, unknown> = {}) {
  return (options.queryFn as (context: Record<string, unknown>) => Promise<T>)(context);
}

describe("query options", () => {
  it("unwraps list responses, so the cache holds the arrays", async () => {
    const api = {
      listRunners: vi.fn().mockResolvedValue({ daemons: [{ id: "d1" }] }),
      listCheckRuns: vi.fn().mockResolvedValue({ runs: [{ id: "r1" }] }),
      listAutomationRuns: vi.fn().mockResolvedValue({}),
      listAutomationRunLogs: vi.fn().mockResolvedValue({ logs: [{ seq: "1", chunk: "ok\n" }] }),
      listSharedSlices: vi.fn().mockResolvedValue({ slices: [{ role: "writer" }] }),
      listOwnedAgents: vi.fn().mockResolvedValue({ agents: [{ account: "bot" }] }),
      listSecrets: vi.fn().mockResolvedValue({ secrets: [{ id: "s1", name: "TOKEN" }] }),
      listSliceSecrets: vi.fn().mockResolvedValue({ secrets: [{ name: "TOKEN" }] })
    } as unknown as ApiClient;
    await expect(run(runnersQuery(api))).resolves.toEqual([{ id: "d1" }]);
    await expect(run(accountRunnersQuery(api, "okou-ai"))).resolves.toEqual([{ id: "d1" }]);
    expect(api.listRunners).toHaveBeenCalledWith({ forAccount: "okou-ai" });
    await expect(run(checkRunsQuery(api, "cs_1", "ps_1"))).resolves.toEqual([{ id: "r1" }]);
    await expect(run(automationRunsQuery(api, "cs_1"))).resolves.toEqual([]);
    expect(api.listAutomationRuns).toHaveBeenCalledWith({ changesetId: "cs_1", limit: 50 });
    await expect(run(automationRunLogsQuery(api, "run_1"))).resolves.toEqual([{ seq: "1", chunk: "ok\n" }]);
    expect(api.listAutomationRunLogs).toHaveBeenCalledWith({ runId: "run_1", afterSeq: "0" });
    await expect(run(sharedSlicesQuery(api))).resolves.toEqual([{ role: "writer" }]);
    await expect(run(sharedSlicesQuery({}))).resolves.toEqual([]);
    await expect(run(ownedAgentsQuery(api))).resolves.toEqual([{ account: "bot" }]);
    await expect(run(accountSecretsQuery(api, "acme"))).resolves.toEqual([{ id: "s1", name: "TOKEN" }]);
    await expect(run(sliceSecretsQuery(api, { account: "acme", slice: "shop" }))).resolves.toEqual([{ name: "TOKEN" }]);
  });

  it("keeps keys the callers invalidate by prefix", () => {
    const slice = { account: "acme", slice: "shop" };
    expect(accountRunnersQuery({} as ApiClient, "acme").queryKey.slice(0, 1)).toEqual(runnersKey);
    expect(sliceRunnersQuery({} as ApiClient, slice).queryKey.slice(0, 1)).toEqual(runnersKey);
    expect(checkRunsQuery({} as ApiClient, "cs_1", "ps_2").queryKey).toEqual([...checkRunsKeyPrefix("cs_1"), "ps_2"]);
    expect(automationRunLogsQuery({} as ApiClient, "run_7").queryKey).toEqual(["automationRunLogs", "run_7"]);
    expect(authStatusQuery({} as ApiClient).queryKey).toEqual(["authStatus"]);
    expect(pendingClaimsQuery({} as ApiClient).queryKey).toEqual(pendingClaimsKey);
    expect(ownedAgentsQuery({} as ApiClient).queryKey).toEqual(ownedAgentsKey);
    expect(usernameAvailableQuery({} as ApiClient, "mira").queryKey).toEqual(["usernameAvailable", "mira"]);
    expect(accountProfileQuery({} as ApiClient, "acme").queryKey).toEqual(["accountProfile", "acme"]);
    expect(accountSecretsQuery({} as ApiClient, "acme").queryKey).toEqual(secretsKey("acme"));
    expect(sliceSecretsQuery({} as ApiClient, slice).queryKey).toEqual([...sliceSecretsKeyPrefix, "acme", "shop"]);
    expect(sliceGitMirrorQuery({} as ApiClient, slice).queryKey).toEqual(sliceGitMirrorKey(slice));
    const blameOptions = sliceBlameQuery({} as ApiClient, slice, "c1", "/acme/shop/main.go");
    expect(blameOptions.queryKey).toEqual([
      "blame",
      "acme",
      "shop",
      "c1",
      "/acme/shop/main.go"
    ]);
    expect(blameOptions.staleTime).toBe(Infinity);
    expect(accountSlicesQuery({} as ApiClient, "acme", "owner").queryKey).toEqual(["accountSlices", "acme", "owner", "name"]);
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
    const api = { getRef: vi.fn().mockResolvedValue({ name: "refs/accounts/acme/main" }) } as unknown as ApiClient;
    await expect(run(sliceTargetRefQuery(api, { account: "acme", slice: "shop" }))).rejects.toThrow(/commit id/);
    await expect(run(accountTargetRefQuery(api, "acme"))).rejects.toThrow(/commit id/);

    const client = new QueryClient();
    const options = sliceRunnersQuery({} as ApiClient, { account: "acme", slice: "shop" });
    client.setQueryData(options.queryKey, [{ id: "d1" }]);
    expect(client.getQueryData(options.queryKey)).toEqual([{ id: "d1" }]);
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

  it("pages through large completed automation and check logs beyond 1,000 entries without single-page truncation", async () => {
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

    const listAutomationRunLogs = vi
      .fn()
      .mockResolvedValueOnce({ logs: page1 })
      .mockResolvedValueOnce({ logs: page2 })
      .mockResolvedValueOnce({ logs: page3 });

    const api = { listAutomationRunLogs } as unknown as ApiClient;
    const logs = await run<Array<{ seq?: string; chunk?: string }>>(
      automationRunLogsQuery(api, "arun_large_check")
    );

    expect(logs).toHaveLength(2250);
    expect(logs[0]?.seq).toBe("1");
    expect(logs[2249]?.seq).toBe("2250");
    expect(listAutomationRunLogs).toHaveBeenCalledTimes(3);
    expect(listAutomationRunLogs).toHaveBeenNthCalledWith(1, {
      runId: "arun_large_check",
      afterSeq: "0"
    });
    expect(listAutomationRunLogs).toHaveBeenNthCalledWith(2, {
      runId: "arun_large_check",
      afterSeq: "1000"
    });
    expect(listAutomationRunLogs).toHaveBeenNthCalledWith(3, {
      runId: "arun_large_check",
      afterSeq: "2000"
    });
  });
});
