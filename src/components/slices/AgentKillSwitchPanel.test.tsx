import "@testing-library/jest-dom/vitest";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AgentKillSwitchPanel, AgentPausedBanner } from "./AgentKillSwitchPanel";

const apiMock = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));

vi.mock("../../api/useApi", () => ({ useApi: () => apiMock.current }));
vi.mock("../../auth/AppAuthProvider", () => ({
  useAppAuth: () => ({ isLoaded: true, isSignedIn: true })
}));

function renderWithQuery(ui: React.ReactNode) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
}

describe("AgentKillSwitchPanel & AgentPausedBanner", () => {
  afterEach(() => {
    cleanup();
    apiMock.current = {};
  });

  it("pauses via native <dialog> and displays AgentPausedBanner only while paused", async () => {
    let pauseState = {
      scopeKind: "account",
      scopeId: "gitslice",
      automationsPaused: false,
      agentSubmitsPaused: false,
      reason: ""
    };

    const getAgentPauseState = vi.fn().mockImplementation(async () => pauseState);
    const setAgentPauseState = vi.fn().mockImplementation(async (req: Record<string, unknown>) => {
      pauseState = {
        scopeKind: "account",
        scopeId: "gitslice",
        automationsPaused: Boolean(req.automationsPaused),
        agentSubmitsPaused: Boolean(req.agentSubmitsPaused),
        reason: String(req.reason ?? ""),
        pausedByUsername: "alice"
      } as typeof pauseState;
      return pauseState;
    });
    apiMock.current = { getAgentPauseState, setAgentPauseState };

    renderWithQuery(
      <div>
        <AgentPausedBanner account="gitslice" canAdmin />
        <AgentKillSwitchPanel account="gitslice" canEdit />
      </div>
    );

    expect(await screen.findByText("Active")).toBeInTheDocument();
    expect(screen.queryByText(/Autonomous agents paused for/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Pause agents" }));
    const reasonInput = await screen.findByLabelText("Reason (optional)");
    fireEvent.change(reasonInput, { target: { value: "Incident drill" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm pause" }));

    await waitFor(() =>
      expect(setAgentPauseState).toHaveBeenCalledWith({
        account: "gitslice",
        automationsPaused: true,
        agentSubmitsPaused: true,
        reason: "Incident drill"
      })
    );

    expect(await screen.findByText("Autonomous agents paused for @gitslice")).toBeInTheDocument();
    expect(screen.getAllByText(/Reason: Incident drill/)).toHaveLength(2);
  });
});
