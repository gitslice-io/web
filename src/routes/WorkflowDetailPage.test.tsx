import "@testing-library/jest-dom/vitest";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { WorkflowDetailPage } from "./WorkflowDetailPage";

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
  params: { account: "gitslice", _splat: "web/deploy-web" }
}));

vi.mock("../api/useApi", () => ({
  useApi: () => apiMock.current
}));

vi.mock("../auth/AppAuthProvider", () => ({
  useAppAuth: () => authMock.current
}));

vi.mock("../state/selection", () => ({
  useSelection: () => ({
    memberships: [{ account: "gitslice", kind: "organization", role: "owner" }]
  })
}));

vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useNavigate: () => routerMock.navigate,
  useParams: () => routerMock.params,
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
    else if (to === "/accounts/$account" && params?.account) {
      href = `/accounts/${params.account}${search?.tab ? `?tab=${search.tab}` : ""}`;
    } else if (to === "/slices/$account/$slice" && params?.account && params?.slice) {
      const qs = new URLSearchParams();
      if (search?.path) qs.set("path", search.path);
      if (search?.at) qs.set("at", search.at);
      href = `/slices/${params.account}/${params.slice}${qs.toString() ? `?${qs.toString()}` : ""}`;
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

const deployWorkflowDef = {
  id: "web/deploy-web",
  name: "deploy-web",
  displayName: "Deploy Web",
  folder: "/gitslice/web",
  configFile: "/gitslice/web/.gitslice/workflows/deploy-web.yaml",
  sourceOrigin: "workflow_file",
  description: "Builds and deploys the Gitslice web frontend.",
  on: ["push", "manual", "schedule"],
  paths: ["src/**"],
  refs: ["main"],
  runsOn: ["deploy-prod"],
  action: "bash",
  bash: { runtime: "node", size: "basic" },
  definitionCommit: "sha256:1234567890abcdef",
  enabled: true,
  filter: { slices: ["gitslice/web"], actorRoles: ["admin"] },
  schedule: {
    cron: "0 6 * * 1-5",
    timezone: "UTC",
    nextFireAt: "2026-12-28T06:00:00Z"
  },
  inputs: [
    { name: "dry_run", type: "boolean", defaultValue: "false" }
  ]
};

beforeEach(() => {
  authMock.current = {
    getToken: vi.fn().mockResolvedValue("tok"),
    isLoaded: true,
    isSignedIn: true
  };
  routerMock.navigate = vi.fn();
  routerMock.params = { account: "gitslice", _splat: "web/deploy-web" };
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("WorkflowDetailPage", () => {
  it("renders workflow metadata, clickable config_file@commit link, Run now modal navigation, and paginated run history", async () => {
    const runAutomation = vi.fn().mockResolvedValue({ id: "arun_wf_new_1" });
    const listAutomationRuns = vi
      .fn()
      .mockResolvedValueOnce({
        runs: [
          {
            id: "arun_hist_1",
            account: "gitslice",
            automationId: "web/deploy-web",
            eventKind: "push",
            status: "succeeded",
            commitId: "sha256:fedcba9876543210",
            createdAt: "2026-12-27T10:00:00Z",
            startedAt: "2026-12-27T10:00:02Z",
            finishedAt: "2026-12-27T10:00:40Z"
          }
        ],
        nextCursor: "cur_hist_2"
      })
      .mockResolvedValueOnce({
        runs: [
          {
            id: "arun_hist_2",
            account: "gitslice",
            automationId: "web/deploy-web",
            eventKind: "manual",
            status: "failed",
            error: "deploy timeout",
            createdAt: "2026-12-26T10:00:00Z"
          }
        ],
        nextCursor: ""
      });

    apiMock.current = {
      listAutomations: vi.fn().mockResolvedValue({
        automations: [deployWorkflowDef],
        commitId: "sha256:1234567890abcdef",
        sourceRef: "refs/accounts/gitslice/main"
      }),
      listAutomationRuns,
      runAutomation
    };

    renderWithQuery(<WorkflowDetailPage />);

    expect(await screen.findByRole("heading", { name: "Deploy Web" })).toBeInTheDocument();
    expect(screen.getByText("Builds and deploys the Gitslice web frontend.")).toBeInTheDocument();
    expect(screen.getByText("Scheduled")).toBeInTheDocument();
    expect(screen.getByText("Manual")).toBeInTheDocument();
    expect(screen.getByText("Triggered")).toBeInTheDocument();
    expect(screen.getByText("Weekdays at 06:00")).toBeInTheDocument();
    expect(screen.getByText("deploy-prod")).toBeInTheDocument();

    // Clickable link to defining YAML @ commit
    const configLink = screen.getByRole("link", {
      name: "//gitslice/web/.gitslice/workflows/deploy-web.yaml@1234567"
    });
    expect(configLink).toHaveAttribute(
      "href",
      "/slices/gitslice/home?path=%2Fgitslice%2Fweb%2F.gitslice%2Fworkflows%2Fdeploy-web.yaml&at=sha256%3A1234567890abcdef"
    );

    // Run history + cursor pagination
    expect(await screen.findByRole("link", { name: "arun_hist_1" })).toHaveAttribute(
      "href",
      "/runs/arun_hist_1"
    );
    fireEvent.click(screen.getByRole("button", { name: "Load more runs" }));
    expect(await screen.findByRole("link", { name: "arun_hist_2" })).toHaveAttribute(
      "href",
      "/runs/arun_hist_2"
    );
    expect(screen.getByText("deploy timeout")).toBeInTheDocument();

    // Run now opens modal and navigates to /runs/<new_id>
    fireEvent.click(screen.getByRole("button", { name: "Run now" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Run automation" }));

    await waitFor(() =>
      expect(runAutomation).toHaveBeenCalledWith({
        account: "gitslice",
        automationId: "web/deploy-web",
        inputs: { dry_run: "false" }
      })
    );
    await waitFor(() =>
      expect(routerMock.navigate).toHaveBeenCalledWith({
        params: { runId: "arun_wf_new_1" },
        to: "/runs/$runId"
      })
    );
  });

  it("renders SSR deterministically without wall-clock countdown mismatch", () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(["workflowsCatalog", "folderDefined", "/gitslice/web", true], {
      automations: [deployWorkflowDef],
      commitId: "sha256:1234567890abcdef",
      sourceRef: "refs/accounts/gitslice/main"
    });
    apiMock.current = {
      listAutomations: vi.fn(),
      listAutomationRuns: vi.fn()
    };

    const html = renderToString(
      <QueryClientProvider client={qc}>
        <WorkflowDetailPage />
      </QueryClientProvider>
    );
    expect(html).toContain("Deploy Web");
    expect(html).toContain("Weekdays at 06:00");
    expect(html).not.toMatch(/Next in \d+/);
  });
});
