import "@testing-library/jest-dom/vitest";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LiveEventsProvider } from "../LiveEventsProvider";
import { chooseSelectOption } from "../ui/selectMenuTestUtils";
import { AccountWorkflowsHub } from "./AccountWorkflowsHub";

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
  navigate: vi.fn()
}));

vi.mock("../../api/useApi", () => ({
  useApi: () => apiMock.current
}));

vi.mock("../../auth/AppAuthProvider", () => ({
  useAppAuth: () => authMock.current
}));

vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useNavigate: () => routerMock.navigate,
  Link: ({
    children,
    params,
    search,
    to,
    ...rest
  }: {
    children: ReactNode;
    params?: Record<string, string>;
    search?: Record<string, string>;
    to?: string;
    className?: string;
    title?: string;
  }) => {
    let href = to ?? "#";
    if (to === "/runs/$runId" && params?.runId) href = `/runs/${params.runId}`;
    else if (to === "/cs/$id" && params?.id) href = `/cs/${params.id}`;
    else if (to === "/accounts/$account/workflows/$" && params?.account) {
      href = `/accounts/${params.account}/workflows/${params._splat ?? ""}`;
    } else if (to === "/doc/$section" && params?.section) {
      href = `/doc/${params.section}`;
    } else if (to === "/accounts/$account" && params?.account) {
      href = `/accounts/${params.account}${search?.tab ? `?tab=${search.tab}` : ""}`;
    }
    return (
      <a className={rest.className} href={href} title={rest.title}>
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

const sampleCatalogAutomations = [
  {
    id: "daily-security-review",
    name: "daily-security-review",
    displayName: "Daily Security Review",
    folder: "/gitslice",
    configFile: "/gitslice/.gitslice/workflows/daily-security-review.yaml",
    sourceOrigin: "workflow_file",
    description: "Scans recent changes for security regressions.",
    on: ["schedule", "manual"],
    action: "agent",
    runsOn: ["agent-linux"],
    enabled: true,
    schedule: {
      cron: "0 9 * * *",
      timezone: "UTC",
      nextFireAt: "2026-12-28T09:00:00Z",
      lastFiredAt: "2026-12-27T09:00:00Z"
    },
    lastRun: {
      id: "arun_sched_1",
      status: "succeeded",
      createdAt: "2026-12-27T09:00:00Z",
      finishedAt: "2026-12-27T09:04:00Z"
    }
  },
  {
    id: "web/deploy-web",
    name: "deploy-web",
    folder: "/gitslice/web",
    configFile: "/gitslice/web/.gitslice/config.yaml",
    sourceOrigin: "automations",
    description: "Deploys the production web bundle to Cloudflare.",
    on: ["push", "manual"],
    action: "bash",
    targetSlice: "gitslice/web",
    hasInputs: true,
    runsOn: ["deploy-prod"],
    enabled: true,
    lastRun: {
      id: "arun_deploy_9",
      status: "failed",
      createdAt: "2026-12-27T11:00:00Z"
    }
  },
  {
    id: "web/build",
    name: "build",
    folder: "/gitslice/web",
    configFile: "/gitslice/web/.gitslice/config.yaml",
    sourceOrigin: "checks",
    description: "Type-checks and builds the web app.",
    on: ["changeset.created", "changeset.updated", "manual"],
    action: "bash",
    checks: ["web/build"],
    required: true,
    enabled: true,
    lastRun: {
      id: "arun_chk_3",
      status: "succeeded",
      createdAt: "2026-12-27T12:00:00Z"
    }
  }
];

beforeEach(() => {
  authMock.current = {
    getToken: vi.fn().mockResolvedValue("tok"),
    isLoaded: true,
    isSignedIn: true
  };
  routerMock.navigate = vi.fn();
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("AccountWorkflowsHub", () => {
  it("organizes workflows into overlapping capability views, surfaces problems, and navigates to /runs/<id> on manual submit", async () => {
    const runAutomation = vi.fn().mockResolvedValue({ id: "arun_started_42" });
    const listAutomations = vi.fn().mockImplementation(async (req: { scope?: string; path?: string }) => {
      if (req.scope === "folder_defined" && req.path === "/gitslice/web") {
        return {
          automations: [
            {
              ...sampleCatalogAutomations[1],
              inputs: [
                {
                  name: "environment",
                  type: "choice",
                  options: ["production", "staging"],
                  defaultValue: "production",
                  required: true
                }
              ]
            }
          ],
          commitId: "sha256:abcdef1234567890",
          sourceRef: "refs/accounts/gitslice/main"
        };
      }
      return {
        automations: sampleCatalogAutomations,
        problems: [
          {
            folder: "/gitslice/ops",
            file: "/gitslice/ops/.gitslice/workflows/broken.yaml",
            name: "ops/broken",
            message: "duplicate workflow id"
          }
        ],
        commitId: "sha256:abcdef1234567890",
        sourceRef: "refs/accounts/gitslice/main",
        projectionStatus: "fresh"
      };
    });

    apiMock.current = {
      listAutomations,
      runAutomation,
      listAutomationRuns: vi.fn().mockResolvedValue({ runs: [], nextCursor: "" })
    };

    renderWithQuery(<AccountWorkflowsHub account="gitslice" canRunManual isAccountAdmin />);

    // Manual view is default and includes ALL 3 workflows (including push+manual and schedule+manual!)
    expect(await screen.findByRole("link", { name: "Daily Security Review" })).toHaveAttribute(
      "href",
      "/accounts/gitslice/workflows/daily-security-review"
    );
    expect(screen.getByRole("link", { name: "web/deploy-web" })).toHaveAttribute(
      "href",
      "/accounts/gitslice/workflows/web/deploy-web"
    );
    expect(screen.getByRole("link", { name: "web/build" })).toBeInTheDocument();

    // Projection problem banner is visible
    expect(screen.getByText(/duplicate workflow id/)).toBeInTheDocument();

    // Inputs badge & runner label on manual card
    expect(screen.getByText("Inputs")).toBeInTheDocument();
    expect(screen.getByText("deploy-prod")).toBeInTheDocument();

    // Run now on web/deploy-web opens RunAutomationModal, loads full inputs, submits & navigates to /runs/<id>
    const deployCard = screen.getByRole("link", { name: "web/deploy-web" }).closest("article")!;
    fireEvent.click(within(deployCard).getByRole("button", { name: "Run now" }));
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByLabelText(/environment/i)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Run automation" }));

    await waitFor(() =>
      expect(runAutomation).toHaveBeenCalledWith({
        account: "gitslice",
        automationId: "web/deploy-web",
        inputs: { environment: "production" }
      })
    );
    await waitFor(() =>
      expect(routerMock.navigate).toHaveBeenCalledWith({
        params: { runId: "arun_started_42" },
        to: "/runs/$runId"
      })
    );

    // Switch to Scheduled view: cron summary, timezone, countdown, last run link
    fireEvent.click(screen.getByRole("tab", { name: /Scheduled/ }));
    expect(screen.getByText("0 9 * * *")).toBeInTheDocument();
    expect(screen.getByText("Daily at 09:00")).toBeInTheDocument();
    expect(screen.getByText("UTC")).toBeInTheDocument();
    expect(screen.getByTestId("next-run-countdown")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /succeeded/i })).toHaveAttribute(
      "href",
      "/runs/arun_sched_1"
    );

    // Switch to Triggered view: web/deploy-web ALSO appears here (push + manual!)
    fireEvent.click(screen.getByRole("tab", { name: /Triggered/ }));
    expect(screen.getByRole("link", { name: "web/deploy-web" })).toBeInTheDocument();
    expect(screen.getByText("slice gitslice/web")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /failed/i })).toHaveAttribute(
      "href",
      "/runs/arun_deploy_9"
    );

    // Switch to Checks view: grouped by folder with Required badge
    fireEvent.click(screen.getByRole("tab", { name: /Checks/ }));
    expect(screen.getByText("//gitslice/web")).toBeInTheDocument();
    expect(screen.getByText("Required")).toBeInTheDocument();
  });

  it("paginates Recent Runs using next_cursor and applies folder/event_kind/status filters", async () => {
    const listAutomationRuns = vi
      .fn()
      .mockResolvedValueOnce({
        runs: [
          {
            id: "arun_page1_1",
            account: "gitslice",
            automationId: "web/build",
            folder: "/gitslice/web",
            eventKind: "push",
            status: "succeeded",
            createdAt: "2026-12-27T12:00:00Z"
          }
        ],
        nextCursor: "cur_page_2"
      })
      .mockResolvedValueOnce({
        runs: [
          {
            id: "arun_page2_1",
            account: "gitslice",
            automationId: "web/deploy-web",
            folder: "/gitslice/web",
            eventKind: "manual",
            status: "failed",
            createdAt: "2026-12-27T11:00:00Z"
          }
        ],
        nextCursor: ""
      })
      .mockResolvedValue({
        runs: [],
        nextCursor: ""
      });

    apiMock.current = {
      listAutomations: vi.fn().mockResolvedValue({ automations: sampleCatalogAutomations }),
      listAutomationRuns
    };

    renderWithQuery(<AccountWorkflowsHub account="gitslice" initialView="runs" />);

    expect(await screen.findByRole("link", { name: "web/build" })).toHaveAttribute(
      "href",
      "/accounts/gitslice/workflows/web/build"
    );
    expect(screen.getByRole("link", { name: /Open run/ })).toHaveAttribute(
      "href",
      "/runs/arun_page1_1"
    );

    // Load page 2 via cursor
    fireEvent.click(screen.getByRole("button", { name: "Load more runs" }));
    expect(await screen.findByRole("link", { name: "web/deploy-web" })).toBeInTheDocument();
    expect(listAutomationRuns).toHaveBeenNthCalledWith(2, {
      account: "gitslice",
      limit: 25,
      cursor: "cur_page_2"
    });

    // Apply status filter
    chooseSelectOption(screen.getByLabelText("Filter runs by status"), "failed");
    await waitFor(() =>
      expect(listAutomationRuns).toHaveBeenLastCalledWith({
        account: "gitslice",
        limit: 25,
        status: "failed"
      })
    );

    // Apply canonical Gitslice event kind filter (tag.created, not invalid "tag")
    chooseSelectOption(screen.getByLabelText("Filter runs by trigger"), "tag.created");
    await waitFor(() =>
      expect(listAutomationRuns).toHaveBeenLastCalledWith({
        account: "gitslice",
        limit: 25,
        eventKind: "tag.created",
        status: "failed"
      })
    );
  });

  it("renders Scheduled next-run countdown safely on SSR without wall-clock mismatch", () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(["workflowsCatalog", "account", "gitslice", true], {
      automations: sampleCatalogAutomations,
      problems: [],
      commitId: "sha256:abc",
      sourceRef: "refs/accounts/gitslice/main",
      projectionStatus: "fresh"
    });
    apiMock.current = {
      listAutomations: vi.fn(),
      listAutomationRuns: vi.fn()
    };

    const html = renderToString(
      <QueryClientProvider client={qc}>
        <AccountWorkflowsHub account="gitslice" initialView="scheduled" />
      </QueryClientProvider>
    );
    expect(html).toContain("Daily Security Review");
    expect(html).toContain("Daily at 09:00");
    // Deterministic UTC date on SSR, never wall-clock "in Xm"
    expect(html).toContain("Next Dec 28, 2026");
    expect(html).not.toMatch(/Next in \d+/);
  });

  it("subscribes to accountAutomations live feed and refreshes Recent Runs and catalog lastRun badges on account.automations.updated", async () => {
    vi.useFakeTimers();
    try {
      const requests: Array<{ accountAutomations?: string[] }> = [];
      let pushEvent: ((ev: Record<string, unknown>) => void) | null = null;
      const watchEvents = vi.fn((req: { accountAutomations?: string[] }, signal: AbortSignal) => {
        requests.push(req);
        const queue: Record<string, unknown>[] = [];
        let wake: (() => void) | null = null;
        pushEvent = (ev) => {
          queue.push(ev);
          wake?.();
          wake = null;
        };
        signal.addEventListener("abort", () => {
          wake?.();
          wake = null;
        });
        return (async function* () {
          while (!signal.aborted) {
            if (queue.length > 0) {
              yield queue.shift()!;
              continue;
            }
            await new Promise<void>((resolve) => {
              wake = resolve;
            });
          }
        })();
      });

      const listAutomationRuns = vi
        .fn()
        .mockResolvedValueOnce({
          runs: [
            {
              id: "arun_initial_1",
              account: "gitslice",
              automationId: "web/build",
              status: "running",
              eventKind: "push",
              createdAt: "2026-12-27T12:00:00Z"
            }
          ],
          nextCursor: ""
        })
        .mockResolvedValue({
          runs: [
            {
              id: "arun_live_new",
              account: "gitslice",
              automationId: "web/deploy-web",
              status: "succeeded",
              eventKind: "manual",
              createdAt: "2026-12-27T12:05:00Z"
            },
            {
              id: "arun_initial_1",
              account: "gitslice",
              automationId: "web/build",
              status: "succeeded",
              eventKind: "push",
              createdAt: "2026-12-27T12:00:00Z"
            }
          ],
          nextCursor: ""
        });

      const listAutomations = vi
        .fn()
        .mockResolvedValueOnce({
          automations: sampleCatalogAutomations,
          problems: []
        })
        .mockResolvedValue({
          automations: sampleCatalogAutomations.map((def) =>
            def.id === "web/deploy-web"
              ? { ...def, lastRun: { id: "arun_live_new", status: "succeeded", createdAt: "2026-12-27T12:05:00Z" } }
              : def
          ),
          problems: []
        });

      apiMock.current = {
        watchEvents,
        listAutomations,
        listAutomationRuns
      };

      const qc = new QueryClient({
        defaultOptions: { mutations: { retry: false }, queries: { retry: false } }
      });

      render(
        <QueryClientProvider client={qc}>
          <LiveEventsProvider>
            <AccountWorkflowsHub account="gitslice" initialView="runs" />
          </LiveEventsProvider>
        </QueryClientProvider>
      );

      const flush = async (ms = 0) => {
        await act(async () => {
          if (ms > 0) {
            vi.advanceTimersByTime(ms);
          }
          for (let i = 0; i < 8; i += 1) {
            await Promise.resolve();
          }
        });
      };

      // Flush initial queries + 100ms watch scope debounce.
      await flush(120);
      await flush(20);

      expect(watchEvents).toHaveBeenCalledTimes(1);
      expect(requests[0]?.accountAutomations).toEqual(["gitslice"]);
      expect(listAutomationRuns).toHaveBeenCalledTimes(1);

      // Push live snapshot + account.automations.updated event.
      await act(async () => {
        pushEvent?.({ kind: "snapshot", cursor: "seq:1" });
        pushEvent?.({
          kind: "account.automations.updated",
          account: "gitslice",
          runId: "arun_live_new",
          cursor: "seq:2",
          automationRun: {
            id: "arun_live_new",
            account: "gitslice",
            automationId: "web/deploy-web",
            status: "succeeded"
          }
        });
        for (let i = 0; i < 8; i += 1) {
          await Promise.resolve();
        }
      });

      // Advance past 150ms invalidation debounce and flush TanStack Query's notifyManager.
      await flush(200);
      await flush(20);

      expect(screen.getByTestId("account-runs-live-pill")).toHaveTextContent("Live");
      expect(listAutomationRuns).toHaveBeenCalledTimes(2);
      expect(listAutomations).toHaveBeenCalledTimes(2);
      expect(screen.getByRole("link", { name: "web/deploy-web" })).toBeInTheDocument();

      // Switch to Triggered view and verify web/deploy-web's lastRun badge updated live from failed -> succeeded!
      fireEvent.click(screen.getByRole("tab", { name: /Triggered/ }));
      expect(screen.getByRole("link", { name: /succeeded/i })).toHaveAttribute(
        "href",
        "/runs/arun_live_new"
      );
    } finally {
      vi.useRealTimers();
    }
  });
});
