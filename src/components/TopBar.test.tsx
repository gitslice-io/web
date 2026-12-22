import "@testing-library/jest-dom/vitest";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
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
  current: { account: "", activeAccount: "" }
}));
const apiMock = vi.hoisted(() => ({
  listSlices: vi.fn().mockResolvedValue({ slices: [], nextCursor: "" })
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

vi.mock("../api/useApi", () => ({
  useApi: () => apiMock
}));

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    children,
    "aria-label": ariaLabel,
    title,
    to
  }: {
    children: ReactNode;
    "aria-label"?: string;
    title?: string;
    to?: string;
  }) => (
    <a aria-label={ariaLabel} href={to ?? "#"} title={title}>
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

function renderWithQueryClient(ui: ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } }
  });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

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
  selection.current = { account: "", activeAccount: "" };
  apiMock.listSlices.mockReset().mockResolvedValue({ slices: [], nextCursor: "" });
  userButtonProps.last = null;
  routerLocation.pathname = "/";
  routerLocation.search = {};
  navigateMock.mockReset();
});

describe("TopBar", () => {
  it("links the blog for visitors and hides signed-in workflow links", () => {
    auth.current = { ...auth.current, isLoaded: true, isSignedIn: false };
    render(<TopBar />);
    expect(screen.getByRole("link", { name: "Blog" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Changesets" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Connect GitHub" })).not.toBeInTheDocument();
  });

  it("shows Changesets and Connect GitHub and drops the blog once signed in", () => {
    auth.current = { ...auth.current, authKind: "clerk", isLoaded: true, isSignedIn: true };
    render(<TopBar />);
    expect(screen.queryByRole("link", { name: "Blog" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Home" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Changesets" })).toHaveAttribute("href", "/changesets");
    expect(screen.getByRole("link", { name: "Connect GitHub" })).toHaveAttribute("href", "/connect/github");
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
    expect(screen.getByRole("link", { name: "Changesets" })).toBeInTheDocument();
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
    selection.current = { account: "nic", activeAccount: "nic" };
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

  it("opens the Cmd+K command palette for SCIP symbol search and keyboard navigation", () => {
    auth.current = { ...auth.current, authKind: "clerk", isLoaded: true, isSignedIn: true };
    routerLocation.pathname = "/slices/gitslice/gitslice";
    render(<TopBar />);

    fireEvent.keyDown(window, { key: "k", metaKey: true });
    const dialog = screen.getByRole("dialog", { name: "Command palette" });
    const input = within(dialog).getByRole("combobox", { name: "Command palette search" });

    fireEvent.change(input, { target: { value: "WorkInbox" } });
    expect(within(dialog).getByRole("option", { name: /Search code for "WorkInbox"/ })).toBeInTheDocument();
    expect(within(dialog).getByRole("option", { name: /Search symbols sym:WorkInbox/ })).toBeInTheDocument();

    // Move selection to the SCIP symbol search item and press Enter.
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(navigateMock).toHaveBeenCalledWith({
      to: "/search",
      search: { q: "sym:WorkInbox", slice: "gitslice/gitslice" }
    });
    expect(screen.queryByRole("dialog", { name: "Command palette" })).not.toBeInTheDocument();
  });

  it("lists and filters accessible slices and closes on Escape from the ⌘K trigger", async () => {
    auth.current = { ...auth.current, authKind: "clerk", isLoaded: true, isSignedIn: true };
    selection.current = { account: "nic", activeAccount: "nic" };
    apiMock.listSlices.mockResolvedValue({
      slices: [
        {
          id: "slice_web",
          ref: { account: "nic", slice: "web-app" },
          description: "Frontend workspace",
          definition: { visibility: "public" }
        },
        {
          id: "slice_api",
          ref: { account: "nic", slice: "core-api" },
          description: "Backend service",
          definition: { visibility: "private" }
        }
      ],
      nextCursor: ""
    });

    renderWithQueryClient(<TopBar />);
    fireEvent.click(screen.getByRole("button", { name: "Open command palette" }));

    const dialog = await screen.findByRole("dialog", { name: "Command palette" });
    expect(await within(dialog).findByRole("option", { name: /nic\/web-app/ })).toBeInTheDocument();
    expect(within(dialog).getByRole("option", { name: /Connect a GitHub repository/ })).toBeInTheDocument();

    const input = within(dialog).getByRole("combobox", { name: "Command palette search" });
    fireEvent.change(input, { target: { value: "core" } });
    const coreOption = within(dialog).getByRole("option", { name: /nic\/core-api/ });
    expect(within(dialog).queryByRole("option", { name: /nic\/web-app/ })).not.toBeInTheDocument();

    fireEvent.click(coreOption);
    expect(navigateMock).toHaveBeenCalledWith({
      to: "/slices/$account/$slice",
      params: { account: "nic", slice: "core-api" }
    });

    // Re-open with Ctrl+K and dismiss via Escape.
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const reopened = screen.getByRole("dialog", { name: "Command palette" });
    fireEvent.keyDown(within(reopened).getByRole("combobox"), { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Command palette" })).not.toBeInTheDocument();
  });
});
