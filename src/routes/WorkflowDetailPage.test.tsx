import "@testing-library/jest-dom/vitest";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { workflowDetailKey } from "../queries/workflows";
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
  action: "uses",
  uses: { ref: "//gitslice/templates/cloudflare-deploy@v2.0.0" },
  targetSlice: "gitslice/web",
  bindingStatus: "pending_grant",
  definitionCommit: "sha256:1234567890abcdef",
  revisionDigest: "sha256:rev111122223333",
  authorityDigest: "sha256:auth444455556666",
  enabled: true,
  allowedActions: { trigger: true, manageGrants: true },
  filter: { slices: ["gitslice/web"], actorRoles: ["admin"] },
  schedule: {
    cron: "0 6 * * 1-5",
    timezone: "UTC",
    nextFireAt: "2026-12-28T06:00:00Z"
  },
  inputs: [{ name: "dry_run", type: "boolean", defaultValue: "false" }]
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

describe("WorkflowDetailPage (v2 single-RPC GetWorkflow, Grants & Template Inspector)", () => {
  it("loads single-RPC GetWorkflow, manages Slice Binding Grants, inspects templates, triggers manual runs, and paginates run history", async () => {
    const getWorkflow = vi.fn().mockResolvedValue(deployWorkflowDef);
    const triggerWorkflow = vi.fn().mockResolvedValue({ run: { id: "run_wf_new_1" } });
    const listSliceBindings = vi.fn().mockResolvedValue({
      grants: [
        {
          targetSliceHandle: "gitslice/web",
          targetSliceVersion: "4",
          authorityDigest: "sha256:auth444455556666",
          approvedBy: "alice",
          approvedAt: "2026-12-26T10:00:00Z",
          checkoutPrefixes: ["/gitslice/web"]
        }
      ]
    });
    const approveSliceBinding = vi.fn().mockResolvedValue({ grant: { targetSliceHandle: "gitslice/web" } });
    const revokeSliceBinding = vi.fn().mockResolvedValue({ revokedGrants: 1, canceledRuns: 2 });
    const inspectTemplate = vi.fn().mockResolvedValue({
      resolvedRef: "//gitslice/templates/cloudflare-deploy@v2.0.0",
      commitId: "sha256:cafe1234567890ab",
      revisionDigest: "sha256:tmplrev12345678",
      authorityDigest: "sha256:tmplauth1234567",
      template: {
        action: "bash",
        egress: "http-gate",
        secrets: ["CLOUDFLARE_API_TOKEN"],
        network: ["api.cloudflare.com"]
      },
      availableTags: ["v2.0.0"],
      transitivePins: [
        {
          depth: 1,
          ref: "//gitslice/templates/base-node@v2.0.0",
          resolvedCommitId: "sha256:base1234567890ab"
        }
      ]
    });
    const listRuns = vi.fn().mockImplementation(async ({ cursor }: { cursor?: string }) => {
      if (cursor === "cur_hist_2") {
        return {
          runs: [
            {
              id: "run_hist_2",
              account: "gitslice",
              workflowId: "web/deploy-web",
              eventKind: "manual",
              phase: "completed",
              conclusion: "failure",
              error: "deploy timeout",
              createdAt: "2026-12-26T10:00:00Z"
            }
          ],
          nextCursor: ""
        };
      }
      return {
        runs: [
          {
            id: "run_hist_1",
            account: "gitslice",
            workflowId: "web/deploy-web",
            eventKind: "push",
            phase: "completed",
            conclusion: "success",
            commitId: "sha256:fedcba9876543210",
            createdAt: "2026-12-27T10:00:00Z",
            startedAt: "2026-12-27T10:00:02Z",
            finishedAt: "2026-12-27T10:00:40Z"
          }
        ],
        nextCursor: "cur_hist_2"
      };
    });

    apiMock.current = {
      getWorkflow,
      listRuns,
      triggerWorkflow,
      listSliceBindings,
      approveSliceBinding,
      revokeSliceBinding,
      inspectTemplate
    };

    renderWithQuery(<WorkflowDetailPage />);

    expect(await screen.findByRole("heading", { name: "Deploy Web" })).toBeInTheDocument();
    expect(getWorkflow).toHaveBeenCalledWith({
      account: "gitslice",
      workflowId: "web/deploy-web",
      includeLastRun: true
    });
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

    // Slice Binding Grants panel
    const grantsSection = screen.getByRole("region", { name: "Slice binding grants" });
    expect(await within(grantsSection).findByText("Approved by alice")).toBeInTheDocument();
    fireEvent.click(within(grantsSection).getByRole("button", { name: "Approve slice binding" }));
    await waitFor(() =>
      expect(approveSliceBinding).toHaveBeenCalledWith({
        account: "gitslice",
        workflowId: "web/deploy-web",
        targetSlice: "gitslice/web"
      })
    );
    fireEvent.click(within(grantsSection).getByRole("button", { name: "Revoke grant" }));
    await waitFor(() =>
      expect(revokeSliceBinding).toHaveBeenCalledWith({
        account: "gitslice",
        workflowId: "web/deploy-web",
        targetSlice: "gitslice/web"
      })
    );

    // Template Inspector panel
    const inspector = screen.getByRole("region", { name: "Template inspector" });
    fireEvent.click(within(inspector).getByRole("button", { name: "Inspect template" }));
    await waitFor(() =>
      expect(inspectTemplate).toHaveBeenCalledWith({
        ref: "//gitslice/templates/cloudflare-deploy@v2.0.0",
        callerAccount: "gitslice"
      })
    );
    expect(await within(inspector).findByTestId("template-inspector-details")).toBeInTheDocument();
    expect(within(inspector).getByText("CLOUDFLARE_API_TOKEN")).toBeInTheDocument();
    expect(
      within(inspector).getByText(/\/\/gitslice\/templates\/base-node@v2\.0\.0/)
    ).toBeInTheDocument();

    // Run history + cursor pagination
    expect(await screen.findByRole("link", { name: "run_hist_1" })).toHaveAttribute(
      "href",
      "/runs/run_hist_1"
    );
    fireEvent.click(screen.getByRole("button", { name: "Load more runs" }));
    expect(await screen.findByRole("link", { name: "run_hist_2" })).toHaveAttribute(
      "href",
      "/runs/run_hist_2"
    );
    expect(screen.getByText("deploy timeout")).toBeInTheDocument();

    // Run now opens modal and navigates to /runs/<new_id>
    fireEvent.click(screen.getByRole("button", { name: "Run now" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Run workflow" }));

    await waitFor(() =>
      expect(triggerWorkflow).toHaveBeenCalledWith({
        account: "gitslice",
        workflowId: "web/deploy-web",
        inputs: { dry_run: "false" }
      })
    );
    await waitFor(() =>
      expect(routerMock.navigate).toHaveBeenCalledWith({
        params: { runId: "run_wf_new_1" },
        to: "/runs/$runId"
      })
    );
  });

  it("renders SSR deterministically without wall-clock countdown mismatch", () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(workflowDetailKey("gitslice", "web/deploy-web"), deployWorkflowDef);
    apiMock.current = {
      getWorkflow: vi.fn(),
      listRuns: vi.fn()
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
