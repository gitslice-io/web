// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const authState = vi.hoisted(() => ({
  authKind: "clerk" as "clerk" | "oidc" | "agent" | null,
  getToken: vi.fn<() => Promise<string | null>>(),
  isLoaded: true,
  isSignedIn: true,
  signOut: vi.fn<() => Promise<void>>().mockResolvedValue(undefined)
}));

const routerState = vi.hoisted(() => ({
  navigate: vi.fn(),
  searchStr: ""
}));

vi.mock("../auth/AppAuthProvider", () => ({
  useAppAuth: () => ({
    authKind: authState.authKind,
    authProvider: "clerk",
    getToken: authState.getToken,
    isLoaded: authState.isLoaded,
    isSignedIn: authState.isSignedIn,
    signOut: authState.signOut
  })
}));

vi.mock("../api/useApi", () => ({
  useApi: () => ({
    completeCliLogin: vi.fn().mockResolvedValue({})
  })
}));

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => routerState.navigate,
  useRouterState: ({ select }: { select: (s: { location: { searchStr: string } }) => unknown }) =>
    select({ location: { searchStr: routerState.searchStr } })
}));

vi.mock("../components/AuthFrame", () => ({
  AuthFrame: ({ children, title }: { children: ReactNode; title: string }) => (
    <section>
      <h1>{title}</h1>
      {children}
    </section>
  )
}));

import { CLI_LOGIN_SEARCH_STORAGE_KEY } from "../auth/cliLogin";
import { CliLoginPage } from "./CliLoginPage";

function renderPage() {
  const queryClient = new QueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <CliLoginPage />
    </QueryClientProvider>
  );
}

describe("CliLoginPage", () => {
  const origLocation = window.location;
  const replaceSpy = vi.fn();

  beforeEach(() => {
    authState.authKind = "clerk";
    authState.isLoaded = true;
    authState.isSignedIn = true;
    authState.getToken.mockReset().mockResolvedValue("secret-jwt-token");
    routerState.navigate.mockReset();
    routerState.searchStr = "";
    replaceSpy.mockReset();
    sessionStorage.clear();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...origLocation, replace: replaceSpy }
    });
  });

  afterEach(() => {
    cleanup();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: origLocation
    });
  });

  it("refuses non-loopback callback_url without fetching or exfiltrating the session token", () => {
    routerState.searchStr = "?callback_url=https%3A%2F%2Fattacker.example%2Fsteal&state=xyz";
    renderPage();

    expect(screen.getByText(/Invalid callback URL/i)).toBeInTheDocument();
    expect(authState.getToken).not.toHaveBeenCalled();
    expect(replaceSpy).not.toHaveBeenCalled();
  });

  it("refuses javascript: callback_url even before sign-in and does not persist it", () => {
    authState.isSignedIn = false;
    authState.authKind = null;
    routerState.searchStr = "?callback_url=javascript%3Aalert(1)&state=xyz";
    renderPage();

    expect(screen.getByText(/Invalid callback URL/i)).toBeInTheDocument();
    expect(sessionStorage.getItem(CLI_LOGIN_SEARCH_STORAGE_KEY)).toBeNull();
    expect(routerState.navigate).not.toHaveBeenCalled();
    expect(authState.getToken).not.toHaveBeenCalled();
  });

  it("redirects with the session token when callback_url is a valid HTTP loopback URL", async () => {
    routerState.searchStr = "?callback_url=http%3A%2F%2F127.0.0.1%3A5051%2Fcallback&state=st_ok";
    renderPage();

    await waitFor(() => {
      expect(replaceSpy).toHaveBeenCalledWith(
        "http://127.0.0.1:5051/callback?state=st_ok&token=secret-jwt-token"
      );
    });
  });
});
