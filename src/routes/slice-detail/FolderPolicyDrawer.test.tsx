import "@testing-library/jest-dom/vitest";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ApiClient } from "../../api/useApi";
import { FolderPolicyDrawer } from "./folder-policy/FolderPolicyDrawer";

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
      to === "/accounts/$account/workflows/$" && params?.account && params?._splat
        ? `/accounts/${params.account}/workflows/${params._splat}`
        : to === "/slices/$account/$slice" && params?.account && params?.slice
          ? `/slices/${params.account}/${params.slice}`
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
  it("renders owners, governing checks, merge policy, file schemas, and effective secrets in a single read-only view", async () => {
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
          producerWorkflowId: "lint",
          required: true,
          inheritedFrom: "/acme"
        },
        {
          checkKey: "web/build",
          name: "build",
          folder: "/acme/web",
          configPath: "/acme/web/.gitslice/config.yaml",
          producerWorkflowId: "web/build",
          required: false
        }
      ],
      mergeConfigPath: "/acme/.gitslice/config.yaml",
      mergeSourceFolder: "/acme",
      mergeOnSubmit: true,
      mergeRules: [
        { paths: ["**/pnpm-lock.yaml"], strategy: "recheck", recheck: ["web/build"] }
      ],
      schemaConfigPath: "/acme/web/.gitslice/config.yaml",
      schemaSourceFolder: "/acme/web",
      schemaRules: [
        { paths: ["config/*.json"], schema: "schemas/config.json" }
      ],
      secrets: [
        { name: "SHARED_KEY", secretId: "sec_1", sourceFolder: "/acme", paths: ["/acme"] },
        { name: "WEB_TOKEN", secretId: "sec_2", sourceFolder: "/acme/web", paths: ["/acme/web"] }
      ],
      canManageSecrets: true,
      canViewSecrets: true,
      problems: [
        { kind: "workflows", folder: "/acme/web", file: "/acme/web/.gitslice/workflows/bad.yaml", message: "bad syntax" }
      ]
    });
    const api = { getFolderPolicy } as unknown as ApiClient;

    renderWithQuery(
      <FolderPolicyDrawer
        api={api}
        folder="/acme/web"
        onClose={() => {}}
        open
        sliceRouteParams={{ account: "acme", slice: "web" }}
      />
    );

    // Owners
    expect(await screen.findByText("1 approval · 1 human")).toBeInTheDocument();
    expect(screen.getByText("alice, @acme/web")).toBeInTheDocument();

    // Governing checks link to their producer workflows
    const lintLink = screen.getByRole("link", { name: "lint" });
    expect(lintLink).toHaveAttribute("href", "/accounts/acme/workflows/lint");
    expect(screen.getByText("Required")).toBeInTheDocument();
    expect(screen.getAllByText("Inherited from //acme").length).toBeGreaterThan(0);
    expect(screen.getByRole("link", { name: "web/build" })).toHaveAttribute(
      "href",
      "/accounts/acme/workflows/web/build"
    );

    // Merge policy & schemas
    expect(screen.getByText("Auto-merge on submit")).toBeInTheDocument();
    expect(screen.getByText("enabled")).toBeInTheDocument();
    expect(screen.getByText("**/pnpm-lock.yaml")).toBeInTheDocument();
    expect(screen.getByText("recheck")).toBeInTheDocument();
    expect(screen.getByText("config/*.json")).toBeInTheDocument();
    expect(screen.getByText("schema: schemas/config.json")).toBeInTheDocument();

    // Effective secrets
    expect(screen.getByText("SHARED_KEY")).toBeInTheDocument();
    expect(screen.getByText("WEB_TOKEN")).toBeInTheDocument();

    // Config parse problem surfaced
    expect(screen.getByText("/acme/web/.gitslice/workflows/bad.yaml does not parse")).toBeInTheDocument();
    expect(screen.getByText("bad syntax")).toBeInTheDocument();

    // No tabs, no runners section, no embedded workflow Run button
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.queryByRole("heading", { name: /Runners/i })).toBeNull();
    expect(screen.queryByRole("button", { name: "Run" })).toBeNull();
    expect(screen.getByRole("link", { name: /Browse workflows/ })).toBeInTheDocument();
  });

  it.each([
    { canManageSecrets: true, canViewSecrets: true, text: "No secrets configured for this folder." },
    { canManageSecrets: false, canViewSecrets: true, text: "No secrets configured for this folder." },
    { canManageSecrets: false, canViewSecrets: false, text: "Secret details are restricted." }
  ])(
    "distinguishes authorized-empty from restricted secrets (manage=$canManageSecrets view=$canViewSecrets)",
    async ({ canManageSecrets, canViewSecrets, text }) => {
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
      expect(await screen.findByText(text)).toBeVisible();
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
});
