import "@testing-library/jest-dom/vitest";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CommandPalette } from "./CommandPalette";

const apiMock = vi.hoisted(() => ({
  current: {} as Record<string, unknown>
}));

const authMock = vi.hoisted(() => ({
  current: {
    getToken: vi.fn().mockResolvedValue("tok"),
    isLoaded: true,
    isSignedIn: true
  }
}));

const routerMock = vi.hoisted(() => ({
  navigate: vi.fn()
}));

vi.mock("../api/useApi", () => ({
  useApi: () => apiMock.current
}));

vi.mock("../auth/AppAuthProvider", () => ({
  useAppAuth: () => authMock.current
}));

vi.mock("../state/selection", () => ({
  useSelection: () => ({
    account: "gitslice",
    activeAccount: "gitslice"
  })
}));

vi.mock("../state/homeTarget", () => ({
  useHomeTarget: () => ({
    to: "/accounts/$account",
    params: { account: "gitslice" }
  })
}));

vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useNavigate: () => routerMock.navigate
}));

function renderWithQuery(element: ReactElement) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } }
  });
  return render(<QueryClientProvider client={qc}>{element}</QueryClientProvider>);
}

beforeEach(() => {
  routerMock.navigate = vi.fn();
  apiMock.current = {
    listSlices: vi.fn().mockResolvedValue({ slices: [] }),
    listWorkflows: vi.fn().mockResolvedValue({
      workflows: [
        {
          id: "ops/apply-vm-config",
          displayName: "Apply VM Config",
          description: "Rolls out systemd and Caddy updates to production VMs.",
          folder: "/gitslice/ops",
          on: ["manual"]
        },
        {
          id: "daily-security-review",
          displayName: "Daily Security Review",
          description: "Automated security audit loop.",
          folder: "/gitslice",
          on: ["schedule", "manual"],
          schedule: { cron: "0 9 * * *" }
        }
      ]
    })
  };
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("CommandPalette workflows and run ID jump", () => {
  it("recognizes bare run_ IDs and jumps straight to /runs/<id> on Enter", async () => {
    const onClose = vi.fn();
    renderWithQuery(<CommandPalette onClose={onClose} open />);

    const input = screen.getByLabelText("Command palette search");
    fireEvent.change(input, { target: { value: "run_01abc999" } });

    expect(screen.getByText("Open run run_01abc999")).toBeInTheDocument();
    fireEvent.keyDown(input, { key: "Enter" });

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(routerMock.navigate).toHaveBeenCalledWith({
      to: "/runs/$runId",
      params: { runId: "run_01abc999" }
    });
  });

  it("searches account workflows by name/description and jumps to /accounts/$account/workflows/$", async () => {
    const onClose = vi.fn();
    renderWithQuery(<CommandPalette onClose={onClose} open />);

    const input = screen.getByLabelText("Command palette search");
    fireEvent.change(input, { target: { value: "systemd" } });

    const wfOption = await screen.findByRole("option", { name: /Apply VM Config/i });
    fireEvent.click(wfOption);

    await waitFor(() =>
      expect(routerMock.navigate).toHaveBeenCalledWith({
        to: "/accounts/$account/workflows/$",
        params: { account: "gitslice", _splat: "ops/apply-vm-config" }
      })
    );
    expect(onClose).toHaveBeenCalled();
  });
});
