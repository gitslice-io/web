import "@testing-library/jest-dom/vitest";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ listChangesets: vi.fn(), listSlices: vi.fn(), listSharedSlices: vi.fn(), resolveSlice: vi.fn() }));
const router = vi.hoisted(() => ({
  navigate: vi.fn(),
  search: { slice: "gitslice/gitslice" } as Record<string, unknown>
}));

const auth = vi.hoisted(() => ({ isLoaded: true, isSignedIn: false }));
const selection = vi.hoisted(() => ({
  current: { accounts: [] as string[], activeAccount: "", account: "" }
}));

vi.mock("@clerk/tanstack-react-start", () => ({
  useAuth: () => auth
}));
vi.mock("../api/useApi", () => ({ useApi: () => api }));
vi.mock("../state/selection", () => ({ useSelection: () => selection.current }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({
    children,
    params,
    search,
    to,
    ...rest
  }: {
    children: ReactNode;
    params?: { id?: string; account?: string };
    search?: Record<string, string | undefined>;
    to: string;
  }) => {
    let href = to
      .replace("$id", params?.id ?? "")
      .replace("$account", params?.account ?? "");
    if (search) {
      const qs = new URLSearchParams();
      for (const [k, v] of Object.entries(search)) {
        if (v) qs.set(k, v);
      }
      const query = qs.toString();
      if (query) href = `${href}?${query}`;
    }
    return (
      <a {...(rest as Record<string, unknown>)} href={href}>
        {children}
      </a>
    );
  },
  useNavigate: () => router.navigate,
  useSearch: () => router.search
}));

import { ChangesetsPage } from "./ChangesetsPage";

const openStatuses = ["draft", "open", "published", "pending_publish"];

function renderPage() {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ChangesetsPage />
    </QueryClientProvider>
  );
}

// The search a navigate call asked for, given the address it is applied to.
function navigatedSearch(call: number, replace: boolean, from: Record<string, unknown> = router.search) {
  const { search, replace: replaced, to } = router.navigate.mock.calls[call][0];
  expect(replaced).toBe(replace);
  expect(to).toBe("/changesets");
  return search(from) as Record<string, unknown>;
}

beforeEach(() => {
  api.resolveSlice.mockResolvedValue({ ref: { account: "gitslice", slice: "gitslice" } });
  api.listSharedSlices.mockResolvedValue({ slices: [] });
  auth.isLoaded = true;
  auth.isSignedIn = false;
  selection.current = { accounts: [], activeAccount: "", account: "" };
  router.search = { slice: "gitslice/gitslice" };
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function chooseStatus(trigger: HTMLElement, label: string) {
  fireEvent.click(trigger);
  fireEvent.click(screen.getByRole("option", { name: label }));
}

describe("changesets list", () => {
  it("names each changeset's author, linked to their profile, in the Author column and under the title on narrow screens", async () => {
    api.listChangesets.mockResolvedValue({
      changesets: [
        { id: "cs_0123456789abcdef", number: 1, title: "web: first", author: "sunny", status: "submitted" },
        { id: "cs_fedcba9876543210", number: 2, title: "web: second", author: "user_ext_7cac3e86bbbe5541", status: "draft" }
      ]
    });
    renderPage();

    const first = (await screen.findByText("web: first")).closest("tr") as HTMLElement;
    // Both places link to the profile: the md-and-up column and the
    // below-md line under the title (CSS shows one of them).
    const links = within(first).getAllByRole("link", { name: "sunny" });
    expect(links).toHaveLength(2);
    links.forEach((link) => expect(link).toHaveAttribute("href", "/accounts/sunny"));
    expect(first.querySelector("td:first-child .md\\:hidden")).toHaveTextContent(/^by\s*sunny$/);

    // An author the server could not name is shown as it came, without a link.
    const second = screen.getByText("web: second").closest("tr") as HTMLElement;
    expect(within(second).getAllByText("user_ext_7cac3e86bbbe5541")).toHaveLength(2);
    expect(within(second).queryByRole("link", { name: "user_ext_7cac3e86bbbe5541" })).toBeNull();
  });

  it("starts with the open changesets and pages through the rest with Show more", async () => {
    api.listChangesets
      .mockResolvedValueOnce({ changesets: [{ id: "cs_aaaaaaaaaaaaaaaa", title: "newer", status: "draft" }], nextPageToken: "t1" })
      .mockResolvedValueOnce({ changesets: [{ id: "cs_bbbbbbbbbbbbbbbb", title: "older", status: "draft" }] });
    renderPage();

    expect(await screen.findByText("newer")).toBeInTheDocument();
    expect(api.listChangesets).toHaveBeenCalledTimes(1);
    expect(api.listChangesets.mock.calls[0][0]).toEqual({
      authoringSlice: { account: "gitslice", slice: "gitslice" },
      summary: true,
      limit: 50,
      statuses: openStatuses
    });
    expect(screen.getByRole("combobox", { name: "Status" })).toHaveAttribute("data-value", "open");
    expect(screen.getByText("1 changeset so far")).toBeInTheDocument();

    // Header declutter: slice-scoped breadcrumb avoids repeating Changesets, while keeping accessible h1.
    const breadcrumb = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(within(breadcrumb).queryByText("Changesets")).toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: "gitslice/gitslice Changesets" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect(await screen.findByText("older")).toBeInTheDocument();
    expect(api.listChangesets.mock.calls[1][0]).toEqual(expect.objectContaining({ pageToken: "t1", statuses: openStatuses }));
    // Both pages, in the server's order, and nothing further to ask for.
    expect(screen.getAllByRole("row").slice(1).map((row) => row.textContent)).toEqual([
      expect.stringContaining("newer"),
      expect.stringContaining("older")
    ]);
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
    expect(screen.getByText("2 changesets")).toBeInTheDocument();
  });

  it("writes the status selection and the typed search to the address, leaving the defaults out of it", async () => {
    api.listChangesets.mockResolvedValue({ changesets: [{ id: "cs_aaaaaaaaaaaaaaaa", title: "one", status: "draft" }] });
    renderPage();
    await screen.findByText("one");

    const statusSelect = screen.getByRole("combobox", { name: "Status" });
    chooseStatus(statusSelect, "Landed");
    // Choosing a status adds a history entry, so Back returns to the one before.
    expect(navigatedSearch(0, false)).toEqual({ slice: "gitslice/gitslice", status: "landed", q: undefined });
    chooseStatus(statusSelect, "All");
    expect(navigatedSearch(1, false)).toEqual({ slice: "gitslice/gitslice", status: "all", q: undefined });

    // Typing waits a moment, and then asks once.
    const box = screen.getByRole("searchbox", { name: "Search changesets" });
    router.navigate.mockClear();
    fireEvent.change(box, { target: { value: "b" } });
    fireEvent.change(box, { target: { value: "blame author:sunny" } });
    expect(router.navigate).not.toHaveBeenCalled();
    await waitFor(() => expect(router.navigate).toHaveBeenCalledTimes(1));
    // Typing refines the entry you are on.
    expect(navigatedSearch(0, true)).toEqual({ slice: "gitslice/gitslice", status: undefined, q: "blame author:sunny" });

    // Open is the default, so it is not in the address.
    cleanup();
    router.navigate.mockClear();
    router.search = { slice: "gitslice/gitslice", status: "landed" };
    renderPage();
    await screen.findByText("one");
    chooseStatus(screen.getByRole("combobox", { name: "Status" }), "Open");
    expect(navigatedSearch(0, false)).toEqual({
      slice: "gitslice/gitslice",
      status: undefined,
      q: undefined
    });
  });

  it("lists what the address asks for, and offers every changeset when nothing matches", async () => {
    router.search = { slice: "gitslice/gitslice", status: "landed", q: "fix author:Sunny" };
    api.listChangesets.mockResolvedValue({ changesets: [] });
    renderPage();

    expect(await screen.findByText("No changesets match.")).toBeInTheDocument();
    expect(api.listChangesets.mock.calls[0][0]).toEqual({
      authoringSlice: { account: "gitslice", slice: "gitslice" },
      summary: true,
      limit: 50,
      statuses: ["submitted", "merged"],
      query: "fix",
      author: "sunny"
    });
    expect(screen.getByRole("combobox", { name: "Status" })).toHaveAttribute("data-value", "landed");
    expect(screen.getByRole("searchbox", { name: "Search changesets" })).toHaveValue("fix author:Sunny");

    fireEvent.click(screen.getByRole("button", { name: "Show all changesets" }));
    expect(navigatedSearch(0, false)).toEqual({ slice: "gitslice/gitslice", status: "all", q: undefined });
  });

  it("says a slice with no changesets has none yet, not that nothing matches", async () => {
    api.listChangesets.mockResolvedValue({ changesets: [] });
    renderPage();
    expect(await screen.findByText("No changesets for this slice yet.")).toBeInTheDocument();
  });

  it("keeps the list when loading more fails", async () => {
    api.listChangesets
      .mockResolvedValueOnce({ changesets: [{ id: "cs_aaaaaaaaaaaaaaaa", title: "kept", status: "draft" }], nextPageToken: "t1" })
      .mockRejectedValueOnce(new Error("network down"));
    renderPage();
    await screen.findByText("kept");

    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect(await screen.findByText("Could not load more changesets")).toBeInTheDocument();
    expect(screen.getByText("kept")).toBeInTheDocument();
  });

  it("shows CI/approval readiness, timestamps, touched area, truthful Merge, and toggleable quick triage filters without All open", async () => {
    auth.isSignedIn = true;
    selection.current = { accounts: ["gitslice"], activeAccount: "gitslice", account: "gitslice" };
    api.listChangesets.mockResolvedValue({
      changesets: [
        {
          id: "cs_1111111111111111",
          title: "treestore: propagate rename errors",
          author: "jrepp",
          status: "draft",
          currentPatchsetNumber: 2,
          authoringSlice: { account: "gitslice", slice: "gitslice" },
          affectedPaths: [
            "/gitslice/src/core/treestore/rename.go",
            "/gitslice/src/core/treestore/rename_test.go"
          ],
          updatedAt: new Date(Date.now() - 10 * 60_000).toISOString(),
          approvalStatus: {
            satisfied: true,
            requirements: [{ kind: "slice_approvals", satisfied: true, required: 1, current: 1 }]
          },
          checkSummary: { total: 4, passed: 4, requiredTotal: 4, requiredPassed: 4 }
        },
        {
          id: "cs_2222222222222222",
          title: "runner: fix timeout",
          author: "alice",
          status: "draft",
          authoringSlice: { account: "gitslice", slice: "gitslice" },
          affectedPaths: ["/gitslice/src/cli/internal/runnerd/run.go"],
          updatedAt: new Date(Date.now() - 2 * 60 * 60_000).toISOString(),
          approvalStatus: {
            satisfied: false,
            requirements: [{ kind: "slice_approvals", satisfied: false, required: 1, current: 0 }]
          },
          checkSummary: { total: 4, passed: 3, failed: 1, requiredTotal: 4, requiredPassed: 3, requiredFailed: 1 }
        }
      ]
    });

    renderPage();

    const readyRow = (await screen.findByText("treestore: propagate rename errors")).closest("tr") as HTMLElement;
    // Open tab omits the redundant Draft badge.
    expect(within(readyRow).queryByText("Draft")).toBeNull();
    expect(within(readyRow).getAllByText("4/4 CI").length).toBeGreaterThanOrEqual(1);
    expect(within(readyRow).getAllByText("Approved 1/1").length).toBeGreaterThanOrEqual(1);
    expect(within(readyRow).getAllByText("v2").length).toBeGreaterThanOrEqual(1);
    expect(within(readyRow).getByText("core/treestore · 2 files")).toBeInTheDocument();
    expect(within(readyRow).getAllByText("10m ago").length).toBeGreaterThanOrEqual(1);
    const readySubmitButtons = within(readyRow).getAllByRole("button", { name: "Submit" });
    expect(readySubmitButtons.every((btn) => !btn.hasAttribute("disabled"))).toBe(true);

    const failingRow = screen.getByText("runner: fix timeout").closest("tr") as HTMLElement;
    expect(within(failingRow).getAllByText("1/4 CI failed").length).toBeGreaterThanOrEqual(1);
    expect(within(failingRow).getAllByText("Needs approval").length).toBeGreaterThanOrEqual(1);
    // Only the desktop disabled Submit button renders when blocked; mobile hides it.
    const failingSubmitButtons = within(failingRow).getAllByRole("button", { name: "Submit" });
    expect(failingSubmitButtons).toHaveLength(1);
    expect(failingSubmitButtons[0]).toBeDisabled();

    // Quick triage chips drop the redundant "All open" pill and toggle cleanly on click.
    const triageGroup = screen.getByRole("group", { name: "Quick triage filters" });
    expect(within(triageGroup).queryByRole("button", { name: /All open/i })).toBeNull();

    const failingChip = within(triageGroup).getByRole("button", { name: /Failing CI/i });
    fireEvent.click(failingChip);
    expect(failingChip).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByText("treestore: propagate rename errors")).toBeNull();
    expect(screen.getByText("runner: fix timeout")).toBeInTheDocument();
    expect(screen.getByText("1 of 2 changesets")).toBeInTheDocument();

    // Clicking the active chip again clears it back to all open changesets.
    fireEvent.click(failingChip);
    expect(failingChip).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByText("treestore: propagate rename errors")).toBeInTheDocument();
    expect(screen.getByText("runner: fix timeout")).toBeInTheDocument();
    expect(screen.getByText("2 changesets")).toBeInTheDocument();

    // Switching to another chip and using the subtle Clear button resets to all open changesets.
    fireEvent.click(within(triageGroup).getByRole("button", { name: /Ready to submit/i }));
    expect(screen.getByText("treestore: propagate rename errors")).toBeInTheDocument();
    expect(screen.queryByText("runner: fix timeout")).toBeNull();

    fireEvent.click(within(triageGroup).getByRole("button", { name: "Clear" }));
    expect(screen.getByText("treestore: propagate rename errors")).toBeInTheDocument();
    expect(screen.getByText("runner: fix timeout")).toBeInTheDocument();
  });

  it("offers Submit only on changesets the shared writer can submit", async () => {
    auth.isSignedIn = true;
    selection.current = { accounts: ["nic"], activeAccount: "nic", account: "nic" };
    const ref = { account: "gitslice", slice: "gitslice" };
    api.listSharedSlices.mockResolvedValue({ slices: [{ role: "writer", slice: { ref } }] });
    api.listChangesets.mockResolvedValue({
      changesets: ["nic", "alice"].map((author) => ({
        id: "cs_" + author, author, authoringSlice: ref, title: author + " work", status: "draft"
      }))
    });
    renderPage();
    const own = (await screen.findByText("nic work")).closest("tr")!;
    const other = screen.getByText("alice work").closest("tr")!;
    await waitFor(() => expect(within(own).getAllByRole("button", { name: "Submit" }).length).toBeGreaterThan(0));
    expect(within(other).queryByRole("button", { name: "Submit" })).toBeNull();
  });

  it("omits the actions column and Submit for an archived slice", async () => {
    auth.isSignedIn = true;
    selection.current = { accounts: ["gitslice"], activeAccount: "gitslice", account: "gitslice" };
    const ref = { account: "gitslice", slice: "gitslice" };
    api.resolveSlice.mockResolvedValue({ ref, archived: true });
    api.listChangesets.mockResolvedValue({
      changesets: [{ id: "cs_archived", author: "alice", authoringSlice: ref, title: "Old work", status: "draft" }]
    });
    renderPage();
    await screen.findByText("Old work");
    expect(screen.queryByRole("columnheader", { name: "Actions" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Submit" })).toBeNull();
  });

  it("lists cross-account changesets on top-level /changesets and filters by account, slice, and author", async () => {
    auth.isSignedIn = true;
    selection.current = { accounts: ["gitslice", "okou-ai"], activeAccount: "gitslice", account: "nic" };
    router.search = {};
    api.listChangesets.mockResolvedValue({
      changesets: [
        {
          id: "cs_1111111111111111",
          title: "okou: migrate codeintel",
          author: "anti-agent",
          authoringSlice: { account: "okou-ai", slice: "okou" },
          status: "draft"
        },
        {
          id: "cs_2222222222222222",
          title: "web: improve empty state",
          author: "alice",
          authoringSlice: { account: "gitslice", slice: "web" },
          status: "draft"
        }
      ]
    });

    renderPage();

    expect(await screen.findByText("okou: migrate codeintel")).toBeInTheDocument();
    expect(screen.getByText("web: improve empty state")).toBeInTheDocument();
    expect(api.listChangesets).toHaveBeenCalledWith({
      allAccessible: true,
      summary: true,
      limit: 50,
      statuses: openStatuses
    });

    // Clicking a row's full account/slice badge filters directly to that slice.
    const okouRow = screen.getByText("okou: migrate codeintel").closest("tr") as HTMLElement;
    const sliceBadge = within(okouRow).getByRole("button", { name: "okou-ai/okou" });
    fireEvent.click(sliceBadge);
    expect(navigatedSearch(0, false, {})).toEqual({ slice: "okou-ai/okou" });

    // Choosing an account from the toolbar Account filter updates ?account=.
    const accountSelect = screen.getByRole("combobox", { name: "Account" });
    expect(accountSelect).toHaveAttribute("data-value", "");
    fireEvent.click(accountSelect);
    fireEvent.click(screen.getByRole("option", { name: "okou-ai" }));
    expect(navigatedSearch(1, false, {})).toEqual({ account: "okou-ai" });

    // Choosing an author from the toolbar Author filter updates ?author=.
    const authorSelect = screen.getByRole("combobox", { name: "Author" });
    fireEvent.click(authorSelect);
    fireEvent.click(screen.getByRole("option", { name: "anti-agent" }));
    expect(navigatedSearch(2, false, {})).toEqual({ author: "anti-agent" });
  });

  it("aggregates all slices in an account when viewing <account>/home Changesets and supports exact home filtering", async () => {
    auth.isSignedIn = true;
    selection.current = { accounts: ["acme"], activeAccount: "acme", account: "nic" };
    router.search = { slice: "acme/home" };
    api.resolveSlice.mockResolvedValue({ ref: { account: "acme", slice: "home" } });
    api.listSlices.mockResolvedValue({
      slices: [
        { id: "slice_home", ref: { account: "acme", slice: "home" } },
        { id: "slice_1", ref: { account: "acme", slice: "checkout" } },
        { id: "slice_2", ref: { account: "acme", slice: "web" } }
      ]
    });
    api.listChangesets.mockResolvedValue({
      changesets: [
        {
          id: "cs_3333333333333333",
          title: "checkout: fix rounding",
          author: "alice",
          authoringSlice: { account: "acme", slice: "checkout" },
          status: "draft"
        }
      ]
    });

    renderPage();

    expect(await screen.findByText("checkout: fix rounding")).toBeInTheDocument();
    expect(api.listChangesets).toHaveBeenCalledWith({
      account: "acme",
      summary: true,
      limit: 50,
      statuses: openStatuses
    });

    // Concise slice badge shown inside <account>/home aggregated view.
    const row = screen.getByText("checkout: fix rounding").closest("tr") as HTMLElement;
    expect(within(row).getByRole("button", { name: "checkout" })).toBeInTheDocument();

    // Selecting "home only" sets ?slice=acme/home&exact=true.
    const sliceSelect = screen.getByRole("combobox", { name: "Slice" });
    fireEvent.click(sliceSelect);
    fireEvent.click(screen.getByRole("option", { name: "home only" }));
    expect(navigatedSearch(0, false, { slice: "acme/home" })).toEqual({ slice: "acme/home", exact: true });
  });

  it("lists only home-slice changesets when ?slice=<account>/home&exact=true", async () => {
    auth.isSignedIn = true;
    selection.current = { accounts: ["acme"], activeAccount: "acme", account: "nic" };
    router.search = { slice: "acme/home", exact: true };
    api.resolveSlice.mockResolvedValue({ ref: { account: "acme", slice: "home" } });
    api.listSlices.mockResolvedValue({
      slices: [{ id: "slice_home", ref: { account: "acme", slice: "home" } }]
    });
    api.listChangesets.mockResolvedValue({ changesets: [] });

    renderPage();

    expect(await screen.findByText("No changesets for this slice yet.")).toBeInTheDocument();
    expect(api.listChangesets).toHaveBeenCalledWith({
      authoringSlice: { account: "acme", slice: "home" },
      summary: true,
      limit: 50,
      statuses: openStatuses
    });
  });

  it("passes ?account= and ?author= to ListChangesets in the top-level inbox", async () => {
    auth.isSignedIn = true;
    selection.current = { accounts: ["acme", "other"], activeAccount: "acme", account: "nic" };
    router.search = { account: "other", author: "anti-agent" };
    api.listSlices.mockResolvedValue({
      slices: [{ id: "slice_1", ref: { account: "other", slice: "web" } }]
    });
    api.listChangesets.mockResolvedValue({ changesets: [] });

    renderPage();

    expect(await screen.findByText("No changesets match.")).toBeInTheDocument();
    expect(api.listChangesets).toHaveBeenCalledWith({
      account: "other",
      summary: true,
      limit: 50,
      statuses: openStatuses,
      author: "anti-agent"
    });
  });

  it("shows empty inbox onboarding with /connect/github link when signed-in user has zero open changesets", async () => {
    auth.isSignedIn = true;
    selection.current = { accounts: ["acme"], activeAccount: "acme", account: "acme" };
    router.search = {};
    api.listChangesets.mockResolvedValue({ changesets: [] });

    renderPage();

    expect(await screen.findByText("No open changesets across your accounts.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Connect GitHub" })).toHaveAttribute(
      "href",
      "/connect/github"
    );
  });

  it("falls back to MissingSliceState when signed out and ?slice= is omitted", () => {
    auth.isSignedIn = false;
    router.search = {};

    renderPage();

    expect(screen.getByText("Open a slice first")).toBeInTheDocument();
    expect(api.listSlices).not.toHaveBeenCalled();
    expect(api.listChangesets).not.toHaveBeenCalled();
  });
});
