import "@testing-library/jest-dom/vitest";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { RpcError } from "../../api/rpcError";
import { groupAutomationsAndChecks } from "./automationGrouping";
import { AutomationsChecksPanel } from "./AutomationsChecksPanel";

const apiMock = vi.hoisted(() => ({
  current: {} as Record<string, unknown>
}));

vi.mock("../../api/useApi", () => ({
  useApi: () => apiMock.current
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

describe("groupAutomationsAndChecks", () => {
  it("nests checks under their parent automation, collapses 0-check succeeded check automations, and keeps standalone checks", () => {
    const grouped = groupAutomationsAndChecks(
      [
        { id: "arun_web", automationId: "gitslice/web/ci", status: "succeeded", action: "check", patchsetId: "ps_1" },
        { id: "arun_root", automationId: "gitslice/ci", status: "succeeded", action: "check", patchsetId: "ps_1" },
        { id: "arun_hook", automationId: "gitslice/notify", status: "succeeded", action: "http", patchsetId: "ps_1" },
        { id: "arun_err", automationId: "gitslice/broken", status: "errored", action: "check", patchsetId: "ps_1" },
        { id: "arun_old", automationId: "gitslice/web/ci", status: "canceled", action: "check", patchsetId: "ps_0" }
      ],
      [
        { id: "chk_web", checkName: "gitslice/web/build", status: "passed", provenance: "ci", automationRunId: "arun_web" },
        { id: "chk_solo", checkName: "manual/lint", status: "passed", provenance: "self" }
      ],
      "ps_1"
    );

    expect(grouped.primaryAutomations.map((g) => g.automation.id)).toEqual(["arun_err", "arun_web", "arun_hook"]);
    expect(grouped.primaryAutomations.find((g) => g.automation.id === "arun_web")?.checks.map((c) => c.id)).toEqual([
      "chk_web"
    ]);
    expect(grouped.skippedAutomations.map((a) => a.id)).toEqual(["arun_root"]);
    expect(grouped.standaloneChecks.map((c) => c.id)).toEqual(["chk_solo"]);
  });

  it("collapses superseded reruns into previousRuns and excludes checks of superseded attempts", () => {
    const grouped = groupAutomationsAndChecks(
      [
        {
          id: "arun_vet_old",
          automationId: "src/vet",
          eventId: "evt_1",
          eventKind: "changeset.updated",
          status: "timed_out",
          error: "timed out waiting in runner queue",
          action: "bash",
          patchsetId: "ps_1",
          createdAt: "2026-12-14T08:24:38Z"
        },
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
          id: "arun_deploy_push",
          automationId: "src/vet",
          eventId: "evt_push",
          eventKind: "push",
          status: "succeeded",
          action: "bash",
          createdAt: "2026-12-14T08:58:51Z"
        }
      ],
      [
        { id: "chk_vet_old", checkName: "src/vet", status: "errored", provenance: "ci", automationRunId: "arun_vet_old" },
        { id: "chk_vet_new", checkName: "src/vet", status: "passed", provenance: "ci", automationRunId: "arun_vet_new" }
      ],
      "ps_1"
    );

    expect(grouped.primaryAutomations.map((g) => g.automation.id)).toEqual(["arun_vet_new", "arun_deploy_push"]);
    const vetGroup = grouped.primaryAutomations.find((g) => g.automation.id === "arun_vet_new");
    expect(vetGroup?.checks.map((c) => c.id)).toEqual(["chk_vet_new"]);
    expect(vetGroup?.previousRuns.map((r) => r.id)).toEqual(["arun_vet_old"]);
    expect(grouped.standaloneChecks).toEqual([]);
    expect(grouped.activeCheckRuns.map((c) => c.id)).toEqual(["chk_vet_new"]);
  });
});

describe("AutomationsChecksPanel", () => {
  it("nests spawned checks inside their automation and collapses 0-check no-op automations", async () => {
    const rerunCheck = vi.fn().mockResolvedValue({ id: "chk_new" });
    const rerunAutomationRun = vi.fn().mockResolvedValue({ id: "arun_new" });
    apiMock.current = {
      listAutomationRuns: vi.fn().mockResolvedValue({
        runs: [
          {
            id: "arun_web",
            automationId: "gitslice/web/ci",
            status: "succeeded",
            eventKind: "changeset.updated",
            action: "check",
            patchsetId: "ps_1"
          },
          {
            id: "arun_root",
            automationId: "gitslice/ci",
            status: "succeeded",
            eventKind: "changeset.updated",
            action: "check",
            patchsetId: "ps_1"
          }
        ]
      }),
      listCheckRuns: vi.fn().mockResolvedValue({
        runs: [
          {
            id: "chk_build",
            checkName: "gitslice/web/build",
            status: "passed",
            provenance: "ci",
            daemonName: "Main CI",
            exitCode: 0,
            automationRunId: "arun_web"
          }
        ]
      }),
      listAutomationRunLogs: vi.fn().mockResolvedValue({ logs: [{ seq: "1", chunk: "dispatched 1 check\n" }] }),
      rerunCheck,
      rerunAutomationRun,
      streamCheckRun: vi.fn(async function* () {
        yield { seq: "1", chunk: "vite build ok\n" };
      })
    };

    renderWithQuery(<AutomationsChecksPanel changesetId="cs_1" patchsetId="ps_1" />);

    expect(await screen.findByText("gitslice/web/ci")).toBeInTheDocument();
    expect(screen.getByText("gitslice/web/build")).toBeInTheDocument();
    expect(screen.getByText("1 automation · 1 check")).toBeInTheDocument();

    // Both automation and nested check surface canonical /runs/<id> permalinks.
    const openRunHrefs = screen
      .getAllByRole("link", { name: /Open run/ })
      .map((el) => el.getAttribute("href"));
    expect(openRunHrefs).toContain("/runs/arun_web");
    expect(openRunHrefs).toContain("/runs/chk_build");

    // Skipped 0-check automation is summarized in a collapsed footer until expanded.
    expect(screen.getByText(/1 skipped automation/)).toBeInTheDocument();
    expect(screen.queryByText("View log")).not.toBeInTheDocument();

    // Expand nested check logs inline.
    fireEvent.click(screen.getByRole("button", { name: "View logs" }));
    expect(await screen.findByText(/vite build ok/)).toBeInTheDocument();

    // Expand skipped automation footer to inspect gitslice/ci.
    fireEvent.click(screen.getByRole("button", { name: "Show" }));
    expect(screen.getByRole("button", { name: "View log" })).toBeInTheDocument();

    // Rerun the nested CI check vs the automation.
    const webAutomationRow = screen.getByText("gitslice/web/ci").closest("li")!;
    const rerunButtons = within(webAutomationRow).getAllByRole("button", { name: "Rerun" });
    fireEvent.click(rerunButtons[0]);
    await waitFor(() => expect(rerunAutomationRun).toHaveBeenCalledWith({ runId: "arun_web" }));
    fireEvent.click(rerunButtons[1]);
    await waitFor(() => expect(rerunCheck).toHaveBeenCalledWith({ runId: "chk_build" }));
  });

  it("shows standalone checks under a Checks header when no automations ran", async () => {
    apiMock.current = {
      listAutomationRuns: vi.fn().mockResolvedValue({ runs: [] }),
      listCheckRuns: vi.fn().mockResolvedValue({
        runs: [
          {
            id: "run_solo",
            checkName: "backend/test",
            status: "passed",
            provenance: "self",
            exitCode: 0
          }
        ]
      }),
      rerunCheck: vi.fn(),
      streamCheckRun: vi.fn(async function* () {})
    };

    renderWithQuery(<AutomationsChecksPanel changesetId="cs_1" patchsetId="ps_1" />);

    expect(await screen.findByRole("heading", { name: "Checks" })).toBeInTheDocument();
    expect(screen.getByText("backend/test")).toBeInTheDocument();
    expect(screen.queryByText("Other checks")).not.toBeInTheDocument();
  });

  it("tells signed-out viewers to sign in without querying the API", () => {
    const listCheckRuns = vi.fn();
    const listAutomationRuns = vi.fn();
    apiMock.current = { listCheckRuns, listAutomationRuns };

    renderWithQuery(<AutomationsChecksPanel changesetId="cs_1" patchsetId="ps_1" signedOut />);

    expect(screen.getByText("Sign in to see checks")).toBeInTheDocument();
    expect(listCheckRuns).not.toHaveBeenCalled();
    expect(listAutomationRuns).not.toHaveBeenCalled();
  });

  it("still renders checks gracefully when automation runs fail with 503", async () => {
    apiMock.current = {
      listAutomationRuns: vi
        .fn()
        .mockRejectedValue(new RpcError(503, { code: 14, message: "unavailable" })),
      listCheckRuns: vi.fn().mockResolvedValue({
        runs: [{ id: "run_1", checkName: "unit", status: "passed", provenance: "ci" }]
      }),
      rerunCheck: vi.fn(),
      streamCheckRun: vi.fn(async function* () {})
    };

    renderWithQuery(<AutomationsChecksPanel changesetId="cs_1" patchsetId="ps_1" />);
    expect(await screen.findByText("unit")).toBeInTheDocument();
  });

  it("shows the Run CI without secrets banner for external patchsets with zero runs and invokes approvePatchsetCI", async () => {
    const approvePatchsetCI = vi.fn().mockResolvedValue({ created: true });
    apiMock.current = {
      approvePatchsetCI,
      listAutomationRuns: vi.fn().mockResolvedValue({ runs: [] }),
      listCheckRuns: vi.fn().mockResolvedValue({ runs: [] })
    };

    renderWithQuery(
      <AutomationsChecksPanel
        canApproveCI
        changesetId="cs_ext"
        ciApprovalStatus={{
          required: true,
          approved: false,
          patchsetId: "ps_ext",
          touchesSensitiveConfig: true,
          sensitivePath: "/gitslice/gitslice/.gitslice/automations.yaml"
        }}
        embedded
        patchsetId="ps_ext"
      />
    );

    expect(await screen.findByTestId("ci-approval-banner")).toBeInTheDocument();
    expect(
      screen.getByText(/External contribution — CI checks are paused/i)
    ).toBeInTheDocument();
    expect(
      screen.getByText("/gitslice/gitslice/.gitslice/automations.yaml")
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Run CI without secrets" }));
    await waitFor(() =>
      expect(approvePatchsetCI).toHaveBeenCalledWith({
        changesetId: "cs_ext",
        patchsetId: "ps_ext"
      })
    );
  });

  it("shows the approved CI status note once CI has been approved for the patchset", async () => {
    apiMock.current = {
      listAutomationRuns: vi.fn().mockResolvedValue({ runs: [] }),
      listCheckRuns: vi.fn().mockResolvedValue({ runs: [] })
    };

    renderWithQuery(
      <AutomationsChecksPanel
        changesetId="cs_ext"
        ciApprovalStatus={{
          required: true,
          approved: true,
          patchsetId: "ps_ext",
          approvedBy: "alice"
        }}
        embedded
        patchsetId="ps_ext"
      />
    );

    expect(await screen.findByTestId("ci-approval-approved-note")).toHaveTextContent(
      "Secretless CI approved for this patchset by alice."
    );
    expect(screen.queryByRole("button", { name: "Run CI without secrets" })).not.toBeInTheDocument();
  });

  it("highlights user-uploaded local container checks and allows running one or all on Hosted CI", async () => {
    const rerunCheck = vi.fn().mockResolvedValue({ id: "chk_hosted" });
    apiMock.current = {
      listAutomationRuns: vi.fn().mockResolvedValue({
        runs: [
          {
            id: "arun_test",
            automationId: "src/test",
            status: "succeeded",
            eventKind: "changeset.updated",
            action: "bash",
            patchsetId: "ps_1"
          }
        ]
      }),
      listCheckRuns: vi.fn().mockResolvedValue({
        runs: [
          {
            id: "chk_local_test",
            checkName: "src/test",
            status: "passed",
            provenance: "self",
            attempt: 1,
            exitCode: 0
          },
          {
            id: "chk_local_lint",
            checkName: "src/lint",
            status: "passed",
            provenance: "self",
            attempt: 1,
            exitCode: 0
          },
          {
            id: "chk_hosted_build",
            checkName: "src/build",
            status: "passed",
            provenance: "ci",
            attempt: 2,
            exitCode: 0
          },
          {
            id: "chk_old_local_build",
            checkName: "src/build",
            status: "passed",
            provenance: "self",
            attempt: 1,
            exitCode: 0
          }
        ]
      }),
      rerunCheck,
      streamCheckRun: vi.fn(async function* () {
        yield { seq: "1", chunk: "ok\tpkg/foo\n" };
      })
    };

    renderWithQuery(<AutomationsChecksPanel changesetId="cs_local" patchsetId="ps_1" />);

    const banner = await screen.findByTestId("user-uploaded-checks-banner");
    expect(banner).toHaveTextContent("2 check results were uploaded from a local container.");
    expect(screen.getAllByText("User-uploaded").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("Hosted CI")).toBeInTheDocument();

    // Unlinked self check matching automationId is merged into a single flat row without duplicating the name.
    expect(screen.getAllByText("src/test")).toHaveLength(1);

    // Individual rerun button is clearly labeled "Run on Hosted CI".
    const runSingleButtons = screen.getAllByRole("button", { name: "Run on Hosted CI" });
    fireEvent.click(runSingleButtons[0]);
    await waitFor(() => expect(rerunCheck).toHaveBeenCalledTimes(1));

    rerunCheck.mockClear();

    // "Run all on Hosted CI" triggers rerunCheck only for the 2 checks whose latest attempt is self.
    fireEvent.click(screen.getByRole("button", { name: "Run all on Hosted CI" }));
    await waitFor(() => expect(rerunCheck).toHaveBeenCalledTimes(2));
    expect(rerunCheck).toHaveBeenCalledWith({ runId: "chk_local_test" });
    expect(rerunCheck).toHaveBeenCalledWith({ runId: "chk_local_lint" });
    expect(rerunCheck).not.toHaveBeenCalledWith({ runId: "chk_old_local_build" });
  });

  it("merges 1-to-1 same-name automation+check into one flat row without duplicate title, status, rerun, or exit 0", async () => {
    const rerunCheck = vi.fn().mockResolvedValue({ id: "chk_rerun" });
    const rerunAutomationRun = vi.fn().mockResolvedValue({ id: "arun_rerun" });
    apiMock.current = {
      listAutomationRuns: vi.fn().mockResolvedValue({
        runs: [
          {
            id: "arun_gh",
            automationId: "src/github-ci",
            status: "succeeded",
            eventKind: "changeset.mirrored",
            action: "bash",
            patchsetId: "ps_1"
          },
          {
            id: "arun_test",
            automationId: "src/test",
            status: "failed",
            eventKind: "changeset.updated",
            action: "bash",
            patchsetId: "ps_1"
          }
        ]
      }),
      listCheckRuns: vi.fn().mockResolvedValue({
        runs: [
          {
            id: "chk_gh",
            checkName: "src/github-ci",
            status: "passed",
            provenance: "automation",
            exitCode: 0,
            summary: "GitHub Actions passed (6/6)",
            detailsUrl: "https://github.com/gitslice/gitslice/actions/runs/1",
            automationRunId: "arun_gh"
          },
          {
            id: "chk_test",
            checkName: "src/test",
            status: "failed",
            provenance: "ci",
            daemonName: "t420",
            exitCode: 2,
            summary: "FAIL gitslice.io/gitslice/server/service",
            automationRunId: "arun_test"
          }
        ]
      }),
      listAutomationRunLogs: vi.fn().mockResolvedValue({
        logs: [{ seq: "1", chunk: "automation dispatch log\n" }]
      }),
      rerunCheck,
      rerunAutomationRun,
      streamCheckRun: vi.fn(async function* () {
        yield { seq: "1", chunk: "test failure output\n" };
      })
    };

    renderWithQuery(<AutomationsChecksPanel changesetId="cs_1" patchsetId="ps_1" />);

    expect(await screen.findByText("src/github-ci")).toBeInTheDocument();

    // 1-to-1 row renders name, status, and Rerun once, hides exit 0 and redundant AUTOMATION pill.
    const ghRow = screen.getByText("src/github-ci").closest("li")!;
    expect(within(ghRow).getAllByText("src/github-ci")).toHaveLength(1);
    expect(within(ghRow).getByText("Passed")).toBeInTheDocument();
    expect(within(ghRow).queryByText("Succeeded")).not.toBeInTheDocument();
    expect(within(ghRow).queryByText("Automation")).not.toBeInTheDocument();
    expect(within(ghRow).queryByText("exit 0")).not.toBeInTheDocument();
    expect(within(ghRow).getAllByRole("button", { name: "Rerun" })).toHaveLength(1);
    expect(within(ghRow).getByRole("link", { name: "Details" })).toHaveAttribute(
      "href",
      "https://github.com/gitslice/gitslice/actions/runs/1"
    );

    // Failed 1-to-1 daemon check shows non-zero exit code, inline runner name, and tabbed check/automation logs.
    const testRow = screen.getByText("src/test").closest("li")!;
    expect(within(testRow).getAllByText("src/test")).toHaveLength(1);
    expect(within(testRow).getByText("Failed")).toBeInTheDocument();
    expect(within(testRow).getByText("exit 2")).toBeInTheDocument();
    expect(within(testRow).getByText("on t420")).toBeInTheDocument();

    fireEvent.click(within(testRow).getByRole("button", { name: "View logs" }));
    expect(await within(testRow).findByText(/test failure output/)).toBeInTheDocument();

    fireEvent.click(within(testRow).getByRole("tab", { name: "Automation log" }));
    expect(await within(testRow).findByText(/automation dispatch log/)).toBeInTheDocument();

    fireEvent.click(within(ghRow).getByRole("button", { name: "Rerun" }));
    await waitFor(() => expect(rerunAutomationRun).toHaveBeenCalledWith({ runId: "arun_gh" }));

    fireEvent.click(within(testRow).getByRole("button", { name: "Rerun" }));
    await waitFor(() => expect(rerunCheck).toHaveBeenCalledWith({ runId: "chk_test" }));
  });

  it("renders canceled automation reason neutrally instead of red", async () => {
    apiMock.current = {
      listAutomationRuns: vi.fn().mockResolvedValue({
        runs: [
          {
            id: "arun_canceled",
            automationId: "web/deploy-web",
            status: "canceled",
            eventKind: "changeset.submitted",
            action: "run",
            error: "superseded by newer queued run arun_next",
            patchsetId: "ps_1"
          },
          {
            id: "arun_failed",
            automationId: "web/publish",
            status: "failed",
            eventKind: "changeset.submitted",
            action: "run",
            error: "deploy command exited 1",
            patchsetId: "ps_1"
          }
        ]
      }),
      listCheckRuns: vi.fn().mockResolvedValue({ runs: [] }),
      rerunCheck: vi.fn(),
      rerunAutomationRun: vi.fn(),
      streamCheckRun: vi.fn(async function* () {})
    };

    renderWithQuery(<AutomationsChecksPanel changesetId="cs_1" patchsetId="ps_1" />);

    const canceledMsg = await screen.findByText("superseded by newer queued run arun_next");
    expect(canceledMsg).toHaveClass("text-slate-600");
    expect(canceledMsg).not.toHaveClass("text-rose-700");

    const failedMsg = screen.getByText("deploy command exited 1");
    expect(failedMsg).toHaveClass("text-rose-700");
  });

  it("shows only the latest rerun as primary and tucks earlier failed attempts into a collapsible history", async () => {
    apiMock.current = {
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
            status: "timed_out",
            error: "timed out waiting in runner queue",
            action: "bash",
            patchsetId: "ps_1",
            createdAt: "2026-12-14T08:24:38Z"
          }
        ]
      }),
      listCheckRuns: vi.fn().mockResolvedValue({
        runs: [
          {
            id: "chk_vet_new",
            checkName: "src/vet",
            status: "passed",
            provenance: "ci",
            daemonName: "t420",
            exitCode: 0,
            automationRunId: "arun_vet_new"
          }
        ]
      }),
      listAutomationRunLogs: vi.fn().mockResolvedValue({
        logs: [{ seq: "1", chunk: "queued for 120m\n" }]
      }),
      rerunCheck: vi.fn(),
      rerunAutomationRun: vi.fn(),
      streamCheckRun: vi.fn(async function* () {})
    };

    renderWithQuery(<AutomationsChecksPanel changesetId="cs_1" patchsetId="ps_1" />);

    expect(await screen.findByText("src/vet")).toBeInTheDocument();
    expect(screen.getAllByText("src/vet")).toHaveLength(1);
    expect(screen.getByText("1 automation · 1 check")).toBeInTheDocument();
    expect(screen.queryByText("timed out waiting in runner queue")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "1 previous attempt" }));
    expect(screen.getByText("timed out waiting in runner queue")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "View log" }));
    expect(await screen.findByText(/queued for 120m/)).toBeInTheDocument();
  });

  it("surfaces queueReason diagnostics on queued automation rows and expanded log view", async () => {
    apiMock.current = {
      listAutomationRuns: vi.fn().mockResolvedValue({
        runs: [
          {
            id: "arun_queued",
            automationId: "crates/mitm-addon",
            eventKind: "changeset.updated",
            status: "queued",
            action: "bash",
            patchsetId: "ps_1",
            queueReason: "no online runner matches runs_on=[ci] (online: t420 without label ci)",
            createdAt: "2026-12-20T07:00:00Z"
          }
        ]
      }),
      listCheckRuns: vi.fn().mockResolvedValue({ runs: [] }),
      listAutomationRunLogs: vi.fn().mockResolvedValue({ logs: [] }),
      cancelAutomationRun: vi.fn(),
      rerunAutomationRun: vi.fn()
    };

    renderWithQuery(<AutomationsChecksPanel changesetId="cs_1" patchsetId="ps_1" />);

    expect(
      await screen.findByText("no online runner matches runs_on=[ci] (online: t420 without label ci)")
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "View log" }));
    expect(
      await screen.findByText(
        "Queued: no online runner matches runs_on=[ci] (online: t420 without label ci)"
      )
    ).toBeInTheDocument();
  });

  it("renders per-run duration, queue wait, cache badges, and patchset cache hit rate summary", async () => {
    apiMock.current = {
      listAutomationRuns: vi.fn().mockResolvedValue({
        runs: [
          {
            id: "arun_turbo",
            automationId: "okou/turbo/turbo-test-dev-stack",
            status: "succeeded",
            eventKind: "changeset.updated",
            action: "bash",
            patchsetId: "ps_1",
            createdAt: "2026-12-20T09:00:00Z",
            startedAt: "2026-12-20T09:00:12Z",
            finishedAt: "2026-12-20T09:00:41Z",
            metrics: {
              setupMs: "500",
              runMs: "28500",
              imageCached: true,
              cacheHits: 1,
              cacheMisses: 0,
              runtime: "container"
            }
          }
        ]
      }),
      listCheckRuns: vi.fn().mockResolvedValue({
        runs: [
          {
            id: "chk_turbo",
            checkName: "okou/turbo/turbo-test-dev-stack",
            status: "passed",
            provenance: "automation",
            automationRunId: "arun_turbo",
            createdAt: "2026-12-20T09:00:00Z",
            startedAt: "2026-12-20T09:00:12Z",
            finishedAt: "2026-12-20T09:00:41Z",
            durationMs: "29000",
            metrics: {
              setupMs: "500",
              runMs: "28500",
              imageCached: true,
              cacheHits: 1,
              cacheMisses: 0,
              runtime: "container"
            }
          },
          {
            id: "chk_crates",
            checkName: "okou/crates/crates-mitm",
            status: "passed",
            provenance: "ci",
            createdAt: "2026-12-20T09:00:00Z",
            startedAt: "2026-12-20T09:00:01Z",
            finishedAt: "2026-12-20T09:00:39Z",
            durationMs: "38000",
            metrics: {
              cacheHits: 1,
              cacheMisses: 1,
              runtime: "container"
            }
          }
        ]
      }),
      listAutomationRunLogs: vi.fn().mockResolvedValue({ logs: [] }),
      rerunCheck: vi.fn(),
      cancelAutomationRun: vi.fn(),
      rerunAutomationRun: vi.fn()
    };

    renderWithQuery(<AutomationsChecksPanel changesetId="cs_1" patchsetId="ps_1" />);

    expect(await screen.findByText("okou/turbo/turbo-test-dev-stack")).toBeInTheDocument();
    expect(screen.getByText("29s")).toBeInTheDocument();
    expect(screen.getByText("queued 12s")).toBeInTheDocument();
    expect(screen.getByText("cached")).toBeInTheDocument();
    expect(screen.getByText("38s")).toBeInTheDocument();
    expect(screen.getByText("1/2 cached")).toBeInTheDocument();
    const summary = screen.getByTestId("patchset-run-stats");
    expect(within(summary).getByText("41s")).toBeInTheDocument();
    expect(within(summary).getByText("cache 2/3 (67%)")).toBeInTheDocument();
  });

  it("shows Allow secrets & rerun CI for secretless contributor patchsets and invokes allowPatchsetSecrets", async () => {
    const allowPatchsetSecrets = vi.fn().mockResolvedValue({ patchsetId: "ps_c1" });
    apiMock.current = {
      allowPatchsetSecrets,
      listAutomationRuns: vi.fn().mockResolvedValue({ runs: [] }),
      listCheckRuns: vi.fn().mockResolvedValue({ runs: [] })
    };

    renderWithQuery(
      <AutomationsChecksPanel
        canApproveCI
        changesetId="cs_c1"
        ciApprovalStatus={{
          patchsetId: "ps_c1",
          secretsApprovalRequired: true,
          secretsApproved: false
        }}
        embedded
        patchsetId="ps_c1"
      />
    );

    expect(await screen.findByTestId("secret-approval-banner")).toBeInTheDocument();
    expect(
      screen.getByText(/Code review approval does not unlock secrets/i)
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Allow secrets & rerun CI" }));
    await waitFor(() =>
      expect(allowPatchsetSecrets).toHaveBeenCalledWith({
        changesetId: "cs_c1",
        patchsetId: "ps_c1"
      })
    );
  });

  it("gates sensitive secret allowances to account admins and shows approved note once allowed", async () => {
    apiMock.current = {
      listAutomationRuns: vi.fn().mockResolvedValue({ runs: [] }),
      listCheckRuns: vi.fn().mockResolvedValue({ runs: [] })
    };

    const { unmount } = renderWithQuery(
      <AutomationsChecksPanel
        canApproveCI
        changesetId="cs_cfg"
        ciApprovalStatus={{
          patchsetId: "ps_cfg",
          secretsApprovalRequired: true,
          secretsApproved: false,
          secretsRequireAccountAdmin: true,
          secretsSensitivePath: "/acme/payments/.gitslice/config.yaml"
        }}
        embedded
        isAccountAdmin={false}
        patchsetId="ps_cfg"
      />
    );

    expect(await screen.findByTestId("secret-approval-banner")).toBeInTheDocument();
    expect(screen.getByText(/requires an account administrator to allow secrets/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Allow secrets & rerun CI" })).not.toBeInTheDocument();
    unmount();

    renderWithQuery(
      <AutomationsChecksPanel
        changesetId="cs_cfg"
        ciApprovalStatus={{
          patchsetId: "ps_cfg",
          secretsApprovalRequired: true,
          secretsApproved: true,
          secretsApprovedBy: "alice"
        }}
        embedded
        patchsetId="ps_cfg"
      />
    );

    expect(await screen.findByTestId("secret-approval-approved-note")).toHaveTextContent(
      "Folder secrets allowed for this revision by alice."
    );
  });
});
