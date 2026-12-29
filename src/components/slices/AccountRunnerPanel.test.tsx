import "@testing-library/jest-dom/vitest";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AccountRunnerPanel } from "./AccountRunnerPanel";

const apiMock = vi.hoisted(() => ({
  current: {} as Record<string, unknown>
}));

vi.mock("../../api/useApi", () => ({
  useApi: () => apiMock.current
}));

function renderWithQuery(element: ReactElement) {
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false }, queries: { retry: false } }
  });
  return render(<QueryClientProvider client={client}>{element}</QueryClientProvider>);
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("AccountRunnerPanel", () => {
  it("adds an available online runner to the account pool in one click via SetAccountRunnerPool", async () => {
    const setAccountRunnerPool = vi.fn().mockResolvedValue({
      account: "acme",
      runnerIds: ["runner_1"],
      runnerNames: ["main-runner"]
    });
    apiMock.current = {
      getAccountRunnerPool: vi.fn().mockResolvedValue({
        account: "acme",
        runnerIds: [],
        runnerNames: []
      }),
      listRunners: vi.fn().mockResolvedValue({
        runners: [
          { id: "runner_1", name: "main-runner", status: "online", runtime: "container", manageable: true },
          { id: "runner_2", name: "backup-runner", status: "online", runtime: "container", manageable: true }
        ]
      }),
      setAccountRunnerPool
    };

    renderWithQuery(<AccountRunnerPanel account="acme" canEdit />);

    expect(await screen.findByText(/No default runners configured for @acme/)).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: "Add to pool: main-runner" }));

    await waitFor(() =>
      expect(setAccountRunnerPool).toHaveBeenCalledWith({
        account: "acme",
        add: true,
        runnerId: "runner_1"
      })
    );
    expect(await screen.findByText("Runner pool updated.")).toBeInTheDocument();
  });

  it("shows structured specs, labels, Make primary, and excludes host_only runners from pool candidates", async () => {
    const setAccountRunnerPool = vi.fn().mockResolvedValue({
      account: "acme",
      runnerIds: ["runner_2", "runner_1"],
      runnerNames: ["devbox", "mac-ci"]
    });
    apiMock.current = {
      getAccountRunnerPool: vi.fn().mockResolvedValue({
        account: "acme",
        runnerIds: ["runner_1", "runner_2"],
        runnerNames: ["mac-ci", "devbox"]
      }),
      listRunners: vi.fn().mockResolvedValue({
        runners: [
          {
            id: "runner_1",
            name: "mac-ci",
            status: "online",
            runtime: "container",
            version: "dev",
            manageable: true,
            metadata: {
              os: "darwin",
              arch: "arm64",
              osVersion: "macOS 15.3",
              cpuCores: 14,
              memoryBytes: String(64 * 1024 * 1024 * 1024),
              containerRuntimes: ["docker"],
              labels: ["macos-builder", "darwin", "arm64"]
            }
          },
          {
            id: "runner_2",
            name: "devbox",
            status: "online",
            runtime: "container",
            version: "0.4.38",
            manageable: true
          },
          {
            id: "runner_host",
            name: "vm-deployer",
            status: "online",
            runtime: "host_only",
            version: "0.2.0",
            manageable: true
          }
        ]
      }),
      setAccountRunnerPool
    };

    renderWithQuery(<AccountRunnerPanel account="acme" canEdit />);

    expect(await screen.findByText("Primary")).toBeInTheDocument();
    expect(screen.getByText("Fallback #2")).toBeInTheDocument();
    expect(screen.getByText("macOS 15.3 · arm64")).toBeInTheDocument();
    expect(screen.getByText("14 CPU · 64 GiB")).toBeInTheDocument();
    expect(screen.getByText("Docker")).toBeInTheDocument();
    expect(screen.getByText("dev")).toBeInTheDocument();
    expect(screen.getByText("macos-builder")).toBeInTheDocument();
    // host_only runners without container runtimes are not offered as pool candidates.
    expect(screen.queryByRole("button", { name: "Add to pool: vm-deployer" })).not.toBeInTheDocument();

    // Promoting a fallback preserves the remaining pool members.
    fireEvent.click(screen.getByRole("button", { name: "Make primary (devbox)" }));
    await waitFor(() => {
      expect(setAccountRunnerPool).toHaveBeenNthCalledWith(1, {
        account: "acme",
        runnerId: "runner_2"
      });
      expect(setAccountRunnerPool).toHaveBeenNthCalledWith(2, {
        account: "acme",
        add: true,
        runnerId: "runner_1"
      });
    });
  });

  it("queries runners forAccount and allows selecting cross-account shared runners", async () => {
    const listRunners = vi.fn().mockResolvedValue({
      runners: [
        {
          id: "runner_shared",
          account: "alice",
          name: "t420",
          status: "online",
          runtime: "container",
          manageable: false,
          labels: ["ci"]
        }
      ]
    });
    const setAccountRunnerPool = vi.fn().mockResolvedValue({
      account: "okou-ai",
      runnerIds: ["runner_shared"],
      runnerNames: ["t420"]
    });
    apiMock.current = {
      getAccountRunnerPool: vi.fn().mockResolvedValue({
        account: "okou-ai",
        runnerIds: [],
        runnerNames: []
      }),
      listRunners,
      setAccountRunnerPool
    };

    renderWithQuery(<AccountRunnerPanel account="okou-ai" canEdit />);

    expect(await screen.findByText("t420")).toBeInTheDocument();
    expect(listRunners).toHaveBeenCalledWith({ forAccount: "okou-ai" });
    expect(screen.getByText("Shared")).toBeInTheDocument();
    expect(screen.getByText("@alice")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Add to pool: t420" }));
    await waitFor(() =>
      expect(setAccountRunnerPool).toHaveBeenCalledWith({
        account: "okou-ai",
        add: true,
        runnerId: "runner_shared"
      })
    );
  });
});
