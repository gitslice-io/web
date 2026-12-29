import "@testing-library/jest-dom/vitest";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { RunnersList } from "./RunnersList";

const apiMock = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));

vi.mock("../../api/useApi", () => ({ useApi: () => apiMock.current }));
vi.mock("@clerk/tanstack-react-start", () => ({
  useAuth: () => ({ isLoaded: true, isSignedIn: true })
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({
    children,
    params,
    to,
    "aria-label": ariaLabel
  }: {
    children: ReactNode;
    params?: Record<string, string>;
    to?: string;
    "aria-label"?: string;
  }) => {
    const href =
      to === "/runners/$runnerId" && params?.runnerId
        ? `/runners/${params.runnerId}`
        : (to ?? "#");
    return (
      <a aria-label={ariaLabel} href={href}>
        {children}
      </a>
    );
  }
}));

function renderRunners() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <RunnersList />
    </QueryClientProvider>
  );
}

const ownRunner = {
  id: "runner_own",
  account: "nic",
  name: "laptop-ci",
  runtime: "container",
  version: "0.4.8",
  status: "online",
  mine: true,
  poolSlices: [{ account: "nic", slice: "app" }]
};
const botRunner = {
  id: "runner_bot",
  account: "grok-bot",
  name: "grok-bot-ci",
  displayName: "Main CI",
  runtime: "container",
  status: "offline",
  lastSeenAt: new Date(Date.now() - 3 * 3600 * 1000).toISOString(),
  mine: false,
  poolSlices: []
};

describe("RunnersList", () => {
  afterEach(() => {
    cleanup();
    apiMock.current = {};
  });

  it("lists registered runners with their names, status, and assigned slice pools", async () => {
    apiMock.current = { listRunners: vi.fn().mockResolvedValue({ runners: [ownRunner, botRunner] }) };
    renderRunners();

    expect(await screen.findByText("laptop-ci")).toBeInTheDocument();
    expect(screen.getByText("online")).toBeInTheDocument();
    expect(screen.getByText("nic/app")).toBeInTheDocument();
    expect(screen.getByText(/v0\.4\.8/)).toBeInTheDocument();
    expect(screen.getByText("Main CI")).toBeInTheDocument();
    expect(screen.getByText(/starts as grok-bot-ci/)).toBeInTheDocument();
    expect(screen.getByText("offline")).toBeInTheDocument();
    expect(screen.getByText(/co-owned/)).toBeInTheDocument();
    expect(screen.getByText(/last seen/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Display name")).not.toBeInTheDocument();
  });

  it("says how to start a runner when there are none", async () => {
    apiMock.current = { listRunners: vi.fn().mockResolvedValue({ runners: [] }) };
    renderRunners();
    expect(await screen.findByText(/No runners registered yet/)).toBeInTheDocument();
    expect(screen.getAllByText(/gs runner start --name <name>/).length).toBeGreaterThanOrEqual(1);
  });

  it("renames a runner and clears its name via the Manage panel", async () => {
    const renameRunner = vi.fn().mockResolvedValue({ ...ownRunner, displayName: "Laptop" });
    apiMock.current = {
      listRunners: vi.fn().mockResolvedValue({ runners: [ownRunner, botRunner] }),
      renameRunner
    };
    renderRunners();

    fireEvent.click(await screen.findByRole("button", { name: "Manage laptop-ci" }));
    const input = screen.getByLabelText("Display name");
    expect(input).toHaveValue("laptop-ci");
    fireEvent.change(input, { target: { value: "  Laptop  " } });
    fireEvent.click(screen.getByRole("button", { name: "Save name" }));
    await waitFor(() =>
      expect(renameRunner).toHaveBeenCalledWith({ runnerId: "runner_own", displayName: "Laptop" })
    );

    fireEvent.click(screen.getByRole("button", { name: "Manage Main CI" }));
    fireEvent.click(screen.getByRole("button", { name: "Use grok-bot-ci" }));
    await waitFor(() =>
      expect(renameRunner).toHaveBeenCalledWith({ runnerId: "runner_bot", displayName: "" })
    );
  });

  it("shows why a rename was refused", async () => {
    apiMock.current = {
      listRunners: vi.fn().mockResolvedValue({ runners: [ownRunner] }),
      renameRunner: vi.fn().mockRejectedValue(new Error("another runner of nic is already shown as Laptop"))
    };
    renderRunners();

    fireEvent.click(await screen.findByRole("button", { name: "Manage laptop-ci" }));
    fireEvent.change(screen.getByLabelText("Display name"), { target: { value: "Laptop" } });
    fireEvent.click(screen.getByRole("button", { name: "Save name" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("already shown as Laptop");
  });

  it("shares a runner, stops sharing, and manages slice pool assignments via the Manage panel", async () => {
    const exposeRunner = vi.fn().mockResolvedValue({ ...ownRunner });
    const unexposeRunner = vi.fn().mockResolvedValue({ ...ownRunner });
    const setSliceRunnerPool = vi.fn().mockResolvedValue({});
    apiMock.current = {
      listRunners: vi.fn().mockResolvedValue({
        runners: [
          {
            ...ownRunner,
            manageable: true,
            exposedTo: [
              { account: "okou-ai", slice: "home" },
              { account: "nic", slice: "app" }
            ]
          },
          {
            id: "runner_shared",
            account: "alice",
            name: "t420",
            runtime: "container",
            status: "online",
            mine: false,
            manageable: false,
            poolAccounts: ["okou-ai"]
          }
        ]
      }),
      exposeRunner,
      unexposeRunner,
      setSliceRunnerPool
    };
    renderRunners();

    expect(await screen.findByText(/Shared with okou-ai \(account\), nic\/app/)).toBeInTheDocument();
    expect(screen.getByText("t420")).toBeInTheDocument();
    expect(screen.getByText("Shared")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Manage t420" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Manage laptop-ci" }));

    expect(
      screen.getByText(/Shared with \(their admins can add this runner to pools or target its labels\)/)
    ).toBeInTheDocument();
    expect(screen.getByText("okou-ai (account)")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Stop sharing laptop-ci with nic/app" }));
    await waitFor(() =>
      expect(unexposeRunner).toHaveBeenCalledWith({
        runnerId: "runner_own",
        slice: { account: "nic", slice: "app" }
      })
    );

    const input = screen.getByLabelText("Share laptop-ci with an account or slice");
    const share = screen.getByRole("button", { name: "Share" });
    expect(share).toBeDisabled();

    fireEvent.change(input, { target: { value: "okou-ai" } });
    fireEvent.click(share);
    await waitFor(() =>
      expect(exposeRunner).toHaveBeenCalledWith({
        runnerId: "runner_own",
        slice: { account: "okou-ai", slice: "home" }
      })
    );

    fireEvent.change(input, { target: { value: "gitslice/gitslice" } });
    fireEvent.click(share);
    await waitFor(() =>
      expect(exposeRunner).toHaveBeenCalledWith({
        runnerId: "runner_own",
        slice: { account: "gitslice", slice: "gitslice" }
      })
    );

    // Slice pool assignment via SetSliceRunnerPool
    fireEvent.click(screen.getByRole("button", { name: "Remove laptop-ci from slice pool nic/app" }));
    await waitFor(() =>
      expect(setSliceRunnerPool).toHaveBeenCalledWith({
        runnerId: "runner_own",
        slice: { account: "nic", slice: "app" },
        remove: true
      })
    );
  });

  it("says when a runner is shared with no account or slice inside Manage", async () => {
    apiMock.current = {
      listRunners: vi.fn().mockResolvedValue({
        runners: [{ ...ownRunner, manageable: true, exposedTo: [] }]
      })
    };
    renderRunners();
    fireEvent.click(await screen.findByRole("button", { name: "Manage laptop-ci" }));
    expect(screen.getByText(/Not shared with any account or slice yet/)).toBeInTheDocument();
  });

  it("renders machine specs, purpose labels, group pills, and edits labels inside Manage", async () => {
    const setRunnerLabels = vi.fn().mockResolvedValue({
      id: "runner_vm",
      account: "gitslice",
      name: "gitslice-prod-vm-deployer",
      runtime: "container",
      labels: ["prod-vm", "deploy"]
    });
    apiMock.current = {
      listRunners: vi.fn().mockResolvedValue({
        runners: [
          {
            id: "runner_vm",
            account: "gitslice",
            name: "gitslice-prod-vm-deployer",
            runtime: "container",
            version: "0.2.0",
            status: "online",
            mine: true,
            poolSlices: [],
            labels: ["prod-vm"],
            groups: ["@gitslice/prod-vm-runners"],
            metadata: {
              os: "linux",
              arch: "amd64",
              osVersion: "Ubuntu 24.04.2 LTS",
              cpuCores: 4,
              cpuModel: "Intel Xeon E2",
              memoryBytes: String(16 * 1024 * 1024 * 1024),
              diskFreeBytes: String(42 * 1024 * 1024 * 1024),
              containerRuntimes: ["docker"],
              allowHostExec: true,
              concurrency: 2,
              labels: ["prod-vm", "linux", "amd64"],
              hostname: "gitslice-prod-vm"
            }
          }
        ]
      }),
      setRunnerLabels
    };
    renderRunners();

    expect(await screen.findByText("gitslice-prod-vm-deployer")).toBeInTheDocument();
    expect(screen.getByText("Ubuntu 24.04.2 LTS · amd64")).toBeInTheDocument();
    expect(screen.getByText("4 CPU · 16 GiB")).toBeInTheDocument();
    expect(screen.getByText("42 GiB free")).toBeInTheDocument();
    expect(screen.getByText("Docker")).toBeInTheDocument();
    expect(screen.getByText("2 parallel")).toBeInTheDocument();
    expect(screen.getByText("@gitslice/prod-vm-runners")).toBeInTheDocument();
    expect(screen.getByText("prod-vm")).toBeInTheDocument();
    expect(screen.queryByText("linux")).not.toBeInTheDocument();
    expect(screen.queryByText("amd64")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Manage gitslice-prod-vm-deployer" }));
    expect(screen.getByText("gitslice-prod-vm")).toBeInTheDocument();
    expect(screen.getByText("Intel Xeon E2")).toBeInTheDocument();
    expect(screen.getByText("Container + host")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Quick add label deploy to gitslice-prod-vm-deployer" })
    );
    await waitFor(() =>
      expect(setRunnerLabels).toHaveBeenCalledWith({
        runnerId: "runner_vm",
        labels: ["prod-vm", "deploy"]
      })
    );
  });

  it("tucks offline runners inside a collapsible disclosure and filters by pool or label tag", async () => {
    apiMock.current = {
      listRunners: vi.fn().mockResolvedValue({
        runners: [
          botRunner,
          ownRunner,
          {
            id: "runner_deploy",
            account: "gitslice",
            name: "prod-deployer",
            runtime: "container",
            status: "online",
            labels: ["deploy"],
            groups: ["@gitslice/prod-vm-runners"]
          }
        ]
      })
    };
    renderRunners();

    expect(await screen.findByText("laptop-ci")).toBeInTheDocument();
    expect(screen.getByText("2 online · 1 offline")).toBeInTheDocument();
    expect(screen.getByText("Offline runners (1)")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "deploy" }));
    expect(screen.getByText("prod-deployer")).toBeInTheDocument();
    expect(screen.queryByText("laptop-ci")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Pool" }));
    expect(screen.getByText("laptop-ci")).toBeInTheDocument();
    expect(screen.queryByText("prod-deployer")).not.toBeInTheDocument();
  });

  it("renders inline 24h runner stats strip, low disk warning, uptime in Manage, and links Stats to /runners/$runnerId", async () => {
    apiMock.current = {
      listRunners: vi.fn().mockResolvedValue({
        runners: [
          {
            ...ownRunner,
            manageable: true,
            metadata: {
              os: "darwin",
              arch: "arm64",
              concurrency: 3,
              diskFreeBytes: String(3 * 1024 * 1024 * 1024),
              uptimeSeconds: String(3 * 3600 + 25 * 60)
            },
            stats24h: {
              totalRuns: 42,
              passedRuns: 38,
              failedRuns: 2,
              erroredRuns: 0,
              runningRuns: 2,
              queuedRuns: 1,
              queueP50Ms: "2100",
              runP50Ms: "48000"
            }
          }
        ]
      })
    };
    renderRunners();

    expect(await screen.findByText("2/3 busy")).toBeInTheDocument();
    expect(screen.getByText("1 queued")).toBeInTheDocument();
    expect(screen.getByText(/runs \(24h\) · 95% pass · 2s queue p50 · 48s run p50/)).toBeInTheDocument();
    expect(screen.getByText(/Low disk:/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Manage laptop-ci" }));
    expect(screen.getByText("3h 25m")).toBeInTheDocument();

    const statsLink = screen.getByRole("link", { name: "Stats laptop-ci" });
    expect(statsLink).toHaveAttribute("href", "/runners/runner_own");
    expect(screen.queryByLabelText("Runner throughput chart")).not.toBeInTheDocument();
  });

  it("renders cache telemetry inside Manage without cluttering the compact runner row", async () => {
    const GiB = 1024 ** 3;
    apiMock.current = {
      listRunners: vi.fn().mockResolvedValue({
        runners: [
          {
            ...ownRunner,
            manageable: true,
            metadata: {
              os: "linux",
              arch: "amd64",
              diskFreeBytes: String(120 * GiB),
              checkCacheUsedBytes: String(18 * GiB),
              checkCacheMaxBytes: String(200 * GiB),
              builderCacheUsedBytes: String(12 * GiB),
              builderCacheMaxBytes: String(50 * GiB)
            }
          }
        ]
      })
    };
    renderRunners();

    expect(await screen.findByText("laptop-ci")).toBeInTheDocument();
    expect(screen.queryByText("Check cache")).not.toBeInTheDocument();
    expect(screen.queryByText("Builder cache")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Manage laptop-ci" }));
    expect(screen.getByText("Check cache")).toBeInTheDocument();
    expect(screen.getByText("18 GiB / 200 GiB")).toBeInTheDocument();
    expect(screen.getByText("Builder cache")).toBeInTheDocument();
    expect(screen.getByText("12 GiB / 50 GiB")).toBeInTheDocument();
  });

  it("handles unlimited, max-only, high-pressure, and unset cache fields cleanly in Manage", async () => {
    const GiB = 1024 ** 3;
    apiMock.current = {
      listRunners: vi.fn().mockResolvedValue({
        runners: [
          {
            ...ownRunner,
            id: "runner_unlimited",
            name: "unlimited-runner",
            manageable: true,
            metadata: {
              os: "linux",
              arch: "amd64",
              checkCacheUsedBytes: String(18 * GiB),
              checkCacheMaxBytes: "0",
              builderCacheMaxBytes: String(50 * GiB)
            }
          },
          {
            ...ownRunner,
            id: "runner_hot",
            name: "hot-cache-runner",
            manageable: true,
            metadata: {
              os: "linux",
              arch: "amd64",
              checkCacheUsedBytes: String(180 * GiB),
              checkCacheMaxBytes: String(200 * GiB)
            }
          },
          {
            ...ownRunner,
            id: "runner_legacy",
            name: "legacy-runner",
            manageable: true,
            metadata: {
              os: "linux",
              arch: "amd64",
              diskFreeBytes: String(80 * GiB)
            }
          }
        ]
      })
    };
    renderRunners();

    fireEvent.click(await screen.findByRole("button", { name: "Manage unlimited-runner" }));
    expect(screen.getByText("18 GiB / unlimited")).toBeInTheDocument();
    expect(screen.getByText("50 GiB max")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Manage hot-cache-runner" }));
    const hotValue = screen.getByText("180 GiB / 200 GiB");
    expect(hotValue).toHaveAttribute("title", "180 GiB / 200 GiB (90% of limit)");
    expect(hotValue.className).toContain("text-amber-700");

    fireEvent.click(screen.getByRole("button", { name: "Manage unlimited-runner" }));
    fireEvent.click(screen.getByRole("button", { name: "Manage hot-cache-runner" }));
    fireEvent.click(screen.getByRole("button", { name: "Manage legacy-runner" }));
    expect(screen.getByText("80 GiB")).toBeInTheDocument();
    expect(screen.queryByText("Check cache")).not.toBeInTheDocument();
    expect(screen.queryByText("Builder cache")).not.toBeInTheDocument();
    expect(screen.queryByText(/0 B \/ 0 B|NaN/)).not.toBeInTheDocument();
  });

  it("renders nothing when the runners cannot be listed", async () => {
    apiMock.current = { listRunners: vi.fn().mockRejectedValue(new Error("unavailable")) };
    const { container } = renderRunners();
    await waitFor(() => expect(apiMock.current.listRunners).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});
