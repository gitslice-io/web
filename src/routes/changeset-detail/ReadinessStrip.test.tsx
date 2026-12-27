import "@testing-library/jest-dom/vitest";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ReadinessStrip, summarizeChecksAndAutomations } from "./ReadinessStrip";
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

describe("summarizeChecksAndAutomations & ReadinessStrip", () => {
  it("summarizes passed, running, failed, and signed-out states concisely", () => {
    expect(summarizeChecksAndAutomations([], [], true)).toEqual({
      label: "Sign in for checks",
      tone: "muted",
      live: false
    });
    expect(
      summarizeChecksAndAutomations(
        [
          { id: "c1", status: "passed" },
          { id: "c2", status: "passed" }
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
      summarizeChecksAndAutomations(
        [
          { id: "c1", status: "passed" },
          { id: "c2", status: "running" }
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
      summarizeChecksAndAutomations(
        [
          { id: "c1", status: "passed" },
          { id: "c2", status: "failed" }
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
      summarizeChecksAndAutomations(
        [],
        [
          {
            automation: { id: "arun_to", automationId: "ci/build", status: "timed_out" },
            checks: []
          }
        ],
        false
      )
    ).toEqual({
      label: "1 automation failed",
      tone: "failed",
      live: false
    });
    // Canceled/superseded automations are neutral, never red failures.
    expect(
      summarizeChecksAndAutomations(
        [{ id: "c1", status: "passed" }],
        [
          {
            automation: { id: "arun_ok", automationId: "web/build", status: "succeeded" },
            checks: [{ id: "c1", status: "passed" }]
          },
          {
            automation: { id: "arun_sup", automationId: "web/deploy-web", status: "canceled" },
            checks: []
          }
        ],
        false
      )
    ).toEqual({
      label: "1/1 check passed",
      tone: "passed",
      live: false
    });
    expect(
      summarizeChecksAndAutomations(
        [],
        [
          {
            automation: { id: "arun_sup", automationId: "web/deploy-web", status: "canceled" },
            checks: []
          }
        ],
        false
      )
    ).toEqual({
      label: "1 automation canceled",
      tone: "muted",
      live: false
    });
    expect(
      summarizeChecksAndAutomations([{ id: "c1", status: "canceled" }], [], false)
    ).toEqual({
      label: "1/1 check canceled",
      tone: "muted",
      live: false
    });
  });

  it("combines approvals and checks into one collapsible disclosure without duplicate Approve buttons", async () => {
    apiMock.current = {
      listCheckRuns: vi.fn().mockResolvedValue({
        runs: [
          {
            id: "chk_1",
            checkName: "gitslice/test",
            status: "passed",
            provenance: "ci",
            automationRunId: "trun_1"
          }
        ]
      }),
      listAutomationRuns: vi.fn().mockResolvedValue({
        runs: [
          {
            id: "trun_1",
            automationId: "gitslice/ci",
            status: "succeeded",
            action: "check",
            patchsetId: "ps_1"
          }
        ]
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
    // No duplicate Approve button or Waiting for approvals banner inside embedded view.
    expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
    expect(screen.queryByText("Waiting for approvals")).not.toBeInTheDocument();
  });

  it("shows CI awaiting approval and opens the readiness disclosure when an external patchset needs CI approval", async () => {
    apiMock.current = {
      listCheckRuns: vi.fn().mockResolvedValue({ runs: [] }),
      listAutomationRuns: vi.fn().mockResolvedValue({ runs: [] })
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

  it("reports checks passed when earlier failed automations were superseded by passing reruns", async () => {
    apiMock.current = {
      listCheckRuns: vi.fn().mockResolvedValue({
        runs: [
          {
            id: "chk_vet_old",
            checkName: "src/vet",
            status: "errored",
            provenance: "ci",
            automationRunId: "arun_vet_old"
          },
          {
            id: "chk_vet_new",
            checkName: "src/vet",
            status: "passed",
            provenance: "ci",
            automationRunId: "arun_vet_new"
          }
        ]
      }),
      listAutomationRuns: vi.fn().mockResolvedValue({
        runs: [
          {
            id: "arun_vet_new",
            automationId: "src/vet",
            eventId: "evt_1.rerun.1",
            eventKind: "changeset.updated",
            status: "succeeded",
            action: "bash",
            patchsetId: "ps_1",
            createdAt: "2026-12-14T08:46:17Z"
          },
          {
            id: "arun_vet_old",
            automationId: "src/vet",
            eventId: "evt_1",
            eventKind: "changeset.updated",
            status: "failed",
            error: "timed out waiting for callbacks",
            action: "bash",
            patchsetId: "ps_1",
            createdAt: "2026-12-14T08:24:38Z"
          }
        ]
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
    expect(screen.queryByText(/automation.*failed/i)).not.toBeInTheDocument();
  });
});
