import "@testing-library/jest-dom/vitest";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  AutomationRunLog,
  AutomationStatusBadge,
  mergeAutomationRunLogs
} from "./AutomationRunLog";
import { LiveElapsedDuration } from "./RunBadges";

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

vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<object>()),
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
    defaultOptions: { queries: { retry: false } }
  });
  return render(<QueryClientProvider client={client}>{element}</QueryClientProvider>);
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("mergeAutomationRunLogs", () => {
  it("deduplicates by numeric seq and orders out-of-order entries numerically", () => {
    const merged = mergeAutomationRunLogs(
      [
        { seq: "10", chunk: "line 10\n" },
        { seq: "2", chunk: "line 2\n" }
      ],
      [
        { seq: "2", chunk: "duplicate 2\n" },
        { seq: "1", chunk: "line 1\n" },
        { seq: "3", chunk: "line 3\n" }
      ]
    );
    expect(merged.map((e) => e.chunk)).toEqual([
      "line 1\n",
      "line 2\n",
      "line 3\n",
      "line 10\n"
    ]);
  });

  it("preserves provisional unsequenced buffered logs when snapshot is empty or pending, and supersedes them once sequenced durable rows arrive", () => {
    // Snapshot not loaded yet (undefined)
    const pendingMerged = mergeAutomationRunLogs(undefined, [
      { chunk: "live unsequenced\n", createdAt: "2026-12-27T10:00:00Z" }
    ]);
    expect(pendingMerged.map((e) => e.chunk)).toEqual(["live unsequenced\n"]);

    // Snapshot returned [] before durable persistence caught up -> still preserved (fixing the drop bug)
    const emptySnapshotMerged = mergeAutomationRunLogs([], [
      { chunk: "live unsequenced\n", createdAt: "2026-12-27T10:00:00Z" },
      { seq: "0", chunk: "zero-seq live\n", createdAt: "2026-12-27T10:00:01Z" }
    ]);
    expect(emptySnapshotMerged.map((e) => e.chunk)).toEqual([
      "live unsequenced\n",
      "zero-seq live\n"
    ]);

    // Once durable sequenced rows reconcile, provisional unsequenced chunks are superseded.
    const reconciled = mergeAutomationRunLogs(
      [{ seq: "1", chunk: "durable line 1\n" }],
      [
        { chunk: "live unsequenced\n", createdAt: "2026-12-27T10:00:00Z" },
        { seq: "2", chunk: "live line 2\n" }
      ]
    );
    expect(reconciled.map((e) => e.chunk)).toEqual(["durable line 1\n", "live line 2\n"]);
  });
});

describe("AutomationStatusBadge & LiveElapsedDuration", () => {
  it("renders waiting state distinctly", () => {
    render(<AutomationStatusBadge status="waiting" />);
    expect(screen.getByText("Waiting")).toBeInTheDocument();
  });

  it("avoids SSR wall-clock output for active runs while rendering deterministic finished duration", () => {
    const activeHtml = renderToString(
      <LiveElapsedDuration active start="2026-12-27T10:00:00Z" />
    );
    expect(activeHtml).toBe("");

    const finishedHtml = renderToString(
      <LiveElapsedDuration
        active={false}
        end="2026-12-27T10:01:15Z"
        start="2026-12-27T10:00:00Z"
      />
    );
    expect(finishedHtml).toContain("1m15s");
  });
});

describe("AutomationRunLog component", () => {
  it("renders copy/download log controls, artifacts strip, and Jump to bottom pill when scrolled up", async () => {
    apiMock.current = {
      listAutomationRunLogs: vi.fn().mockResolvedValue({
        logs: [
          { seq: "1", chunk: "building project...\n" },
          { seq: "2", chunk: "all tests passed\n" }
        ]
      }),
      listAutomationRunArtifacts: vi.fn().mockResolvedValue({
        artifacts: [
          { name: "coverage.txt", sizeBytes: "2048", downloadUrl: "/artifacts/coverage.txt" }
        ]
      })
    };

    renderWithQuery(
      <AutomationRunLog
        run={{
          id: "arun_build_1",
          automationId: "web/build",
          status: "succeeded",
          action: "bash"
        }}
      />
    );

    expect(await screen.findByText(/building project/)).toBeInTheDocument();
    expect(screen.getByText("coverage.txt")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy log output" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Download" })).toBeInTheDocument();

    // Simulate user scrolling up inside an overflowing <pre>
    const pre = screen.getByText(/building project/).closest("pre")!;
    Object.defineProperty(pre, "scrollHeight", { configurable: true, value: 1200 });
    Object.defineProperty(pre, "clientHeight", { configurable: true, value: 300 });
    Object.defineProperty(pre, "scrollTop", { configurable: true, writable: true, value: 100 });
    fireEvent.scroll(pre);

    const jumpBtn = await screen.findByRole("button", { name: /Jump to bottom/ });
    expect(jumpBtn).toBeInTheDocument();

    fireEvent.click(jumpBtn);
    expect(pre.scrollTop).toBe(1200);
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: /Jump to bottom/ })).not.toBeInTheDocument();
    });
  });

  it("renders pipeline steps with direct /runs/<step_id> links and expands step logs", async () => {
    const listAutomationRunLogs = vi.fn().mockImplementation(({ runId }: { runId: string }) =>
      Promise.resolve({
        logs:
          runId === "arun_step_1"
            ? [{ seq: "1", chunk: "running unit tests\n" }]
            : []
      })
    );
    apiMock.current = {
      listAutomationRunLogs,
      listAutomationRuns: vi.fn().mockResolvedValue({
        runs: [
          {
            id: "arun_step_1",
            parentRunId: "arun_pipe_1",
            stepIndex: 1,
            stepId: "test",
            action: "bash",
            status: "running",
            startedAt: "2026-12-27T10:00:00Z"
          },
          {
            id: "arun_step_2",
            parentRunId: "arun_pipe_1",
            stepIndex: 2,
            stepId: "deploy",
            action: "http",
            status: "waiting"
          }
        ]
      })
    };

    renderWithQuery(
      <AutomationRunLog
        run={{
          id: "arun_pipe_1",
          automationId: "ops/release",
          action: "steps",
          status: "running"
        }}
      />
    );

    expect(await screen.findByText("test")).toBeInTheDocument();
    expect(screen.getByText("deploy")).toBeInTheDocument();
    expect(screen.getByText("Waiting")).toBeInTheDocument();

    const stepLinks = screen.getAllByRole("link", { name: /Open step/ });
    expect(stepLinks[0]).toHaveAttribute("href", "/runs/arun_step_1");
    expect(stepLinks[1]).toHaveAttribute("href", "/runs/arun_step_2");

    // Expand step 1 and verify its log loads.
    fireEvent.click(screen.getAllByRole("button", { name: "View log" })[0]);
    expect(await screen.findByText(/running unit tests/)).toBeInTheDocument();
  });

  it("renders declared pipeline_steps including skipped steps with skip_reason and pending steps without child runs", async () => {
    apiMock.current = {
      listAutomationRunLogs: vi.fn().mockResolvedValue({ logs: [] }),
      listAutomationRuns: vi.fn().mockResolvedValue({
        runs: [
          {
            id: "arun_child_build",
            parentRunId: "arun_pipe_decl",
            stepIndex: 1,
            stepId: "build",
            action: "bash",
            status: "failed",
            error: "build failed"
          }
        ]
      })
    };

    renderWithQuery(
      <AutomationRunLog
        run={{
          id: "arun_pipe_decl",
          automationId: "ops/release",
          action: "steps",
          status: "failed",
          pipelineSteps: [
            {
              index: 1,
              id: "build",
              name: "Build bundle",
              condition: "success",
              status: "failed",
              childRunId: "arun_child_build",
              action: "bash"
            },
            {
              index: 2,
              id: "deploy",
              name: "Deploy prod",
              condition: "success",
              status: "skipped",
              skipReason: "skipped because a previous step failed (if: success)",
              action: "http"
            },
            {
              index: 3,
              id: "notify",
              name: "Notify team",
              condition: "always",
              status: "pending",
              action: "http"
            }
          ]
        }}
      />
    );

    expect(await screen.findByText("Pipeline steps (3)")).toBeInTheDocument();
    expect(screen.getByText("1 skipped")).toBeInTheDocument();
    expect(screen.getByText("Build bundle")).toBeInTheDocument();
    expect(screen.getByText("Deploy prod")).toBeInTheDocument();
    expect(screen.getByText("Skipped")).toBeInTheDocument();
    expect(
      screen.getByText("skipped because a previous step failed (if: success)")
    ).toBeInTheDocument();
    expect(screen.getByText("Notify team")).toBeInTheDocument();
    expect(screen.getByText("Pending")).toBeInTheDocument();
    expect(screen.getByText("if: always")).toBeInTheDocument();

    // Only step 1 has a child run link; skipped and pending steps do not render broken links.
    const stepLinks = screen.getAllByRole("link", { name: /Open step/ });
    expect(stepLinks).toHaveLength(1);
    expect(stepLinks[0]).toHaveAttribute("href", "/runs/arun_child_build");
  });

  it("renders stderr log chunks with distinct stream styling while preserving plain text for copy", async () => {
    apiMock.current = {
      listAutomationRunLogs: vi.fn().mockResolvedValue({
        logs: [
          { seq: "1", stream: "stdout", chunk: "starting check...\n" },
          { seq: "2", stream: "stderr", chunk: "fatal: missing env\n" }
        ]
      }),
      listAutomationRunArtifacts: vi.fn().mockResolvedValue({ artifacts: [] })
    };

    renderWithQuery(
      <AutomationRunLog
        run={{
          id: "arun_streams",
          automationId: "web/test",
          status: "failed",
          action: "bash"
        }}
      />
    );

    const pre = (await screen.findByText(/starting check/)).closest("pre")!;
    expect(pre.querySelector('[data-stream="stdout"]')).toHaveTextContent("starting check...");
    expect(pre.querySelector('[data-stream="stderr"]')).toHaveTextContent("fatal: missing env");
  });
});
