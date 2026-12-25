import "@testing-library/jest-dom/vitest";

import {
  type AnyRouter,
  createBrowserHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider
} from "@tanstack/react-router";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AppAuthContext, type AppAuthState } from "../auth/AppAuthProvider";
import { clearReturnTo, peekReturnTo } from "../auth/returnTo";
import { ClaimsPage } from "./ClaimsPage";

const pendingClaimsProps = vi.hoisted(() => ({
  current: null as Record<string, unknown> | null
}));

vi.mock("../components/slices/PendingClaims", () => ({
  PendingClaims: (props: Record<string, unknown>) => {
    pendingClaimsProps.current = props;
    return <div>pending-claims-panel</div>;
  }
}));

vi.mock("../components/slices/OwnedAgents", () => ({
  OwnedAgents: () => <div>owned-agents-panel</div>
}));

function makeAuth(overrides: Partial<AppAuthState> = {}): AppAuthState {
  return {
    agentAccount: null,
    agentExpiresAt: null,
    agentKeyId: null,
    authKind: null,
    authProvider: "clerk",
    getToken: async () => null,
    isLoaded: true,
    isSignedIn: false,
    signInWithAgentKey: vi.fn(),
    signOut: vi.fn(),
    userId: null,
    ...overrides
  };
}

let history: ReturnType<typeof createBrowserHistory>;

async function renderClaims(search = "", auth: Partial<AppAuthState> = {}) {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  window.history.replaceState({}, "", `/claims${search}`);
  history = createBrowserHistory();
  const root = createRootRoute();
  const claims = createRoute({ getParentRoute: () => root, path: "claims", component: ClaimsPage });
  const router = createRouter({ history, routeTree: root.addChildren([claims]) });
  render(
    <AppAuthContext.Provider value={makeAuth(auth)}>
      <RouterProvider router={router} />
    </AppAuthContext.Provider>
  );
  await screen.findByRole("heading", { name: "Agent claims" });
  return router;
}

function clickAuthLink(router: AnyRouter, link: HTMLElement) {
  // Let the link save returnTo, but skip the full document reload in jsdom.
  vi.spyOn(router, "navigate").mockResolvedValueOnce(undefined);
  fireEvent.click(link);
}

describe("ClaimsPage", () => {
  afterEach(() => {
    cleanup();
    history.destroy();
    vi.restoreAllMocks();
    clearReturnTo();
    pendingClaimsProps.current = null;
    window.history.replaceState({}, "", "/claims");
  });

  it("shows signed-out onboarding context and saves /claims as returnTo on CTA click", async () => {
    const router = await renderClaims();

    expect(
      screen.getByRole("heading", { name: "Claim AI agents registered with your email" })
    ).toBeInTheDocument();
    expect(screen.queryByText("pending-claims-panel")).toBeNull();

    const createLink = screen.getByRole("link", { name: "Create free account" });
    expect(createLink).toHaveAttribute("href", "/signup");
    clickAuthLink(router, createLink);
    expect(peekReturnTo()).toBe("/claims");

    clearReturnTo();
    const signInLink = screen.getByRole("link", { name: "Sign in" });
    expect(signInLink).toHaveAttribute("href", "/login");
    clickAuthLink(router, signInLink);
    expect(peekReturnTo()).toBe("/claims");
  });

  it("strips legacy email and stale handles from a mixed claim link and returnTo", async () => {
    const router = await renderClaims("?claim=agent_first&agent=old-bot&email=owner%40example.com");
    expect(screen.getByText(/unverified until you sign in/i)).toBeInTheDocument();
    await screen.findByText("agent_first");
    expect(screen.queryByText("old-bot")).toBeNull();
    await waitFor(() => expect(window.location.search).toBe("?claim=agent_first"));
    expect(router.state.location.href).toBe("/claims?claim=agent_first");

    clickAuthLink(router, screen.getByRole("link", { name: "Create free account" }));
    expect(peekReturnTo()).toBe("/claims?claim=agent_first");
  });

  it("replaces legacy URLs during same-route navigation and keeps the latest hint", async () => {
    const router = await renderClaims("?claim=agent_first");
    await screen.findByText("agent_first");
    act(() => {
      void router.navigate({ href: "/claims?agent=second-bot&email=second%40example.com" });
    });
    await screen.findByText("second-bot");
    expect(screen.queryByText("agent_first")).toBeNull();
    await waitFor(() => expect(window.location.search).toBe("?agent=second-bot"));
    expect(router.state.location.href).toBe("/claims?agent=second-bot");

    clickAuthLink(router, screen.getByRole("link", { name: "Sign in" }));
    expect(peekReturnTo()).toBe("/claims?agent=second-bot");
  });

  it("hides Create free account when using OIDC auth", async () => {
    await renderClaims("", { authProvider: "oidc" });

    expect(screen.queryByRole("link", { name: "Create free account" })).toBeNull();
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login");
  });

  it("renders PendingClaims with reactive claimHint and OwnedAgents when signed in", async () => {
    await renderClaims("?claim=agent_282d818448a51588", {
      authKind: "clerk",
      isSignedIn: true,
      userId: "user_1"
    });

    expect(screen.getByText("pending-claims-panel")).toBeInTheDocument();
    expect(screen.getByText("owned-agents-panel")).toBeInTheDocument();
    expect(pendingClaimsProps.current).toMatchObject({
      claimHint: { claim: "agent_282d818448a51588" },
      returnPath: "/claims?claim=agent_282d818448a51588",
      showEmpty: true
    });
  });
});
