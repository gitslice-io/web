import "@testing-library/jest-dom/vitest";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AppAuthContext, type AppAuthState } from "../../auth/AppAuthProvider";
import { PendingClaims } from "./PendingClaims";

const apiMock = vi.hoisted(() => ({
  current: {} as Record<string, unknown>
}));

const authMock = vi.hoisted(() => ({
  current: { isLoaded: true, isSignedIn: true }
}));

vi.mock("../../api/useApi", () => ({
  useApi: () => apiMock.current
}));

vi.mock("@clerk/tanstack-react-start", () => ({
  useAuth: () => authMock.current
}));

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="#">{children}</a>
}));

function renderClaimsWithEmpty() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <PendingClaims showEmpty />
    </QueryClientProvider>
  );
}

function renderClaims() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } }
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <PendingClaims />
    </QueryClientProvider>
  );
}

describe("PendingClaims", () => {
  afterEach(() => {
    cleanup();
    authMock.current = { isLoaded: true, isSignedIn: true };
  });

  it("renders nothing when there is nothing to claim", async () => {
    const listPendingClaims = vi.fn().mockResolvedValue({ claims: [] });
    apiMock.current = { listPendingClaims };
    const { container } = renderClaims();
    await waitFor(() => expect(listPendingClaims).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it("renders nothing when signed out", () => {
    authMock.current = { isLoaded: true, isSignedIn: false };
    const listPendingClaims = vi.fn();
    apiMock.current = { listPendingClaims };
    const { container } = renderClaims();
    expect(container).toBeEmptyDOMElement();
    expect(listPendingClaims).not.toHaveBeenCalled();
  });

  it("accepts a claim", async () => {
    const listPendingClaims = vi
      .fn()
      .mockResolvedValueOnce({
        claims: [
          {
            agentSubjectId: "agent_1",
            agentDisplayName: "Release bot",
            account: "release-bot",
            ownerEmail: "me@example.com",
            createdAt: "2026-09-30T00:00:00Z"
          }
        ]
      })
      .mockResolvedValue({ claims: [] });
    const acceptClaim = vi.fn().mockResolvedValue({ account: "release-bot" });
    apiMock.current = { listPendingClaims, acceptClaim };

    renderClaims();
    expect(await screen.findByText("An agent account is waiting for you")).toBeInTheDocument();
    expect(screen.getByText("Release bot")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    await waitFor(() => expect(acceptClaim).toHaveBeenCalledWith({ agentSubjectId: "agent_1" }));
    expect(await screen.findByRole("status")).toHaveTextContent("You now co-own release-bot.");
  });

  it("offers one-click slice grant when an agent requested a slice", async () => {
    const listPendingClaims = vi
      .fn()
      .mockResolvedValueOnce({
        claims: [
          {
            agentSubjectId: "agent_2",
            agentDisplayName: "Docs bot",
            account: "docs-bot",
            ownerEmail: "me@example.com",
            createdAt: "2026-09-30T00:00:00Z",
            requestedSlice: { account: "acme", slice: "docs" },
            requestedRole: "writer"
          }
        ]
      })
      .mockResolvedValue({ claims: [] });
    const acceptClaim = vi.fn().mockResolvedValue({
      account: "docs-bot",
      grantedSlice: { account: "acme", slice: "docs" },
      grantedRole: "writer"
    });
    apiMock.current = { listPendingClaims, acceptClaim };

    renderClaims();
    const checkbox = await screen.findByRole("checkbox");
    expect(checkbox).toBeChecked();
    expect(screen.getByText(/acme\/docs/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Accept & grant" }));
    await waitFor(() =>
      expect(acceptClaim).toHaveBeenCalledWith({
        agentSubjectId: "agent_2",
        grantRequestedSlice: true
      })
    );
    expect(await screen.findByRole("status")).toHaveTextContent(
      "You now co-own docs-bot and granted writer access to acme/docs."
    );
  });

  it("says which verified emails an empty list was matched against", async () => {
    const listPendingClaims = vi.fn().mockResolvedValue({ claims: [], verifiedEmails: ["me@umich.edu", "me@work.example"] });
    apiMock.current = { listPendingClaims };
    renderClaimsWithEmpty();
    const searched = await screen.findByTestId("searched-emails");
    expect(searched).toHaveTextContent("Looked for agents registered to:");
    expect(searched).toHaveTextContent("me@umich.edu");
    expect(searched).toHaveTextContent("me@work.example");
    expect(searched).toHaveTextContent("another address");
    expect(listPendingClaims).toHaveBeenCalledTimes(1);
  });

  it("says so when the account has no verified email", async () => {
    apiMock.current = { listPendingClaims: vi.fn().mockResolvedValue({ claims: [], verifiedEmails: [] }) };
    renderClaimsWithEmpty();
    expect(await screen.findByTestId("searched-emails")).toHaveTextContent("has no verified email");
  });

  it("explains that agent sessions cannot claim other agents when showEmpty is set", () => {
    const listPendingClaims = vi.fn();
    apiMock.current = { listPendingClaims };
    const agentAuth: AppAuthState = {
      agentAccount: "release-bot",
      agentExpiresAt: null,
      agentKeyId: "key_1",
      authKind: "agent",
      getToken: async () => "tok",
      isLoaded: true,
      isSignedIn: true,
      signInWithAgentKey: vi.fn(),
      signOut: vi.fn(),
      userId: "agent_1"
    };
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { rerender, container } = render(
      <AppAuthContext.Provider value={agentAuth}>
        <QueryClientProvider client={queryClient}>
          <PendingClaims showEmpty />
        </QueryClientProvider>
      </AppAuthContext.Provider>
    );
    expect(screen.getByText(/Agent sessions cannot claim other agents/)).toBeInTheDocument();
    expect(listPendingClaims).not.toHaveBeenCalled();

    rerender(
      <AppAuthContext.Provider value={agentAuth}>
        <QueryClientProvider client={queryClient}>
          <PendingClaims />
        </QueryClientProvider>
      </AppAuthContext.Provider>
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("bulk-claims selected agents and keeps requested slice grants opt-in", async () => {
    const listPendingClaims = vi
      .fn()
      .mockResolvedValueOnce({
        claims: [
          {
            agentSubjectId: "agent_1",
            agentDisplayName: "Agent Alpha",
            account: "agent-alpha",
            ownerEmail: "me@example.com",
            createdAt: "2026-09-30T00:00:00Z"
          },
          {
            agentSubjectId: "agent_2",
            agentDisplayName: "Agent Beta",
            account: "agent-beta",
            ownerEmail: "me@example.com",
            createdAt: "2026-09-30T00:00:00Z",
            requestedSlice: { account: "acme", slice: "docs" },
            requestedRole: "writer"
          },
          {
            agentSubjectId: "agent_3",
            agentDisplayName: "Agent Gamma",
            account: "agent-gamma",
            ownerEmail: "me@example.com",
            createdAt: "2026-09-30T00:00:00Z"
          }
        ]
      })
      .mockResolvedValue({
        claims: [
          {
            agentSubjectId: "agent_3",
            agentDisplayName: "Agent Gamma",
            account: "agent-gamma",
            ownerEmail: "me@example.com",
            createdAt: "2026-09-30T00:00:00Z"
          }
        ]
      });
    const acceptClaim = vi
      .fn()
      .mockResolvedValueOnce({ account: "agent-alpha" })
      .mockResolvedValueOnce({ account: "agent-beta" });
    apiMock.current = { listPendingClaims, acceptClaim };

    renderClaims();
    expect(await screen.findByText("3 agent accounts are waiting for you")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Claim all (3)" })).toBeInTheDocument();
    expect(screen.getByText(/Bulk claim grants co-ownership only/)).toBeInTheDocument();

    const selectAll = screen.getByLabelText("All 3 selected") as HTMLInputElement;
    expect(selectAll.checked).toBe(true);
    expect(selectAll.indeterminate).toBe(false);

    fireEvent.click(screen.getByLabelText("Select Agent Gamma"));
    expect(screen.getByRole("button", { name: "Claim selected (2)" })).toBeInTheDocument();
    expect(selectAll.indeterminate).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Claim selected (2)" }));
    await waitFor(() => expect(acceptClaim).toHaveBeenCalledTimes(2));
    expect(acceptClaim).toHaveBeenNthCalledWith(1, { agentSubjectId: "agent_1" });
    expect(acceptClaim).toHaveBeenNthCalledWith(2, {
      agentSubjectId: "agent_2",
      grantRequestedSlice: false
    });
    expect(await screen.findByRole("status")).toHaveTextContent(
      "You now co-own 2 agent accounts: agent-alpha, agent-beta."
    );
  });

  it("reports both successes and failures when a bulk claim partially fails", async () => {
    const listPendingClaims = vi
      .fn()
      .mockResolvedValueOnce({
        claims: [
          {
            agentSubjectId: "agent_1",
            agentDisplayName: "Agent One",
            account: "agent-one",
            ownerEmail: "me@example.com"
          },
          {
            agentSubjectId: "agent_2",
            agentDisplayName: "Agent Two",
            account: "agent-two",
            ownerEmail: "me@example.com"
          }
        ]
      })
      .mockResolvedValue({
        claims: [
          {
            agentSubjectId: "agent_2",
            agentDisplayName: "Agent Two",
            account: "agent-two",
            ownerEmail: "me@example.com"
          }
        ]
      });
    const acceptClaim = vi
      .fn()
      .mockResolvedValueOnce({ account: "agent-one" })
      .mockRejectedValueOnce(new Error("already claimed"));
    apiMock.current = { listPendingClaims, acceptClaim };

    renderClaims();
    fireEvent.click(await screen.findByRole("button", { name: "Claim all (2)" }));
    expect(await screen.findByRole("status")).toHaveTextContent("You now co-own agent-one.");
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Could not claim Agent Two (already claimed)."
    );
  });

  it("shows an unverified-hint callout with Switch account, Create account, Add email, and Recheck actions", async () => {
    const listPendingClaims = vi
      .fn()
      .mockResolvedValue({ claims: [], verifiedEmails: ["nic@example.com"] });
    const listOwnedAgents = vi.fn().mockResolvedValue({ agents: [] });
    apiMock.current = { listOwnedAgents, listPendingClaims };

    const signOut = vi.fn().mockResolvedValue(undefined);
    const openUserProfile = vi.fn();
    const assign = vi.fn();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...window.location, assign }
    });

    const auth: AppAuthState = {
      agentAccount: null,
      agentExpiresAt: null,
      agentKeyId: null,
      authKind: "clerk",
      authProvider: "clerk",
      getToken: async () => "tok",
      isLoaded: true,
      isSignedIn: true,
      openUserProfile,
      signInWithAgentKey: vi.fn(),
      signOut,
      userId: "user_1"
    };
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <AppAuthContext.Provider value={auth}>
        <QueryClientProvider client={queryClient}>
          <PendingClaims
            claimHint={{ claim: "agent_282d818448a51588" }}
            returnPath="/claims?claim=agent_282d818448a51588"
            showEmpty
          />
        </QueryClientProvider>
      </AppAuthContext.Provider>
    );

    const banner = await screen.findByTestId("claim-hint-mismatch");
    expect(banner).toHaveTextContent("Not seeing the agent from this link?");
    expect(banner).toHaveTextContent("unverified hint");
    expect(banner).toHaveTextContent("agent_282d818448a51588");
    expect(banner).toHaveTextContent("nic@example.com");

    fireEvent.click(screen.getByRole("button", { name: "Add email to this account" }));
    expect(openUserProfile).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Recheck" }));
    await waitFor(() => expect(listPendingClaims).toHaveBeenCalledTimes(2));

    fireEvent.click(screen.getByRole("button", { name: "Switch account" }));
    await waitFor(() => expect(signOut).toHaveBeenCalledWith({ redirectUrl: "/login" }));
    expect(assign).toHaveBeenCalledWith("/login");
    expect(sessionStorage.getItem("gitslice.returnTo")).toBe(
      "/claims?claim=agent_282d818448a51588"
    );
    sessionStorage.removeItem("gitslice.returnTo");
  });

  it("shows already-owned confirmation instead of wrong-account warning when caller already co-owns the hinted agent", async () => {
    apiMock.current = {
      listOwnedAgents: vi.fn().mockResolvedValue({
        agents: [{ agentSubjectId: "agent_owned_1", account: "owned-bot" }]
      }),
      listPendingClaims: vi.fn().mockResolvedValue({ claims: [], verifiedEmails: ["me@example.com"] })
    };
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <PendingClaims claimHint={{ claim: "agent_owned_1" }} showEmpty />
      </QueryClientProvider>
    );

    const ownedBanner = await screen.findByTestId("claim-already-owned");
    expect(ownedBanner).toHaveTextContent("You already co-own this agent");
    expect(ownedBanner).toHaveTextContent("owned-bot");
    expect(screen.queryByTestId("claim-hint-mismatch")).toBeNull();
  });

  it("surfaces logout failures and does not redirect when Switch account signOut fails", async () => {
    apiMock.current = {
      listOwnedAgents: vi.fn().mockResolvedValue({ agents: [] }),
      listPendingClaims: vi
        .fn()
        .mockResolvedValue({ claims: [], verifiedEmails: ["oidc@example.com"] })
    };

    const assign = vi.fn();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...window.location, assign }
    });

    const oidcAuth: AppAuthState = {
      agentAccount: null,
      agentExpiresAt: null,
      agentKeyId: null,
      authKind: "oidc",
      authProvider: "oidc",
      getToken: async () => "tok",
      isLoaded: true,
      isSignedIn: true,
      signInWithAgentKey: vi.fn(),
      signOut: vi.fn().mockRejectedValue(new Error("logout service down")),
      userId: "user_oidc"
    };
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <AppAuthContext.Provider value={oidcAuth}>
        <QueryClientProvider client={queryClient}>
          <PendingClaims claimHint={{ claim: "agent_other" }} showEmpty />
        </QueryClientProvider>
      </AppAuthContext.Provider>
    );

    expect(await screen.findByTestId("claim-hint-mismatch")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Create account" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Switch account" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not sign out: logout service down"
    );
    expect(assign).not.toHaveBeenCalled();
  });

  it("shows a loading state instead of blank output when showEmpty is set", () => {
    const listPendingClaims = vi.fn(() => new Promise(() => {}));
    apiMock.current = { listPendingClaims };
    renderClaimsWithEmpty();
    expect(screen.getByText("Checking for pending agent claims...")).toBeInTheDocument();
  });
});
