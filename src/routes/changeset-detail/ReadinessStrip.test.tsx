import "@testing-library/jest-dom/vitest";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ReadinessStrip, summarizeChecksAndWorkflows } from "./ReadinessStrip";
import { summarizeApprovals } from "./approvalSummary";

const apiMock = vi.hoisted(() => ({
  current: {} as Record<string, unknown>
}));

vi.mock("../../api/useApi", () => ({
  useApi: () => apiMock.current
}));

vi.mock("@tanstack/react-router", () => ({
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
    title?: string;
  }) => {
    const href =
      to === "/runs/$runId" && params?.runId
        ? `/runs/${params.runId}`
        : to === "/cs/$id" && params?.id
          ? `/cs/${params.id}`
          : "#";
    return (
      <a href={href} {...rest}>
        {children}
      </a>
    );
  }
}));

function renderWithQuery(element: ReactElement) {
  const client = new QueryClient({
    defaultOptions: {
      mutations: { retry: false },
      queries: { retry: false }
    }
  });
  return render(<QueryClientProvider client={client}>{element}</QueryClientProvider>);
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("summarizeChecksAndWorkflows & ReadinessStrip", () => {
  it("summarizes passed, overridden, not_applicable, running, failed, config_error, and signed-out states concisely", () => {
    expect(summarizeChecksAndWorkflows([], [], true)).toEqual({
      label: "Sign in for checks",
      tone: "muted",
      live: false
    });
    expect(summarizeChecksAndWorkflows([], [], false, true)).toEqual({
      label: "Check config error",
      tone: "failed",
      live: false
    });
    expect(
      summarizeChecksAndWorkflows(
        [
          { checkKey: "c1", status: "passed" },
          { checkKey: "c2", status: "passed" },
          { checkKey: "c3", status: "not_applicable", applicability: "not_applicable" }
        ],
        [],
        false
      )
    ).toEqual({
      label: "2/2 checks passed",
      tone: "passed",
      live: false
    });
    expect(
      summarizeChecksAndWorkflows(
        [
          { checkKey: "c1", status: "passed" },
          { checkKey: "c2", status: "running" }
        ],
        [],
        false
      )
    ).toEqual({
      label: "Checks 1/2",
      tone: "running",
      live: true
    });
    expect(
      summarizeChecksAndWorkflows(
        [
          { checkKey: "c1", status: "passed" },
          { checkKey: "c2", status: "failed" }
        ],
        [],
        false
      )
    ).toEqual({
      label: "1/2 checks failed",
      tone: "failed",
      live: false
    });
    expect(
      summarizeChecksAndWorkflows(
        [],
        [{ id: "run_to", workflowId: "ci/build", phase: "completed", conclusion: "timed_out" }],
        false
      )
    ).toEqual({
      label: "1 workflow failed",
      tone: "failed",
      live: false
    });
    // Canceled/superseded runs are neutral, never red failures.
    expect(
      summarizeChecksAndWorkflows(
        [{ checkKey: "c1", status: "passed" }],
        [
          { id: "run_ok", workflowId: "web/build", phase: "completed", conclusion: "success" },
          { id: "run_sup", workflowId: "web/deploy-web", phase: "canceled", conclusion: "canceled" }
        ],
        false
      )
    ).toEqual({
      label: "1/1 check passed",
      tone: "passed",
      live: false
    });
    expect(
      summarizeChecksAndWorkflows(
        [],
        [{ id: "run_sup", workflowId: "web/deploy-web", phase: "canceled", conclusion: "canceled" }],
        false
      )
    ).toEqual({
      label: "1 workflow canceled",
      tone: "muted",
      live: false
    });
    expect(
      summarizeChecksAndWorkflows([{ checkKey: "c1", status: "canceled" }], [], false)
    ).toEqual({
      label: "1/1 check canceled",
      tone: "muted",
      live: false
    });
  });

  it("combines approvals and checks into one collapsible disclosure without duplicate Approve buttons", async () => {
    apiMock.current = {
      listChecks: vi.fn().mockResolvedValue({
        requirementSetId: "rs_1",
        checks: [
          {
            checkKey: "gitslice/test",
            status: "passed",
            required: true,
            activeEvidence: {
              id: "ev_1",
              status: "passed",
              evidenceKind: "runner_execution",
              runId: "run_1"
            }
          }
        ]
      }),
      listRuns: vi.fn().mockResolvedValue({
        runs: [
          {
            id: "run_1",
            workflowId: "gitslice/ci",
            phase: "completed",
            conclusion: "success",
            action: "bash",
            patchsetId: "ps_1"
          }
        ],
        nextCursor: ""
      })
    };

    const approvalSummary = summarizeApprovals({
      id: "cs_1",
      author: "mike",
      currentPatchsetId: "ps_1",
      status: "draft",
      approvalStatus: {
        satisfied: false,
        requirements: [
          {
            kind: "path_owners",
            satisfied: false,
            required: 1,
            current: 0,
            label: "Path owners (slices, gitslice-operator, antigravity-nic)",
            detail: "/gitslice/gitslice/design/10_execution_log.md (+23 more)"
          }
        ]
      }
    });

    const { container } = renderWithQuery(
      <ReadinessStrip
        approvalSummary={approvalSummary}
        changesetId="cs_1"
        patchsetId="ps_1"
        pathPrefix="/gitslice/gitslice/"
      />
    );

    expect(screen.getByText("Needs approval (0/1)")).toBeInTheDocument();
    expect(await screen.findByText("1/1 check passed")).toBeInTheDocument();
    fireEvent.click(container.querySelector("summary")!);
    expect(await screen.findByText("design/10_execution_log.md (+23 more)")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
    expect(screen.queryByText("Waiting for approvals")).not.toBeInTheDocument();
  });

  it("shows CI awaiting approval and opens the readiness disclosure when an external patchset needs CI approval", async () => {
    apiMock.current = {
      listChecks: vi.fn().mockResolvedValue({ checks: [] }),
      listRuns: vi.fn().mockResolvedValue({ runs: [], nextCursor: "" })
    };

    const approvalSummary = summarizeApprovals({
      id: "cs_ext",
      author: "stranger",
      currentPatchsetId: "ps_ext",
      status: "draft"
    });

    const { container } = renderWithQuery(
      <ReadinessStrip
        approvalSummary={approvalSummary}
        canApproveCI
        changesetId="cs_ext"
        ciApprovalStatus={{
          required: true,
          approved: false,
          patchsetId: "ps_ext"
        }}
        patchsetId="ps_ext"
      />
    );

    expect(await screen.findByText("CI awaiting approval")).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Run CI without secrets" })).toBeInTheDocument();
    expect(container.querySelector("details")).toHaveAttribute("open");
  });

  it("reports checks passed when earlier failed workflow runs were superseded by passing reruns", async () => {
    apiMock.current = {
      listChecks: vi.fn().mockResolvedValue({
        requirementSetId: "rs_2",
        checks: [
          {
            checkKey: "src/vet",
            status: "passed",
            required: true,
            activeEvidence: {
              id: "ev_new",
              status: "passed",
              evidenceKind: "runner_execution",
              runId: "run_vet_new"
            }
          }
        ]
      }),
      listRuns: vi.fn().mockResolvedValue({
        runs: [
          {
            id: "run_vet_new",
            workflowId: "src/vet",
            eventKind: "changeset.updated",
            phase: "completed",
            conclusion: "success",
            action: "bash",
            patchsetId: "ps_1",
            createdAt: "2026-12-14T08:46:17Z"
          },
          {
            id: "run_vet_old",
            workflowId: "src/vet",
            eventKind: "changeset.updated",
            phase: "completed",
            conclusion: "failure",
            supersededByRunId: "run_vet_new",
            error: "timed out waiting for callbacks",
            action: "bash",
            patchsetId: "ps_1",
            createdAt: "2026-12-14T08:24:38Z"
          }
        ],
        nextCursor: ""
      })
    };

    const approvalSummary = summarizeApprovals({
      id: "cs_submitted",
      author: "alice",
      currentPatchsetId: "ps_1",
      status: "submitted"
    });

    renderWithQuery(
      <ReadinessStrip
        approvalSummary={approvalSummary}
        changesetId="cs_submitted"
        patchsetId="ps_1"
        terminal
      />
    );

    expect(await screen.findByText("1/1 check passed")).toBeInTheDocument();
    expect(screen.queryByText(/workflow.*failed/i)).not.toBeInTheDocument();
  });
});
