import "@testing-library/jest-dom/vitest";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FactoryPage } from "./FactoryPage";

const apiMock = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
const routerState = vi.hoisted(() => ({
  params: { account: "gitslice" } as Record<string, string>
}));
const selectionState = vi.hoisted(() => ({
  memberships: [{ account: "gitslice", kind: "organization", role: "admin" }]
}));

vi.mock("../api/useApi", () => ({ useApi: () => apiMock.current }));
vi.mock("../state/selection", () => ({
  useSelection: () => selectionState
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to }: { children: ReactNode; to?: string }) => <a href={to}>{children}</a>,
  useParams: () => routerState.params
}));

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <FactoryPage />
    </QueryClientProvider>
  );
}

describe("FactoryPage", () => {
  afterEach(() => {
    cleanup();
    apiMock.current = {};
    routerState.params = { account: "gitslice" };
    selectionState.memberships = [{ account: "gitslice", kind: "organization", role: "admin" }];
  });

  it("renders decisions, active agent runs, BYOA runners, and resolves decisions + cancels runs + toggles kill-switch", async () => {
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
    const listDecisions = vi.fn().mockResolvedValue({
      pendingCount: 1,
      resolvedCount: 2,
      decisions: [
        {
          id: "dec_1",
          account: "gitslice",
          title: "Approve cloud GPU spend",
          question: "Can we allocate $200/mo for benchmark runners?",
          options: ["approve", "reject"],
          status: "pending",
          riskLevel: "high",
          estimatedCost: "$200/mo",
          createdByUsername: "ops-agent",
          commitToPath: "/gitslice/ops/decisions/gpu.md"
        }
      ]
    });
    const resolveDecision = vi.fn().mockResolvedValue({
      id: "dec_1",
      title: "Approve cloud GPU spend",
      status: "resolved",
      chosenOption: "approve"
    });
    const listAutomationRuns = vi.fn().mockResolvedValue({
      runs: [
        {
          id: "arun_100",
          account: "gitslice",
          automationId: "src/auto-fix-issue",
          folder: "/gitslice/src",
          action: "agent",
          eventKind: "issue.labeled",
          status: "running",
          createdAt: "2026-12-12T04:00:00Z"
        }
      ]
    });
    const cancelAutomationRun = vi.fn().mockResolvedValue({
      id: "arun_100",
      status: "canceled"
    });
    const listRunners = vi.fn().mockResolvedValue({
      daemons: [
        {
          id: "daemon_agent_1",
          account: "gitslice",
          name: "mac-studio-agents",
          status: "online",
          labels: ["coding-agent"],
          metadata: {
            agentHarnesses: ["claude", "codex"],
            agentSandbox: "host"
          }
        }
      ]
    });

    apiMock.current = {
      getAgentPauseState,
      setAgentPauseState,
      listDecisions,
      resolveDecision,
      listAutomationRuns,
      cancelAutomationRun,
      listRunners
    };

    renderPage();

    expect(await screen.findByRole("heading", { name: "Factory Control Room" })).toBeInTheDocument();
    expect(await screen.findByText("Approve cloud GPU spend")).toBeInTheDocument();
    expect(screen.getByText("risk: high")).toBeInTheDocument();
    expect(screen.getByText("$200/mo")).toBeInTheDocument();
    expect(screen.getByText("src/auto-fix-issue")).toBeInTheDocument();
    expect(screen.getByText("mac-studio-agents")).toBeInTheDocument();
    expect(screen.getByText("harness:claude")).toBeInTheDocument();
    expect(screen.getByText("harness:codex")).toBeInTheDocument();
    expect(screen.getByText("sandbox:host")).toBeInTheDocument();

    // Resolve the pending HITL decision with a comment.
    const noteInput = screen.getByLabelText("Resolution note (optional)");
    fireEvent.change(noteInput, { target: { value: "Approved for Q1." } });
    fireEvent.click(screen.getByRole("button", { name: "approve" }));

    await waitFor(() =>
      expect(resolveDecision).toHaveBeenCalledWith({
        id: "dec_1",
        chosenOption: "approve",
        comment: "Approved for Q1.",
        cancel: false
      })
    );

    // Cancel the active agent run.
    fireEvent.click(screen.getByRole("button", { name: "Cancel run" }));
    await waitFor(() =>
      expect(cancelAutomationRun).toHaveBeenCalledWith({ runId: "arun_100" })
    );

    // Engage emergency kill-switch via native <dialog>.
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

    // Verify paused alert banner appears.
    expect(await screen.findByText("Autonomous agents paused")).toBeInTheDocument();
    expect(screen.getByText("Reason: Incident drill")).toBeInTheDocument();
  });
});
