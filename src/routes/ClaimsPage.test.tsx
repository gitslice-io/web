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

vi.mock("../components/slices/PendingClaims", () => ({
  PendingClaims: () => <div>pending-claims-panel</div>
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

  it("hides Create free account when using OIDC auth", () => {
    render(
      <AppAuthContext.Provider value={makeAuth({ authProvider: "oidc", isSignedIn: false })}>
        <ClaimsPage />
      </AppAuthContext.Provider>
    );

    expect(screen.queryByRole("link", { name: "Create free account" })).toBeNull();
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login");
  });

  it("renders PendingClaims and OwnedAgents when signed in", () => {
    render(
      <AppAuthContext.Provider
        value={makeAuth({ authKind: "clerk", isSignedIn: true, userId: "user_1" })}
      >
        <ClaimsPage />
      </AppAuthContext.Provider>
    );

    expect(screen.getByText("pending-claims-panel")).toBeInTheDocument();
    expect(screen.getByText("owned-agents-panel")).toBeInTheDocument();
  });
});
