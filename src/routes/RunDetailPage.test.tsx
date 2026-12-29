import "@testing-library/jest-dom/vitest";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RpcError } from "../api/rpcError";
import { workflowRunKey } from "../queries/workflows";
import { RunDetailPage } from "./RunDetailPage";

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
  navigate: vi.fn(),
  runId: "run_test_1"
}));

vi.mock("../api/useApi", () => ({
  useApi: () => apiMock.current
}));

vi.mock("../auth/AppAuthProvider", () => ({
  useAppAuth: () => authMock.current
}));

vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useNavigate: () => routerMock.navigate,
  useParams: () => ({ runId: routerMock.runId }),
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
    onClick?: () => void;
    reloadDocument?: boolean;
  }) => {
    let href = to ?? "#";
    if (to === "/runs/$runId" && params?.runId) href = `/runs/${params.runId}`;
    else if (to === "/cs/$id" && params?.id) href = `/cs/${params.id}`;
    else if (to === "/accounts/$account" && params?.account) href = `/accounts/${params.account}`;
    else if (to === "/accounts/$account/workflows/$" && params?.account) {
      href = `/accounts/${params.account}/workflows/${params._splat ?? ""}`;
    } else if (to === "/slices/$account/$slice" && params?.account && params?.slice) {
      href = `/slices/${params.account}/${params.slice}`;
    } else if (to === "/runners/$runnerId" && params?.runnerId) {
      href = `/runners/${params.runnerId}`;
    }
    return (
      <a href={href} onClick={rest.onClick} className={rest.className} title={rest.title}>
        {children}
      </a>
    );
  }
}));

function renderWithQuery(element: ReactElement, client?: QueryClient) {
  const qc =
    client ??
    new QueryClient({
      defaultOptions: {
        mutations: { retry: false },
        queries: { retry: false }
      }
    });
  return render(<QueryClientProvider client={qc}>{element}</QueryClientProvider>);
}

beforeEach(() => {
  authMock.current = {
    getToken: vi.fn().mockResolvedValue("tok"),
    isLoaded: true,
    isSignedIn: true
  };
  routerMock.navigate = vi.fn();
  routerMock.runId = "run_test_1";
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("RunDetailPage (unified v2 WorkflowRun)", () => {
  it("renders an active waiting run, Cancel honoring allowedActions, two-step confirmToken, context strip, inputs/outputs, and linked CheckVerdicts", async () => {
    routerMock.runId = "run_deploy_1";
    const cancelRun = vi
      .fn()
      .mockResolvedValueOnce({
        confirmationRequired: true,
        confirmToken: "tok_cancel_1",
        confirmMessage: "Cancel production deployment?"
      })
      .mockResolvedValueOnce({
        run: {
          id: "run_deploy_1",
          phase: "canceled",
          conclusion: "canceled"
        }
      });
    apiMock.current = {
      getRun: vi.fn().mockResolvedValue({
        id: "run_deploy_1",
        account: "gitslice",
        workflowId: "web/deploy-web",
        folder: "/gitslice/web",
        action: "bash",
        eventKind: "manual",
        triggeredBy: "alice",
        triggeredByKind: "human",
        changesetId: "cs_abcdef1234",
        patchsetId: "ps_2",
        commitId: "sha256:9876543210fedcba",
        targetRef: "refs/accounts/gitslice/main",
        phase: "waiting",
        waitingReason: "external_callback",
        assignedRunnerId: "runner_ci_1",
        assignedRunnerName: "ci-runner-1",
        allowedActions: { cancel: true, rerun: false },
        createdAt: "2026-12-27T10:00:00Z",
        startedAt: "2026-12-27T10:00:05Z",
        inputs: { env: "production", dry_run: "false" },
        outputs: { deploy_url: "https://gitslice.io" }
      }),
      listChecks: vi.fn().mockResolvedValue({
        checks: [
          {
            checkKey: "web/build",
            status: "passed",
            required: true,
            activeEvidence: {
              id: "ev_1",
              runId: "run_deploy_1",
              status: "passed",
              evidenceKind: "runner_execution",
              summary: "All tests passed"
            }
          }
        ]
      }),
      listRunLogs: vi.fn().mockResolvedValue({
        logs: [{ seq: "1", executionEpoch: 1, chunk: "deploying bundle...\n" }],
        hasMore: false
      }),
      listRunArtifacts: vi.fn().mockResolvedValue({ artifacts: [] }),
      cancelRun
    };

    renderWithQuery(<RunDetailPage />);

    expect(await screen.findByRole("heading", { name: "web/deploy-web" })).toBeInTheDocument();
    expect(screen.getByTestId("run-id-value")).toHaveTextContent("run_deploy_1");
    expect(screen.getAllByText("Waiting").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Waiting for external callback").length).toBeGreaterThan(0);
    expect(screen.getByTestId("run-live-pill")).toBeInTheDocument();
    expect(screen.getByText("alice")).toBeInTheDocument();
    expect(screen.getByText("//gitslice/web")).toBeInTheDocument();

    // Clickable changeset link, runner link, and linked CheckVerdict
    expect(screen.getByRole("link", { name: "cs/abcdef1234" })).toHaveAttribute("href", "/cs/abcdef1234");
    expect(screen.getByRole("link", { name: "on ci-runner-1" })).toHaveAttribute(
      "href",
      "/runners/runner_ci_1"
    );
    expect(await screen.findByText("Check verdicts (1)")).toBeInTheDocument();
    expect(screen.getByText("web/build")).toBeInTheDocument();
    expect(screen.getByText("All tests passed")).toBeInTheDocument();

    // Collapsible Inputs & Outputs
    expect(screen.getByText("Inputs (2)")).toBeInTheDocument();
    expect(screen.getByText("Outputs (1)")).toBeInTheDocument();
    expect(screen.getByText("production")).toBeInTheDocument();
    expect(screen.getByText("deploy_url=https://gitslice.io")).toBeInTheDocument();

    // Two-step Cancel confirmation flow
    expect(screen.queryByRole("button", { name: "Rerun" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() =>
      expect(cancelRun).toHaveBeenNthCalledWith(1, { runId: "run_deploy_1" })
    );
    expect(await screen.findByTestId("run-action-confirm-banner")).toHaveTextContent(
      "Cancel production deployment?"
    );
    fireEvent.click(screen.getByRole("button", { name: "Confirm cancel" }));
    await waitFor(() =>
      expect(cancelRun).toHaveBeenNthCalledWith(2, {
        runId: "run_deploy_1",
        confirmToken: "tok_cancel_1"
      })
    );
  });

  it("honors allowedActions (hiding Cancel/Rerun when denied) and reruns a terminal run with navigation to the new /runs/<id>", async () => {
    routerMock.runId = "run_done_1";
    const rerunRun = vi.fn().mockResolvedValue({ run: { id: "run_done_2" } });
    apiMock.current = {
      getRun: vi.fn().mockResolvedValue({
        id: "run_done_1",
        account: "gitslice",
        workflowId: "web/build",
        folder: "/gitslice/web",
        action: "bash",
        eventKind: "push",
        phase: "completed",
        conclusion: "failure",
        reason: "exit_nonzero",
        exitCode: 2,
        error: "exit status 2",
        allowedActions: { cancel: false, rerun: true },
        createdAt: "2026-12-27T10:00:00Z",
        startedAt: "2026-12-27T10:00:02Z",
        finishedAt: "2026-12-27T10:00:42Z"
      }),
      listRunLogs: vi.fn().mockResolvedValue({ logs: [{ seq: "1", chunk: "FAIL\n" }], hasMore: false }),
      listRunArtifacts: vi.fn().mockResolvedValue({ artifacts: [] }),
      rerunRun
    };

    renderWithQuery(<RunDetailPage />);

    expect(await screen.findByRole("heading", { name: "web/build" })).toBeInTheDocument();
    expect(screen.getByText("exit status 2")).toBeInTheDocument();
    expect(screen.getByText("exit 2")).toBeInTheDocument();
    expect(screen.getByTestId("live-elapsed-duration")).toHaveTextContent("40s");
    expect(screen.queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Rerun" }));
    await waitFor(() => expect(rerunRun).toHaveBeenCalledWith({ runId: "run_done_1" }));
    await waitFor(() =>
      expect(routerMock.navigate).toHaveBeenCalledWith({
        params: { runId: "run_done_2" },
        to: "/runs/$runId"
      })
    );
  });

  it("hides Cancel and Rerun when allowedActions denies both", async () => {
    routerMock.runId = "run_readonly_1";
    apiMock.current = {
      getRun: vi.fn().mockResolvedValue({
        id: "run_readonly_1",
        account: "gitslice",
        workflowId: "web/build",
        phase: "running",
        allowedActions: { cancel: false, rerun: false }
      }),
      listRunLogs: vi.fn().mockResolvedValue({ logs: [], hasMore: false }),
      listRunArtifacts: vi.fn().mockResolvedValue({ artifacts: [] })
    };

    renderWithQuery(<RunDetailPage />);

    expect(await screen.findByRole("heading", { name: "web/build" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Rerun" })).not.toBeInTheDocument();
  });

  it("shows sign-in notice on 401 when signed out and private/not-found errors when signed in", async () => {
    routerMock.runId = "run_private_1";
    authMock.current = {
      getToken: vi.fn().mockResolvedValue(null),
      isLoaded: true,
      isSignedIn: false
    };
    apiMock.current = {
      getRun: vi.fn().mockRejectedValue(new RpcError(401, { message: "unauthenticated" }))
    };

    renderWithQuery(<RunDetailPage />);
    expect(await screen.findByText("Sign in to view this run")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login");

    cleanup();

    authMock.current = {
      getToken: vi.fn().mockResolvedValue("tok"),
      isLoaded: true,
      isSignedIn: true
    };
    apiMock.current = {
      getRun: vi.fn().mockRejectedValue(new RpcError(403, { message: "forbidden" }))
    };
    renderWithQuery(<RunDetailPage />);
    expect(await screen.findByText("No access to this run")).toBeInTheDocument();

    cleanup();

    apiMock.current = {
      getRun: vi.fn().mockRejectedValue(new RpcError(404, { message: "not found" }))
    };
    renderWithQuery(<RunDetailPage />);
    expect(await screen.findByText("Run not found")).toBeInTheDocument();
  });

  it("renders SSR safely without wall-clock duration hydration mismatch for an active run", () => {
    routerMock.runId = "run_ssr_1";
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(workflowRunKey("run_ssr_1"), {
      id: "run_ssr_1",
      account: "gitslice",
      workflowId: "web/build",
      folder: "/gitslice/web",
      action: "bash",
      eventKind: "push",
      phase: "running",
      createdAt: "2026-12-27T10:00:00Z",
      startedAt: "2026-12-27T10:00:02Z"
    });
    apiMock.current = {
      getRun: vi.fn(),
      listRunLogs: vi.fn(),
      listRunArtifacts: vi.fn()
    };

    const html = renderToString(
      <QueryClientProvider client={qc}>
        <RunDetailPage />
      </QueryClientProvider>
    );
    expect(html).toContain("web/build");
    expect(html).toContain("run_ssr_1");
    expect(html).not.toContain('data-testid="live-elapsed-duration"');
  });

  it("renders provenance fields: config_file@definition_commit link, assignedRunnerId link, rerun_of link, and preview banner", async () => {
    routerMock.runId = "run_prov_1";
    apiMock.current = {
      getRun: vi.fn().mockResolvedValue({
        id: "run_prov_1",
        account: "gitslice",
        workflowId: "web/deploy-web",
        folder: "/gitslice/web",
        action: "bash",
        eventKind: "manual",
        phase: "completed",
        conclusion: "success",
        configFile: "/gitslice/web/.gitslice/workflows/deploy-web.yaml",
        definitionCommitId: "sha256:abcdef1234567890",
        assignedRunnerId: "runner_vm_42",
        rerunOf: "run_orig_7",
        isPreview: true,
        previewChangesetId: "cs_9988776655",
        previewPatchsetId: "ps_3",
        createdAt: "2026-12-27T10:00:00Z",
        startedAt: "2026-12-27T10:00:02Z",
        finishedAt: "2026-12-27T10:00:20Z"
      }),
      listRunLogs: vi.fn().mockResolvedValue({ logs: [], hasMore: false }),
      listRunArtifacts: vi.fn().mockResolvedValue({ artifacts: [] })
    };

    renderWithQuery(<RunDetailPage />);

    expect(await screen.findByRole("heading", { name: "web/deploy-web" })).toBeInTheDocument();
    expect(screen.getByTestId("run-preview-banner")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "cs/9988776655" })).toHaveAttribute(
      "href",
      "/cs/9988776655"
    );
    expect(screen.getByText("ps_3")).toBeInTheDocument();
    expect(
      screen.getByRole("link", {
        name: "//gitslice/web/.gitslice/workflows/deploy-web.yaml@abcdef1"
      })
    ).toHaveAttribute("href", "/slices/gitslice/home");
    expect(screen.getByRole("link", { name: "on runner_vm_42" })).toHaveAttribute(
      "href",
      "/runners/runner_vm_42"
    );
    expect(screen.getByRole("link", { name: "rerun of run_orig_7" })).toHaveAttribute(
      "href",
      "/runs/run_orig_7"
    );
  });

  it("renders declared pipeline_steps with skipped reasons and supports per-step retry", async () => {
    routerMock.runId = "run_pipe_detail";
    const rerunRun = vi.fn().mockResolvedValue({ run: { id: "run_pipe_retry" } });
    apiMock.current = {
      getRun: vi.fn().mockResolvedValue({
        id: "run_pipe_detail",
        account: "gitslice",
        workflowId: "ops/release-pipeline",
        folder: "/gitslice/ops",
        action: "steps",
        eventKind: "manual",
        phase: "completed",
        conclusion: "failure",
        allowedActions: { rerun: true },
        createdAt: "2026-12-27T10:00:00Z",
        startedAt: "2026-12-27T10:00:01Z",
        finishedAt: "2026-12-27T10:00:25Z",
        pipelineSteps: [
          {
            index: 1,
            id: "test",
            name: "Run tests",
            condition: "success",
            phase: "completed",
            conclusion: "failure",
            childRunId: "run_step_test",
            action: "bash"
          },
          {
            index: 2,
            id: "deploy",
            name: "Deploy release",
            condition: "success",
            phase: "skipped",
            conclusion: "skipped",
            skipReason: "skipped because a previous step failed (if: success)",
            action: "bash"
          }
        ]
      }),
      listRuns: vi.fn().mockResolvedValue({
        runs: [
          {
            id: "run_step_test",
            parentRunId: "run_pipe_detail",
            stepIndex: 1,
            stepId: "test",
            action: "bash",
            phase: "completed",
            conclusion: "failure",
            error: "unit test failed"
          }
        ],
        nextCursor: ""
      }),
      listRunLogs: vi.fn().mockResolvedValue({ logs: [], hasMore: false }),
      listRunArtifacts: vi.fn().mockResolvedValue({ artifacts: [] }),
      rerunRun
    };

    renderWithQuery(<RunDetailPage />);

    expect(await screen.findByRole("heading", { name: "ops/release-pipeline" })).toBeInTheDocument();
    expect(await screen.findByText("Pipeline steps (2)")).toBeInTheDocument();
    expect(screen.getByText("Run tests")).toBeInTheDocument();
    expect(screen.getByText("Deploy release")).toBeInTheDocument();
    expect(screen.getByText("Skipped")).toBeInTheDocument();
    expect(
      screen.getByText("skipped because a previous step failed (if: success)")
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Open step/ })).toHaveAttribute(
      "href",
      "/runs/run_step_test"
    );

    fireEvent.click(screen.getByRole("button", { name: "Retry step" }));
    await waitFor(() =>
      expect(rerunRun).toHaveBeenCalledWith({ runId: "run_pipe_detail", stepKey: "test" })
    );
  });

  it("renders slice-binding provenance: clickable target_slice_handle link and pinned_commit_id", async () => {
    routerMock.runId = "run_bound_1";
    apiMock.current = {
      getRun: vi.fn().mockResolvedValue({
        id: "run_bound_1",
        account: "gitslice",
        workflowId: "ops/release-bundle",
        folder: "/gitslice/ops",
        action: "bash",
        eventKind: "push",
        phase: "completed",
        conclusion: "success",
        targetSliceId: "slc_web_1",
        targetSliceHandle: "gitslice/web",
        targetSliceVersion: "4",
        checkoutPrefixes: ["/gitslice/web", "/gitslice/shared"],
        checkoutScopeHash: "sha256:scope1234567890",
        pinnedCommitId: "sha256:deadbeef12345678",
        createdAt: "2026-12-27T10:00:00Z",
        startedAt: "2026-12-27T10:00:01Z",
        finishedAt: "2026-12-27T10:00:15Z"
      }),
      listRunLogs: vi.fn().mockResolvedValue({ logs: [], hasMore: false }),
      listRunArtifacts: vi.fn().mockResolvedValue({ artifacts: [] })
    };

    renderWithQuery(<RunDetailPage />);

    expect(await screen.findByRole("heading", { name: "ops/release-bundle" })).toBeInTheDocument();
    const sliceLink = screen.getByRole("link", { name: "slice gitslice/web" });
    expect(sliceLink).toHaveAttribute("href", "/slices/gitslice/web");
    expect(sliceLink).toHaveAttribute("title", "Bound slice gitslice/web (v4)");
    const pinnedCommit = screen.getByTestId("run-pinned-commit");
    expect(pinnedCommit).toHaveTextContent("pinned deadbee");
    expect(pinnedCommit).toHaveAttribute("title", "Pinned commit sha256:deadbeef12345678");
  });
});
