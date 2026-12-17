import "@testing-library/jest-dom/vitest";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({
  current: {
    authKind: null as "clerk" | "oidc" | "agent" | null,
    authProvider: "clerk" as const,
    clerkAvatarUrl: null as string | null,
    initialSignedIn: undefined as boolean | undefined,
    isLoaded: true,
    isSignedIn: false
  }
}));
const selection = vi.hoisted(() => ({
  current: { account: "" }
}));
const routerLocation = vi.hoisted(() => ({ pathname: "/", search: {} as Record<string, unknown> }));
const navigateMock = vi.hoisted(() => vi.fn());
const userButtonProps = vi.hoisted(() => ({ last: null as { fallback?: ReactNode } | null }));

vi.mock("@clerk/tanstack-react-start", () => ({
  useAuth: () => auth.current,
  UserButton: (props: { fallback?: ReactNode }) => {
    userButtonProps.last = props;
    return <span>user</span>;
  }
}));

vi.mock("../auth/AppAuthProvider", () => ({
  useAppAuth: () => auth.current
}));

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    children,
    "aria-label": ariaLabel,
    title
  }: {
    children: ReactNode;
    "aria-label"?: string;
    title?: string;
  }) => (
    <a aria-label={ariaLabel} href="#" title={title}>
      {children}
    </a>
  ),
  useNavigate: () => navigateMock,
  useRouterState: ({ select }: { select?: (state: { location: typeof routerLocation }) => unknown } = {}) =>
    select ? select({ location: routerLocation }) : routerLocation.pathname
}));

vi.mock("../state/selection", () => ({ useSelection: () => selection.current }));

// The account switcher, theme toggle, and notification center are tested separately.
vi.mock("./AccountSwitcher", () => ({ AccountSwitcher: () => null }));
vi.mock("./ThemeToggle", () => ({ ThemeToggle: () => null }));
vi.mock("./NotificationCenter", () => ({ NotificationCenter: () => null }));

import { TopBar } from "./TopBar";

afterEach(() => {
  cleanup();
  auth.current = {
    authKind: null,
    authProvider: "clerk",
    clerkAvatarUrl: null,
    initialSignedIn: undefined,
    isLoaded: true,
    isSignedIn: false
  };
  selection.current = { account: "" };
  userButtonProps.last = null;
  routerLocation.pathname = "/";
  routerLocation.search = {};
  navigateMock.mockReset();
});

describe("TopBar", () => {
  it("links the blog for visitors", () => {
    auth.current = { ...auth.current, isLoaded: true, isSignedIn: false };
    render(<TopBar />);
    expect(screen.getByRole("link", { name: "Blog" })).toBeInTheDocument();
  });

  it("drops the blog once signed in", () => {
    auth.current = { ...auth.current, authKind: "clerk", isLoaded: true, isSignedIn: true };
    render(<TopBar />);
    expect(screen.queryByRole("link", { name: "Blog" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Docs" })).toBeInTheDocument();
  });

  it("has no Conversations entry while conversations are not offered", () => {
    for (const signedIn of [false, true]) {
      auth.current = { ...auth.current, authKind: signedIn ? "clerk" : null, isLoaded: true, isSignedIn: signedIn };
      render(<TopBar />);
      expect(screen.queryByRole("link", { name: /Conversations/ })).not.toBeInTheDocument();
      expect(screen.getByRole("link", { name: /Home/ })).toBeInTheDocument();
      cleanup();
    }
  });

  it("keeps mobile nav items at fixed icon-only width regardless of active page so sibling links never shift", () => {
    auth.current = { ...auth.current, isLoaded: true, isSignedIn: false };
    render(<TopBar />);
    // Even on "/", Home keeps sr-only sm:not-sr-only so switching between Home,
    // Docs, and slice pages does not resize mobile nav items.
    expect(screen.getByText("Home")).toHaveClass("sr-only", "sm:not-sr-only");
    expect(screen.getByText("Docs")).toHaveClass("sr-only", "sm:not-sr-only");
    expect(screen.getByText("Blog")).toHaveClass("sr-only", "sm:not-sr-only");
  });

  it("anchors primary navigation in the left brand group ahead of right-side search and account controls", () => {
    auth.current = { ...auth.current, authKind: "clerk", isLoaded: true, isSignedIn: true };
    render(<TopBar />);
    const nav = screen.getByRole("navigation", { name: "Primary" });
    const search = screen.getByRole("search");
    expect(nav.compareDocumentPosition(search) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("uses the SSR initialSignedIn hint before client auth finishes loading to prevent nav and switcher shifts", () => {
    auth.current = { ...auth.current, initialSignedIn: true, isLoaded: false, isSignedIn: false };
    render(<TopBar />);
    expect(screen.queryByRole("link", { name: "Blog" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Pricing" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Sign in" })).not.toBeInTheDocument();
    expect(screen.getByTestId("account-switcher-placeholder")).toBeInTheDocument();

    cleanup();
    auth.current = { ...auth.current, initialSignedIn: false, isLoaded: false, isSignedIn: false };
    render(<TopBar />);
    expect(screen.getByRole("link", { name: "Blog" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Sign in" })).toBeInTheDocument();
    expect(screen.queryByTestId("account-switcher-placeholder")).not.toBeInTheDocument();
  });

  it("renders a cached profile photo or initial fallback before and during Clerk UserButton mount so the slot is never blank", () => {
    const photo = "https://img.clerk.com/eyJ0eXBlIjoicHJveHkifQ?width=80&height=80&fit=crop&quality=80";
    auth.current = {
      ...auth.current,
      clerkAvatarUrl: photo,
      initialSignedIn: true,
      isLoaded: false,
      isSignedIn: false
    };
    render(<TopBar />);
    expect(screen.getByTestId("user-avatar-fallback-img")).toHaveAttribute("src", photo);

    cleanup();
    selection.current = { account: "nic" };
    auth.current = {
      ...auth.current,
      authKind: "clerk",
      clerkAvatarUrl: null,
      initialSignedIn: true,
      isLoaded: true,
      isSignedIn: true
    };
    render(<TopBar />);
    expect(screen.getByTestId("user-avatar-fallback")).toHaveTextContent("N");
    expect(userButtonProps.last?.fallback).toBeTruthy();
  });

  it("layers above sticky page headers (z-30) and below drawer backdrops (z-40)", () => {
    auth.current = { ...auth.current, authKind: "clerk", isLoaded: true, isSignedIn: true };
    render(<TopBar />);
    expect(screen.getByRole("banner")).toHaveClass("relative", "z-[35]");
  });

  it("scopes the top-bar code search to the active slice and navigates on submit", () => {
    auth.current = { ...auth.current, authKind: "clerk", isLoaded: true, isSignedIn: true };
    routerLocation.pathname = "/slices/gitslice/gitslice";
    render(<TopBar />);
    const input = screen.getByRole("searchbox", { name: "Search code" });
    expect(input).toHaveAttribute("placeholder", "Search gitslice/gitslice…");
    fireEvent.change(input, { target: { value: "SearchCode" } });
    fireEvent.submit(input.closest("form")!);
    expect(navigateMock).toHaveBeenCalledWith({
      to: "/search",
      search: { q: "SearchCode", slice: "gitslice/gitslice" }
    });
  });
});
