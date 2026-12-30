import "@testing-library/jest-dom/vitest";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  listMyInvitations: vi.fn(),
  respondToInvitation: vi.fn()
}));
const selection = vi.hoisted(() => ({
  setActiveAccount: vi.fn()
}));

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to, ...rest }: { children: ReactNode; to: string }) => (
    <a {...(rest as Record<string, unknown>)} href={to}>
      {children}
    </a>
  )
}));
vi.mock("../api/useApi", () => ({ useApi: () => api }));
vi.mock("../auth/AppAuthProvider", () => ({
  useAppAuth: () => ({ isLoaded: true, isSignedIn: true })
}));
vi.mock("../state/selection", () => ({
  useSelection: () => ({
    account: "alice",
    memberships: [{ account: "alice", kind: "personal", role: "owner" }],
    setActiveAccount: selection.setActiveAccount
  })
}));

import { InvitationsPage } from "./InvitationsPage";

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } }
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <InvitationsPage />
    </QueryClientProvider>
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("InvitationsPage", () => {
  it("renders breadcrumb, heading, and empty state when there are no pending invitations", async () => {
    api.listMyInvitations.mockResolvedValue({ invitations: [] });
    renderPage();

    expect(screen.getByRole("heading", { level: 1, name: "Invitations" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Notifications" })).toHaveAttribute("href", "/notifications");
    expect(await screen.findByText(/No pending invitations/i)).toBeInTheDocument();
  });

  it("displays pending invitations and allows accepting an invitation", async () => {
    api.listMyInvitations.mockResolvedValue({
      invitations: [
        {
          account: "acme",
          username: "alice",
          role: "writer",
          invitedBy: "bob"
        }
      ]
    });
    api.respondToInvitation.mockResolvedValue({});
    renderPage();

    expect(await screen.findByText("acme")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Accept$/i }));

    await waitFor(() => {
      expect(api.respondToInvitation).toHaveBeenCalledWith({
        account: "acme",
        accept: true
      });
    });
  });
});
