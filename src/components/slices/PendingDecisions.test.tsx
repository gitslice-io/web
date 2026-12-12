import "@testing-library/jest-dom/vitest";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PendingDecisions } from "./PendingDecisions";

const apiMock = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
const selectionState = vi.hoisted(() => ({
  memberships: [{ account: "gitslice", kind: "organization", role: "admin" }]
}));

vi.mock("../../api/useApi", () => ({ useApi: () => apiMock.current }));
vi.mock("../../auth/AppAuthProvider", () => ({
  useAppAuth: () => ({ isLoaded: true, isSignedIn: true })
}));
vi.mock("../../state/selection", () => ({
  useSelection: () => selectionState
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to }: { children: ReactNode; to?: string }) => <a href={to}>{children}</a>
}));

function renderDecisions() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <PendingDecisions />
    </QueryClientProvider>
  );
}

describe("PendingDecisions", () => {
  afterEach(() => {
    cleanup();
    apiMock.current = {};
    selectionState.memberships = [{ account: "gitslice", kind: "organization", role: "admin" }];
  });

  it("renders nothing when there are no pending decisions", async () => {
    apiMock.current = {
      listDecisions: vi.fn().mockResolvedValue({ decisions: [] })
    };
    const { container } = renderDecisions();
    await waitFor(() => expect(apiMock.current.listDecisions).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it("renders pending decisions and resolves inline with an optional note", async () => {
    const listDecisions = vi.fn().mockResolvedValue({
      decisions: [
        {
          id: "dec_42",
          account: "gitslice",
          title: "Approve GPU runner spend",
          question: "Allocate $200/mo for benchmark runners?",
          options: ["approve", "reject"],
          status: "pending",
          riskLevel: "high",
          estimatedCost: "$200/mo",
          createdByUsername: "ops-agent"
        }
      ]
    });
    const resolveDecision = vi.fn().mockResolvedValue({
      id: "dec_42",
      title: "Approve GPU runner spend",
      status: "resolved",
      chosenOption: "approve"
    });
    apiMock.current = { listDecisions, resolveDecision };

    renderDecisions();

    expect(await screen.findByText("Approve GPU runner spend")).toBeInTheDocument();
    expect(screen.getByText("risk: high")).toBeInTheDocument();
    expect(screen.getByText("$200/mo")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Resolution note (optional)"), {
      target: { value: "Approved for Q1." }
    });
    fireEvent.click(screen.getByRole("button", { name: "approve" }));

    await waitFor(() =>
      expect(resolveDecision).toHaveBeenCalledWith({
        id: "dec_42",
        chosenOption: "approve",
        comment: "Approved for Q1.",
        cancel: false
      })
    );
  });
});
