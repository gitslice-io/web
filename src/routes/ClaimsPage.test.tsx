import "@testing-library/jest-dom/vitest";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AppAuthContext, type AppAuthState } from "../auth/AppAuthProvider";
import { clearReturnTo, peekReturnTo } from "../auth/returnTo";
import { ClaimsPage } from "./ClaimsPage";

const routerLocation = vi.hoisted(() => ({
  searchStr: ""
}));

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    children,
    onClick,
    to
  }: {
    children: ReactNode;
    onClick?: () => void;
    to: string;
  }) => (
    <a
      href={to}
      onClick={(e) => {
        e.preventDefault();
        onClick?.();
      }}
    >
      {children}
    </a>
  ),
  useLocation: ({ select }: { select?: (loc: { searchStr: string }) => unknown } = {}) =>
    select ? select({ searchStr: routerLocation.searchStr }) : { searchStr: routerLocation.searchStr }
}));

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

describe("ClaimsPage", () => {
  afterEach(() => {
    cleanup();
    clearReturnTo();
    pendingClaimsProps.current = null;
    routerLocation.searchStr = "";
    window.history.replaceState({}, "", "/claims");
  });

  it("shows signed-out onboarding context and saves /claims as returnTo on CTA click", () => {
    render(
      <AppAuthContext.Provider value={makeAuth({ isSignedIn: false })}>
        <ClaimsPage />
      </AppAuthContext.Provider>
    );

    expect(
      screen.getByRole("heading", { name: "Claim AI agents registered with your email" })
    ).toBeInTheDocument();
    expect(screen.queryByText("pending-claims-panel")).toBeNull();

    const createLink = screen.getByRole("link", { name: "Create free account" });
    expect(createLink).toHaveAttribute("href", "/signup");
    fireEvent.click(createLink);
    expect(peekReturnTo()).toBe("/claims");

    clearReturnTo();
    const signInLink = screen.getByRole("link", { name: "Sign in" });
    expect(signInLink).toHaveAttribute("href", "/login");
    fireEvent.click(signInLink);
    expect(peekReturnTo()).toBe("/claims");
  });

  it("treats ?claim= as an unverified hint and strips legacy ?email= from the URL and returnTo", () => {
    routerLocation.searchStr = "?claim=agent_first&email=ewong2823%40gmail.com";
    window.history.replaceState({}, "", `/claims${routerLocation.searchStr}`);
    render(
      <AppAuthContext.Provider value={makeAuth({ isSignedIn: false })}>
        <ClaimsPage />
      </AppAuthContext.Provider>
    );

    expect(
      screen.getByRole("heading", { name: "Claim AI agents registered with your email" })
    ).toBeInTheDocument();
    expect(screen.getByText(/unverified until you sign in/i)).toBeInTheDocument();
    expect(screen.getByText("agent_first")).toBeInTheDocument();
    expect(screen.queryByText(/ewong2823@gmail\.com/)).toBeNull();
    expect(window.location.search).toBe("?claim=agent_first");

    fireEvent.click(screen.getByRole("link", { name: "Create free account" }));
    expect(peekReturnTo()).toBe("/claims?claim=agent_first");
  });

  it("updates claim context when router search changes without remounting", () => {
    routerLocation.searchStr = "?claim=agent_first";
    const { rerender } = render(
      <AppAuthContext.Provider value={makeAuth({ isSignedIn: false })}>
        <ClaimsPage />
      </AppAuthContext.Provider>
    );
    expect(screen.getByText("agent_first")).toBeInTheDocument();

    routerLocation.searchStr = "?claim=agent_second";
    rerender(
      <AppAuthContext.Provider value={makeAuth({ isSignedIn: false })}>
        <ClaimsPage />
      </AppAuthContext.Provider>
    );
    expect(screen.queryByText("agent_first")).toBeNull();
    expect(screen.getByText("agent_second")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("link", { name: "Sign in" }));
    expect(peekReturnTo()).toBe("/claims?claim=agent_second");
  });

  it("hides Create free account when using OIDC auth", () => {
    render(
      <AppAuthContext.Provider value={makeAuth({ authProvider: "oidc", isSignedIn: false })}>
        <ClaimsPage />
      </AppAuthContext.Provider>
    );

    expect(screen.queryByRole("link", { name: "Create free account" })).toBeNull();
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login");
  });

  it("renders PendingClaims with reactive claimHint and OwnedAgents when signed in", () => {
    routerLocation.searchStr = "?claim=agent_282d818448a51588";
    render(
      <AppAuthContext.Provider
        value={makeAuth({ authKind: "clerk", isSignedIn: true, userId: "user_1" })}
      >
        <ClaimsPage />
      </AppAuthContext.Provider>
    );

    expect(screen.getByText("pending-claims-panel")).toBeInTheDocument();
    expect(screen.getByText("owned-agents-panel")).toBeInTheDocument();
    expect(pendingClaimsProps.current).toMatchObject({
      claimHint: { claim: "agent_282d818448a51588" },
      returnPath: "/claims?claim=agent_282d818448a51588",
      showEmpty: true
    });
  });
});
