import "@testing-library/jest-dom/vitest";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ApiClient } from "../../api/useApi";
import { chooseSelectOption } from "../../components/ui/selectMenuTestUtils";
import { FolderPolicyDrawer } from "./folder-policy/FolderPolicyDrawer";

const apiMock = vi.hoisted(() => ({ current: {} as ApiClient }));

vi.mock("../../auth/AppAuthProvider", () => ({
  useAppAuth: () => ({ isLoaded: true, isSignedIn: true })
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
      to === "/cs/$id" && params?.id
        ? `/cs/${params.id}`
        : to === "/runs/$runId" && params?.runId
          ? `/runs/${params.runId}`
          : "#";
    return (
      <a href={href} {...rest}>
        {children}
      </a>
    );
  }
}));

function renderWithQuery(element: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{element}</QueryClientProvider>);
}

afterEach(cleanup);

describe("FolderPolicyDrawer", () => {
  it("renders checks, workflows, secrets with inheritance, owners, and runners across accessible tabs", async () => {
    const triggerWorkflow = vi.fn().mockResolvedValue({ run: { id: "run_9" } });
    const createSecret = vi.fn().mockResolvedValue({ id: "sec_3", name: "NEW_KEY" });
    const getFolderPolicy = vi.fn().mockResolvedValue({
      folder: "/acme/web",
      account: "acme",
      commitId: "commit_1",
      ownerConfigPath: "/acme/.gitslice/config.yaml",
      ownerSourceFolder: "/acme",
      ownerRules: [
        { paths: ["**"], owners: ["alice", "@acme/web"], require: 1, requireHuman: 1 }
      ],
      checks: [
        {
          checkKey: "lint",
          name: "lint",
          folder: "/acme",
          configPath: "/acme/.gitslice/config.yaml",
          run: "go vet ./...",
          required: true
        },
        {
          checkKey: "web/build",
          name: "build",
          folder: "/acme/web",
          configPath: "/acme/web/.gitslice/config.yaml",
          run: "npm run build",
          required: false
        }
      ],
      workflows: [
        {
          id: "web/deploy",
          name: "deploy",
          folder: "/acme/web",
          on: ["push", "manual"],
          action: "http",
          httpUrl: "https://hooks.example.com/deploy"
        }
      ],
      secrets: [
        { name: "SHARED_KEY", secretId: "sec_1", sourceFolder: "/acme", paths: ["/acme"] },
        { name: "WEB_TOKEN", secretId: "sec_2", sourceFolder: "/acme/web", paths: ["/acme/web"] }
      ],
      canManageSecrets: true,
      canViewSecrets: true,
      runnerIds: ["runner_1"],
      runnerNames: ["org-ci"],
      problems: []
    });
    const api = {
      getFolderPolicy,
      listRuns: vi.fn().mockResolvedValue({ runs: [], nextCursor: "" }),
      listRunLogs: vi.fn().mockResolvedValue({ logs: [], hasMore: false }),
      triggerWorkflow,
      createSecret,
      listSlices: vi.fn().mockResolvedValue({ slices: [] }),
      getRef: vi.fn().mockResolvedValue({ commitId: "commit_1" }),
      listDirectory: vi.fn().mockResolvedValue({ entries: [] })
    } as unknown as ApiClient;
    apiMock.current = api;

    renderWithQuery(<FolderPolicyDrawer api={api} folder="/acme/web" onClose={() => {}} open />);

    // Workflows tab is active by default: checks (with Required + inheritance) & workflows.
    expect(await screen.findByText("lint")).toBeInTheDocument();
    expect(screen.getByText("Required")).toBeInTheDocument();
    expect(screen.getAllByText("Inherited from //acme").length).toBeGreaterThan(0);
    expect(screen.getByText("web/build")).toBeInTheDocument();
    expect(screen.getByText("web/deploy")).toBeInTheDocument();
    expect(screen.getByText("https://hooks.example.com/deploy")).toBeInTheDocument();

    // Manual workflow trigger works via WorkflowService.TriggerWorkflow.
    fireEvent.click(screen.getByRole("button", { name: "Run" }));
    await waitFor(() =>
      expect(triggerWorkflow).toHaveBeenCalledWith({ account: "acme", workflowId: "web/deploy" })
    );

    // Keyboard navigation moves focus + selection to Secrets tab (ArrowRight).
    const workflowsTab = screen.getByRole("tab", { name: /Workflows/ });
    const secretsTab = screen.getByRole("tab", { name: /Secrets/ });
    const ownersTab = screen.getByRole("tab", { name: /Owners & Runners/ });

    fireEvent.keyDown(workflowsTab, { key: "ArrowRight" });
    expect(secretsTab).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("SHARED_KEY")).toBeInTheDocument();
    expect(screen.getByText("WEB_TOKEN")).toBeInTheDocument();

    // Admin can add a folder secret inline pre-scoped to /acme/web.
    fireEvent.click(screen.getByRole("button", { name: "Add secret" }));
    fireEvent.change(screen.getByLabelText(/^Name/i), { target: { value: "NEW_KEY" } });
    fireEvent.change(screen.getByLabelText(/^Value/i), { target: { value: "s3cr3t" } });
    fireEvent.click(screen.getByRole("button", { name: "Add secret" }));
    await waitFor(() =>
      expect(createSecret).toHaveBeenCalledWith({
        account: "acme",
        name: "NEW_KEY",
        scope: { paths: ["/acme/web"] },
        value: "s3cr3t"
      })
    );

    // Switch to Owners & Runners tab.
    fireEvent.click(ownersTab);
    expect(ownersTab).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("1 approval · 1 human")).toBeInTheDocument();
    expect(screen.getByText("alice, @acme/web")).toBeInTheDocument();
    expect(screen.getByText("org-ci")).toBeInTheDocument();
  });

  it.each([
    { canManageSecrets: true, canViewSecrets: true, title: "No secrets configured for this folder.", tabText: "Secrets0" },
    { canManageSecrets: false, canViewSecrets: true, title: "No secrets configured for this folder.", tabText: "Secrets0" },
    { canManageSecrets: false, canViewSecrets: false, title: "Secret details are restricted.", tabText: /^Secrets$/ }
  ])(
    "distinguishes authorized-empty from restricted secrets (manage=$canManageSecrets view=$canViewSecrets)",
    async ({ canManageSecrets, canViewSecrets, title, tabText }) => {
      const api = {
        getFolderPolicy: vi.fn().mockResolvedValue({
          account: "acme",
          folder: "/acme/web",
          secrets: [],
          canManageSecrets,
          canViewSecrets
        })
      } as unknown as ApiClient;
      renderWithQuery(<FolderPolicyDrawer api={api} folder="/acme/web" onClose={() => {}} open />);
      await screen.findByText(title);
      const tab = screen.getByRole("tab", { name: /Secrets/ });
      fireEvent.click(tab);
      expect(tab).toHaveTextContent(tabText);
      expect(screen.getByText(title)).toBeVisible();
    }
  );

  it("does not load policy until opened", () => {
    const getFolderPolicy = vi.fn();
    renderWithQuery(
      <FolderPolicyDrawer
        api={{ getFolderPolicy } as unknown as ApiClient}
        folder="/acme/web"
        onClose={() => {}}
        open={false}
      />
    );
    expect(getFolderPolicy).not.toHaveBeenCalled();
  });

  it("opens RunWorkflowModal for bash workflows with typed inputs, secrets, and confirmation", async () => {
    const triggerWorkflow = vi.fn().mockResolvedValue({ run: { id: "run_bash_1" } });
    const getFolderPolicy = vi.fn().mockResolvedValue({
      folder: "/acme/infra",
      account: "acme",
      ref: "refs/accounts/acme/main",
      commitId: "sha256:8cf210a123456789",
      ownerRules: [],
      checks: [],
      workflows: [
        {
          id: "infra/deploy-staging",
          name: "deploy-staging",
          folder: "/acme/infra",
          description: "Deploy billing to staging",
          on: ["manual"],
          action: "bash",
          egress: "http-gate",
          network: ["api.cloudflare.com"],
          secrets: ["CF_TOKEN", "SIGN_KEY"],
          reveal: ["SIGN_KEY"],
          bash: { runtime: "cloud", size: "basic", checkout: "folder" },
          manual: { roles: ["admin"], requireHuman: true, confirm: "Deploy billing to staging?" },
          inputs: [
            { name: "version", type: "string", required: true, description: "Release tag" },
            { name: "region", type: "choice", options: ["us-central1", "europe-west1"], defaultValue: "us-central1" },
            { name: "dry_run", type: "boolean", defaultValue: "false", description: "Skip mutating calls" }
          ]
        }
      ],
      secrets: [],
      canManageSecrets: true,
      runnerIds: [],
      runnerNames: [],
      problems: []
    });
    const api = {
      getFolderPolicy,
      listRuns: vi.fn().mockResolvedValue({ runs: [], nextCursor: "" }),
      listRunLogs: vi.fn().mockResolvedValue({ logs: [], hasMore: false }),
      triggerWorkflow
    } as unknown as ApiClient;
    apiMock.current = api;

    renderWithQuery(<FolderPolicyDrawer api={api} folder="/acme/infra" onClose={() => {}} open />);

    expect(await screen.findByText("infra/deploy-staging")).toBeInTheDocument();
    expect(screen.getByText("Run requirements · Account admin or owner · Human only")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Run" }));

    expect(await screen.findByText(/Bash \(cloud · basic\)/)).toBeInTheDocument();
    expect(screen.getByText("Account admin or owner · Human only")).toBeInTheDocument();
    expect(screen.getByText("refs/accounts/acme/main")).toBeInTheDocument();
    expect(screen.getByText("8cf210a")).toBeInTheDocument();
    expect(screen.getByText(/CF_TOKEN/)).toBeInTheDocument();
    expect(screen.getByText(/\(sealed\)/)).toBeInTheDocument();
    expect(screen.getByText(/\(revealed\)/)).toBeInTheDocument();

    const submitBtn = screen.getByRole("button", { name: "Run workflow" });
    expect(submitBtn).toBeDisabled();

    fireEvent.change(screen.getByLabelText(/version/i), { target: { value: "v1.4.2" } });
    chooseSelectOption(screen.getByLabelText(/region/i), "europe-west1");
    fireEvent.click(screen.getByLabelText(/dry_run/i));
    fireEvent.click(screen.getByLabelText("Deploy billing to staging?"));
    expect(submitBtn).toBeEnabled();

    fireEvent.click(submitBtn);
    await waitFor(() =>
      expect(triggerWorkflow).toHaveBeenCalledWith({
        account: "acme",
        workflowId: "infra/deploy-staging",
        inputs: { version: "v1.4.2", region: "europe-west1", dry_run: "true" }
      })
    );

    const openRunLink = await screen.findByRole("link", { name: /Open run/ });
    expect(openRunLink).toHaveAttribute("href", "/runs/run_bash_1");
  });

  it("summarizes uses and steps actions and renders Run buttons only for manual workflows", async () => {
    const getFolderPolicy = vi.fn().mockResolvedValue({
      folder: "/acme/platform",
      account: "acme",
      commitId: "commit_3",
      ownerRules: [],
      checks: [],
      workflows: [
        {
          id: "platform/ci-lint",
          name: "ci-lint",
          folder: "/acme/platform",
          on: ["push"],
          action: "bash",
          bash: { runtime: "base" }
        },
        {
          id: "platform/deploy-api",
          name: "deploy-api",
          folder: "/acme/platform",
          on: ["manual"],
          action: "uses",
          uses: { ref: "/acme/platform/templates/deploy-cloudrun" }
        },
        {
          id: "platform/release",
          name: "release",
          folder: "/acme/platform",
          on: ["manual"],
          action: "steps",
          steps: [
            { stepKey: "build", action: "bash" },
            { stepKey: "deploy", action: "uses", uses: { ref: "/acme/platform/templates/deploy-cloudrun" } }
          ]
        }
      ],
      secrets: [],
      canManageSecrets: false,
      runnerIds: [],
      runnerNames: [],
      problems: []
    });
    const api = {
      getFolderPolicy,
      listRuns: vi.fn().mockResolvedValue({ runs: [], nextCursor: "" }),
      listRunLogs: vi.fn().mockResolvedValue({ logs: [], hasMore: false }),
      triggerWorkflow: vi.fn()
    } as unknown as ApiClient;
    apiMock.current = api;

    renderWithQuery(<FolderPolicyDrawer api={api} folder="/acme/platform" onClose={() => {}} open />);

    expect(await screen.findByText("platform/ci-lint")).toBeInTheDocument();
    expect(screen.getByText("/acme/platform/templates/deploy-cloudrun")).toBeInTheDocument();
    expect(screen.getByText("2 steps")).toBeInTheDocument();
    expect(screen.getAllByText("Run requirements · Writer or higher")).toHaveLength(2);
    expect(screen.getAllByRole("button", { name: "Run" })).toHaveLength(2);
  });

  it("renders clickable changeset links on workflow runs and inside run outputs, and reruns via WorkflowService.Rerun", async () => {
    const getFolderPolicy = vi.fn().mockResolvedValue({
      folder: "/acme/app",
      account: "acme",
      commitId: "commit_4",
      ownerRules: [],
      checks: [],
      workflows: [
        {
          id: "app/daily-security",
          name: "daily-security",
          folder: "/acme/app",
          on: ["schedule", "manual"],
          action: "agent"
        }
      ],
      secrets: [],
      canManageSecrets: false,
      runnerIds: [],
      runnerNames: [],
      problems: []
    });
    const rerunRun = vi.fn().mockResolvedValue({ run: { id: "run_agent_2" } });
    const api = {
      getFolderPolicy,
      listRuns: vi.fn().mockResolvedValue({
        runs: [
          {
            id: "run_agent_1",
            account: "acme",
            workflowId: "app/daily-security",
            action: "agent",
            eventKind: "schedule",
            phase: "completed",
            conclusion: "success",
            allowedActions: { cancel: false, rerun: true },
            createdAt: "2026-12-17T08:00:00Z",
            outputs: {
              harness: "agy",
              changeset_id: "cs_abcdef1234",
              changeset_ids: "cs_abcdef1234,cs_9988776655"
            }
          }
        ],
        nextCursor: ""
      }),
      listRunLogs: vi.fn().mockResolvedValue({
        logs: [{ seq: "1", stream: "stdout", chunk: "pushed changesets\n" }],
        hasMore: false
      }),
      listRunArtifacts: vi.fn().mockResolvedValue({ artifacts: [] }),
      rerunRun,
      triggerWorkflow: vi.fn()
    } as unknown as ApiClient;
    apiMock.current = api;

    renderWithQuery(<FolderPolicyDrawer api={api} folder="/acme/app" onClose={() => {}} open />);

    expect(await screen.findByText("app/daily-security")).toBeInTheDocument();
    const cs1Link = await screen.findByRole("link", { name: /abcdef1234/ });
    const cs2Link = screen.getByRole("link", { name: /9988776655/ });
    expect(cs1Link).toHaveAttribute("href", "/cs/abcdef1234");
    expect(cs2Link).toHaveAttribute("href", "/cs/9988776655");

    const openRunLink = screen.getByRole("link", { name: /Open run/ });
    expect(openRunLink).toHaveAttribute("href", "/runs/run_agent_1");
    fireEvent.click(screen.getByRole("button", { name: "Rerun" }));
    await waitFor(() => expect(rerunRun).toHaveBeenCalledWith({ runId: "run_agent_1" }));

    fireEvent.click(screen.getByRole("button", { name: /succeeded/i }));
    await waitFor(() => {
      expect(screen.getAllByRole("link", { name: /abcdef1234/ }).length).toBeGreaterThanOrEqual(2);
      expect(screen.getAllByRole("link", { name: /9988776655/ }).length).toBeGreaterThanOrEqual(2);
    });
  });
});
