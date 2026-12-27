import "@testing-library/jest-dom/vitest";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RpcError } from "../api/rpcError";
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
  runId: "arun_test_1"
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
    } else if (to === "/runners/$daemonId" && params?.daemonId) href = `/runners/${params.daemonId}`;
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
  routerMock.runId = "arun_test_1";
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("RunDetailPage", () => {
  it("renders an active automation run with waiting status, Cancel button, context strip, collapsible inputs/outputs, and linked checks", async () => {
    routerMock.runId = "arun_deploy_1";
    const cancelAutomationRun = vi.fn().mockResolvedValue({});
    apiMock.current = {
      getAutomationRun: vi.fn().mockResolvedValue({
        id: "arun_deploy_1",
        account: "gitslice",
        automationId: "web/deploy-web",
        folder: "/gitslice/web",
        action: "bash",
        eventKind: "manual",
        triggeredBy: "alice",
        triggeredByKind: "human",
        changesetId: "cs_abcdef1234",
        patchsetId: "ps_2",
        commitId: "sha256:9876543210fedcba",
        targetRef: "refs/accounts/gitslice/main",
        status: "waiting",
        createdAt: "2026-12-27T10:00:00Z",
        startedAt: "2026-12-27T10:00:05Z",
        inputs: { env: "production", dry_run: "false" },
        outputs: { deploy_url: "https://gitslice.io" }
      }),
      listCheckRuns: vi.fn().mockResolvedValue({
        runs: [
          {
            id: "run_chk_1",
            checkName: "web/build",
            status: "passed",
            automationRunId: "arun_deploy_1",
            daemonId: "dmn_ci_1",
            daemonName: "ci-runner-1"
          }
        ]
      }),
      listAutomationRunLogs: vi.fn().mockResolvedValue({
        logs: [{ seq: "1", chunk: "deploying bundle...\n" }]
      }),
      listAutomationRunArtifacts: vi.fn().mockResolvedValue({ artifacts: [] }),
      cancelAutomationRun
    };

    renderWithQuery(<RunDetailPage />);

    expect(await screen.findByRole("heading", { name: "web/deploy-web" })).toBeInTheDocument();
    expect(screen.getByTestId("run-id-value")).toHaveTextContent("arun_deploy_1");
    expect(screen.getAllByText("Waiting").length).toBeGreaterThan(0);
    expect(screen.getByTestId("run-live-pill")).toBeInTheDocument();
    expect(screen.getByText("alice")).toBeInTheDocument();
    expect(screen.getByText("//gitslice/web")).toBeInTheDocument();

    // Clickable changeset link & linked check run link (secondary query resolves after automation run)
    expect(screen.getByRole("link", { name: "cs/abcdef1234" })).toHaveAttribute("href", "/cs/abcdef1234");
    expect(await screen.findByRole("link", { name: /Open check run/ })).toHaveAttribute(
      "href",
      "/runs/run_chk_1"
    );
    expect(screen.getByRole("link", { name: "on ci-runner-1" })).toHaveAttribute("href", "/runners/dmn_ci_1");

    // Collapsible Inputs & Outputs
    expect(screen.getByText("Inputs (2)")).toBeInTheDocument();
    expect(screen.getByText("Outputs (1)")).toBeInTheDocument();
    expect(screen.getByText("production")).toBeInTheDocument();
    expect(screen.getByText("deploy_url=https://gitslice.io")).toBeInTheDocument();

    // Cancel action available while active; no Rerun button while active
    expect(screen.queryByRole("button", { name: "Rerun" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() =>
      expect(cancelAutomationRun).toHaveBeenCalledWith({ runId: "arun_deploy_1" })
    );
  });

  it("reruns a terminal automation run and navigates to the new /runs/<id>", async () => {
    routerMock.runId = "arun_done_1";
    const rerunAutomationRun = vi.fn().mockResolvedValue({ id: "arun_done_2" });
    apiMock.current = {
      getAutomationRun: vi.fn().mockResolvedValue({
        id: "arun_done_1",
        account: "gitslice",
        automationId: "web/build",
        folder: "/gitslice/web",
        action: "bash",
        eventKind: "push",
        status: "failed",
        error: "exit status 1",
        createdAt: "2026-12-27T10:00:00Z",
        startedAt: "2026-12-27T10:00:02Z",
        finishedAt: "2026-12-27T10:00:42Z"
      }),
      listAutomationRunLogs: vi.fn().mockResolvedValue({ logs: [{ seq: "1", chunk: "FAIL\n" }] }),
      listAutomationRunArtifacts: vi.fn().mockResolvedValue({ artifacts: [] }),
      rerunAutomationRun
    };

    renderWithQuery(<RunDetailPage />);

    expect(await screen.findByRole("heading", { name: "web/build" })).toBeInTheDocument();
    expect(screen.getByText("exit status 1")).toBeInTheDocument();
    expect(screen.getByTestId("live-elapsed-duration")).toHaveTextContent("40s");
    expect(screen.queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Rerun" }));
    await waitFor(() =>
      expect(rerunAutomationRun).toHaveBeenCalledWith({ runId: "arun_done_1" })
    );
    await waitFor(() =>
      expect(routerMock.navigate).toHaveBeenCalledWith({
        params: { runId: "arun_done_2" },
        to: "/runs/$runId"
      })
    );
  });

  it("renders a standalone check run (run_...) without a Cancel button, streams logs, and links to parent automation & runner", async () => {
    routerMock.runId = "run_check_42";
    const rerunCheck = vi.fn().mockResolvedValue({ id: "run_check_43" });
    const streamCheckRun = vi.fn().mockImplementation(async function* () {
      yield { seq: "1", stream: "stdout", chunk: "vitest: 12 passed\n" };
    });

    apiMock.current = {
      getCheckRun: vi.fn().mockResolvedValue({
        id: "run_check_42",
        checkName: "web/build",
        changesetId: "cs_1122334455",
        patchsetId: "ps_1",
        status: "running",
        provenance: "ci",
        attempt: 1,
        daemonId: "dmn_build_9",
        daemonName: "builder-eu-1",
        daemonOnline: true,
        automationRunId: "arun_parent_9",
        createdAt: "2026-12-27T10:00:00Z",
        startedAt: "2026-12-27T10:00:02Z"
      }),
      getAutomationRun: vi.fn().mockResolvedValue({
        id: "arun_parent_9",
        automationId: "web/build",
        status: "running"
      }),
      listAutomationRunArtifacts: vi.fn().mockResolvedValue({ artifacts: [] }),
      streamCheckRun,
      rerunCheck
    };

    renderWithQuery(<RunDetailPage />);

    expect(await screen.findByRole("heading", { name: "web/build" })).toBeInTheDocument();
    expect(screen.getByTestId("run-id-value")).toHaveTextContent("run_check_42");
    // Must NEVER render a broken Cancel button for standalone run_...
    expect(screen.queryByRole("button", { name: /Cancel/i })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "builder-eu-1" })).toHaveAttribute(
      "href",
      "/runners/dmn_build_9"
    );
    expect(screen.getByRole("link", { name: /Open automation run/ })).toHaveAttribute(
      "href",
      "/runs/arun_parent_9"
    );
    expect(await screen.findByText(/vitest: 12 passed/)).toBeInTheDocument();
  });

  it("reruns a terminal standalone check run via rerunCheck", async () => {
    routerMock.runId = "run_check_done";
    const rerunCheck = vi.fn().mockResolvedValue({ id: "run_check_retry" });
    apiMock.current = {
      getCheckRun: vi.fn().mockResolvedValue({
        id: "run_check_done",
        checkName: "src/vet",
        changesetId: "cs_1122334455",
        patchsetId: "ps_1",
        status: "failed",
        exitCode: 2,
        provenance: "ci",
        attempt: 1,
        durationMs: "12000",
        summary: "go vet failed"
      }),
      streamCheckRun: vi.fn().mockImplementation(async function* () {
        yield { seq: "1", stream: "stderr", chunk: "vet error\n" };
      }),
      rerunCheck
    };

    renderWithQuery(<RunDetailPage />);

    expect(await screen.findByRole("heading", { name: "src/vet" })).toBeInTheDocument();
    expect(screen.getAllByText("exit 2").length).toBeGreaterThan(0);
    expect(screen.getByTestId("live-elapsed-duration")).toHaveTextContent("12s");

    fireEvent.click(screen.getByRole("button", { name: "Rerun" }));
    await waitFor(() =>
      expect(rerunCheck).toHaveBeenCalledWith({ runId: "run_check_done" })
    );
    await waitFor(() =>
      expect(routerMock.navigate).toHaveBeenCalledWith({
        params: { runId: "run_check_retry" },
        to: "/runs/$runId"
      })
    );
  });

  it("shows sign-in notice on 401 when signed out and private/not-found errors when signed in", async () => {
    // 1. Signed out + 401
    routerMock.runId = "arun_private_1";
    authMock.current = {
      getToken: vi.fn().mockResolvedValue(null),
      isLoaded: true,
      isSignedIn: false
    };
    apiMock.current = {
      getAutomationRun: vi.fn().mockRejectedValue(new RpcError(401, { message: "unauthenticated" }))
    };

    renderWithQuery(<RunDetailPage />);
    expect(await screen.findByText("Sign in to view this run")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login");

    cleanup();

    // 2. Signed in + 403
    authMock.current = {
      getToken: vi.fn().mockResolvedValue("tok"),
      isLoaded: true,
      isSignedIn: true
    };
    apiMock.current = {
      getAutomationRun: vi.fn().mockRejectedValue(new RpcError(403, { message: "forbidden" }))
    };
    renderWithQuery(<RunDetailPage />);
    expect(await screen.findByText("No access to this run")).toBeInTheDocument();

    cleanup();

    // 3. Signed in + 404
    apiMock.current = {
      getAutomationRun: vi.fn().mockRejectedValue(new RpcError(404, { message: "not found" }))
    };
    renderWithQuery(<RunDetailPage />);
    expect(await screen.findByText("Run not found")).toBeInTheDocument();
  });

  it("renders SSR safely without wall-clock duration hydration mismatch for an active run", () => {
    routerMock.runId = "arun_ssr_1";
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(["automationRun", "arun_ssr_1"], {
      id: "arun_ssr_1",
      account: "gitslice",
      automationId: "web/build",
      folder: "/gitslice/web",
      action: "bash",
      eventKind: "push",
      status: "running",
      createdAt: "2026-12-27T10:00:00Z",
      startedAt: "2026-12-27T10:00:02Z"
    });
    apiMock.current = {
      getAutomationRun: vi.fn(),
      listAutomationRunLogs: vi.fn(),
      listAutomationRunArtifacts: vi.fn()
    };

    const html = renderToString(
      <QueryClientProvider client={qc}>
        <RunDetailPage />
      </QueryClientProvider>
    );
    expect(html).toContain("web/build");
    expect(html).toContain("arun_ssr_1");
    // Client-only ticking timer must NOT emit elapsed wall-clock text on SSR.
    expect(html).not.toContain("data-testid=\"live-elapsed-duration\"");
  });

  it("renders Stage 1 provenance fields: config_file@definition_commit link, runner_daemon_id link, rerun_of link, and preview banner", async () => {
    routerMock.runId = "arun_prov_1";
    apiMock.current = {
      getAutomationRun: vi.fn().mockResolvedValue({
        id: "arun_prov_1",
        account: "gitslice",
        automationId: "web/deploy-web",
        folder: "/gitslice/web",
        action: "bash",
        eventKind: "manual",
        status: "succeeded",
        configFile: "/gitslice/web/.gitslice/workflows/deploy-web.yaml",
        definitionCommitId: "sha256:abcdef1234567890",
        runnerDaemonId: "dmn_vm_42",
        rerunOf: "arun_orig_7",
        isPreview: true,
        previewChangesetId: "cs_9988776655",
        previewPatchsetId: "ps_3",
        createdAt: "2026-12-27T10:00:00Z",
        startedAt: "2026-12-27T10:00:02Z",
        finishedAt: "2026-12-27T10:00:20Z"
      }),
      listAutomationRunLogs: vi.fn().mockResolvedValue({ logs: [] }),
      listAutomationRunArtifacts: vi.fn().mockResolvedValue({ artifacts: [] })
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
    expect(screen.getByRole("link", { name: "on dmn_vm_42" })).toHaveAttribute(
      "href",
      "/runners/dmn_vm_42"
    );
    expect(screen.getByRole("link", { name: "rerun of arun_orig_7" })).toHaveAttribute(
      "href",
      "/runs/arun_orig_7"
    );
  });

  it("renders declared pipeline_steps (including skipped and pending steps) on a pipeline RunDetailPage", async () => {
    routerMock.runId = "arun_pipe_detail";
    apiMock.current = {
      getAutomationRun: vi.fn().mockResolvedValue({
        id: "arun_pipe_detail",
        account: "gitslice",
        automationId: "ops/release-pipeline",
        folder: "/gitslice/ops",
        action: "steps",
        eventKind: "manual",
        status: "failed",
        createdAt: "2026-12-27T10:00:00Z",
        startedAt: "2026-12-27T10:00:01Z",
        finishedAt: "2026-12-27T10:00:25Z",
        pipelineSteps: [
          {
            index: 1,
            id: "test",
            name: "Run tests",
            condition: "success",
            status: "failed",
            childRunId: "arun_step_test",
            action: "bash"
          },
          {
            index: 2,
            id: "deploy",
            name: "Deploy release",
            condition: "success",
            status: "skipped",
            skipReason: "skipped because a previous step failed (if: success)",
            action: "bash"
          }
        ]
      }),
      listAutomationRuns: vi.fn().mockResolvedValue({
        runs: [
          {
            id: "arun_step_test",
            parentRunId: "arun_pipe_detail",
            stepIndex: 1,
            stepId: "test",
            action: "bash",
            status: "failed",
            error: "unit test failed"
          }
        ]
      }),
      listAutomationRunLogs: vi.fn().mockResolvedValue({ logs: [] }),
      listAutomationRunArtifacts: vi.fn().mockResolvedValue({ artifacts: [] })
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
      "/runs/arun_step_test"
    );
  });

  it("renders Stage 4 slice-binding provenance: clickable target_slice_handle link and pinned_commit_id", async () => {
    routerMock.runId = "arun_bound_1";
    apiMock.current = {
      getAutomationRun: vi.fn().mockResolvedValue({
        id: "arun_bound_1",
        account: "gitslice",
        automationId: "ops/release-bundle",
        folder: "/gitslice/ops",
        action: "bash",
        eventKind: "push",
        status: "succeeded",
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
      listAutomationRunLogs: vi.fn().mockResolvedValue({ logs: [] }),
      listAutomationRunArtifacts: vi.fn().mockResolvedValue({ artifacts: [] })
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
