import { isNotFound, notFound } from "@tanstack/react-router";
import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";

import type { Changeset, Slice } from "../../api/types";
import type { ApiClient } from "../../api/useApi";
import { changesetReviewsKey, reviewThreadsKey } from "../../queries/changesets";
import { checksQuery } from "../../queries/checks";
import {
  seedSliceCache,
  sliceDirectoryQueryKey,
  sliceFileQueryKey,
  sliceRenderedFileQueryKey
} from "../../queries/slices";
import { stripUndefined } from "../root";
import { changesetSocial, prefetchChangesetDetailSSR } from "./changesetDetailLoader";
import { prefetchReaderSSR } from "./readerLoader";
import {
  prefetchSliceDetailClient,
  prefetchSliceDetailSSR,
  sliceSocial
} from "./sliceDetailLoader";

describe("stripUndefined", () => {
  it("preserves primitives and null", () => {
    expect(stripUndefined(123)).toBe(123);
    expect(stripUndefined("hello")).toBe("hello");
    expect(stripUndefined(true)).toBe(true);
    expect(stripUndefined(null)).toBe(null);
  });

  it("removes undefined keys from objects", () => {
    const input = { a: 1, b: undefined, c: "test", d: null };
    expect(stripUndefined(input)).toEqual({ a: 1, c: "test", d: null });
  });

  it("replaces undefined array items with null", () => {
    const input = [1, undefined, 3];
    expect(stripUndefined(input)).toEqual([1, null, 3]);
  });

  it("converts Date instances to ISO string", () => {
    const date = new Date("2026-01-01T00:00:00.000Z");
    expect(stripUndefined(date)).toBe("2026-01-01T00:00:00.000Z");
  });

  it("handles nested structures recursively", () => {
    const nested = {
      level1: {
        val: undefined,
        arr: [{ keep: "yes", drop: undefined }]
      }
    };
    expect(stripUndefined(nested)).toEqual({
      level1: {
        arr: [{ keep: "yes" }]
      }
    });
  });
});

describe("sliceSocial", () => {
  it("formats metadata for social previews", () => {
    const slice: Slice = {
      ref: { account: "alice", slice: "frontend" },
      description: "Frontend slice"
    };
    const res = sliceSocial(
      slice,
      { account: "alice", slice: "frontend" },
      "/src/App.tsx",
      "https://example.com"
    );
    expect(res).toEqual({
      account: "alice",
      slice: "frontend",
      description: "Frontend slice",
      path: "/src/App.tsx",
      origin: "https://example.com"
    });
  });
});

describe("changesetSocial", () => {
  it("formats metadata for changeset social previews", () => {
    const cs: Changeset = {
      id: "cs_1234567890abcdef1234567890abcdef",
      title: "Fix bug",
      description: "Fixed it",
      status: "CHANGESET_STATUS_SUBMITTED",
      author: "bob",
      authoringSlice: { account: "alice", slice: "frontend" },
      affectedPaths: ["foo.ts", "bar.ts"]
    };
    const res = changesetSocial(
      cs,
      "cs_1234567890abcdef1234567890abcdef",
      "https://example.com"
    );
    expect(res).toEqual({
      handle: "1234567890",
      title: "Fix bug",
      description: "Fixed it",
      status: "CHANGESET_STATUS_SUBMITTED",
      author: "bob",
      account: "alice",
      slice: "frontend",
      fileCount: 2,
      origin: "https://example.com"
    });
  });
});

describe("prefetchSliceDetailSSR", () => {
  it("prefetches slice, global ref, directory listing, and guessed README", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const mockSlice: Slice = {
      ref: { account: "acct", slice: "my-slice" },
      description: "test",
      definition: { includedPaths: ["src"] }
    };
    const mockApi = {
      resolveSlice: vi.fn().mockResolvedValue(mockSlice),
      getRef: vi.fn().mockResolvedValue({ commitId: "c1" }),
      listDirectory: vi.fn().mockImplementation(async ({ path }: { path: string }) => {
        if (path === "") {
          return {
            entries: [{ name: "src", path: "src", kind: "ENTRY_KIND_DIRECTORY" }],
            nextPageToken: ""
          };
        }
        return {
          entries: [
            { name: "README.md", path: "src/README.md", kind: "ENTRY_KIND_FILE", size: "120" }
          ],
          nextPageToken: ""
        };
      }),
      renderFile: vi.fn().mockResolvedValue({ html: "<h1>Hi</h1>" }),
      getAuthStatus: vi.fn().mockResolvedValue({ authenticated: true })
    } as unknown as ApiClient;

    const social = await prefetchSliceDetailSSR({
      queryClient,
      api: mockApi,
      signedIn: true,
      account: "acct",
      slice: "my-slice",
      selectedPath: "",
      origin: "https://example.com",
      lookup: async (fn) => fn(),
      budgetMs: 500
    });

    expect(social?.slice).toBe("my-slice");
    expect(mockApi.resolveSlice).toHaveBeenCalledWith({
      ref: { account: "acct", slice: "my-slice" }
    });
    expect(mockApi.getRef).toHaveBeenCalled();
    expect(mockApi.getAuthStatus).toHaveBeenCalled();
    expect(
      queryClient.getQueryData(
        sliceRenderedFileQueryKey({ account: "acct", slice: "my-slice" }, "c1", "/src/README.md")
      )
    ).toEqual({ html: "<h1>Hi</h1>" });
  });

  it("drops guessed README when actual directory has no README and resolves selected file path", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const ref = { account: "acct", slice: "my-slice" };
    const mockSlice: Slice = {
      ref,
      definition: { includedPaths: ["src"] }
    };
    const mockApi = {
      resolveSlice: vi.fn().mockResolvedValue(mockSlice),
      getRef: vi.fn().mockResolvedValue({ commitId: "c1" }),
      listDirectory: vi.fn().mockResolvedValue({ entries: [], nextPageToken: "" }),
      resolvePath: vi.fn().mockResolvedValue({ entry: { kind: "ENTRY_KIND_FILE" } }),
      readFile: vi.fn().mockResolvedValue({ content: new Uint8Array([65]) }),
      renderFile: vi.fn().mockResolvedValue({ html: "<p>wrong</p>" })
    } as unknown as ApiClient;

    await prefetchSliceDetailSSR({
      queryClient,
      api: mockApi,
      signedIn: false,
      account: "acct",
      slice: "my-slice",
      selectedPath: "",
      origin: "https://example.com",
      lookup: async (fn) => fn(),
      budgetMs: 500
    });

    expect(
      queryClient.getQueryData(sliceRenderedFileQueryKey(ref, "c1", "src/README.md"))
    ).toBeUndefined();

    await prefetchSliceDetailSSR({
      queryClient,
      api: mockApi,
      signedIn: false,
      account: "acct",
      slice: "my-slice",
      selectedPath: "src/app.ts",
      origin: "https://example.com",
      lookup: async (fn) => fn(),
      budgetMs: 500
    });

    expect(queryClient.getQueryData(sliceFileQueryKey(ref, "c1", "src/app.ts"))).toEqual({
      content: new Uint8Array([65])
    });
  });

  it("renders a pinned commit (?at=) instead of the latest", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const ref = { account: "acct", slice: "my-slice" };
    const mockApi = {
      resolveSlice: vi.fn().mockResolvedValue({ ref, definition: { includedPaths: ["src"] } }),
      getRef: vi.fn().mockResolvedValue({ commitId: "latest" }),
      listDirectory: vi.fn().mockResolvedValue({ entries: [], nextPageToken: "" }),
      resolvePath: vi.fn().mockResolvedValue({ entry: { kind: "ENTRY_KIND_FILE" } }),
      readFile: vi.fn().mockResolvedValue({ content: new Uint8Array([66]) }),
      renderFile: vi.fn().mockResolvedValue({ html: "" })
    } as unknown as ApiClient;

    await prefetchSliceDetailSSR({
      queryClient,
      api: mockApi,
      signedIn: false,
      account: "acct",
      slice: "my-slice",
      selectedPath: "src/app.ts",
      at: "tagged",
      origin: "https://example.com",
      lookup: async (fn) => fn(),
      budgetMs: 500
    });

    expect(mockApi.getRef).not.toHaveBeenCalled();
    expect(queryClient.getQueryData(sliceFileQueryKey(ref, "tagged", "src/app.ts"))).toEqual({
      content: new Uint8Array([66])
    });
  });

  it("caps initial ResolveSlice/GetRef wait by initialBudgetMs instead of hanging SSR", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const mockApi = {
      resolveSlice: vi.fn(() => new Promise(() => {})),
      getRef: vi.fn(() => new Promise(() => {}))
    } as unknown as ApiClient;

    const startedAt = Date.now();
    const social = await prefetchSliceDetailSSR({
      queryClient,
      api: mockApi,
      signedIn: false,
      account: "gitslice",
      slice: "workers",
      selectedPath: "",
      origin: "https://gitslice.io",
      lookup: async (fn) => fn(),
      initialBudgetMs: 30,
      budgetMs: 30
    });

    expect(social).toBeUndefined();
    expect(Date.now() - startedAt).toBeLessThan(500);
  });
});

describe("prefetchSliceDetailClient", () => {
  it("uses seeded slice cache without re-fetching ResolveSlice and prefetches tree + root README in parallel", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: 15_000 } }
    });
    const ref = { account: "gitslice", slice: "workers" };
    const seeded: Slice = {
      id: "slice_workers",
      ref,
      description: "Cloudflare Workers",
      definition: { includedPaths: ["/gitslice/workers"], visibility: "public" }
    };
    seedSliceCache(queryClient, [seeded]);

    const mockApi = {
      resolveSlice: vi.fn(),
      getRef: vi.fn().mockResolvedValue({ commitId: "commit_1" }),
      listDirectory: vi.fn().mockResolvedValue({ entries: [] }),
      renderFile: vi.fn().mockResolvedValue({ html: "<h1>Workers</h1>" })
    } as unknown as ApiClient;

    await prefetchSliceDetailClient({
      queryClient,
      api: mockApi,
      account: "gitslice",
      slice: "workers",
      selectedPath: ""
    });

    // Wait for background prefetchQuery calls triggered inside prefetchSliceDetailClient.
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(mockApi.resolveSlice).not.toHaveBeenCalled();
    expect(mockApi.getRef).toHaveBeenCalledTimes(1);
    expect(queryClient.getQueryData(sliceDirectoryQueryKey(ref, "commit_1", ""))).toEqual([]);
    expect(queryClient.getQueryData(sliceDirectoryQueryKey(ref, "commit_1", "/gitslice"))).toEqual([]);
    expect(
      queryClient.getQueryData(sliceDirectoryQueryKey(ref, "commit_1", "/gitslice/workers"))
    ).toEqual([]);
    expect(
      queryClient.getQueryData(sliceRenderedFileQueryKey(ref, "commit_1", "/gitslice/workers/README.md"))
    ).toEqual({ html: "<h1>Workers</h1>" });
  });
});

describe("prefetchChangesetDetailSSR", () => {
  it("prefetches changeset, diff, dependents, and drops non-terminal check runs from SSR cache", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const mockCs: Changeset = {
      id: "cs_abc",
      title: "Feature",
      patchsets: [{ id: "ps_1" }],
      currentPatchsetId: "ps_1",
      authoringSlice: { account: "acct", slice: "sl" }
    };
    const mockApi = {
      getChangeset: vi.fn().mockResolvedValue(mockCs),
      diffChangeset: vi.fn().mockResolvedValue({ diff: "diff --git a/x b/x" }),
      listRuns: vi.fn().mockResolvedValue({ runs: [], nextCursor: "" }),
      listChecks: vi
        .fn()
        .mockResolvedValue({ checks: [{ checkKey: "web/build", status: "running" }] }),
      listReviewThreads: vi.fn().mockResolvedValue({
        threads: [{ id: "th_1", status: "open", comments: [] }]
      }),
      listChangesetReviews: vi.fn().mockResolvedValue({
        reviews: [{ id: "rev_1", verdict: "commented", body: "Nice!" }]
      }),
      resolveSlice: vi.fn().mockResolvedValue({ ref: { account: "acct", slice: "sl" } }),
      listChangesets: vi.fn().mockResolvedValue({
        changesets: [{ id: "cs_child", title: "Child", parentChangesetId: "cs_abc" }]
      })
    } as unknown as ApiClient;

    const social = await prefetchChangesetDetailSSR({
      queryClient,
      api: mockApi,
      signedIn: true,
      changesetId: "cs_abc",
      origin: "https://example.com",
      lookup: async (fn) => fn()
    });

    expect(social?.title).toBe("Feature");
    expect(mockApi.getChangeset).toHaveBeenCalledWith({ changesetId: "cs_abc" });
    expect(mockApi.listReviewThreads).toHaveBeenCalledWith({ changesetId: "cs_abc" });
    expect(mockApi.listChangesetReviews).toHaveBeenCalledWith({ changesetId: "cs_abc" });
    expect(queryClient.getQueryData(reviewThreadsKey("cs_abc"))).toEqual([
      { id: "th_1", status: "open", comments: [] }
    ]);
    expect(queryClient.getQueryData(changesetReviewsKey("cs_abc"))).toEqual([
      { id: "rev_1", verdict: "commented", body: "Nice!" }
    ]);
    expect(mockApi.diffChangeset).toHaveBeenCalledWith(
      {
        changesetId: "cs_abc",
        fromPatchset: undefined,
        toPatchset: "ps_1"
      },
      expect.any(AbortSignal)
    );
    // Non-terminal check verdicts are removed from SSR cache so browser live updates handle moving timestamps.
    expect(queryClient.getQueryData(checksQuery(mockApi, "cs_abc", "ps_1").queryKey)).toBeUndefined();
  });

  it("prefetches stats_only diff for large changesets above FULL_DIFF_PATH_LIMIT", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const fileEdits = Array.from({ length: 25 }, (_, i) => ({
      op: "upsert",
      path: `/acct/sl/file_${i}.go`
    }));
    const mockCs: Changeset = {
      id: "cs_large",
      title: "Large",
      patchsets: [{ id: "ps_1", fileEdits }],
      currentPatchsetId: "ps_1",
      authoringSlice: { account: "acct", slice: "sl" }
    };
    const mockApi = {
      getChangeset: vi.fn().mockResolvedValue(mockCs),
      diffChangeset: vi.fn().mockResolvedValue({ changedPaths: [], diff: "", fileStats: [] }),
      listRuns: vi.fn().mockResolvedValue({ runs: [], nextCursor: "" }),
      listChecks: vi.fn().mockResolvedValue({ checks: [] }),
      resolveSlice: vi.fn().mockResolvedValue({ ref: { account: "acct", slice: "sl" } }),
      listChangesets: vi.fn().mockResolvedValue({ changesets: [] })
    } as unknown as ApiClient;

    await prefetchChangesetDetailSSR({
      queryClient,
      api: mockApi,
      signedIn: false,
      changesetId: "cs_large",
      origin: "https://example.com",
      lookup: async (fn) => fn()
    });

    expect(mockApi.diffChangeset).toHaveBeenCalledWith(
      {
        changesetId: "cs_large",
        fromPatchset: undefined,
        statsOnly: true,
        toPatchset: "ps_1"
      },
      expect.any(AbortSignal)
    );
  });

  it("prefetches diffs across base:<patchsetId> checkpoints", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const mockCs: Changeset = {
      id: "cs_rebased",
      title: "Rebased",
      patchsets: [
        { id: "ps_1", number: "1", baseCommitId: "sha256:1111111" },
        { id: "ps_2", number: "2", baseCommitId: "sha256:2222222", kind: "restack" }
      ],
      currentPatchsetId: "ps_2",
      authoringSlice: { account: "acct", slice: "sl" }
    };
    const mockApi = {
      getChangeset: vi.fn().mockResolvedValue(mockCs),
      diffChangeset: vi.fn().mockResolvedValue({ diff: "diff --git a/x b/x" }),
      listRuns: vi.fn().mockResolvedValue({ runs: [], nextCursor: "" }),
      listChecks: vi.fn().mockResolvedValue({ checks: [] }),
      resolveSlice: vi.fn().mockResolvedValue({ ref: { account: "acct", slice: "sl" } }),
      listChangesets: vi.fn().mockResolvedValue({ changesets: [] })
    } as unknown as ApiClient;

    await prefetchChangesetDetailSSR({
      queryClient,
      api: mockApi,
      signedIn: true,
      changesetId: "cs_rebased",
      from: "base:ps_1",
      to: "base:ps_2",
      origin: "https://example.com",
      lookup: async (fn) => fn()
    });

    expect(mockApi.diffChangeset).toHaveBeenCalledWith(
      {
        changesetId: "cs_rebased",
        fromPatchset: "base:ps_1",
        toPatchset: "base:ps_2"
      },
      expect.any(AbortSignal)
    );
    // Checks still target a real patchset ID, never a base: selector.
    expect(mockApi.listChecks).toHaveBeenCalledWith({
      changesetId: "cs_rebased",
      patchsetId: "ps_2"
    });
  });
});

describe("prefetchReaderSSR", () => {
  it("renders a Markdown file via RenderFile and extracts document title and summary for social metadata", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const ref = { account: "acct", slice: "docs" };
    const mockApi = {
      resolveSlice: vi.fn().mockResolvedValue({
        ref,
        description: "Slice desc",
        definition: { includedPaths: ["/acct/docs"] }
      }),
      getRef: vi.fn().mockResolvedValue({ commitId: "c1" }),
      resolvePath: vi.fn().mockResolvedValue({
        entry: { kind: "ENTRY_KIND_FILE", path: "/acct/docs/PRIVACY.md", size: "120" }
      }),
      renderFile: vi.fn().mockResolvedValue({
        html: "<h1>Privacy Policy</h1><p>We respect your privacy.</p>"
      }),
      readFile: vi.fn()
    } as unknown as ApiClient;

    const social = await prefetchReaderSSR({
      queryClient,
      api: mockApi,
      account: "acct",
      slice: "docs",
      selectedPath: "/acct/docs/PRIVACY.md",
      origin: "https://gitslice.io",
      lookup: async (fn) => fn(),
      budgetMs: 500
    });

    expect(social).toEqual({
      account: "acct",
      slice: "docs",
      description: "Slice desc",
      path: "/acct/docs/PRIVACY.md",
      documentTitle: "Privacy Policy",
      documentSummary: "We respect your privacy.",
      origin: "https://gitslice.io"
    });
    expect(
      queryClient.getQueryData(sliceRenderedFileQueryKey(ref, "c1", "/acct/docs/PRIVACY.md"))
    ).toEqual({ html: "<h1>Privacy Policy</h1><p>We respect your privacy.</p>" });
    expect(mockApi.readFile).not.toHaveBeenCalled();
  });

  it("prefetches folder README for directory reader links and respects ?at=", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const ref = { account: "acct", slice: "docs" };
    const mockApi = {
      resolveSlice: vi.fn().mockResolvedValue({
        ref,
        definition: { includedPaths: ["/acct/docs"] }
      }),
      getRef: vi.fn(),
      listDirectory: vi.fn().mockResolvedValue({
        entries: [{ kind: "ENTRY_KIND_FILE", name: "README.md", path: "/acct/docs/README.md", size: "64" }]
      }),
      renderFile: vi.fn().mockResolvedValue({
        html: "<h1>Docs Home</h1><p>Overview.</p>"
      })
    } as unknown as ApiClient;

    const social = await prefetchReaderSSR({
      queryClient,
      api: mockApi,
      account: "acct",
      slice: "docs",
      selectedPath: "/acct/docs",
      at: "pinned_commit",
      origin: "https://gitslice.io",
      lookup: async (fn) => fn(),
      budgetMs: 500
    });

    expect(mockApi.getRef).not.toHaveBeenCalled();
    expect(social?.at).toBe("pinned_commit");
    expect(social?.documentTitle).toBe("Docs Home");
    expect(
      queryClient.getQueryData(sliceRenderedFileQueryKey(ref, "pinned_commit", "/acct/docs/README.md"))
    ).toEqual({ html: "<h1>Docs Home</h1><p>Overview.</p>" });
  });

  it("propagates notFound when a selected reader path does not exist", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const ref = { account: "acct", slice: "docs" };
    const mockApi = {
      resolveSlice: vi.fn().mockResolvedValue({
        ref,
        definition: { includedPaths: ["/acct/docs"] }
      }),
      getRef: vi.fn().mockResolvedValue({ commitId: "c1" }),
      listDirectory: vi.fn().mockResolvedValue({ entries: [], nextPageToken: "" }),
      resolvePath: vi.fn().mockRejectedValue(new Error("missing")),
      readFile: vi.fn().mockRejectedValue(new Error("missing")),
      renderFile: vi.fn().mockRejectedValue(new Error("missing"))
    } as unknown as ApiClient;

    let caught: unknown;
    try {
      await prefetchReaderSSR({
        queryClient,
        api: mockApi,
        account: "acct",
        slice: "docs",
        selectedPath: "/acct/docs/missing.md",
        origin: "https://gitslice.io",
        lookup: async (fn) => {
          try {
            return await fn();
          } catch {
            throw notFound();
          }
        },
        budgetMs: 500
      });
    } catch (err) {
      caught = err;
    }

    expect(isNotFound(caught)).toBe(true);
  });
});

describe("prefetchSliceDetailSSR missing path", () => {
  it("propagates notFound when ?path= does not exist in the slice", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const ref = { account: "gitslice", slice: "gitslice" };
    const mockApi = {
      resolveSlice: vi.fn().mockResolvedValue({
        ref,
        definition: { includedPaths: ["/gitslice/src"] }
      }),
      getRef: vi.fn().mockResolvedValue({ commitId: "c1" }),
      listDirectory: vi.fn().mockResolvedValue({ entries: [], nextPageToken: "" }),
      resolvePath: vi.fn().mockRejectedValue(new Error("not_found")),
      readFile: vi.fn().mockRejectedValue(new Error("not_found"))
    } as unknown as ApiClient;

    let caught: unknown;
    try {
      await prefetchSliceDetailSSR({
        queryClient,
        api: mockApi,
        signedIn: false,
        account: "gitslice",
        slice: "gitslice",
        selectedPath: "/gitslice/gitslice/gitslice/gitslice/internal/agentd/conversation.go",
        origin: "https://gitslice.io",
        lookup: async (fn) => {
          try {
            return await fn();
          } catch {
            throw notFound();
          }
        },
        budgetMs: 500
      });
    } catch (err) {
      caught = err;
    }

    expect(isNotFound(caught)).toBe(true);
  });
});

describe("per-account ref resolution regression", () => {
  it("resolves files and README from the slice's account ref instead of an empty refs/global/main", async () => {
    const ref = { account: "arvoredo", slice: "showcase" };
    const mockSlice: Slice = {
      ref,
      targetRef: "refs/accounts/arvoredo/main",
      headCommitId: "commit_arvoredo_head",
      definition: { includedPaths: ["/arvoredo/showcase"] }
    };
    const makeDivergentApi = () =>
      ({
        resolveSlice: vi.fn().mockResolvedValue(mockSlice),
        getRef: vi.fn().mockImplementation(async (req: { refName?: string; slice?: { account?: string; slice?: string } }) => {
          if (req.slice?.account === "arvoredo" && req.slice?.slice === "showcase") {
            return { name: "refs/accounts/arvoredo/main", commitId: "commit_arvoredo_head" };
          }
          return { name: "refs/global/main", commitId: "commit_global_empty" };
        }),
        listDirectory: vi.fn().mockImplementation(async ({ commitId, path }: { commitId: string; path: string }) => {
          if (commitId !== "commit_arvoredo_head") {
            return { entries: [], nextPageToken: "" };
          }
          if (path === "" || path === "/") {
            return {
              entries: [{ name: "arvoredo", path: "/arvoredo", kind: "ENTRY_KIND_DIRECTORY" }],
              nextPageToken: ""
            };
          }
          if (path === "/arvoredo") {
            return {
              entries: [{ name: "showcase", path: "/arvoredo/showcase", kind: "ENTRY_KIND_DIRECTORY" }],
              nextPageToken: ""
            };
          }
          if (path === "/arvoredo/showcase") {
            return {
              entries: [
                { name: "Encaixe-A4.html", path: "/arvoredo/showcase/Encaixe-A4.html", kind: "ENTRY_KIND_FILE", size: "120" },
                { name: "README.md", path: "/arvoredo/showcase/README.md", kind: "ENTRY_KIND_FILE", size: "120" },
                { name: "Leia-me.txt", path: "/arvoredo/showcase/Leia-me.txt", kind: "ENTRY_KIND_FILE", size: "48" }
              ],
              nextPageToken: ""
            };
          }
          return { entries: [], nextPageToken: "" };
        }),
        renderFile: vi.fn().mockImplementation(async ({ commitId }: { commitId: string }) => {
          if (commitId !== "commit_arvoredo_head") {
            throw new Error("not found at global ref");
          }
          return { html: "<h1>Arvoredo Showcase</h1><p>Public files.</p>" };
        })
      }) as unknown as ApiClient;

    // 1. Slice detail SSR loader
    const ssrSliceQC = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const ssrSliceApi = makeDivergentApi();
    await prefetchSliceDetailSSR({
      queryClient: ssrSliceQC,
      api: ssrSliceApi,
      signedIn: false,
      account: "arvoredo",
      slice: "showcase",
      selectedPath: "",
      origin: "https://gitslice.io",
      lookup: async (fn) => fn(),
      budgetMs: 500
    });
    expect(ssrSliceApi.getRef).toHaveBeenCalledWith({ slice: ref });
    expect(ssrSliceApi.getRef).not.toHaveBeenCalledWith({ refName: "refs/global/main" });
    expect(
      ssrSliceQC.getQueryData(
        sliceRenderedFileQueryKey(ref, "commit_arvoredo_head", "/arvoredo/showcase/README.md")
      )
    ).toEqual({ html: "<h1>Arvoredo Showcase</h1><p>Public files.</p>" });

    // 2. Slice detail client loader
    const clientSliceQC = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const clientSliceApi = makeDivergentApi();
    await prefetchSliceDetailClient({
      queryClient: clientSliceQC,
      api: clientSliceApi,
      account: "arvoredo",
      slice: "showcase",
      selectedPath: ""
    });
    expect(clientSliceApi.getRef).toHaveBeenCalledWith({ slice: ref });
    expect(clientSliceApi.getRef).not.toHaveBeenCalledWith({ refName: "refs/global/main" });
    expect(clientSliceApi.listDirectory).toHaveBeenCalledWith(
      expect.objectContaining({ commitId: "commit_arvoredo_head", path: "/arvoredo/showcase" })
    );

    // 3. Reader SSR loader
    const ssrReaderQC = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const ssrReaderApi = makeDivergentApi();
    const readerMeta = await prefetchReaderSSR({
      queryClient: ssrReaderQC,
      api: ssrReaderApi,
      account: "arvoredo",
      slice: "showcase",
      selectedPath: "",
      origin: "https://gitslice.io",
      lookup: async (fn) => fn(),
      budgetMs: 500
    });
    expect(ssrReaderApi.getRef).toHaveBeenCalledWith({ slice: ref });
    expect(ssrReaderApi.getRef).not.toHaveBeenCalledWith({ refName: "refs/global/main" });
    expect(readerMeta?.documentTitle).toBe("Arvoredo Showcase");
    expect(
      ssrReaderQC.getQueryData(
        sliceRenderedFileQueryKey(ref, "commit_arvoredo_head", "/arvoredo/showcase/README.md")
      )
    ).toEqual({ html: "<h1>Arvoredo Showcase</h1><p>Public files.</p>" });
  });

  it("falls back to slice.headCommitId in SSR and client loaders when getRef fails transiently", async () => {
    const ref = { account: "arvoredo", slice: "showcase" };
    const makeFailingGetRefApi = () =>
      ({
        resolveSlice: vi.fn().mockResolvedValue({
          id: "sl_arvoredo",
          ref,
          targetRef: "refs/accounts/arvoredo/main",
          headCommitId: "commit_head_fallback",
          definition: { includedPaths: ["/arvoredo/showcase"], visibility: "public" }
        }),
        getRef: vi.fn().mockRejectedValue(new Error("temporary service failure")),
        listDirectory: vi.fn().mockImplementation(async ({ commitId, path }: { commitId: string; path: string }) => {
          if (commitId !== "commit_head_fallback") {
            return { entries: [], nextPageToken: "" };
          }
          if (path === "" || path === "/") {
            return { entries: [{ kind: "ENTRY_KIND_DIRECTORY", name: "arvoredo", path: "/arvoredo" }], nextPageToken: "" };
          }
          if (path === "/arvoredo") {
            return { entries: [{ kind: "ENTRY_KIND_DIRECTORY", name: "showcase", path: "/arvoredo/showcase" }], nextPageToken: "" };
          }
          if (path === "/arvoredo/showcase") {
            return {
              entries: [{ kind: "ENTRY_KIND_FILE", name: "README.md", path: "/arvoredo/showcase/README.md", size: "64" }],
              nextPageToken: ""
            };
          }
          return { entries: [], nextPageToken: "" };
        }),
        renderFile: vi.fn().mockResolvedValue({
          html: "<h1>Fallback Title</h1><p>Prefetched via headCommitId.</p>"
        })
      }) as unknown as ApiClient;

    const ssrSliceQC = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const ssrSliceSocial = await prefetchSliceDetailSSR({
      queryClient: ssrSliceQC,
      api: makeFailingGetRefApi(),
      signedIn: false,
      account: "arvoredo",
      slice: "showcase",
      selectedPath: "",
      origin: "https://gitslice.io",
      lookup: async (fn) => fn(),
      budgetMs: 500
    });
    expect(ssrSliceSocial?.slice).toBe("showcase");
    expect(
      ssrSliceQC.getQueryData(
        sliceRenderedFileQueryKey(ref, "commit_head_fallback", "/arvoredo/showcase/README.md")
      )
    ).toEqual({ html: "<h1>Fallback Title</h1><p>Prefetched via headCommitId.</p>" });

    const clientSliceQC = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const clientApi = makeFailingGetRefApi();
    await prefetchSliceDetailClient({
      queryClient: clientSliceQC,
      api: clientApi,
      account: "arvoredo",
      slice: "showcase",
      selectedPath: ""
    });
    expect(clientApi.listDirectory).toHaveBeenCalledWith(
      expect.objectContaining({ commitId: "commit_head_fallback", path: "/arvoredo/showcase" })
    );

    const ssrReaderQC = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const readerMeta = await prefetchReaderSSR({
      queryClient: ssrReaderQC,
      api: makeFailingGetRefApi(),
      account: "arvoredo",
      slice: "showcase",
      selectedPath: "",
      origin: "https://gitslice.io",
      lookup: async (fn) => fn(),
      budgetMs: 500
    });
    expect(readerMeta?.documentTitle).toBe("Fallback Title");
    expect(
      ssrReaderQC.getQueryData(
        sliceRenderedFileQueryKey(ref, "commit_head_fallback", "/arvoredo/showcase/README.md")
      )
    ).toEqual({ html: "<h1>Fallback Title</h1><p>Prefetched via headCommitId.</p>" });
  });
});
