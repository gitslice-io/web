import "@testing-library/jest-dom/vitest";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

const authMock = vi.hoisted(() => ({
  current: {
    authKind: "clerk",
    isLoaded: true,
    isSignedIn: true
  }
}));

const apiMock = vi.hoisted(() => ({
  current: {} as Record<string, unknown>
}));

vi.mock("../auth/AppAuthProvider", () => ({ useAppAuth: () => authMock.current }));
vi.mock("../api/useApi", () => ({ useApi: () => apiMock.current }));
vi.mock("../components/slices/PendingClaims", () => ({ PendingClaims: () => null }));
vi.mock("../components/slices/PendingInvitations", () => ({ PendingInvitations: () => null }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({
    children,
    hash,
    onClick,
    params,
    search,
    to,
    ...rest
  }: {
    children: ReactNode;
    hash?: string;
    onClick?: () => void;
    params?: Record<string, string>;
    search?: Record<string, string>;
    to?: string;
    className?: string;
  }) => {
    const base =
      to === "/runs/$runId" && params?.runId ? `/runs/${params.runId}` : (to ?? "/notifications");
    const query = search && Object.keys(search).length > 0 ? `?${new URLSearchParams(search).toString()}` : "";
    const hashPart = hash ? `#${hash}` : "";
    const href = `${base}${query}${hashPart}`;
    return (
      <a
        href={href}
        onClick={(e) => {
          e.preventDefault();
          onClick?.();
        }}
        {...rest}
      >
        {children}
      </a>
    );
  }
}));

import { NotificationsPage } from "./NotificationsPage";

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false }, queries: { retry: false } }
  });
  return render(
    <QueryClientProvider client={client}>
      <NotificationsPage />
    </QueryClientProvider>
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("NotificationsPage", () => {
  it("keeps failed credentials actionable even with no unread activity", async () => {
    apiMock.current = {
      listNotifications: vi.fn().mockResolvedValue({
        mirrorAlerts: [{ slice: { account: "team", slice: "app" }, reason: "authentication" }]
      })
    };
    renderPage();
    expect(await screen.findByText(/Check the mirror credentials/)).toBeInTheDocument();
    expect(screen.getByText("team/app")).toBeInTheDocument();
    expect(screen.queryByText(/No notifications yet/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Compare files" })).toBeNull();
    expect(apiMock.current.listNotifications).toHaveBeenCalledWith(expect.objectContaining({ includeActionItems: true }));
  });

  it("renders automation.run.* operational notifications with distinct badges, icons, and direct /runs/<run_id> links", async () => {
    const markNotificationRead = vi.fn().mockResolvedValue({ id: "n_fail", read: true });
    apiMock.current = {
      listNotifications: vi.fn().mockResolvedValue({
        unreadCount: 2,
        notifications: [
          {
            id: "n_fail",
            kind: "automation.run.failed",
            title: "web/deploy-web failed",
            body: "manual run failed: exit status 1",
            href: "/runs/arun_op_fail",
            read: false,
            createdAt: "2026-12-27T12:00:00Z"
          },
          {
            id: "n_ok",
            kind: "automation.run.succeeded",
            title: "ops/migrate succeeded",
            body: "manual run completed",
            href: "/runs/arun_op_ok",
            read: false,
            createdAt: "2026-12-27T11:55:00Z"
          },
          {
            id: "n_rec",
            kind: "automation.run.recovered",
            title: "daily-check recovered",
            body: "scheduled workflow is healthy again",
            href: "/runs/arun_op_rec",
            read: true,
            createdAt: "2026-12-27T11:50:00Z"
          }
        ]
      }),
      markNotificationRead,
      markAllNotificationsRead: vi.fn().mockResolvedValue({ updatedCount: "2" })
    };

    renderPage();

    expect(await screen.findByText("Run failed")).toBeInTheDocument();
    expect(screen.getByText("Run succeeded")).toBeInTheDocument();
    expect(screen.getByText("Run recovered")).toBeInTheDocument();

    expect(document.querySelector('[data-notification-icon="run-failed"]')).toBeInTheDocument();
    expect(document.querySelector('[data-notification-icon="run-succeeded"]')).toBeInTheDocument();
    expect(document.querySelector('[data-notification-icon="run-recovered"]')).toBeInTheDocument();

    const failLink = screen.getByRole("link", { name: "web/deploy-web failed" });
    expect(failLink).toHaveAttribute("href", "/runs/arun_op_fail");
    expect(screen.getByRole("link", { name: "Open run arun_op_fail ↗" })).toHaveAttribute(
      "href",
      "/runs/arun_op_fail"
    );
    expect(screen.getByRole("link", { name: "ops/migrate succeeded" })).toHaveAttribute(
      "href",
      "/runs/arun_op_ok"
    );
    expect(screen.getByRole("link", { name: "daily-check recovered" })).toHaveAttribute(
      "href",
      "/runs/arun_op_rec"
    );

    // Clicking the unread operational notification marks it read.
    fireEvent.click(failLink);
    await waitFor(() => expect(markNotificationRead).toHaveBeenCalledWith({ id: "n_fail" }));
  });
});
