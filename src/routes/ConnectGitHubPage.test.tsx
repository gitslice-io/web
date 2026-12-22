import "@testing-library/jest-dom/vitest";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { chooseSelectOption } from "../components/ui/selectMenuTestUtils";

const api = vi.hoisted(() => ({
  getGitHubIdentity: vi.fn(),
  setGitHubIdentity: vi.fn(),
  deleteGitHubIdentity: vi.fn()
}));

const auth = vi.hoisted(() => ({
  isLoaded: true,
  isSignedIn: false,
  authKind: "user" as "user" | "agent" | null
}));

const selection = vi.hoisted(() => ({
  current: {
    account: "",
    accounts: [] as string[],
    memberships: [] as Array<{ account: string; kind: "personal" | "organization" | "agent"; role: "owner" | "admin" | "writer" | "reader" }>,
    activeAccount: "",
    activeMembership: undefined as { account: string; kind: "personal" | "organization" | "agent"; role: "owner" | "admin" | "writer" | "reader" } | undefined,
    setActiveAccount: vi.fn(),
    error: null,
    isLoading: false,
    needsUsername: false,
    subjectId: ""
  }
}));

vi.mock("../auth/AppAuthProvider", () => ({
  useAppAuth: () => auth
}));
vi.mock("../api/useApi", () => ({
  useApi: () => api
}));
vi.mock("../state/selection", () => ({
  useSelection: () => selection.current
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({
    children,
    params,
    search,
    to,
    ...rest
  }: {
    children: ReactNode;
    params?: Record<string, string>;
    search?: Record<string, string | undefined>;
    to: string;
  }) => {
    let href = to;
    if (params) {
      for (const [key, value] of Object.entries(params)) {
        href = href.replace(`$${key}`, value);
      }
    }
    if (search) {
      const qs = new URLSearchParams();
      for (const [key, value] of Object.entries(search)) {
        if (value) qs.set(key, value);
      }
      const query = qs.toString();
      if (query) href = `${href}?${query}`;
    }
    return (
      <a {...(rest as Record<string, unknown>)} href={href}>
        {children}
      </a>
    );
  }
}));

import { ConnectGitHubPage, parseGitHubRepoInput } from "./ConnectGitHubPage";

function renderPage() {
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <ConnectGitHubPage />
    </QueryClientProvider>
  );
}

beforeEach(() => {
  auth.isLoaded = true;
  auth.isSignedIn = false;
  auth.authKind = "user";
  selection.current = {
    account: "",
    accounts: [],
    memberships: [],
    activeAccount: "",
    activeMembership: undefined,
    setActiveAccount: vi.fn(),
    error: null,
    isLoading: false,
    needsUsername: false,
    subjectId: ""
  };
  api.getGitHubIdentity.mockReset();
  api.setGitHubIdentity.mockReset();
  api.deleteGitHubIdentity.mockReset();
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("ConnectGitHubPage", () => {
  it("parses shorthand, HTTPS, and SSH GitHub repository formats", () => {
    expect(parseGitHubRepoInput("")).toMatchObject({
      host: "github.com",
      owner: "acme",
      repo: "storefront",
      url: "https://github.com/acme/storefront.git",
      isDefault: true
    });
    expect(parseGitHubRepoInput("myorg/checkout-api")).toMatchObject({
      host: "github.com",
      owner: "myorg",
      repo: "checkout-api",
      url: "https://github.com/myorg/checkout-api.git",
      isDefault: false
    });
    expect(parseGitHubRepoInput("https://github.com/myorg/Web_App.git")).toMatchObject({
      host: "github.com",
      owner: "myorg",
      repo: "Web_App",
      repoSlice: "web-app",
      url: "https://github.com/myorg/Web_App.git"
    });
    expect(parseGitHubRepoInput("git@git.corp.internal:platform/core.git")).toMatchObject({
      host: "git.corp.internal",
      owner: "platform",
      repo: "core",
      url: "https://git.corp.internal/platform/core.git"
    });
  });

  it("renders signed-out interactive preview with all 3 adoption modes, permissions strip, and signup/login CTAs", () => {
    renderPage();

    expect(screen.getByRole("heading", { level: 1, name: "Connect GitHub" })).toBeInTheDocument();
    expect(api.getGitHubIdentity).not.toHaveBeenCalled();

    const modeGroup = screen.getByRole("group", { name: "GitHub adoption mode" });
    const exploreCard = within(modeGroup).getByRole("button", { name: /Explore \(Read-only\)/i });
    const alongsideCard = within(modeGroup).getByRole("button", { name: /Work alongside GitHub/i });
    const nativeCard = within(modeGroup).getByRole("button", { name: /Use Gitslice natively/i });

    // Default mode is Work alongside GitHub (Recommended)
    expect(alongsideCard).toHaveAttribute("aria-pressed", "true");
    expect(exploreCard).toHaveAttribute("aria-pressed", "false");
    expect(nativeCard).toHaveAttribute("aria-pressed", "false");

    expect(screen.getByRole("region", { name: "Link your GitHub PR identity" })).toHaveTextContent(
      "gs auth github --from-gh"
    );
    expect(
      screen.getByRole("region", { name: "Connect the repository with auto-opened PRs" })
    ).toHaveTextContent("--mode follow");
    expect(
      screen.getByRole("region", { name: "Connect the repository with auto-opened PRs" })
    ).toHaveTextContent("--open-prs");

    const permissions = screen.getByRole("region", { name: "Permissions and safe disconnection" });
    expect(within(permissions).getByText("Contents + Pull requests: Read & write")).toBeInTheDocument();

    // Signed-out CTAs
    const signupLinks = screen.getAllByRole("link", { name: "Sign up free" });
    expect(signupLinks.length).toBeGreaterThanOrEqual(1);
    signupLinks.forEach((link) => expect(link).toHaveAttribute("href", "/signup"));
    expect(screen.getByRole("link", { name: "Sign in to link GitHub" })).toHaveAttribute(
      "href",
      "/login"
    );

    // Switch to Explore (Read-only)
    fireEvent.click(exploreCard);
    expect(exploreCard).toHaveAttribute("aria-pressed", "true");
    expect(alongsideCard).toHaveAttribute("aria-pressed", "false");
    const exploreMirror = screen.getByRole("region", { name: "Create a follower slice (read-only)" });
    expect(exploreMirror).toHaveTextContent("--mode follow");
    expect(exploreMirror).not.toHaveTextContent("--open-prs");
    expect(screen.getByRole("region", { name: "Open an instant lazy workspace" })).toHaveTextContent(
      "gs init --lazy acme/storefront ./storefront"
    );
    expect(within(permissions).getByText("Contents: Read-only")).toBeInTheDocument();

    // Switch to Use Gitslice natively
    fireEvent.click(nativeCard);
    expect(nativeCard).toHaveAttribute("aria-pressed", "true");
    const nativeMirror = screen.getByRole("region", {
      name: "Import history & enable automatic GitHub push mirroring"
    });
    expect(nativeMirror).toHaveTextContent("gs import https://github.com/acme/storefront.git //acme/storefront --deep");
    expect(nativeMirror).toHaveTextContent("--mode push");
    expect(within(permissions).getByText("Contents: Read & write (fast-forward only)")).toBeInTheDocument();
  });

  it("dynamically updates generated CLI commands from repo URL and optional folder slice path", () => {
    renderPage();

    const repoInput = screen.getByRole("textbox", { name: "GitHub repository" });
    const folderInput = screen.getByRole("textbox", { name: "Folder slice path" });

    fireEvent.change(repoInput, {
      target: { value: "https://github.com/northstar/monorepo" }
    });
    fireEvent.change(folderInput, {
      target: { value: "/services/checkout/" }
    });

    const mirrorBlock = screen.getByRole("region", {
      name: "Connect the repository with auto-opened PRs"
    });
    expect(mirrorBlock).toHaveTextContent("gs slice create northstar/monorepo --path //northstar/monorepo");
    expect(mirrorBlock).toHaveTextContent("--url https://github.com/northstar/monorepo.git");
    expect(mirrorBlock).toHaveTextContent(
      "gs slice create northstar/checkout --path //northstar/monorepo/services/checkout"
    );

    const initBlock = screen.getByRole("region", {
      name: "Check out a scoped workspace & open a PR"
    });
    expect(initBlock).toHaveTextContent("gs init northstar/checkout ./checkout");
  });

  it("lets signed-in users pick their account and link or disconnect a GitHub PAT", async () => {
    auth.isSignedIn = true;
    selection.current = {
      ...selection.current,
      account: "nic",
      accounts: ["nic", "acme", "readonly-org"],
      activeAccount: "nic",
      memberships: [
        { account: "nic", kind: "personal", role: "owner" },
        { account: "acme", kind: "organization", role: "admin" },
        { account: "readonly-org", kind: "organization", role: "reader" }
      ],
      activeMembership: { account: "nic", kind: "personal", role: "owner" }
    };

    api.getGitHubIdentity
      .mockResolvedValueOnce({ host: "github.com", connected: false })
      .mockResolvedValueOnce({
        host: "github.com",
        connected: true,
        githubLogin: "octocat",
        githubEmail: "octocat@github.com"
      })
      .mockResolvedValueOnce({ host: "github.com", connected: false });
    api.setGitHubIdentity.mockResolvedValue({
      host: "github.com",
      connected: true,
      githubLogin: "octocat",
      githubEmail: "octocat@github.com"
    });
    api.deleteGitHubIdentity.mockResolvedValue({});

    renderPage();

    // Account picker offers only accounts the user administers and updates CLI commands
    const accountSelect = screen.getByRole("combobox", { name: "Gitslice account" });
    expect(accountSelect).toHaveAttribute("data-value", "nic");
    chooseSelectOption(accountSelect, "acme");
    expect(accountSelect).toHaveAttribute("data-value", "acme");
    expect(
      screen.getByRole("region", { name: "Connect the repository with auto-opened PRs" })
    ).toHaveTextContent("gs slice create acme/storefront --path //acme/storefront");

    // Live GitHub identity status resolves as not connected
    expect(await screen.findByText(/Not connected for/i)).toBeInTheDocument();
    expect(api.getGitHubIdentity).toHaveBeenCalledWith({ host: "github.com" });

    // Connect with PAT
    const tokenInput = screen.getByPlaceholderText("github_pat_...");
    fireEvent.change(tokenInput, { target: { value: "github_pat_secret_123" } });
    fireEvent.click(screen.getByRole("button", { name: "Connect GitHub" }));

    await waitFor(() =>
      expect(api.setGitHubIdentity).toHaveBeenCalledWith({
        host: "github.com",
        token: "github_pat_secret_123"
      })
    );

    expect(await screen.findByText(/Linked GitHub \(github\.com\) as @octocat\./)).toBeInTheDocument();
    expect(await screen.findByText("@octocat")).toBeInTheDocument();

    // Disconnect GitHub identity
    fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));

    await waitFor(() =>
      expect(api.deleteGitHubIdentity).toHaveBeenCalledWith({ host: "github.com" })
    );
    expect(
      await screen.findByText("Disconnected GitHub identity for github.com.")
    ).toBeInTheDocument();
    expect(await screen.findByText(/Not connected for/i)).toBeInTheDocument();
  });
});
