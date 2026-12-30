import "@testing-library/jest-dom/vitest";

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AppAuthContext, type AppAuthState } from "../auth/AppAuthProvider";
import { OidcAccountMenu } from "./OidcAccountMenu";

const navigate = vi.fn();

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to, ...rest }: { children: ReactNode; to: string }) => (
    <a {...(rest as Record<string, unknown>)} href={to}>
      {children}
    </a>
  ),
  useNavigate: () => navigate
}));

vi.mock("../state/selection", () => ({
  useSelection: () => ({ account: "alice" })
}));

function makeOidcAuth(overrides: Partial<AppAuthState> = {}): AppAuthState {
  return {
    agentAccount: null,
    agentExpiresAt: null,
    agentKeyId: null,
    authKind: "oidc",
    authProvider: "oidc",
    getToken: async () => "oidc-tok",
    isLoaded: true,
    isSignedIn: true,
    oidcEmail: "alice@acme.test",
    oidcName: "Alice Dev",
    signInWithAgentKey: vi.fn(),
    signOut: vi.fn().mockResolvedValue(undefined),
    userId: "sub_alice",
    ...overrides
  };
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("OidcAccountMenu", () => {
  it("opens portal menu showing user identity, account link, and signs out cleanly", async () => {
    const auth = makeOidcAuth();
    render(
      <AppAuthContext.Provider value={auth}>
        <OidcAccountMenu />
      </AppAuthContext.Provider>
    );

    const trigger = screen.getByRole("button", { name: "Account menu: Alice Dev" });
    expect(trigger).toHaveTextContent("A");

    fireEvent.click(trigger);
    const menu = screen.getByRole("menu");
    expect(menu).toBeInTheDocument();
    expect(menu.parentElement).toBe(document.body);
    expect(screen.getByText("Alice Dev")).toBeInTheDocument();
    expect(screen.getByText("alice@acme.test")).toBeInTheDocument();
    expect(screen.getByText("@alice")).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Account settings" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("menuitem", { name: "Sign out" }));
    await waitFor(() => {
      expect(auth.signOut).toHaveBeenCalledTimes(1);
      expect(navigate).toHaveBeenCalledWith({
        reloadDocument: true,
        replace: true,
        to: "/login"
      });
    });
  });

  it("shows error alert when signOut fails and closes on Escape", async () => {
    const auth = makeOidcAuth({
      signOut: vi.fn().mockRejectedValue(new Error("Session revoke failed"))
    });
    render(
      <AppAuthContext.Provider value={auth}>
        <OidcAccountMenu />
      </AppAuthContext.Provider>
    );

    fireEvent.click(screen.getByRole("button", { name: "Account menu: Alice Dev" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Sign out" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Session revoke failed");

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });
});
