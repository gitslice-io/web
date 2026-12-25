import "@testing-library/jest-dom/vitest";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AppAuthContext, type AppAuthState } from "../auth/AppAuthProvider";
import { clearReturnTo, peekReturnTo } from "../auth/returnTo";
import { ClaimsPage } from "./ClaimsPage";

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
  )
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

  it("personalizes signed-out copy and preserves ?email=&agent= in returnTo", () => {
    window.history.replaceState(
      {},
      "",
      "/claims?email=ewong2823%40gmail.com&agent=agent-devbox-c74a87"
    );
    render(
      <AppAuthContext.Provider value={makeAuth({ isSignedIn: false })}>
        <ClaimsPage />
      </AppAuthContext.Provider>
    );

    expect(screen.getByRole("heading", { name: "Claim agent-devbox-c74a87" })).toBeInTheDocument();
    expect(screen.getByText("ewong2823@gmail.com")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("link", { name: "Create free account" }));
    expect(peekReturnTo()).toBe("/claims?agent=agent-devbox-c74a87&email=ewong2823%40gmail.com");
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

  it("renders PendingClaims with URL hints and OwnedAgents when signed in", () => {
    window.history.replaceState(
      {},
      "",
      "/claims?email=ewong2823%40gmail.com&agent=agent-devbox-c74a87"
    );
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
      expectedAgent: "agent-devbox-c74a87",
      expectedEmail: "ewong2823@gmail.com",
      returnPath: "/claims?agent=agent-devbox-c74a87&email=ewong2823%40gmail.com",
      showEmpty: true
    });
  });
});
