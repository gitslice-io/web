import "@testing-library/jest-dom/vitest";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RpcError } from "../api/rpcError";
import { LiveEventsProvider } from "../components/LiveEventsProvider";
import { INBOX_EXIT_COLLAPSE_MS, INBOX_EXIT_CONFIRM_MS } from "../components/slices/WorkInboxPanel";
import { LiveEventsManager } from "../lib/liveEvents";
import { AccountPage } from "./AccountPage";
import { HomePage } from "./HomePage";
import { NewOrganizationPage } from "./NewOrganizationPage";
import {
  apiMock,
  authMock,
  cleanupSlicePagesHooks,
  expectHealthy,
  flushAsync,
  makeSlicePagesApi,
  renderSliceRoute,
  resetSlicePagesHooks,
  routerMock,
  selectionMock
} from "./slicePagesTestHelpers";
import { chooseSelectOption } from "../components/ui/selectMenuTestUtils";

vi.mock("../api/useApi", async () => {
  const { apiMock } = await import("./slicePagesTestHelpers");
  return { useApi: () => apiMock.current };
});

vi.mock("@clerk/tanstack-react-start", async () => {
  const { authMock } = await import("./slicePagesTestHelpers");
  return { useAuth: () => authMock.current };
});

vi.mock("@tanstack/react-router", async () => {
  const { makeRouterLink, routerMock } = await import("./slicePagesTestHelpers");
  return {
    Link: makeRouterLink,
    useLoaderData: () => undefined,
    useNavigate: () => routerMock.navigate,
    useParams: () => routerMock.params,
    useRouter: () => ({ history: { back: routerMock.back, push: routerMock.push } }),
    useSearch: () => routerMock.search
  };
});

vi.mock("../state/selection", async () => {
  const { selectionMock } = await import("./slicePagesTestHelpers");
  return { useSelection: () => selectionMock.current };
});

describe("home, account, and organization route pages", () => {
  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    consoleError = resetSlicePagesHooks();
  });

  afterEach(() => {
    cleanupSlicePagesHooks(consoleError);
  });

  it("renders the slices list", async () => {
    renderSliceRoute(<HomePage />);
    await waitFor(() => expect(apiMock.current.listSlices).toHaveBeenCalled());
    await flushAsync();
    expectHealthy(consoleError);
  });

  it("shows a single-line starter link to /docs only for empty personal accounts", async () => {
    renderSliceRoute(<HomePage />);
    expect(
      await screen.findByRole("link", { name: "Try a 60-second lazy workspace on the Linux kernel →" })
    ).toBeInTheDocument();
    cleanup();

    // Hidden once the home slice has activity.
    const activeApi = makeSlicePagesApi();
    activeApi.listSlices = vi.fn().mockResolvedValue({
      slices: [
        {
          id: "slice_nic_home",
          ref: { account: "nic", slice: "home" },
          definition: { includedPaths: ["/nic"], visibility: "private" },
          lastActivityAt: "2026-12-03T05:00:00Z"
        }
      ],
      nextCursor: ""
    });
    apiMock.current = activeApi;
    renderSliceRoute(<HomePage />);
    await waitFor(() => expect(activeApi.listSlices).toHaveBeenCalled());
    await flushAsync();
    expect(
      screen.queryByRole("link", { name: "Try a 60-second lazy workspace on the Linux kernel →" })
    ).not.toBeInTheDocument();
  });

  it("shows Manage account and accepts organization invitations on Home", async () => {
    authMock.current = { isLoaded: true, isSignedIn: true };
    const setActiveAccount = vi.fn();
    selectionMock.current = {
      ...selectionMock.current,
      setActiveAccount
    };
    const api = makeSlicePagesApi();
    api.listMyInvitations = vi.fn().mockResolvedValue({ invitations: [{ account: "labs", role: "reader", invitedBy: "boss" }] });
    apiMock.current = api;
    renderSliceRoute(<HomePage />);
    await waitFor(() => expect(api.listSlices).toHaveBeenCalled());
    expect(screen.getByRole("link", { name: "Manage account" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Account & runners" })).not.toBeInTheDocument();

    const invitations = await screen.findByRole("region", { name: "You are invited to an organization" });
    fireEvent.click(within(invitations).getByRole("button", { name: "Accept" }));
    await waitFor(() => expect(api.respondToInvitation).toHaveBeenCalledWith({ account: "labs", accept: true }));
    await waitFor(() => expect(setActiveAccount).toHaveBeenCalledWith("labs"));
  });

  it("shows the 60-second onboarding card and Connect GitHub header action for brand-new users", async () => {
    authMock.current = { isLoaded: true, isSignedIn: true };
    renderSliceRoute(<HomePage />);

    const inbox = await screen.findByRole("region", { name: "Needs your attention" });
    expect(await within(inbox).findByText("Get started in 60 seconds")).toBeInTheDocument();
    expect(within(inbox).getByRole("link", { name: /Connect GitHub/ })).toHaveAttribute("href", "/connect/github");
    expect(within(inbox).getByRole("link", { name: /New slice/ })).toHaveAttribute("href", "/slices/new");
    expect(within(inbox).getByRole("link", { name: /Explore code intel/ })).toHaveAttribute("href", "/doc/search");

    // Secondary quick action next to Manage account in the PageHeader.
    const header = screen.getByRole("banner");
    expect(within(header).getByRole("link", { name: "Connect GitHub" })).toHaveAttribute("href", "/connect/github");
    expect(within(header).getByRole("link", { name: "Manage account" })).toBeInTheDocument();
    expectHealthy(consoleError);
  });

  it("shows failed mirrors on the home inbox even without open changesets", async () => {
    authMock.current = { isLoaded: true, isSignedIn: true };
    const api = makeSlicePagesApi();
    api.listChangesets.mockResolvedValue({ changesets: [] });
    apiMock.current = {
      ...api,
      listNotifications: vi.fn().mockResolvedValue({
        mirrorAlerts: [{ slice: { account: "nic", slice: "studio" }, reason: "sync_failed" }]
      })
    };
    renderSliceRoute(<HomePage />);
    const inbox = await screen.findByRole("region", { name: "Needs your attention" });
    expect(await within(inbox).findByText("nic/studio")).toBeInTheDocument();
    expect(within(inbox).getByRole("link", { name: /Review mirror/ }))
      .toHaveAttribute("href", "/slices/nic/studio/settings#git-mirror");
    expect(within(inbox).queryByText(/All caught up/)).toBeNull();
  });

  it("shows shared work and the full unread count for users with only a personal home slice", async () => {
    authMock.current = { isLoaded: true, isSignedIn: true };
    const api = makeSlicePagesApi();
    const ref = { account: "team", slice: "web" };
    api.listSlices.mockResolvedValue({ slices: [{ ref: { account: "nic", slice: "home" } }] });
    api.listSharedSlices.mockResolvedValue({ slices: [{ role: "writer", slice: { ref } }] });
    api.listChangesets.mockResolvedValue({
      changesets: [{ id: "cs_shared", title: "Review navigation", authoringSlice: ref, status: "draft" }],
      nextPageToken: ""
    });
    Object.assign(api, {
      listNotifications: vi.fn().mockResolvedValue({
        notifications: [{ id: "notice", title: "Review requested", read: false }],
        unreadCount: 33
      })
    });
    apiMock.current = api;
    renderSliceRoute(<HomePage />);
    const inbox = await screen.findByRole("region", { name: "Needs your attention" });
    expect(await within(inbox).findByText("Review navigation")).toBeInTheDocument();
    expect(within(inbox).getByText("33")).toBeInTheDocument();
    expect(within(inbox).queryByText("Get started in 60 seconds")).toBeNull();
    expect(api.listChangesets).toHaveBeenCalledTimes(1);
    expect(api.listChangesets).toHaveBeenCalledWith({
      allAccessible: true,
      statuses: ["draft", "open", "published", "pending_publish"],
      summary: true,
      limit: 50
    });
  });

  it("surfaces an explicit error and retry button after a failed changeset request", async () => {
    authMock.current = { isLoaded: true, isSignedIn: true };
    const api = makeSlicePagesApi();
    api.listChangesets
      .mockRejectedValueOnce(new Error("unavailable"))
      .mockResolvedValueOnce({
        changesets: [
          { id: "cs_recovered", handle: "rec123", title: "Recovered draft", status: "draft", authoringSlice: { account: "nic", slice: "web" } }
        ],
        nextPageToken: ""
      });
    apiMock.current = api;
    renderSliceRoute(<HomePage />);
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText(/Could not load open changesets/)).toBeInTheDocument();
    expect(screen.queryByText(/All caught up/)).toBeNull();
    expect(screen.queryByText("Get started in 60 seconds")).toBeNull();

    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Recovered draft")).toBeInTheDocument();
  });

  it("preserves cached inbox results and shows a retry warning when a refetch fails", async () => {
    authMock.current = { isLoaded: true, isSignedIn: true };
    const api = makeSlicePagesApi();
    api.listChangesets
      .mockResolvedValueOnce({
        changesets: [
          { id: "cs_cached", handle: "cac111", title: "Cached open draft", status: "draft", authoringSlice: { account: "nic", slice: "web" } }
        ],
        nextPageToken: ""
      })
      .mockRejectedValueOnce(new Error("temporary outage"))
      .mockResolvedValueOnce({
        changesets: [
          { id: "cs_fresh", handle: "frs222", title: "Freshly refreshed draft", status: "open", authoringSlice: { account: "nic", slice: "web" } }
        ],
        nextPageToken: ""
      });
    apiMock.current = api;

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } }
    });
    render(
      <QueryClientProvider client={queryClient}>
        <HomePage />
      </QueryClientProvider>
    );

    expect(await screen.findByText("Cached open draft")).toBeInTheDocument();

    // Trigger a refetch that fails; cached results stay visible with an inline warning + retry.
    await queryClient.refetchQueries({ queryKey: ["workInbox"] });
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText(/Could not refresh open changesets — showing cached results\./)).toBeInTheDocument();
    expect(screen.getByText("Cached open draft")).toBeInTheDocument();

    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Freshly refreshed draft")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("fetches open changesets across all slices in a single paginated RPC without a slice cap", async () => {
    authMock.current = { isLoaded: true, isSignedIn: true };
    const api = makeSlicePagesApi();
    api.listSlices = vi.fn().mockResolvedValue({
      slices: Array.from({ length: 25 }, (_, i) => ({
        id: `slice_${i}`,
        ref: { account: "nic", slice: i === 0 ? "home" : `svc-${i}` },
        definition: { includedPaths: [`/nic/svc-${i}`], visibility: "private" }
      })),
      nextCursor: ""
    });
    api.listChangesets = vi
      .fn()
      .mockResolvedValueOnce({
        changesets: [
          {
            id: "cs_slice24",
            handle: "s24aaa",
            title: "Open work on slice 24",
            status: "draft",
            author: "o8pen-agent",
            authoringSlice: { account: "nic", slice: "svc-24" },
            updatedAt: "2026-12-20T10:00:00Z"
          }
        ],
        nextPageToken: "page_2_tok"
      })
      .mockResolvedValueOnce({
        changesets: [
          {
            id: "cs_slice23",
            handle: "s23bbb",
            title: "Older work on slice 23",
            status: "open",
            author: "nic",
            authoringSlice: { account: "nic", slice: "svc-23" },
            updatedAt: "2026-12-19T10:00:00Z",
            checkSummary: { total: 2, passed: 1, failed: 1, running: 0, queued: 0 }
          }
        ],
        nextPageToken: ""
      });
    apiMock.current = api;

    renderSliceRoute(<HomePage />);
    const inbox = await screen.findByRole("region", { name: "Needs your attention" });
    expect(await within(inbox).findByText("Open work on slice 24")).toBeInTheDocument();
    expect(api.listChangesets).toHaveBeenCalledTimes(1);
    expect(api.listChangesets).toHaveBeenCalledWith({
      allAccessible: true,
      statuses: ["draft", "open", "published", "pending_publish"],
      summary: true,
      limit: 50
    });
    // While more pages remain unloaded, both All and filtered tabs mark counts as lower bounds.
    expect(within(inbox).getByRole("button", { name: /All\s*1\+/ })).toBeInTheDocument();
    expect(within(inbox).getByRole("button", { name: /Failing CI\s*0\+/ })).toBeInTheDocument();

    fireEvent.click(within(inbox).getByRole("button", { name: "Load more changesets" }));
    expect(await within(inbox).findByText("Older work on slice 23")).toBeInTheDocument();
    expect(api.listChangesets).toHaveBeenLastCalledWith({
      allAccessible: true,
      statuses: ["draft", "open", "published", "pending_publish"],
      summary: true,
      limit: 50,
      pageToken: "page_2_tok"
    });
    expect(within(inbox).getByRole("button", { name: /All\s*2$/ })).toBeInTheDocument();
    expect(within(inbox).getByRole("button", { name: /Failing CI\s*1$/ })).toBeInTheDocument();
    expect(within(inbox).queryByRole("button", { name: "Load more changesets" })).toBeNull();
    expectHealthy(consoleError);
  });

  it("renders the Work Inbox with unread alerts and filterable open changesets across slices", async () => {
    authMock.current = { isLoaded: true, isSignedIn: true };
    const api = makeSlicePagesApi();
    api.listSlices = vi.fn().mockResolvedValue({
      slices: [
        {
          id: "slice_nic_home",
          ref: { account: "nic", slice: "home" },
          definition: { includedPaths: ["/nic"], visibility: "private" }
        },
        {
          id: "slice_nic_web",
          ref: { account: "nic", slice: "web" },
          definition: { includedPaths: ["/nic/web"], visibility: "public" }
        }
      ],
      nextCursor: ""
    });
    api.listChangesets = vi.fn().mockResolvedValue({
      changesets: [
        {
          id: "cs_failing",
          handle: "fail111",
          title: "Fix flaky parser check",
          status: "open",
          author: "nic",
          authoringSlice: { account: "nic", slice: "web" },
          updatedAt: "2026-12-20T10:00:00Z",
          checkSummary: { total: 3, passed: 2, failed: 1, running: 0, queued: 0 }
        },
        {
          id: "cs_review",
          handle: "rev222",
          title: "Add SCIP symbol index",
          status: "draft",
          author: "alice",
          authoringSlice: { account: "nic", slice: "web" },
          updatedAt: "2026-12-20T09:00:00Z",
          approvalStatus: {
            satisfied: false,
            requirements: [{ kind: "slice_approvals", satisfied: false, required: 1, current: 0 }]
          },
          checkSummary: { total: 2, passed: 2, failed: 0, running: 0, queued: 0 }
        },
        {
          id: "cs_ready",
          handle: "rdy333",
          title: "Polish keyboard shortcuts",
          status: "open",
          author: "nic",
          authoringSlice: { account: "nic", slice: "home" },
          updatedAt: "2026-12-20T08:00:00Z",
          approvalStatus: {
            satisfied: true,
            requirements: [{ kind: "slice_approvals", satisfied: true, required: 1, current: 1 }]
          },
          checkSummary: { total: 2, passed: 2, failed: 0, running: 0, queued: 0 }
        }
      ],
      nextPageToken: ""
    });
    (api as Record<string, unknown>).listNotifications = vi.fn().mockResolvedValue({
      notifications: [
        {
          id: "notif_1",
          kind: "changeset.ci_approval_needed",
          title: "CI approval requested on web",
          href: "/cs/rev222",
          read: false,
          createdAt: "2026-12-20T11:00:00Z"
        }
      ],
      unreadCount: 1,
      pendingClaims: [],
      pendingInvitations: [],
      actionableCount: 1
    });
    apiMock.current = api;

    renderSliceRoute(<HomePage />);

    const inbox = await screen.findByRole("region", { name: "Needs your attention" });
    expect(await within(inbox).findByText("CI approval requested on web")).toBeInTheDocument();
    expect(await within(inbox).findByText("Fix flaky parser check")).toBeInTheDocument();
    expect(within(inbox).getByText("Add SCIP symbol index")).toBeInTheDocument();
    expect(within(inbox).getByText("Polish keyboard shortcuts")).toBeInTheDocument();

    const reviewLinks = within(inbox).getAllByRole("link", {
      name: /Fix flaky parser check|Add SCIP symbol index|Polish keyboard shortcuts/
    });
    expect(within(inbox).queryByRole("link", { name: /Review →/ })).not.toBeInTheDocument();
    expect(reviewLinks.map((el) => el.getAttribute("href"))).toEqual([
      "/cs/fail111",
      "/cs/rev222",
      "/cs/rdy333"
    ]);

    // Filter to Failing CI.
    fireEvent.click(within(inbox).getByRole("button", { name: /Failing CI/ }));
    expect(within(inbox).getByText("Fix flaky parser check")).toBeInTheDocument();
    expect(within(inbox).queryByText("Add SCIP symbol index")).not.toBeInTheDocument();
    expect(within(inbox).queryByText("Polish keyboard shortcuts")).not.toBeInTheDocument();

    // Filter to Needs review.
    fireEvent.click(within(inbox).getByRole("button", { name: /Needs review/ }));
    expect(within(inbox).getByText("Add SCIP symbol index")).toBeInTheDocument();
    expect(within(inbox).queryByText("Fix flaky parser check")).not.toBeInTheDocument();
    expect(within(inbox).queryByText("Polish keyboard shortcuts")).not.toBeInTheDocument();

    // Filter to Ready to land.
    fireEvent.click(within(inbox).getByRole("button", { name: /Ready to land/ }));
    expect(within(inbox).getByText("Polish keyboard shortcuts")).toBeInTheDocument();
    expect(within(inbox).queryByText("Fix flaky parser check")).not.toBeInTheDocument();
    expect(within(inbox).queryByText("Add SCIP symbol index")).not.toBeInTheDocument();
    // Filter switches must not leave ghost exiting rows behind.
    expect(inbox.querySelector("[data-changeset-exiting]")).toBeNull();

    expectHealthy(consoleError);
  });

  it("subscribes the home inbox to live events and animates out landed changesets", async () => {
    authMock.current = { isLoaded: true, isSignedIn: true };
    const api = makeSlicePagesApi();
    const cs161 = {
      id: "cs_161",
      handle: "161",
      title: "Show mirror alerts in the inbox and let owners reconcile matching branches",
      status: "draft",
      authoringSlice: { account: "gitslice", slice: "web" },
      checkSummary: { total: 1, running: 1 }
    };
    const csOther = {
      id: "cs_other",
      handle: "162",
      title: "Keep working on open draft",
      status: "draft",
      authoringSlice: { account: "gitslice", slice: "server" },
      checkSummary: { total: 1, running: 1 }
    };
    api.listSlices.mockResolvedValue({
      slices: [{ ref: { account: "nic", slice: "home" } }]
    });
    api.listChangesets
      .mockResolvedValueOnce({ changesets: [cs161, csOther], nextPageToken: "" })
      .mockResolvedValueOnce({ changesets: [csOther], nextPageToken: "" });
    Object.assign(api, {
      listNotifications: vi.fn().mockResolvedValue({
        notifications: [],
        unreadCount: 0,
        pendingClaims: [],
        pendingInvitations: [],
        actionableCount: 0
      })
    });
    apiMock.current = api;

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } }
    });
    const manager = new LiveEventsManager({
      queryClient,
      invalidationDebounceMs: 10,
      attachBrowserListeners: false
    });

    render(
      <QueryClientProvider client={queryClient}>
        <LiveEventsProvider manager={manager}>
          <HomePage />
        </LiveEventsProvider>
      </QueryClientProvider>
    );

    const inbox = await screen.findByRole("region", { name: "Needs your attention" });
    expect(await within(inbox).findByText(cs161.title)).toBeInTheDocument();
    expect(within(inbox).getByText(csOther.title)).toBeInTheDocument();

    // Verify WorkInboxPanel registered a live watch scope covering inbox + active changesets + slices.
    await waitFor(() => {
      const merged = manager.getMergedScope();
      expect(merged.includeInbox).toBe(true);
      expect(merged.changesetIds).toContain("cs_161");
      expect(merged.changesetIds).toContain("cs_other");
      expect(merged.sliceRefs).toContainEqual({ account: "gitslice", slice: "web" });
    });

    // Simulate live `slices landed #161` notification arriving over the stream.
    act(() => {
      manager.applyEvent({
        kind: "notification.created",
        notification: {
          id: "notif_land_161",
          kind: "changeset.submitted",
          changesetId: "cs_161",
          title: "slices landed #161",
          href: "/cs/161",
          read: false,
          createdAt: "2026-12-27T19:15:00Z"
        }
      });
    });

    // Unread alerts strip updates immediately, workInbox refetches without cs_161,
    // and cs_161 briefly enters its Landed confirmation beat before collapsing out.
    expect(await within(inbox).findByText("slices landed #161")).toBeInTheDocument();
    await waitFor(() => expect(api.listChangesets).toHaveBeenCalledTimes(2));

    const exitingRow = await waitFor(() => {
      const row = inbox.querySelector('li[data-changeset-exiting="confirming"]');
      expect(row).not.toBeNull();
      return row as HTMLElement;
    });
    expect(exitingRow).toHaveAttribute("data-exit-outcome", "landed");
    expect(within(exitingRow).getByText("Landed")).toBeInTheDocument();
    // Filter count already reflects the remaining open changeset.
    expect(within(inbox).getByRole("button", { name: /^All\s*1$/ })).toBeInTheDocument();

    // Wait for the confirm + collapse animation to finish and unmount the landed row.
    await waitFor(
      () => {
        expect(within(inbox).queryByText(cs161.title)).not.toBeInTheDocument();
      },
      { timeout: INBOX_EXIT_CONFIRM_MS + INBOX_EXIT_COLLAPSE_MS + 1000 }
    );
    expect(within(inbox).getByText(csOther.title)).toBeInTheDocument();

    manager.destroy();
    expectHealthy(consoleError);
  });

  it("removes landed inbox rows immediately when prefers-reduced-motion is enabled", async () => {
    const origMatchMedia = window.matchMedia;
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: vi.fn().mockReturnValue({
        matches: true,
        media: "(prefers-reduced-motion: reduce)",
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn()
      })
    });

    try {
      authMock.current = { isLoaded: true, isSignedIn: true };
      const api = makeSlicePagesApi();
      api.listSlices.mockResolvedValue({
        slices: [{ ref: { account: "nic", slice: "web" } }]
      });
      api.listChangesets
        .mockResolvedValueOnce({
          changesets: [
            {
              id: "cs_rm",
              handle: "rm1",
              title: "Reduced motion landed draft",
              status: "draft",
              authoringSlice: { account: "gitslice", slice: "web" }
            }
          ],
          nextPageToken: ""
        })
        .mockResolvedValueOnce({ changesets: [], nextPageToken: "" });
      apiMock.current = api;

      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false }, mutations: { retry: false } }
      });
      render(
        <QueryClientProvider client={queryClient}>
          <HomePage />
        </QueryClientProvider>
      );

      const inbox = await screen.findByRole("region", { name: "Needs your attention" });
      expect(await within(inbox).findByText("Reduced motion landed draft")).toBeInTheDocument();

      await queryClient.refetchQueries({ queryKey: ["workInbox"] });
      expect(await within(inbox).findByText(/All caught up/)).toBeInTheDocument();
      expect(within(inbox).queryByText("Reduced motion landed draft")).not.toBeInTheDocument();
      expect(inbox.querySelector("[data-changeset-exiting]")).toBeNull();
    } finally {
      Object.defineProperty(window, "matchMedia", { writable: true, value: origMatchMedia });
    }
  });

  it("sends Home in an organization's context to its profile page", () => {
    authMock.current = { isLoaded: true, isSignedIn: true };
    const acme = { account: "acme", kind: "organization", role: "writer" };
    selectionMock.current = {
      ...selectionMock.current,
      accounts: ["nic", "acme"],
      activeAccount: "acme",
      activeMembership: acme,
      memberships: [...selectionMock.current.memberships, acme]
    };
    apiMock.current = makeSlicePagesApi();
    renderSliceRoute(<HomePage />);

    expect(routerMock.navigate).toHaveBeenCalledWith({ to: "/accounts/$account", params: { account: "acme" }, replace: true });
    expect(screen.queryByRole("heading", { name: "acme · Organization" })).not.toBeInTheDocument();
  });

  it("creates an organization and switches to it", async () => {
    const setActiveAccount = vi.fn();
    selectionMock.current = { ...selectionMock.current, setActiveAccount };
    const api = makeSlicePagesApi();
    api.createOrganization = vi.fn().mockResolvedValue({ account: "acme-labs" });
    apiMock.current = api;
    renderSliceRoute(<NewOrganizationPage />);

    const input = screen.getByPlaceholderText("acme-labs");
    fireEvent.change(input, { target: { value: "ab" } });
    fireEvent.click(screen.getByRole("button", { name: "Create organization" }));
    expect(await screen.findByText(/Use 4 to 63 letters/)).toBeInTheDocument();
    expect(api.createOrganization).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: "Acme_Labs" } });
    fireEvent.click(screen.getByRole("button", { name: "Create organization" }));
    await waitFor(() => expect(api.createOrganization).toHaveBeenCalledWith({ slug: "acme-labs" }));
    await waitFor(() => expect(setActiveAccount).toHaveBeenCalledWith("acme-labs"));
    await waitFor(() =>
      expect(routerMock.navigate).toHaveBeenCalledWith({ params: { account: "acme-labs" }, to: "/accounts/$account" })
    );
  });

  it("shows an account's profile and lets its admins edit it", async () => {
    selectionMock.current = {
      ...selectionMock.current,
      accounts: ["nic", "gitslice"],
      memberships: [...selectionMock.current.memberships, { account: "gitslice", kind: "organization", role: "owner" }]
    };
    routerMock.params = { account: "gitslice" };
    const api = makeSlicePagesApi();
    api.listSlices = vi.fn().mockResolvedValue({ slices: [], accountKind: "organization" });
    api.getAccountProfile = vi.fn().mockResolvedValue({
      account: "gitslice",
      kind: "organization",
      displayName: "Gitslice",
      description: "Slices of a source graph.",
      website: "https://gitslice.io"
    });
    api.updateAccountProfile = vi.fn().mockResolvedValue({
      account: "gitslice",
      kind: "organization",
      displayName: "Gitslice HQ",
      description: "Slices of a source graph.",
      website: "https://gitslice.io"
    });
    apiMock.current = api;
    renderSliceRoute(<AccountPage />);

    expect(await screen.findByRole("heading", { name: "Gitslice" })).toBeInTheDocument();
    expect(screen.getByText("Slices of a source graph.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "gitslice.io" })).toHaveAttribute("rel", "noopener noreferrer nofollow ugc");

    fireEvent.click(screen.getByRole("button", { name: "Edit profile" }));
    const form = await screen.findByRole("form", { name: "Edit profile" });
    fireEvent.change(within(form).getByLabelText("Display name"), { target: { value: "Gitslice HQ" } });
    fireEvent.click(within(form).getByRole("button", { name: "Save profile" }));
    await waitFor(() =>
      expect(api.updateAccountProfile).toHaveBeenCalledWith({
        account: "gitslice",
        description: "Slices of a source graph.",
        displayName: "Gitslice HQ",
        website: "https://gitslice.io"
      })
    );
    expect(await screen.findByRole("heading", { name: "Gitslice HQ" })).toBeInTheDocument();
  });

  it("uploads and removes an account's picture, and shows it at its new address at once", async () => {
    routerMock.params = { account: "nic" };
    const api = makeSlicePagesApi();
    api.listSlices = vi.fn().mockResolvedValue({ slices: [], accountKind: "personal" });
    api.getAccountProfile = vi.fn().mockResolvedValue({ account: "nic", kind: "personal" });
    api.setAccountAvatar = vi
      .fn()
      .mockResolvedValueOnce({ account: "nic", kind: "personal", avatarVersion: "0123abcd0123abcd" })
      .mockResolvedValueOnce({ account: "nic", kind: "personal", avatarVersion: "" });
    apiMock.current = api;
    const { container } = renderSliceRoute(<AccountPage />);

    // Before an upload, the generated picture.
    await waitFor(() => expect(container.querySelector('img[src="/avatars/nic.png?v=v2"]')).not.toBeNull());
    // The profile header shows it large (80px from sm up, 64px on phones).
    expect(container.querySelector('img[src="/avatars/nic.png?v=v2"]')).toHaveClass("size-16", "sm:size-20");
    fireEvent.click(await screen.findByRole("button", { name: "Edit profile" }));
    const form = await screen.findByRole("form", { name: "Edit profile" });
    expect(within(form).queryByRole("button", { name: "Remove picture" })).toBeNull();

    // Not a picture: refused before uploading.
    const input = within(form).getByLabelText("Picture file");
    fireEvent.change(input, { target: { files: [new File(["<svg/>"], "x.svg", { type: "image/svg+xml" })] } });
    expect(await within(form).findByText("Choose a PNG, JPEG, GIF or WebP picture.")).toBeInTheDocument();
    expect(api.setAccountAvatar).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { files: [new File([new Uint8Array([137, 80, 78, 71])], "me.png", { type: "image/png" })] } });
    await waitFor(() =>
      expect(api.setAccountAvatar).toHaveBeenCalledWith({ account: "nic", image: new Uint8Array([137, 80, 78, 71]) })
    );
    // Every avatar of the account switches to the uploaded picture.
    await waitFor(() => expect(container.querySelectorAll('img[src="/avatars/nic.png?v=0123abcd0123abcd"]').length).toBeGreaterThanOrEqual(2));
    expect(container.querySelector('img[src="/avatars/nic.png?v=v2"]')).toBeNull();

    fireEvent.click(within(form).getByRole("button", { name: "Remove picture" }));
    await waitFor(() => expect(api.setAccountAvatar).toHaveBeenLastCalledWith({ account: "nic", image: undefined }));
    await waitFor(() => expect(container.querySelector('img[src="/avatars/nic.png?v=v2"]')).not.toBeNull());
  });

  it("lists your organizations on Overview and your agents and CI runners in their tabs on your own page", async () => {
    authMock.current = { isLoaded: true, isSignedIn: true };
    selectionMock.current = {
      ...selectionMock.current,
      accounts: ["nic", "gitslice", "heibot"],
      memberships: [
        ...selectionMock.current.memberships,
        { account: "gitslice", kind: "organization", role: "owner" },
        { account: "heibot", kind: "agent", role: "owner" }
      ]
    };
    routerMock.params = { account: "nic" };
    const api = makeSlicePagesApi();
    api.listSlices = vi.fn().mockResolvedValue({ slices: [], accountKind: "personal" });
    api.getAccountProfile = vi.fn().mockResolvedValue({ account: "nic", kind: "personal" });
    api.listOwnedAgents = vi.fn().mockResolvedValue({
      agents: [{ account: "heibot", agentDisplayName: "hei", agentSubjectId: "agent_1", claimedAt: "2026-09-30T02:01:48Z" }]
    });
    api.getAccountRunnerPool = vi.fn().mockResolvedValue({ account: "nic", runnerIds: [], runnerNames: [] });
    api.listRunners = vi.fn().mockResolvedValue({
      runners: [{ id: "r1", account: "nic", name: "mac-ci", runtime: "container", version: "0.4.34", status: "online", mine: true }]
    });
    apiMock.current = api;
    renderSliceRoute(<AccountPage />);

    const orgs = await screen.findByRole("region", { name: "Organizations" });
    expect(within(orgs).getByRole("link", { name: /gitslice/ })).toBeInTheDocument();
    expect(within(orgs).getByText("owner")).toBeInTheDocument();
    expect(within(orgs).getByRole("link", { name: "New organization" })).toBeInTheDocument();
    // Agents and runners stay tucked in their dedicated tabs instead of crowding Overview.
    expect(screen.queryByRole("region", { name: "Your agents" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Registered runners" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: "Agents" }));
    expect(routerMock.navigate).toHaveBeenCalledWith({
      params: { account: "nic" },
      replace: true,
      search: { tab: "agents" },
      to: "/accounts/$account"
    });
    const agents = await screen.findByRole("region", { name: "Your agents" });
    expect(within(agents).getByText("hei")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: "Runners" }));
    expect(routerMock.navigate).toHaveBeenCalledWith({
      params: { account: "nic" },
      replace: true,
      search: { tab: "runners" },
      to: "/accounts/$account"
    });
    expect(await screen.findByRole("region", { name: "Default runner pool" })).toBeInTheDocument();
    const registered = await screen.findByRole("region", { name: "Registered runners" });
    expect(within(registered).getByText("mac-ci")).toBeInTheDocument();
  });

  it("does not offer to edit someone else's profile", async () => {
    routerMock.params = { account: "stranger" };
    const api = makeSlicePagesApi();
    api.listSlices = vi.fn().mockResolvedValue({ slices: [], accountKind: "personal" });
    api.getAccountProfile = vi.fn().mockResolvedValue({ account: "stranger", kind: "personal" });
    apiMock.current = api;
    renderSliceRoute(<AccountPage />);

    expect(await screen.findByText(/Personal/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit profile" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "People" })).not.toBeInTheDocument();
  });

  it("lists an account's slices on its page", async () => {
    routerMock.params = { account: "gitslice" };
    const api = makeSlicePagesApi();
    api.listSlices = vi.fn().mockResolvedValue({
      slices: [
        { id: "s1", ref: { account: "gitslice", slice: "gitslice" }, definition: { includedPaths: ["/gitslice/gitslice"], visibility: "public" } },
        { id: "s2", ref: { account: "gitslice", slice: "docs" }, definition: { includedPaths: ["/gitslice/docs"], visibility: "public" } }
      ]
    });
    apiMock.current = api;
    renderSliceRoute(<AccountPage />);

    expect(await screen.findByText("docs")).toBeInTheDocument();
    expect(api.listSlices).toHaveBeenCalledWith(expect.objectContaining({ account: "gitslice" }));
    expect(screen.getByRole("heading", { name: "gitslice" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "About Slices" })).toBeInTheDocument();
    expect(screen.getByText("Public slice views owned by gitslice.")).toBeInTheDocument();
    expectHealthy(consoleError);
  });

  it("features the home monorepo above slice views and sorts the views as the viewer picks", async () => {
    routerMock.params = { account: "sunny" };
    const api = makeSlicePagesApi();
    const slice = (name: string, path: string, createdAt: string, lastActivityAt: string) => ({
      id: name,
      ref: { account: "sunny", slice: name },
      definition: { includedPaths: [path], visibility: "public" },
      createdAt,
      lastActivityAt
    });
    api.listSlices = vi.fn().mockResolvedValue({
      slices: [
        slice("botparley", "/sunny/botparley", "2026-10-01T00:00:00Z", "2026-10-30T00:00:00Z"),
        slice("home", "/sunny", "2026-09-01T00:00:00Z", "2026-09-02T00:00:00Z"),
        slice("rental-price", "/sunny/pricing-service", "2026-10-20T00:00:00Z", "2026-10-21T00:00:00Z")
      ]
    });
    apiMock.current = api;
    renderSliceRoute(<AccountPage />);

    await screen.findByText("botparley");
    const monorepo = screen.getByRole("region", { name: "Monorepo" });
    expect(within(monorepo).getByRole("link", { name: "Browse //sunny" })).toBeInTheDocument();
    expect(within(monorepo).getByRole("link", { name: "Folder policy" })).toBeInTheDocument();
    expect(within(monorepo).getByRole("button", { name: "About Monorepo" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Slices" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "About Slices" })).toBeInTheDocument();

    const names = () =>
      screen
        .getAllByRole("listitem")
        .map((item) => item.querySelector("span span span")?.textContent)
        .filter((name) => ["home", "botparley", "rental-price"].includes(name ?? ""));
    expect(names()).toEqual(["botparley", "rental-price"]);

    chooseSelectOption(screen.getByLabelText("Sort"), "newest");
    await waitFor(() => expect(names()).toEqual(["rental-price", "botparley"]));
    expect(api.listSlices).toHaveBeenCalledWith(expect.objectContaining({ account: "sunny", sort: "newest" }));
    chooseSelectOption(screen.getByLabelText("Sort"), "active");
    await waitFor(() => expect(names()).toEqual(["botparley", "rental-price"]));
    expect(api.listSlices).toHaveBeenCalledWith(expect.objectContaining({ account: "sunny", sort: "active" }));
    expect(window.localStorage.getItem("gitslice.sliceSort")).toBe("active");
    window.localStorage.removeItem("gitslice.sliceSort");
  });

  it("paginates server-sorted slices without fetching every page upfront", async () => {
    routerMock.params = { account: "big" };
    window.localStorage.setItem("gitslice.sliceSort", "newest");
    const api = makeSlicePagesApi();
    api.listSlices = vi.fn().mockImplementation(async (req: { cursor?: string; sort?: string }) => {
      if (req.sort !== "newest") {
        return {
          slices: [{ id: "b", ref: { account: "big", slice: "bravo" }, definition: { visibility: "public" }, createdAt: "2026-02-01T00:00:00Z" }],
          nextCursor: "v1|0|1|bravo"
        };
      }
      if (!req.cursor) {
        return {
          slices: [{ id: "b", ref: { account: "big", slice: "bravo" }, definition: { visibility: "public" }, createdAt: "2026-02-01T00:00:00Z" }],
          nextCursor: "v1|0|1|bravo"
        };
      }
      return {
        slices: [{ id: "a", ref: { account: "big", slice: "alpha" }, definition: { visibility: "public" }, createdAt: "2026-01-01T00:00:00Z" }]
      };
    });
    apiMock.current = api;
    renderSliceRoute(<AccountPage />);

    expect(await screen.findByText("bravo")).toBeInTheDocument();
    await waitFor(() =>
      expect(api.listSlices).toHaveBeenCalledWith(expect.objectContaining({ account: "big", cursor: "", sort: "newest" }))
    );
    expect(screen.queryByText("alpha")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect(await screen.findByText("alpha")).toBeInTheDocument();
    expect(api.listSlices).toHaveBeenLastCalledWith(
      expect.objectContaining({ account: "big", cursor: "v1|0|1|bravo", sort: "newest" })
    );
    expect(screen.queryByRole("button", { name: "Show more" })).not.toBeInTheDocument();
    window.localStorage.removeItem("gitslice.sliceSort");
  });

  it("pages through a long list of slices", async () => {
    routerMock.params = { account: "big" };
    const api = makeSlicePagesApi();
    api.listSlices = vi
      .fn()
      .mockResolvedValueOnce({
        slices: [{ id: "a", ref: { account: "big", slice: "alpha" }, definition: { visibility: "public" } }],
        nextCursor: "alpha"
      })
      .mockResolvedValueOnce({
        slices: [{ id: "b", ref: { account: "big", slice: "bravo" }, definition: { visibility: "public" } }]
      });
    apiMock.current = api;
    renderSliceRoute(<AccountPage />);

    expect(await screen.findByText("alpha")).toBeInTheDocument();
    expect(screen.queryByText("bravo")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect(await screen.findByText("bravo")).toBeInTheDocument();
    expect(api.listSlices).toHaveBeenLastCalledWith(expect.objectContaining({ cursor: "alpha" }));
    expect(screen.queryByRole("button", { name: "Show more" })).not.toBeInTheDocument();
  });

  it("does not retry an answer that will not change", async () => {
    routerMock.params = { account: "gitslice" };
    const api = makeSlicePagesApi();
    api.listSlices = vi.fn().mockRejectedValue(new RpcError(401, { code: "unauthenticated", message: "missing subject" }));
    apiMock.current = api;
    renderSliceRoute(<AccountPage />);

    expect(await screen.findByText("Could not load slices")).toBeInTheDocument();
    expect(api.listSlices).toHaveBeenCalledTimes(1);
  });

  it("says when the account does not exist", async () => {
    routerMock.params = { account: "ghost" };
    const api = makeSlicePagesApi();
    api.listSlices = vi.fn().mockRejectedValue(new RpcError(404, { code: 5, message: "not found" }));
    apiMock.current = api;
    renderSliceRoute(<AccountPage />);

    expect(await screen.findByText("No such account")).toBeInTheDocument();
    expect(api.listSlices).toHaveBeenCalledTimes(1);
  });

  it("tells a member of an organization that its page shows everything to them", async () => {
    selectionMock.current = {
      ...selectionMock.current,
      accounts: ["nic", "acme"],
      memberships: [...selectionMock.current.memberships, { account: "acme", kind: "organization", role: "writer" }]
    };
    routerMock.params = { account: "acme" };
    const api = makeSlicePagesApi();
    api.listSlices = vi.fn().mockResolvedValue({ slices: [] });
    apiMock.current = api;
    renderSliceRoute(<AccountPage />);

    expect(await screen.findByText(/Others see only public slices\./)).toBeInTheDocument();
  });

  it("lets an organization owner manage its people", async () => {
    selectionMock.current = {
      ...selectionMock.current,
      accounts: ["nic", "gitslice"],
      memberships: [...selectionMock.current.memberships, { account: "gitslice", kind: "organization", role: "owner" }]
    };
    routerMock.params = { account: "gitslice" };
    const api = makeSlicePagesApi();
    api.listSlices = vi.fn().mockResolvedValue({ slices: [], accountKind: "organization" });
    api.listAccountMembers = vi.fn().mockResolvedValue({
      account: "gitslice",
      kind: "organization",
      members: [
        { username: "nic", subjectId: "user_1", role: "owner" },
        { username: "gitslice-mirror", subjectId: "agent_2", role: "writer" }
      ]
    });
    api.setAccountMember = vi.fn().mockResolvedValue({});
    api.removeAccountMember = vi.fn().mockResolvedValue({});
    api.inviteAccountMember = vi.fn().mockResolvedValue({});
    api.cancelAccountInvitation = vi.fn().mockResolvedValue({});
    api.listAccountInvitations = vi.fn().mockResolvedValue({
      invitations: [{ account: "gitslice", username: "pending-pat", role: "reader", invitedBy: "nic" }]
    });
    apiMock.current = api;
    renderSliceRoute(<AccountPage />);

    fireEvent.click(await screen.findByRole("tab", { name: "People" }));
    const people = await screen.findByRole("region", { name: "People" });
    expect(await within(people).findByText("gitslice-mirror")).toBeInTheDocument();
    expect(screen.getByText(/Organization · you are an owner/)).toBeInTheDocument();

    // Last owner cannot be demoted or removed in the menu.
    fireEvent.click(within(people).getByRole("button", { name: "Role and actions for nic" }));
    expect(screen.getByRole("menuitem", { name: /Remove/i })).toBeDisabled();
    expect(screen.getByRole("menuitemradio", { name: /admin/i })).toBeDisabled();
    fireEvent.keyDown(document, { key: "Escape" });

    fireEvent.click(within(people).getByRole("button", { name: "Role and actions for gitslice-mirror" }));
    fireEvent.click(screen.getByRole("menuitemradio", { name: /reader/i }));
    await waitFor(() =>
      expect(api.setAccountMember).toHaveBeenCalledWith({ account: "gitslice", role: "reader", username: "gitslice-mirror" })
    );

    fireEvent.click(within(people).getByRole("button", { name: "Role and actions for gitslice-mirror" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Remove" }));
    const removeDialog = await screen.findByRole("dialog");
    fireEvent.click(within(removeDialog).getByRole("button", { name: "Remove member" }));
    await waitFor(() => expect(api.removeAccountMember).toHaveBeenCalledWith({ account: "gitslice", username: "gitslice-mirror" }));

    // New people are invited, not added.
    fireEvent.change(within(people).getByPlaceholderText("username"), { target: { value: "@alice" } });
    fireEvent.click(within(people).getByRole("button", { name: "Invite" }));
    await waitFor(() =>
      expect(api.inviteAccountMember).toHaveBeenLastCalledWith({ account: "gitslice", role: "reader", username: "alice" })
    );
    expect(await within(people).findByText("pending-pat")).toBeInTheDocument();
    fireEvent.click(within(people).getByRole("button", { name: "Cancel invitation" }));
    await waitFor(() =>
      expect(api.cancelAccountInvitation).toHaveBeenCalledWith({ account: "gitslice", username: "pending-pat" })
    );
  });

  it("shows a reader the people but not the controls", async () => {
    selectionMock.current = {
      ...selectionMock.current,
      accounts: ["nic", "acme"],
      memberships: [...selectionMock.current.memberships, { account: "acme", kind: "organization", role: "reader" }]
    };
    routerMock.params = { account: "acme" };
    const api = makeSlicePagesApi();
    api.listSlices = vi.fn().mockResolvedValue({ slices: [], accountKind: "organization" });
    api.listAccountMembers = vi.fn().mockResolvedValue({ members: [{ username: "boss", role: "owner" }] });
    apiMock.current = api;
    renderSliceRoute(<AccountPage />);

    fireEvent.click(await screen.findByRole("tab", { name: "People" }));
    const people = await screen.findByRole("region", { name: "People" });
    expect(await within(people).findByText("boss")).toBeInTheDocument();
    expect(within(people).queryByRole("button", { name: "Remove" })).not.toBeInTheDocument();
    expect(within(people).queryByPlaceholderText("username")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "New slice" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Runners" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Secrets" })).not.toBeInTheDocument();
  });

  it("unifies Secrets into the account tab bar for admins and keeps New slice in Overview", async () => {
    selectionMock.current = {
      ...selectionMock.current,
      accounts: ["nic", "gitslice"],
      activeAccount: "gitslice",
      memberships: [...selectionMock.current.memberships, { account: "gitslice", kind: "organization", role: "owner" }]
    };
    routerMock.params = { account: "gitslice" };
    const api = makeSlicePagesApi();
    api.listSlices = vi.fn().mockResolvedValue({
      slices: [
        { id: "home", ref: { account: "gitslice", slice: "home" }, definition: { includedPaths: ["/gitslice"], visibility: "private" } },
        { id: "web", ref: { account: "gitslice", slice: "web" }, definition: { includedPaths: ["/gitslice/web"], visibility: "public" } }
      ],
      accountKind: "organization"
    });
    api.listSecrets = vi.fn().mockResolvedValue({ secrets: [] });
    apiMock.current = api;
    renderSliceRoute(<AccountPage />);

    expect(await screen.findByText("web")).toBeInTheDocument();
    // Breadcrumb is omitted because the top bar and account header already show the active account.
    expect(screen.queryByRole("navigation", { name: "Breadcrumb" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "New slice" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Secrets" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: "Secrets" }));
    expect(routerMock.navigate).toHaveBeenCalledWith({
      params: { account: "gitslice" },
      replace: true,
      search: { tab: "secrets" },
      to: "/accounts/$account"
    });
    expect(await screen.findByRole("heading", { name: "Secrets" })).toBeInTheDocument();
    expect(api.listSecrets).toHaveBeenCalledWith({ account: "gitslice" });
  });

  it("lets an account owner create groups, manage members, and delete a group", async () => {
    selectionMock.current = {
      ...selectionMock.current,
      accounts: ["nic", "gitslice"],
      memberships: [...selectionMock.current.memberships, { account: "gitslice", kind: "organization", role: "owner" }]
    };
    routerMock.params = { account: "gitslice" };
    const api = makeSlicePagesApi();
    api.listSlices = vi.fn().mockResolvedValue({ slices: [], accountKind: "organization" });
    api.listGroups = vi.fn().mockResolvedValue({
      account: "gitslice",
      groups: [
        {
          id: "grp_1",
          account: "gitslice",
          name: "prod-vm-runners",
          handle: "@gitslice/prod-vm-runners",
          description: "VM deploy agents",
          memberCount: 1,
          members: [
            {
              username: "gitslice-prod-vm-deployer",
              subjectId: "agent_49",
              displayName: "Gitslice Prod VM Deployer",
              kind: "agent"
            }
          ]
        }
      ]
    });
    api.listAccountMembers = vi.fn().mockResolvedValue({
      account: "gitslice",
      kind: "organization",
      members: [
        { username: "bob", subjectId: "user_2", role: "writer" },
        { username: "gitslice-prod-vm-deployer", subjectId: "agent_49", role: "writer" }
      ]
    });
    api.createGroup = vi.fn().mockResolvedValue({ name: "reviewers", handle: "@gitslice/reviewers" });
    api.addGroupMember = vi.fn().mockResolvedValue({});
    api.removeGroupMember = vi.fn().mockResolvedValue({});
    api.deleteGroup = vi.fn().mockResolvedValue({});
    apiMock.current = api;
    renderSliceRoute(<AccountPage />);

    fireEvent.click(await screen.findByRole("tab", { name: "Groups" }));
    const groups = await screen.findByRole("region", { name: "Groups" });
    expect(await within(groups).findByText("@gitslice/prod-vm-runners")).toBeInTheDocument();
    expect(within(groups).getByText("gitslice-prod-vm-deployer")).toBeInTheDocument();
    expect(within(groups).getByText("agent")).toBeInTheDocument();

    // About Groups popover links directly to /doc/concepts#groups.
    expect(within(groups).getByRole("link", { name: /Learn more/, hidden: true })).toHaveAttribute(
      "href",
      "/doc/concepts#groups"
    );

    // Quick-add chip lists org members not already in the group.
    const quickAddBob = await within(groups).findByRole("button", { name: "+ bob" });
    fireEvent.click(quickAddBob);
    await waitFor(() =>
      expect(api.addGroupMember).toHaveBeenCalledWith({
        account: "gitslice",
        name: "prod-vm-runners",
        username: "bob"
      })
    );

    // Create a group (accepts full @account/name input and strips the prefix).
    fireEvent.click(within(groups).getByRole("button", { name: "New group" }));
    fireEvent.change(within(groups).getByPlaceholderText("reviewers"), {
      target: { value: "@gitslice/reviewers" }
    });
    fireEvent.change(within(groups).getByPlaceholderText("Code reviewers and approvers"), {
      target: { value: "Code reviewers" }
    });
    fireEvent.click(within(groups).getByRole("button", { name: "Create group" }));
    await waitFor(() =>
      expect(api.createGroup).toHaveBeenCalledWith({
        account: "gitslice",
        name: "reviewers",
        description: "Code reviewers"
      })
    );

    // Add a member (strips leading @).
    fireEvent.change(within(groups).getByLabelText("Add member to @gitslice/prod-vm-runners"), {
      target: { value: "@alice" }
    });
    fireEvent.click(within(groups).getByRole("button", { name: "Add member" }));
    await waitFor(() =>
      expect(api.addGroupMember).toHaveBeenCalledWith({
        account: "gitslice",
        name: "prod-vm-runners",
        username: "alice"
      })
    );

    // Remove an existing member.
    fireEvent.click(
      within(groups).getByRole("button", { name: "Remove gitslice-prod-vm-deployer from @gitslice/prod-vm-runners" })
    );
    await waitFor(() =>
      expect(api.removeGroupMember).toHaveBeenCalledWith({
        account: "gitslice",
        name: "prod-vm-runners",
        username: "gitslice-prod-vm-deployer"
      })
    );

    // Delete group requires confirmation dialog.
    fireEvent.click(within(groups).getByRole("button", { name: "Delete @gitslice/prod-vm-runners" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete group" }));
    await waitFor(() =>
      expect(api.deleteGroup).toHaveBeenCalledWith({
        account: "gitslice",
        name: "prod-vm-runners"
      })
    );
  });

  it("shows a reader the groups read-only without edit controls", async () => {
    selectionMock.current = {
      ...selectionMock.current,
      accounts: ["nic", "acme"],
      memberships: [...selectionMock.current.memberships, { account: "acme", kind: "organization", role: "reader" }]
    };
    routerMock.params = { account: "acme" };
    const api = makeSlicePagesApi();
    api.listSlices = vi.fn().mockResolvedValue({ slices: [], accountKind: "organization" });
    api.listGroups = vi.fn().mockResolvedValue({
      account: "acme",
      groups: [
        {
          id: "grp_2",
          account: "acme",
          name: "qa",
          handle: "@acme/qa",
          memberCount: 1,
          members: [{ username: "pat", subjectId: "user_2", kind: "person" }]
        }
      ]
    });
    apiMock.current = api;
    renderSliceRoute(<AccountPage />);

    fireEvent.click(await screen.findByRole("tab", { name: "Groups" }));
    const groups = await screen.findByRole("region", { name: "Groups" });
    expect(await within(groups).findByText("@acme/qa")).toBeInTheDocument();
    expect(within(groups).getByText("pat")).toBeInTheDocument();
    expect(within(groups).queryByRole("button", { name: "New group" })).not.toBeInTheDocument();
    expect(within(groups).queryByRole("button", { name: "Create group" })).not.toBeInTheDocument();
    expect(within(groups).queryByRole("button", { name: "Add member" })).not.toBeInTheDocument();
    expect(within(groups).queryByRole("button", { name: /Remove/ })).not.toBeInTheDocument();
    expect(within(groups).queryByRole("button", { name: /Delete/ })).not.toBeInTheDocument();
  });

  it("says when an account has no public slices", async () => {
    routerMock.params = { account: "quiet" };
    const api = makeSlicePagesApi();
    api.listSlices = vi.fn().mockResolvedValue({ slices: [] });
    apiMock.current = api;
    renderSliceRoute(<AccountPage />);

    expect(await screen.findByText("No public slices")).toBeInTheDocument();
  });

  it("shows slice descriptions on slice items when present", async () => {
    routerMock.params = { account: "gitslice" };
    const api = makeSlicePagesApi();
    api.listSlices = vi.fn().mockResolvedValue({
      accountKind: "organization",
      slices: [
        {
          id: "slice_web",
          ref: { account: "gitslice", slice: "web" },
          description: "TanStack Start web app, docs, and blog for gitslice.io",
          definition: { includedPaths: ["/gitslice/web"], visibility: "public" },
          lastActivityAt: "2026-12-13T08:00:00Z"
        },
        {
          id: "slice_blank",
          ref: { account: "gitslice", slice: "scratch" },
          description: "   ",
          definition: { includedPaths: ["/gitslice/scratch"], visibility: "private" }
        }
      ]
    });
    apiMock.current = api;
    renderSliceRoute(<AccountPage />);

    expect(await screen.findByText("TanStack Start web app, docs, and blog for gitslice.io")).toBeInTheDocument();
    expect(screen.getByText("//gitslice/web")).toBeInTheDocument();
    expect(screen.getByText("scratch")).toBeInTheDocument();
  });
});
