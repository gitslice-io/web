import "@testing-library/jest-dom/vitest";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  resolveSlice: vi.fn(),
  getIssue: vi.fn(),
  listIssueComments: vi.fn(),
  createIssueComment: vi.fn(),
  updateIssue: vi.fn()
}));
const routerState = vi.hoisted(() => ({
  params: { account: "acme", slice: "app", number: "7" }
}));

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    children,
    to,
    params,
    ...rest
  }: {
    children: ReactNode;
    to: string;
    params?: Record<string, string>;
  }) => {
    let href = to;
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        href = href.replace(`$${k}`, v);
      }
    }
    return (
      <a {...(rest as Record<string, unknown>)} href={href}>
        {children}
      </a>
    );
  },
  useParams: () => routerState.params
}));
vi.mock("../api/useApi", () => ({ useApi: () => api }));
vi.mock("../auth/AppAuthProvider", () => ({
  useAppAuth: () => ({ isLoaded: true, isSignedIn: true })
}));
vi.mock("../components/LiveEventsProvider", () => ({
  useWatchScope: vi.fn()
}));
vi.mock("../state/selection", () => ({
  useSelection: () => ({
    account: "alice",
    accounts: ["alice"],
    memberships: [{ account: "acme", kind: "organization", role: "owner" }]
  })
}));
vi.mock("../components/slices/SliceTabHeader", () => ({
  SliceTabHeader: () => <nav aria-label="Slice navigation">Slice nav</nav>
}));

import { SliceIssueDetailPage } from "./SliceIssueDetailPage";

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } }
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <SliceIssueDetailPage />
    </QueryClientProvider>
  );
}

afterEach(() => {
  cleanup();
  routerState.params = { account: "acme", slice: "app", number: "7" };
  vi.clearAllMocks();
});

describe("SliceIssueDetailPage", () => {
  it("shows an error notice for invalid issue numbers", () => {
    api.resolveSlice.mockResolvedValue({
      id: "sl_1",
      ref: { account: "acme", slice: "app" }
    });
    routerState.params = { account: "acme", slice: "app", number: "not-a-number" };
    renderPage();

    expect(screen.getByText("Invalid issue number")).toBeInTheDocument();
    expect(api.getIssue).not.toHaveBeenCalled();
  });

  it("renders issue details, comments, linked changesets, and supports commenting, editing metadata, and closing", async () => {
    api.resolveSlice.mockResolvedValue({
      id: "sl_1",
      ref: { account: "acme", slice: "app" },
      viewerRole: "owner"
    });
    api.getIssue.mockResolvedValue({
      id: "iss_7",
      number: "7",
      title: "Fix mobile popover bounds",
      body: "Ensure Floating UI popovers clamp inside narrow viewports.",
      status: "open",
      authorUsername: "alice",
      labels: ["bug", "mobile"],
      assignees: ["bob"],
      linkedChangesets: [
        {
          changesetId: "cs_abcdef12",
          handle: "abcdef12",
          title: "Clamp mobile popover",
          status: "draft",
          relation: "fixes"
        }
      ],
      createdAt: "2026-12-29T10:00:00Z"
    });
    api.listIssueComments.mockResolvedValue({
      comments: [
        {
          id: "ic_1",
          authorUsername: "bob",
          body: "Reproduced on Pixel 7.",
          createdAt: "2026-12-29T11:00:00Z"
        }
      ]
    });
    api.createIssueComment.mockResolvedValue({});
    api.updateIssue.mockResolvedValue({});

    renderPage();

    expect(await screen.findByText("Fix mobile popover bounds")).toBeInTheDocument();
    expect(screen.getByText("Reproduced on Pixel 7.")).toBeInTheDocument();
    expect(screen.getByText("bug")).toBeInTheDocument();
    expect(screen.getByText("abcdef12")).toBeInTheDocument();

    // Post a comment
    fireEvent.change(screen.getByLabelText("Leave a comment"), {
      target: { value: "Adding Playwright bounds assertions." }
    });
    fireEvent.click(screen.getByRole("button", { name: "Comment" }));
    await waitFor(() => {
      expect(api.createIssueComment).toHaveBeenCalledWith({
        slice: { account: "acme", slice: "app" },
        number: "7",
        body: "Adding Playwright bounds assertions."
      });
    });

    // Edit labels and assignees
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByLabelText("Labels"), {
      target: { value: "bug, e2e" }
    });
    fireEvent.change(screen.getByLabelText("Assignees"), {
      target: { value: "@alice, bob" }
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(api.updateIssue).toHaveBeenCalledWith({
        slice: { account: "acme", slice: "app" },
        number: "7",
        status: undefined,
        updateLabels: true,
        labels: ["bug", "e2e"],
        updateAssignees: true,
        assignees: ["alice", "bob"]
      });
    });

    // Close issue
    fireEvent.click(screen.getByRole("button", { name: "Close issue" }));
    await waitFor(() => {
      expect(api.updateIssue).toHaveBeenCalledWith(
        expect.objectContaining({
          slice: { account: "acme", slice: "app" },
          number: "7",
          status: "closed"
        })
      );
    });
  });

  it("renders auto-closed changeset banner for closed issues", async () => {
    api.resolveSlice.mockResolvedValue({
      id: "sl_1",
      ref: { account: "acme", slice: "app" },
      viewerRole: "reader"
    });
    api.getIssue.mockResolvedValue({
      id: "iss_8",
      number: "8",
      title: "Closed issue",
      body: "",
      status: "closed",
      authorUsername: "carol",
      closedByChangesetId: "cs_9999",
      closedByChangesetHandle: "9999"
    });
    api.listIssueComments.mockResolvedValue({ comments: [] });

    renderPage();

    expect(await screen.findByText(/Closed automatically by changeset/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "9999" })).toHaveAttribute("href", "/cs/9999");
  });
});
