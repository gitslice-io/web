import "@testing-library/jest-dom/vitest";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const authState = vi.hoisted(() => ({
  current: {
    authKind: null as "clerk" | "oidc" | "agent" | null,
    authProvider: "clerk" as "clerk" | "oidc",
    isLoaded: true,
    isSignedIn: false
  }
}));
const clerkUiState = vi.hoisted(() => ({
  inDocument: true,
  reloadForClerkUi: vi.fn()
}));
const signInProps = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));

vi.mock("@clerk/tanstack-react-start", () => ({
  SignIn: (props: Record<string, unknown>) => {
    signInProps.current = props;
    return <div data-testid="clerk-sign-in">clerk sign-in</div>;
  }
}));
vi.mock("@tanstack/react-router", () => ({
  Navigate: ({ to }: { to: string }) => <div>redirect to {to}</div>
}));
vi.mock("../auth/AppAuthProvider", () => ({
  useAppAuth: () => authState.current
}));
vi.mock("../components/AgentSignInForm", () => ({
  AgentSignInForm: ({ onSignedIn }: { onSignedIn?: () => void }) => (
    <div>
      <p>agent sign-in form</p>
      <button onClick={() => onSignedIn?.()} type="button">
        mock agent sign-in
      </button>
    </div>
  )
}));
vi.mock("../components/AuthFrame", () => ({
  AuthFrame: ({ children, title }: { children: ReactNode; title: string }) => (
    <section>
      <h1>{title}</h1>
      {children}
    </section>
  )
}));
vi.mock("../lib/clerkUi", () => ({
  clerkUiInDocument: () => clerkUiState.inDocument,
  reloadForClerkUi: () => clerkUiState.reloadForClerkUi()
}));

import { CLI_LOGIN_SEARCH_STORAGE_KEY } from "../auth/cliLogin";
import { clearReturnTo, rememberReturnTo } from "../auth/returnTo";
import { LoginPage } from "./LoginPage";

let replaceSpy: ReturnType<typeof vi.fn>;

function setLocationSearch(search: string) {
  replaceSpy = vi.fn();
  Object.defineProperty(window, "location", {
    configurable: true,
    value: {
      ...window.location,
      search,
      replace: replaceSpy
    }
  });
}

beforeEach(() => {
  authState.current = {
    authKind: null,
    authProvider: "clerk",
    isLoaded: true,
    isSignedIn: false
  };
  clerkUiState.inDocument = true;
  clerkUiState.reloadForClerkUi.mockReset();
  signInProps.current = {};
  sessionStorage.clear();
  clearReturnTo();
  setLocationSearch("");
});

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  clearReturnTo();
  vi.restoreAllMocks();
});

describe("LoginPage", () => {
  it("renders Clerk sign-in by default and allows switching to Agent API key tab via click and keyboard", () => {
    render(<LoginPage />);

    expect(screen.getByTestId("clerk-sign-in")).toBeInTheDocument();
    expect(signInProps.current).toMatchObject({ path: "/login", routing: "path", signUpUrl: "/signup" });

    const agentTab = screen.getByRole("tab", { name: "Agent API key" });
    fireEvent.click(agentTab);
    expect(agentTab).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("agent sign-in form")).toBeInTheDocument();

    const tablist = screen.getByRole("tablist", { name: "Sign-in method" });
    fireEvent.keyDown(tablist, { key: "ArrowLeft" });
    expect(screen.getByRole("tab", { name: "Human" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByTestId("clerk-sign-in")).toBeInTheDocument();
  });

  it("renders OIDC SSO link with return_to and displays OIDC error alerts", () => {
    authState.current = {
      authKind: null,
      authProvider: "oidc",
      isLoaded: true,
      isSignedIn: false
    };
    rememberReturnTo("/slices/acme/app");
    setLocationSearch("?error=Access+denied");

    render(<LoginPage />);

    expect(screen.getByRole("alert")).toHaveTextContent("Access denied");
    const ssoLink = screen.getByRole("link", { name: "Sign in with SSO" });
    expect(ssoLink).toHaveAttribute(
      "href",
      "/auth/oidc/login?return_to=%2Fslices%2Facme%2Fapp"
    );
  });

  it("selects agent mode from ?mode=agent and redirects to returnTo on agent sign-in", () => {
    rememberReturnTo("/changesets");
    setLocationSearch("?mode=agent");

    render(<LoginPage />);

    expect(screen.getByRole("tab", { name: "Agent API key" })).toHaveAttribute("aria-selected", "true");
    fireEvent.click(screen.getByRole("button", { name: "mock agent sign-in" }));
    expect(replaceSpy).toHaveBeenCalledWith("/changesets");
  });

  it("redirects signed-in human users back to pending CLI login search", () => {
    sessionStorage.setItem(CLI_LOGIN_SEARCH_STORAGE_KEY, "?code=ABCD-1234");
    authState.current = {
      authKind: "oidc",
      authProvider: "oidc",
      isLoaded: true,
      isSignedIn: true
    };

    render(<LoginPage />);

    expect(screen.getByText("Returning to CLI login...")).toBeInTheDocument();
    expect(replaceSpy).toHaveBeenCalledWith("/cli-login?code=ABCD-1234");
    expect(sessionStorage.getItem(CLI_LOGIN_SEARCH_STORAGE_KEY)).toBeNull();
  });

  it("redirects signed-in users without returnTo to /", () => {
    authState.current = {
      authKind: "clerk",
      authProvider: "clerk",
      isLoaded: true,
      isSignedIn: true
    };

    render(<LoginPage />);

    expect(screen.getByText("redirect to /")).toBeInTheDocument();
  });

  it("reloads for Clerk UI when clerkUiInDocument is false in human mode", () => {
    clerkUiState.inDocument = false;
    render(<LoginPage />);

    expect(screen.getByText("Loading session...")).toBeInTheDocument();
    expect(clerkUiState.reloadForClerkUi).toHaveBeenCalledTimes(1);
  });
});
