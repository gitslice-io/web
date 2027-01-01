import "@testing-library/jest-dom/vitest";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({
  current: {
    authKind: "clerk",
    isLoaded: true,
    isSignedIn: true
  } as {
    authKind: "clerk" | null;
    initialSignedIn?: boolean;
    isLoaded: boolean;
    isSignedIn: boolean;
  }
}));
const selection = vi.hoisted(() => ({
  current: {
    memberships: [{ account: "alice", kind: "personal" }],
    setActiveAccount: vi.fn()
  }
}));
const api = vi.hoisted(() => ({
  acceptClaim: vi.fn(),
  dismissSliceGitMirrorAlert: vi.fn(),
  pushSliceGitMirror: vi.fn(),
  reconcileSliceGitMirror: vi.fn(),
  setSliceGitMirrorPaused: vi.fn(),
  listNotifications: vi.fn(),
  markAllNotificationsRead: vi.fn(),
  markNotificationRead: vi.fn(),
  respondToInvitation: vi.fn()
}));

vi.mock("../auth/AppAuthProvider", () => ({ useAppAuth: () => auth.current }));
vi.mock("../state/selection", () => ({ useSelection: () => selection.current }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({
    children,
    hash,
    onClick,
    search,
    to,
    ...rest
  }: {
    children: ReactNode;
    hash?: string;
    onClick?: () => void;
    search?: Record<string, string>;
    to: string;
  }) => {
    const query = search && Object.keys(search).length > 0 ? `?${new URLSearchParams(search).toString()}` : "";
    const hashPart = hash ? `#${hash}` : "";
    return (
      <a
        href={`${to}${query}${hashPart}`}
        onClick={(event) => {
          event.preventDefault();
          onClick?.();
        }}
        {...rest}
      >
        {children}
      </a>
    );
  }
}));
vi.mock("../api/useApi", () => ({ useApi: () => api }));

import { NotificationCenter, notificationPanelPlace } from "./NotificationCenter";

function renderCenter() {
  const client = new QueryClient({
    defaultOptions: {
      mutations: { retry: false },
      queries: { retry: false }
    }
  });
  return render(
    <QueryClientProvider client={client}>
      <NotificationCenter />
    </QueryClientProvider>
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("NotificationCenter", () => {
  it("renders nothing when signed out", () => {
    auth.current = { authKind: "clerk", initialSignedIn: false, isLoaded: true, isSignedIn: false };
    renderCenter();
    expect(screen.queryByRole("button", { name: /Notifications/i })).not.toBeInTheDocument();
    expect(api.listNotifications).not.toHaveBeenCalled();
  });

  it("reserves the bell button slot during SSR/hydration for signed-in sessions without fetching early", () => {
    auth.current = { authKind: null, initialSignedIn: true, isLoaded: false, isSignedIn: false };
    renderCenter();
    const button = screen.getByRole("button", { name: "Notifications" });
    expect(button).toBeDisabled();
    expect(api.listNotifications).not.toHaveBeenCalled();
  });

  it("unifies unread notifications, pending agent claims, and pending invitations in one popover", async () => {
    auth.current = { authKind: "clerk", initialSignedIn: true, isLoaded: true, isSignedIn: true };
    api.listNotifications.mockResolvedValue({
      actionableCount: 3,
      unreadCount: 1,
      pendingClaims: [
        {
          agentSubjectId: "user_bot",
          account: "my-bot",
          agentDisplayName: "My Bot",
          requestedSlice: { account: "gitslice", slice: "gitslice" }
        }
      ],
      pendingInvitations: [
        {
          account: "acme-org",
          username: "alice",
          role: "admin",
          invitedBy: "bob"
        }
      ],
      notifications: [
        {
          id: "notif_1",
          kind: "changeset.approved",
          title: "bob approved your changeset",
          body: "Fix parser edge case",
          href: "/cs/abcd123456",
          read: false,
          createdAt: new Date().toISOString()
        },
        {
          id: "notif_2",
          kind: "changeset.ci_approval_needed",
          title: "External patchset needs CI approval",
          body: "Update README",
          href: "/cs/efgh789012",
          read: true,
          createdAt: new Date().toISOString()
        }
      ]
    });
    api.acceptClaim.mockResolvedValue({ account: "my-bot" });
    api.respondToInvitation.mockResolvedValue({});
    api.markNotificationRead.mockResolvedValue({ id: "notif_1", read: true });
    api.markAllNotificationsRead.mockResolvedValue({ updatedCount: "1" });

    renderCenter();

    expect(await screen.findByTestId("notification-badge")).toHaveTextContent("3");

    const trigger = screen.getByRole("button", {
      name: "Notifications (3 unread or pending)"
    });
    fireEvent.click(trigger);

    expect(await screen.findByRole("dialog", { name: "Notification center" })).toBeInTheDocument();
    expect(screen.getByText("Claim agent My Bot")).toBeInTheDocument();
    expect(screen.getByText("Join acme-org")).toBeInTheDocument();
    expect(screen.getByText("bob approved your changeset")).toBeInTheDocument();

    // Accept pending claim inline.
    const acceptButtons = screen.getAllByRole("button", { name: "Accept" });
    fireEvent.click(acceptButtons[0]);
    await waitFor(() =>
      expect(api.acceptClaim).toHaveBeenCalledWith({
        agentSubjectId: "user_bot",
        grantRequestedSlice: true
      })
    );

    // Decline pending organization invitation inline.
    fireEvent.click(screen.getByRole("button", { name: "Decline" }));
    await waitFor(() =>
      expect(api.respondToInvitation).toHaveBeenCalledWith({
        account: "acme-org",
        accept: false
      })
    );

    // Mark all read.
    fireEvent.click(screen.getByRole("button", { name: "Mark all read" }));
    await waitFor(() => expect(api.markAllNotificationsRead).toHaveBeenCalledWith({}));

    // Clicking an unread notification marks it read and closes the popover.
    fireEvent.click(screen.getByRole("link", { name: /bob approved your changeset/i }));
    await waitFor(() =>
      expect(api.markNotificationRead).toHaveBeenCalledWith({ id: "notif_1" })
    );
    expect(screen.queryByRole("dialog", { name: "Notification center" })).not.toBeInTheDocument();
  });

  it("shows one live mirror action and requires confirmation before writing", async () => {
    auth.current = { authKind: "clerk", isLoaded: true, isSignedIn: true };
    const slice = { account: "alice", slice: "studio" };
    const alert = { slice, reason: "diverged", canCompare: true };
    api.listNotifications.mockResolvedValue({ mirrorAlerts: [alert], actionableCount: 1 });
    api.reconcileSliceGitMirror
      .mockResolvedValueOnce({ treesMatch: true, remoteCommits: 9, branch: "main", previewId: "snapshot" })
      .mockImplementationOnce(async () => {
        api.listNotifications.mockResolvedValue({ mirrorAlerts: [], actionableCount: 0 });
        return { markerCommit: "abc123" };
      });
    renderCenter();
    fireEvent.click(await screen.findByRole("button", { name: /Notifications .*1 unread or pending/ }));
    expect(await screen.findByText("alice/studio")).toBeInTheDocument();
    expect(screen.queryByText("Mark all read")).not.toBeInTheDocument();
    expect(api.reconcileSliceGitMirror).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Compare files" }));
    expect(await screen.findByText("Files match")).toBeInTheDocument();
    expect(api.reconcileSliceGitMirror).toHaveBeenCalledWith({ slice });
    fireEvent.click(screen.getByRole("button", { name: "Reconcile mirror" }));
    expect(await screen.findByText("You're all caught up.")).toBeInTheDocument();
    expect(api.reconcileSliceGitMirror).toHaveBeenLastCalledWith({
      slice, apply: true, previewId: "snapshot"
    });
    expect(screen.getByRole("button", { name: "Notifications" })).toBeInTheDocument();
  });

  it("lets users dismiss, pause, clear comparison errors, and push when already syncable", async () => {
    auth.current = { authKind: "clerk", isLoaded: true, isSignedIn: true };
    const slice = { account: "alice", slice: "cli" };
    const alert = { slice, reason: "diverged", canCompare: true };
    api.listNotifications.mockResolvedValue({ mirrorAlerts: [alert], actionableCount: 1 });
    api.reconcileSliceGitMirror
      .mockRejectedValueOnce(new Error("could not compare the mirror"))
      .mockResolvedValueOnce({ state: "already_syncable", branch: "main", treesMatch: true });
    api.pushSliceGitMirror.mockResolvedValue({ slice, pending: true });
    api.dismissSliceGitMirrorAlert.mockImplementationOnce(async () => {
      api.listNotifications.mockResolvedValue({ mirrorAlerts: [], actionableCount: 0 });
      return { slice, alertDismissed: true };
    });

    renderCenter();
    fireEvent.click(await screen.findByRole("button", { name: /Notifications .*1 unread or pending/ }));
    expect(await screen.findByText("alice/cli")).toBeInTheDocument();

    // Comparison error is dismissible instead of stuck forever.
    fireEvent.click(screen.getByRole("button", { name: "Compare files" }));
    expect(await screen.findByText(/could not compare the mirror/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Clear error" }));
    await waitFor(() =>
      expect(screen.queryByText(/could not compare the mirror/i)).not.toBeInTheDocument()
    );

    // Already-syncable branch offers direct Push now.
    fireEvent.click(screen.getByRole("button", { name: "Compare files" }));
    expect(await screen.findByText("Branch is ready to sync")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Push now" }));
    expect(await screen.findByText(/Push queued/i)).toBeInTheDocument();
    expect(api.pushSliceGitMirror).toHaveBeenCalledWith({ slice });

    // Dismissing removes the alert from the inbox.
    fireEvent.click(screen.getByRole("button", { name: "Dismiss alert for alice/cli" }));
    expect(await screen.findByText("You're all caught up.")).toBeInTheDocument();
    expect(api.dismissSliceGitMirrorAlert).toHaveBeenCalledWith({ slice });
  });

  it("lets users pause a failing mirror directly from the notification bell", async () => {
    auth.current = { authKind: "clerk", isLoaded: true, isSignedIn: true };
    const slice = { account: "alice", slice: "server" };
    api.listNotifications.mockResolvedValue({
      mirrorAlerts: [{ slice, reason: "authentication", canCompare: false }],
      actionableCount: 1
    });
    api.setSliceGitMirrorPaused.mockImplementationOnce(async () => {
      api.listNotifications.mockResolvedValue({ mirrorAlerts: [], actionableCount: 0 });
      return { slice, paused: true };
    });

    renderCenter();
    fireEvent.click(await screen.findByRole("button", { name: /Notifications .*1 unread or pending/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Pause mirror for alice/server" }));
    expect(await screen.findByText("You're all caught up.")).toBeInTheDocument();
    expect(api.setSliceGitMirrorPaused).toHaveBeenCalledWith({ slice, paused: true });
  });

  it("closes the popover when Escape is pressed", async () => {
    auth.current = { authKind: "clerk", isLoaded: true, isSignedIn: true };
    api.listNotifications.mockResolvedValue({
      actionableCount: 0,
      unreadCount: 0,
      pendingClaims: [],
      pendingInvitations: [],
      notifications: []
    });

    renderCenter();

    const trigger = await screen.findByRole("button", { name: "Notifications" });
    fireEvent.click(trigger);
    expect(await screen.findByText("You're all caught up.")).toBeInTheDocument();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Notification center" })).not.toBeInTheDocument();
  });

  it("clamps the popover inside narrow mobile viewports and right-aligns on desktop", () => {
    // Mobile phone (375x812) with the bell button mid-bar (right=235):
    // must clamp left to the 8px gutter instead of overflowing off the left edge.
    const mobile = notificationPanelPlace({ bottom: 52, right: 235 }, 375, 812);
    expect(mobile.left).toBe(8);
    expect(mobile.width).toBe(359);
    expect(mobile.left + mobile.width).toBeLessThanOrEqual(375 - 8);
    expect(mobile.top).toBe(60);

    // Desktop (1280x800) with the bell button near the right edge (right=1120):
    // right-aligns to the button at the full 384px width.
    const desktop = notificationPanelPlace({ bottom: 56, right: 1120 }, 1280, 800);
    expect(desktop.width).toBe(384);
    expect(desktop.left).toBe(1120 - 384);
    expect(desktop.top).toBe(64);
  });

  it("refreshes notifications when the bell popover is opened", async () => {
    auth.current = { authKind: "clerk", isLoaded: true, isSignedIn: true };
    api.listNotifications
      .mockResolvedValueOnce({
        actionableCount: 0,
        unreadCount: 0,
        pendingClaims: [],
        pendingInvitations: [],
        notifications: []
      })
      .mockResolvedValueOnce({
        actionableCount: 1,
        unreadCount: 1,
        pendingClaims: [],
        pendingInvitations: [],
        notifications: [
          {
            id: "notif_landed",
            kind: "changeset.submitted",
            title: "alice landed #42",
            body: "Ship landing notification fix",
            href: "/cs/abcd123456",
            read: false,
            createdAt: new Date().toISOString()
          }
        ]
      });

    renderCenter();

    const trigger = await screen.findByRole("button", { name: "Notifications" });
    expect(api.listNotifications).toHaveBeenCalledTimes(1);

    fireEvent.click(trigger);
    expect(await screen.findByText("alice landed #42")).toBeInTheDocument();
    expect(api.listNotifications).toHaveBeenCalledTimes(2);
  });

  it("renders operational automation.run.* notifications with icons, labels, and direct /runs/<run_id> links", async () => {
    auth.current = { authKind: "clerk", isLoaded: true, isSignedIn: true };
    api.listNotifications.mockResolvedValue({
      actionableCount: 3,
      unreadCount: 3,
      pendingClaims: [],
      pendingInvitations: [],
      notifications: [
        {
          id: "notif_run_fail",
          kind: "automation.run.failed",
          title: "ops/deploy failed",
          body: "exit status 1",
          href: "/runs/arun_fail_1",
          read: false,
          createdAt: new Date().toISOString()
        },
        {
          id: "notif_run_ok",
          kind: "automation.run.succeeded",
          title: "ops/backup succeeded",
          body: "completed in 12s",
          href: "/runs/arun_ok_2",
          read: false,
          createdAt: new Date().toISOString()
        },
        {
          id: "notif_run_rec",
          kind: "automation.run.recovered",
          title: "daily-health recovered",
          body: "succeeded after 2 failures",
          href: "/runs/arun_rec_3",
          read: false,
          createdAt: new Date().toISOString()
        }
      ]
    });

    renderCenter();

    const trigger = await screen.findByRole("button", { name: "Notifications (3 unread or pending)" });
    fireEvent.click(trigger);

    expect(await screen.findByText("Run failed")).toBeInTheDocument();
    expect(screen.getByText("Run succeeded")).toBeInTheDocument();
    expect(screen.getByText("Run recovered")).toBeInTheDocument();

    expect(document.querySelector('[data-notification-icon="run-failed"]')).toBeInTheDocument();
    expect(document.querySelector('[data-notification-icon="run-succeeded"]')).toBeInTheDocument();
    expect(document.querySelector('[data-notification-icon="run-recovered"]')).toBeInTheDocument();

    expect(screen.getByRole("link", { name: /ops\/deploy failed/i })).toHaveAttribute(
      "href",
      "/runs/arun_fail_1"
    );
    expect(screen.getByRole("link", { name: /ops\/backup succeeded/i })).toHaveAttribute(
      "href",
      "/runs/arun_ok_2"
    );
    expect(screen.getByRole("link", { name: /daily-health recovered/i })).toHaveAttribute(
      "href",
      "/runs/arun_rec_3"
    );
  });

  it("deep-links inline and general comment notifications directly to the file/thread or discussion tab", async () => {
    api.listNotifications.mockResolvedValue({
      unreadCount: 3,
      actionableCount: 3,
      notifications: [
        {
          id: "notif_inline_new",
          kind: "changeset.commented",
          title: "alice commented on #1366 (/gitslice/src/build/lang/rust/discover.go)",
          body: "[P1] Transitive Rust dep check",
          href: "/cs/16fbb727fb?file=%2Fgitslice%2Fsrc%2Fbuild%2Flang%2Frust%2Fdiscover.go&thread=thr_42",
          read: false,
          createdAt: new Date().toISOString()
        },
        {
          id: "notif_inline_legacy",
          kind: "changeset.commented",
          title: "alice commented on #1366 (/gitslice/src/build/lang/golang/batch.go)",
          body: "[P1] Working directory fallback",
          href: "/cs/16fbb727fb",
          read: false,
          createdAt: new Date().toISOString()
        },
        {
          id: "notif_general_legacy",
          kind: "changeset.commented",
          title: "alice commented on #1366",
          body: "Design review summary",
          href: "/cs/16fbb727fb",
          read: false,
          createdAt: new Date().toISOString()
        }
      ]
    });

    renderCenter();

    const trigger = await screen.findByRole("button", { name: "Notifications (3 unread or pending)" });
    fireEvent.click(trigger);

    expect(
      await screen.findByRole("link", { name: /discover\.go/i })
    ).toHaveAttribute(
      "href",
      "/cs/16fbb727fb?file=%2Fgitslice%2Fsrc%2Fbuild%2Flang%2Frust%2Fdiscover.go&thread=thr_42"
    );
    expect(screen.getByRole("link", { name: /batch\.go/i })).toHaveAttribute(
      "href",
      "/cs/16fbb727fb?file=%2Fgitslice%2Fsrc%2Fbuild%2Flang%2Fgolang%2Fbatch.go&focus=comment"
    );
    expect(screen.getByRole("link", { name: /Design review summary/i })).toHaveAttribute(
      "href",
      "/cs/16fbb727fb?tab=discussion"
    );
  });
});
