import "@testing-library/jest-dom/vitest";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { RunnerStatsPage } from "./RunnerStatsPage";

const apiMock = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
const routerState = vi.hoisted(() => ({
  params: { runnerId: "runner_123" } as Record<string, string>,
  search: {} as Record<string, unknown>,
  navigate: vi.fn()
}));

vi.mock("../api/useApi", () => ({ useApi: () => apiMock.current }));
vi.mock("../auth/AppAuthProvider", () => ({
  useAppAuth: () => ({ isLoaded: true, isSignedIn: true })
}));
vi.mock("../state/homeTarget", () => ({
  useHomeTarget: () => ({ to: "/", params: undefined })
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({
    children,
    params,
    to
  }: {
    children: ReactNode;
    params?: Record<string, string>;
    to?: string;
  }) => {
    let href = to ?? "#";
    if (to === "/runs/$runId" && params?.runId) {
      href = `/runs/${params.runId}`;
    } else if (to === "/cs/$id" && params?.id) {
      href = `/cs/${params.id}`;
    } else if (to === "/accounts/$account" && params?.account) {
      href = `/accounts/${params.account}`;
    }
    return <a href={href}>{children}</a>;
  },
  useNavigate: () => routerState.navigate,
  useParams: () => routerState.params,
  useSearch: () => routerState.search
}));

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <RunnerStatsPage />
    </QueryClientProvider>
  );
}

describe("RunnerStatsPage", () => {
  afterEach(() => {
    cleanup();
    apiMock.current = {};
    routerState.params = { runnerId: "runner_123" };
    routerState.search = {};
    routerState.navigate.mockReset();
  });

  it("renders runner header, specs, pool assignments, KPIs, throughput chart, per-workflow breakdown, and clickable recent runs", async () => {
    const setAccountRunnerPool = vi.fn().mockResolvedValue({
      account: "gitslice",
      runnerIds: ["runner_123"],
      runnerNames: ["Mac Studio CI"]
    });
    const setSliceRunnerPool = vi.fn().mockResolvedValue({});
    const getRunnerStats = vi.fn().mockResolvedValue({
      runnerId: "runner_123",
      window: "24h",
      runner: {
        id: "runner_123",
        account: "gitslice",
        name: "mac-studio-ci",
        displayName: "Mac Studio CI",
        status: "online",
        version: "0.9.1",
        manageable: true,
        poolAccounts: [],
        poolSlices: [{ account: "gitslice", slice: "web" }],
        metadata: {
          os: "darwin",
          arch: "arm64",
          cpuCores: 14,
          memoryBytes: String(36 * 1024 * 1024 * 1024),
          diskFreeBytes: String(120 * 1024 * 1024 * 1024),
          concurrency: 3,
          uptimeSeconds: String(5 * 3600 + 12 * 60),
          checkCacheUsedBytes: String(18 * 1024 * 1024 * 1024),
          checkCacheMaxBytes: String(200 * 1024 * 1024 * 1024),
          builderCacheUsedBytes: String(12 * 1024 * 1024 * 1024),
          builderCacheMaxBytes: String(50 * 1024 * 1024 * 1024)
        }
      },
      summary: {
        totalRuns: 42,
        passedRuns: 38,
        failedRuns: 2,
        erroredRuns: 0,
        runningRuns: 1,
        queuedRuns: 0,
        queueP50Ms: "2100",
        queueP95Ms: "5400",
        queueMeanMs: "2600",
        runP50Ms: "48000",
        runP95Ms: "120000",
        totalP50Ms: "51000",
        totalExecMs: "1800000"
      },
      workflows: [
        {
          workflowId: "src/e2e-cli",
          totalRuns: 18,
          passedRuns: 17,
          failedRuns: 1,
          erroredRuns: 0,
          queueP50Ms: "1900",
          runP50Ms: "62000",
          runP95Ms: "110000",
          totalExecMs: "1120000"
        }
      ],
      buckets: [
        {
          bucketStart: "2026-12-06T07:00:00Z",
          totalRuns: 12,
          passedRuns: 11,
          failedRuns: 1,
          erroredRuns: 0,
          queueP50Ms: "2000"
        },
        {
          bucketStart: "2026-12-06T08:00:00Z",
          totalRuns: 30,
          passedRuns: 27,
          failedRuns: 1,
          erroredRuns: 0,
          queueP50Ms: "2100"
        }
      ],
      recentRuns: [
        {
          id: "run_recent_1",
          changesetId: "cs_abcdef123456",
          workflowId: "src/e2e-cli",
          phase: "completed",
          conclusion: "success",
          queueMs: "1800",
          durationMs: "45000",
          createdAt: new Date(Date.now() - 5 * 60 * 1000).toISOString()
        }
      ]
    });
    apiMock.current = {
      getRunnerStats,
      getAccountRunnerPool: vi.fn().mockResolvedValue({
        account: "gitslice",
        runnerIds: [],
        runnerNames: []
      }),
      setAccountRunnerPool,
      setSliceRunnerPool
    };

    renderPage();

    await waitFor(() =>
      expect(getRunnerStats).toHaveBeenCalledWith({ runnerId: "runner_123", window: "24h" })
    );
    expect(await screen.findByRole("heading", { name: "Mac Studio CI" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "@gitslice" })).toHaveAttribute(
      "href",
      "/accounts/gitslice"
    );
    expect(screen.getByText("Uptime 5h 12m")).toBeInTheDocument();
    expect(screen.getByText("1/3 busy")).toBeInTheDocument();
    expect(screen.getByText("Check cache")).toBeInTheDocument();
    expect(screen.getByText("18 GiB / 200 GiB")).toBeInTheDocument();
    expect(screen.getByText("Builder cache")).toBeInTheDocument();
    expect(screen.getByText("12 GiB / 50 GiB")).toBeInTheDocument();
    expect(screen.getByText("42")).toBeInTheDocument();
    expect(screen.getByText("95%")).toBeInTheDocument();
    expect(screen.getByLabelText("Runner throughput chart")).toBeInTheDocument();
    expect(screen.getAllByText("src/e2e-cli").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByRole("link", { name: "abcdef1234" })).toHaveAttribute("href", "/cs/abcdef1234");
    expect(screen.getByRole("link", { name: /Open run/ })).toHaveAttribute("href", "/runs/run_recent_1");

    // Pool management via SetAccountRunnerPool
    fireEvent.click(screen.getByRole("button", { name: "Add to @gitslice default pool" }));
    await waitFor(() =>
      expect(setAccountRunnerPool).toHaveBeenCalledWith({
        account: "gitslice",
        runnerId: "runner_123",
        add: true
      })
    );

    // Switching window updates the URL search param.
    fireEvent.click(screen.getByRole("button", { name: "7d" }));
    expect(routerState.navigate).toHaveBeenCalledWith({
      params: { runnerId: "runner_123" },
      replace: true,
      search: { window: "7d" },
      to: "/runners/$runnerId"
    });
  });

  it("reads the window from search params and shows an error notice when stats cannot load", async () => {
    routerState.search = { window: "30d" };
    const getRunnerStats = vi.fn().mockRejectedValue(new Error("runner not found"));
    apiMock.current = { getRunnerStats };

    renderPage();

    await waitFor(() =>
      expect(getRunnerStats).toHaveBeenCalledWith({ runnerId: "runner_123", window: "30d" })
    );
    expect(await screen.findByText("Could not load runner stats")).toBeInTheDocument();
    expect(screen.getByText(/runner not found/)).toBeInTheDocument();
  });

  it("omits cache rows on older runners without cache telemetry", async () => {
    const getRunnerStats = vi.fn().mockResolvedValue({
      runnerId: "runner_123",
      window: "24h",
      runner: {
        id: "runner_123",
        account: "gitslice",
        name: "legacy-ci",
        status: "online",
        metadata: {
          os: "linux",
          arch: "amd64",
          diskFreeBytes: String(60 * 1024 * 1024 * 1024)
        }
      },
      summary: { totalRuns: 0 }
    });
    apiMock.current = { getRunnerStats };

    renderPage();

    expect(await screen.findByRole("heading", { name: "legacy-ci" })).toBeInTheDocument();
    expect(screen.queryByText("Check cache")).not.toBeInTheDocument();
    expect(screen.queryByText("Builder cache")).not.toBeInTheDocument();
    expect(screen.queryByText(/0 B \/ 0 B|NaN/)).not.toBeInTheDocument();
  });
});
