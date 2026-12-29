import "@testing-library/jest-dom/vitest";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ChangesetChecksPanel } from "./ChangesetChecksPanel";

const apiMock = vi.hoisted(() => ({
  current: {} as Record<string, unknown>
}));

vi.mock("../../api/useApi", () => ({
  useApi: () => apiMock.current
}));

vi.mock("../../auth/AppAuthProvider", () => ({
  useAppAuth: () => ({
    getToken: vi.fn().mockResolvedValue("tok"),
    isLoaded: true,
    isSignedIn: true
  })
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
  }) => {
    const href =
      to === "/runs/$runId" && params?.runId
        ? `/runs/${params.runId}`
        : to === "/cs/$id" && params?.id
          ? `/cs/${params.id}`
          : "#";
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

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("ChangesetChecksPanel (v2 CheckVerdict + CheckEvidence + WorkflowRun)", () => {
  it("renders verdicts with overridden preserving failed evidence, not_applicable disclosure, user_attestation approve button, admin override, and unified log viewer", async () => {
    const approveLocalAttestation = vi.fn().mockResolvedValue({});
    const reportCheck = vi.fn().mockResolvedValue({});
    const getCheckEvidenceLog = vi.fn().mockResolvedValue({
      content: "local test output ok\n",
      truncated: false,
      totalBytes: "21"
    });
    const listRunLogs = vi.fn().mockResolvedValue({
      logs: [{ seq: "1", executionEpoch: 1, stream: "stdout", chunk: "server build failed\n" }],
      hasMore: false
    });
    const rerunRun = vi.fn().mockResolvedValue({ run: { id: "run_retry_1" } });

    apiMock.current = {
      listChecks: vi.fn().mockResolvedValue({
        requirementSetId: "rs_1",
        evaluationStatus: "ok",
        canOverride: true,
        checks: [
          {
            checkKey: "web/build",
            status: "overridden",
            required: true,
            overrideEvidence: {
              id: "ev_override_1",
              actorSubjectId: "alice",
              overrideReason: "Flaky external mirror; verified locally",
              evidenceKind: "administrative_override"
            },
            activeEvidence: {
              id: "ev_build_fail",
              runId: "run_build_1",
              reportedStatus: "failed",
              evidenceKind: "runner_execution",
              summary: "mirror timeout",
              hasLog: true
            }
          },
          {
            checkKey: "api/unit",
            status: "pending",
            required: true,
            canApproveAttestation: true,
            canOverride: true,
            activeEvidence: {
              id: "ev_local_1",
              reportedStatus: "passed",
              evidenceKind: "user_attestation",
              summary: "Passed locally via gs ci",
              hasLog: true
            }
          },
          {
            checkKey: "docs/lint",
            status: "not_applicable",
            applicability: "not_applicable",
            required: false
          }
        ]
      }),
      listRuns: vi.fn().mockResolvedValue({
        runs: [
          {
            id: "run_build_1",
            workflowId: "web/build",
            changesetId: "cs_1",
            patchsetId: "ps_1",
            action: "bash",
            phase: "completed",
            conclusion: "failure",
            exitCode: 1,
            allowedActions: { cancel: false, rerun: true }
          },
          {
            id: "run_notify_1",
            workflowId: "ops/notify",
            changesetId: "cs_1",
            patchsetId: "ps_1",
            action: "http",
            phase: "completed",
            conclusion: "success",
            allowedActions: { cancel: false, rerun: true }
          }
        ],
        nextCursor: ""
      }),
      listRunLogs,
      listRunArtifacts: vi.fn().mockResolvedValue({ artifacts: [] }),
      getCheckEvidenceLog,
      approveLocalAttestation,
      reportCheck,
      rerunRun
    };

    renderWithQuery(
      <ChangesetChecksPanel changesetId="cs_1" isAccountAdmin patchsetId="ps_1" />
    );

    // Overridden check preserves failed activeEvidence summary & reason
    expect(await screen.findByText("web/build")).toBeInTheDocument();
    expect(screen.getByText("Overridden")).toBeInTheDocument();
    expect(screen.getByTestId("override-banner-web/build")).toHaveTextContent(
      /Flaky external mirror; verified locally/
    );
    expect(screen.getByText(/Underlying result: failed/i)).toBeInTheDocument();
    expect(screen.getByText(/mirror timeout/)).toBeInTheDocument();

    // Local attestation check offers Approve local attestation button + Evidence log
    expect(screen.getByText("api/unit")).toBeInTheDocument();
    expect(screen.getByText("Local CI")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Approve local CI" }));
    await waitFor(() =>
      expect(approveLocalAttestation).toHaveBeenCalledWith({
        changesetId: "cs_1",
        patchsetId: "ps_1",
        checkKey: "api/unit",
        evidenceId: "ev_local_1"
      })
    );

    // Opening evidence log fetches via CheckService.GetCheckEvidenceLog
    const apiRow = screen.getByText("api/unit").closest("li")!;
    fireEvent.click(within(apiRow).getByRole("button", { name: /View logs/i }));
    expect(await screen.findByText(/local test output ok/)).toBeInTheDocument();
    expect(getCheckEvidenceLog).toHaveBeenCalledWith({
      evidenceId: "ev_local_1"
    });

    // Opening server-backed run log fetches via WorkflowService.ListRunLogs
    const buildRow = screen.getByText("web/build").closest("li")!;
    fireEvent.click(within(buildRow).getByRole("button", { name: /View logs/i }));
    expect(await screen.findByText(/server build failed/)).toBeInTheDocument();

    // Admin override submits ReportCheck(adminOverride: true)
    fireEvent.click(within(apiRow).getByRole("button", { name: "Override" }));
    const reasonInput = screen.getByLabelText("Override reason for api/unit");
    fireEvent.change(reasonInput, { target: { value: "Approved emergency hotfix" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm override" }));
    await waitFor(() =>
      expect(reportCheck).toHaveBeenCalledWith({
        changesetId: "cs_1",
        patchsetId: "ps_1",
        checkKey: "api/unit",
        status: "passed",
        adminOverride: true,
        overrideReason: "Approved emergency hotfix"
      })
    );

    // Not-applicable checks are tucked into a collapsible footer toggle
    expect(screen.queryByText("docs/lint")).not.toBeInTheDocument();
    expect(screen.getByText("1 not applicable check")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show" }));
    expect(screen.getByText("docs/lint")).toBeInTheDocument();

    // Non-check workflow runs also render with clickable /runs/$runId link
    expect(screen.getByText("ops/notify")).toBeInTheDocument();
  });

  it("surfaces config_error banner and CI/secrets approval banners", async () => {
    const approvePatchsetCI = vi.fn().mockResolvedValue({});
    apiMock.current = {
      listChecks: vi.fn().mockResolvedValue({
        evaluationStatus: "config_error",
        errorMessage: "invalid .gitslice/config.yaml: duplicate check key unit",
        checks: []
      }),
      listRuns: vi.fn().mockResolvedValue({ runs: [], nextCursor: "" }),
      approvePatchsetCI
    };

    renderWithQuery(
      <ChangesetChecksPanel
        canApproveCI
        changesetId="cs_err"
        ciApprovalStatus={{ required: true, approved: false, patchsetId: "ps_err" }}
        patchsetId="ps_err"
      />
    );

    expect(
      await screen.findByText(/invalid \.gitslice\/config\.yaml: duplicate check key unit/)
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Run CI without secrets" }));
    await waitFor(() =>
      expect(approvePatchsetCI).toHaveBeenCalledWith({
        changesetId: "cs_err",
        patchsetId: "ps_err"
      })
    );
  });
});
