import "@testing-library/jest-dom/vitest";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { RunLogViewer } from "./RunLogViewer";

const apiMock = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));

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
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{element}</QueryClientProvider>);
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("RunLogViewer (unified WorkflowRun + CheckEvidence logs)", () => {
  it("renders durable WorkflowRun logs with stdout/stderr stream tags, outputs, artifacts, and pipeline steps with Retry step", async () => {
    const onRerunStep = vi.fn();
    apiMock.current = {
      listRunLogs: vi.fn().mockResolvedValue({
        logs: [
          { seq: "1", executionEpoch: 1, stream: "stdout", chunk: "building target...\n" },
          { seq: "2", executionEpoch: 1, stream: "stderr", chunk: "assertion failed in foo_test.go\n" }
        ],
        hasMore: false
      }),
      listRunArtifacts: vi.fn().mockResolvedValue({
        artifacts: [
          { id: "art_1", name: "coverage.txt", sizeBytes: "2048", contentType: "text/plain" }
        ]
      }),
      listRuns: vi.fn().mockResolvedValue({
        runs: [
          {
            id: "run_step_1",
            parentRunId: "run_pipe_1",
            stepIndex: 1,
            stepKey: "test",
            action: "bash",
            phase: "completed",
            conclusion: "failure"
          }
        ],
        nextCursor: ""
      })
    };

    renderWithQuery(
      <RunLogViewer
        onRerunStep={onRerunStep}
        run={{
          id: "run_pipe_1",
          workflowId: "ci/pipeline",
          action: "steps",
          phase: "completed",
          conclusion: "failure",
          allowedActions: { rerun: true },
          outputs: { changeset_id: "cs_abcdef1234", summary: "failed" },
          pipelineSteps: [
            {
              index: 1,
              id: "test",
              name: "Unit tests",
              action: "bash",
              phase: "completed",
              conclusion: "failure",
              childRunId: "run_step_1"
            }
          ]
        }}
      />
    );

    expect(await screen.findByText(/building target/)).toBeInTheDocument();
    const stderr = screen.getByText(/assertion failed in foo_test\.go/);
    expect(stderr).toHaveAttribute("data-stream", "stderr");
    expect(await screen.findByText("coverage.txt")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /abcdef1234/ })).toHaveAttribute("href", "/cs/abcdef1234");
    expect(await screen.findByText("Pipeline steps (1)")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Retry step" }));
    expect(onRerunStep).toHaveBeenCalledWith("test");
  });

  it("renders CheckEvidence logs via CheckService.GetCheckEvidenceLog with truncation notice", async () => {
    const getCheckEvidenceLog = vi.fn().mockResolvedValue({
      content: "PASS ok gitslice/pkg/foo 0.42s\n",
      truncated: true,
      totalBytes: "65536"
    });
    apiMock.current = { getCheckEvidenceLog };

    renderWithQuery(
      <RunLogViewer evidenceId="ev_local_1" evidenceLabel="pkg/test" />
    );

    expect(await screen.findByTestId("evidence-log-viewer")).toBeInTheDocument();
    await waitFor(() =>
      expect(getCheckEvidenceLog).toHaveBeenCalledWith({
        evidenceId: "ev_local_1"
      })
    );
    expect(await screen.findByText(/PASS ok gitslice\/pkg\/foo/)).toBeInTheDocument();
    expect(screen.getByText(/truncated/i)).toBeInTheDocument();
  });
});
