import "@testing-library/jest-dom/vitest";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider
} from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useEffect, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Changeset, DiffChangesetResponse } from "../api/types";
import type { ApiClient } from "../api/useApi";
import { ChangesetDetailPage } from "./ChangesetDetailPage";
import { validateChangesetDetailSearch } from "./searchSchemas";
import { chooseSelectOption } from "../components/ui/selectMenuTestUtils";

const { apiRef, diffViewerMountCount } = vi.hoisted(() => ({
  apiRef: { current: null as ApiClient | null },
  diffViewerMountCount: { current: 0 }
}));

vi.mock("../api/useApi", () => ({
  useApi: () => apiRef.current
}));

vi.mock("@clerk/tanstack-react-start", () => ({
  useAuth: () => ({
    isLoaded: true,
    isSignedIn: true,
    userId: "user_1"
  })
}));

vi.mock("../state/selection", () => ({
  useSelection: () => ({
    account: "alice",
    accounts: ["alice"],
    activeAccount: "alice",
    activeMembership: undefined,
    error: null,
    isLoading: false,
    memberships: [],
    needsUsername: false,
    setActiveAccount: vi.fn(),
    subjectId: "subj_alice"
  })
}));

vi.mock("../components/diff/DiffViewer", () => ({
  DiffViewer: ({
    diffResponse,
    isLoading,
    isRefreshing
  }: {
    diffResponse?: DiffChangesetResponse;
    isLoading: boolean;
    isRefreshing?: boolean;
  }) => {
    useEffect(() => {
      diffViewerMountCount.current += 1;
    }, []);
    return (
      <div data-testid="real-router-diff">
        <span data-testid="diff-loading">{isLoading ? "loading" : "ready"}</span>
        <span data-testid="diff-refreshing">{isRefreshing ? "refreshing" : "idle"}</span>
        <span data-testid="diff-body">{diffResponse?.diff ?? ""}</span>
      </div>
    );
  }
}));

describe("ChangesetDetailPage patchset switching without page refresh", () => {
  let scrollToSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    diffViewerMountCount.current = 0;
    scrollToSpy = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
    scrollToSpy.mockRestore();
    vi.clearAllMocks();
  });

  it("switches patchsets and base checkpoints in place without route reloads, shell re-renders, scroll resets, or DiffViewer remounts", async () => {
    const rootLoaderSpy = vi.fn().mockResolvedValue({ ok: true });
    const routeLoaderSpy = vi.fn().mockResolvedValue({ social: undefined });
    let shellRenders = 0;

    let resolveNextDiff: ((resp: DiffChangesetResponse) => void) | undefined;
    const changeset: Changeset = {
      id: "cs_9f876e4266d1f095",
      title: "propagate publisher row iteration errors",
      status: "draft",
      author: "alice",
      authoringSlice: { account: "gitslice", slice: "gitslice" },
      baseCommitId: "sha256:85fd311fb519b65d",
      currentPatchsetId: "ps_2",
      currentPatchsetNumber: "2",
      patchsets: [
        {
          id: "ps_1",
          number: "1",
          baseCommitId: "sha256:85fd311fb519b65d",
          baseTreeId: "tree_base_1",
          resultTreeId: "tree_res_1",
          changedPaths: ["/gitslice/src/a.go"],
          fileEdits: [{ op: "upsert", path: "/gitslice/src/a.go" }],
          kind: ""
        },
        {
          id: "ps_2",
          number: "2",
          baseCommitId: "sha256:0684177abcdef123",
          baseTreeId: "tree_base_2",
          resultTreeId: "tree_res_2",
          changedPaths: ["/gitslice/src/a.go"],
          fileEdits: [{ op: "upsert", path: "/gitslice/src/a.go" }],
          kind: "restack"
        }
      ]
    };

    const diffChangeset = vi.fn().mockImplementation(
      (req: { fromPatchset?: string; toPatchset?: string }) => {
        if (!req.fromPatchset && req.toPatchset === "ps_2") {
          return Promise.resolve({
            changedPaths: ["/gitslice/src/a.go"],
            diff: "DIFF_P2_FROM_BASE2"
          });
        }
        return new Promise<DiffChangesetResponse>((resolve) => {
          resolveNextDiff = resolve;
        });
      }
    );

    apiRef.current = {
      diffChangeset,
      getChangeset: vi.fn().mockResolvedValue(changeset),
      listRuns: vi.fn().mockResolvedValue({ runs: [], nextCursor: "" }),
      listChangesets: vi.fn().mockResolvedValue({ changesets: [] }),
      listChecks: vi.fn().mockResolvedValue({ checks: [] }),
      resolveSlice: vi.fn().mockResolvedValue({
        ref: { account: "gitslice", slice: "gitslice" }
      })
    } as unknown as ApiClient;

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } }
    });

    function Shell({ children }: { children: ReactNode }) {
      shellRenders += 1;
      return <div data-testid="shell">{children}</div>;
    }

    const testRoot = createRootRouteWithContext<{ queryClient: QueryClient }>()({
      shouldReload: false,
      loader: rootLoaderSpy,
      component: () => (
        <QueryClientProvider client={queryClient}>
          <Shell>
            <Outlet />
          </Shell>
        </QueryClientProvider>
      )
    });

    const publicLayout = createRoute({
      getParentRoute: () => testRoot,
      id: "publicApp",
      shouldReload: false,
      component: () => <Outlet />
    });

    const csRoute = createRoute({
      getParentRoute: () => publicLayout,
      path: "cs/$id",
      validateSearch: validateChangesetDetailSearch,
      shouldReload: false,
      loader: routeLoaderSpy,
      component: ChangesetDetailPage
    });

    const router = createRouter({
      routeTree: testRoot.addChildren([publicLayout.addChildren([csRoute])]),
      context: { queryClient },
      history: createMemoryHistory({ initialEntries: ["/cs/9f876e4266"] }),
      scrollRestoration: true
    });

    render(<RouterProvider router={router} />);

    await waitFor(() =>
      expect(screen.getByTestId("diff-body")).toHaveTextContent("DIFF_P2_FROM_BASE2")
    );

    const initialShellRenders = shellRenders;
    const initialRootLoads = rootLoaderSpy.mock.calls.length;
    const initialRouteLoads = routeLoaderSpy.mock.calls.length;
    scrollToSpy.mockClear();

    // Open patchset panel and switch From to Base (85fd311) (base:ps_1).
    fireEvent.click(screen.getByRole("button", { name: /Rebase base \(0684177\)\s*→/i }));
    chooseSelectOption(await screen.findByLabelText("Diff base"), "base:ps_1");

    // While the new diff is pending, the previous diff stays visible (no skeleton)
    // and DiffViewer stays mounted in place.
    await waitFor(() =>
      expect(diffChangeset).toHaveBeenLastCalledWith(
        {
          changesetId: "cs_9f876e4266d1f095",
          fromPatchset: "base:ps_1",
          toPatchset: "ps_2"
        },
        expect.any(AbortSignal)
      )
    );
    expect(screen.getByTestId("diff-loading")).toHaveTextContent("ready");
    expect(screen.getByTestId("diff-refreshing")).toHaveTextContent("refreshing");
    expect(screen.getByTestId("diff-body")).toHaveTextContent("DIFF_P2_FROM_BASE2");

    // Resolve the diff and confirm smooth in-place update.
    resolveNextDiff?.({
      changedPaths: ["/gitslice/src/a.go"],
      diff: "DIFF_BASE1_TO_P2"
    });
    await waitFor(() =>
      expect(screen.getByTestId("diff-body")).toHaveTextContent("DIFF_BASE1_TO_P2")
    );
    expect(screen.getByTestId("diff-refreshing")).toHaveTextContent("idle");

    // Assert zero page refresh symptoms!
    expect(diffViewerMountCount.current).toBe(1);
    expect(shellRenders).toBe(initialShellRenders);
    expect(rootLoaderSpy.mock.calls.length).toBe(initialRootLoads);
    expect(routeLoaderSpy.mock.calls.length).toBe(initialRouteLoads);
    expect(scrollToSpy).not.toHaveBeenCalled();
    expect(router.state.location.search).toEqual({ from: "base:ps_1" });
  });
});
