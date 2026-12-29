import "@testing-library/jest-dom/vitest";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AccountWorkflowsHub } from "./AccountWorkflowsHub";

const apiMock = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
const routerMock = vi.hoisted(() => ({ navigate: vi.fn() }));

vi.mock("../../api/useApi", () => ({
  useApi: () => apiMock.current
}));

vi.mock("../../auth/AppAuthProvider", () => ({
  useAppAuth: () => ({ isLoaded: true, isSignedIn: true })
}));

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => routerMock.navigate,
  Link: ({
    children,
    params,
    to,
    ...rest
  }: {
    children: ReactNode;
    params?: Record<string, string>;
    to?: string;
    className?: string;
  }) => {
    let href = to ?? "#";
    if (to === "/runs/$runId" && params?.runId) href = `/runs/${params.runId}`;
    else if (to === "/accounts/$account/workflows/$" && params?.account) {
      href = `/accounts/${params.account}/workflows/${params._splat ?? ""}`;
    } else if (to === "/cs/$id" && params?.id) href = `/cs/${params.id}`;
    return (
      <a className={rest.className} href={href}>
        {children}
      </a>
    );
  }
}));

function renderWithQuery(element: ReactElement) {
  const qc = new QueryClient({
    defaultOptions: { mutations: { retry: false }, queries: { retry: false } }
  });
  return render(<QueryClientProvider client={qc}>{element}</QueryClientProvider>);
}

beforeEach(() => {
  routerMock.navigate = vi.fn();
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("AccountWorkflowsHub (v2 WorkflowService)", () => {
  it("lists account workflows across capability views, opens RunWorkflowModal with two-step confirmToken, and renders recent runs feed", async () => {
    const getWorkflow = vi.fn().mockResolvedValue({
      id: "ops/deploy",
      name: "deploy",
      displayName: "Deploy Production",
      folder: "/acme/ops",
      on: ["manual"],
      action: "bash",
      enabled: true,
      hasInputs: true,
      inputs: [{ name: "env", type: "string", defaultValue: "prod" }]
    });
    const triggerWorkflow = vi
      .fn()
      .mockResolvedValueOnce({
        confirmationRequired: true,
        confirmToken: "tok_wf_1",
        confirmMessage: "Confirm production deploy?"
      })
      .mockResolvedValueOnce({
        run: { id: "run_prod_99" }
      });

    apiMock.current = {
      listWorkflows: vi.fn().mockResolvedValue({
        workflows: [
          {
            id: "ops/deploy",
            name: "deploy",
            displayName: "Deploy Production",
            folder: "/acme/ops",
            on: ["manual"],
            action: "bash",
            enabled: true,
            hasInputs: true
          },
          {
            id: "nightly/cleanup",
            name: "cleanup",
            displayName: "Nightly Cleanup",
            folder: "/acme/nightly",
            on: ["schedule"],
            action: "bash",
            enabled: true,
            schedule: { cron: "0 3 * * *", timezone: "UTC" }
          }
        ],
        problems: [],
        nextCursor: ""
      }),
      getWorkflow,
      triggerWorkflow,
      listRuns: vi.fn().mockResolvedValue({
        runs: [
          {
            id: "run_feed_1",
            account: "acme",
            workflowId: "ops/deploy",
            eventKind: "manual",
            phase: "completed",
            conclusion: "success",
            createdAt: "2026-12-27T10:00:00Z"
          }
        ],
        nextCursor: ""
      })
    };

    renderWithQuery(<AccountWorkflowsHub account="acme" canRunManual isAccountAdmin />);

    expect(await screen.findByText("Deploy Production")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Deploy Production" })).toHaveAttribute(
      "href",
      "/accounts/acme/workflows/ops/deploy"
    );

    // Trigger manual run with two-step confirm challenge
    fireEvent.click(screen.getByRole("button", { name: "Run now" }));
    const dialog = await screen.findByRole("dialog");
    await waitFor(() =>
      expect(getWorkflow).toHaveBeenCalledWith({
        account: "acme",
        workflowId: "ops/deploy",
        includeLastRun: true
      })
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "Run workflow" }));
    await waitFor(() =>
      expect(triggerWorkflow).toHaveBeenNthCalledWith(1, {
        account: "acme",
        workflowId: "ops/deploy",
        inputs: { env: "prod" }
      })
    );
    expect(await within(dialog).findByText("Confirm production deploy?")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByLabelText("Confirm production deploy?"));
    fireEvent.click(within(dialog).getByRole("button", { name: "Confirm & run" }));
    await waitFor(() =>
      expect(triggerWorkflow).toHaveBeenNthCalledWith(2, {
        account: "acme",
        workflowId: "ops/deploy",
        inputs: { env: "prod" },
        confirmToken: "tok_wf_1"
      })
    );
    await waitFor(() =>
      expect(routerMock.navigate).toHaveBeenCalledWith({
        params: { runId: "run_prod_99" },
        to: "/runs/$runId"
      })
    );

    // Switch to Scheduled view
    fireEvent.click(screen.getByRole("tab", { name: /Scheduled/i }));
    expect(await screen.findByText("Nightly Cleanup")).toBeInTheDocument();

    // Switch to Recent Runs feed
    fireEvent.click(screen.getByRole("tab", { name: /Recent runs/i }));
    expect(await screen.findByRole("link", { name: /run_feed_1|ops\/deploy/i })).toBeInTheDocument();
  });
});
