import "@testing-library/jest-dom/vitest";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  getSlice: vi.fn(),
  resolveSlice: vi.fn(),
  listSlices: vi.fn(),
  listIssues: vi.fn(),
  createIssue: vi.fn()
}));

const routerState = vi.hoisted(() => ({
  params: { account: "gitslice", slice: "gitslice" },
  search: {} as { status?: "closed" | "all"; label?: string; q?: string; exact?: true },
  navigate: vi.fn()
}));

vi.mock("@clerk/tanstack-react-start", () => ({
  useAuth: () => ({ isLoaded: true, isSignedIn: true, getToken: vi.fn() })
}));
vi.mock("../api/useApi", () => ({ useApi: () => api }));
vi.mock("../state/selection", () => ({ useSelection: () => ({ accounts: ["gitslice"] }) }));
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
      for (const [key, value] of Object.entries(params)) {
        href = href.replace(`$${key}`, value);
      }
    }
    return (
      <a {...(rest as Record<string, unknown>)} href={href}>
        {children}
      </a>
    );
  },
  useParams: () => routerState.params,
  useSearch: () => routerState.search,
  useNavigate: () => routerState.navigate
}));

import { SliceIssuesPage } from "./SliceIssuesPage";

afterEach(() => {
  cleanup();
  routerState.params = { account: "gitslice", slice: "gitslice" };
  routerState.search = {};
  routerState.navigate.mockReset();
  vi.clearAllMocks();
});

describe("SliceIssuesPage", () => {
  it("lists issues with labels, linked changesets, slice nav bar, inline status select, and creates a new issue", async () => {
    api.resolveSlice.mockResolvedValue({
      id: "sl_1",
      ref: { account: "gitslice", slice: "gitslice" },
      visibility: "public"
    });
    api.listSlices.mockResolvedValue({ slices: [] });
    api.listIssues.mockResolvedValue({
      openCount: 1,
      closedCount: 2,
      issues: [
        {
          id: "iss_1",
          number: "42",
          title: "Fix inline diff comments",
          status: "open",
          authorUsername: "alice",
          labels: ["bug", "ui"],
          commentCount: 3,
          linkedChangesets: [
            { changesetId: "cs_1234567890", handle: "1234567890", title: "Fix it", status: "draft", relation: "fixes" }
          ]
        }
      ]
    });
    api.createIssue.mockResolvedValue({ id: "iss_2", number: "43", title: "Add dark mode" });

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const renderPage = () => (
      <QueryClientProvider client={queryClient}>
        <SliceIssuesPage />
      </QueryClientProvider>
    );

    const view = render(renderPage());
    routerState.navigate.mockImplementation((opts: { search?: (prev: typeof routerState.search) => typeof routerState.search }) => {
      if (typeof opts.search === "function") {
        const next = opts.search(routerState.search);
        routerState.search = {
          ...(next.status ? { status: next.status } : {}),
          ...(next.label ? { label: next.label } : {}),
          ...(next.q ? { q: next.q } : {}),
          ...(next.exact ? { exact: true } : {})
        };
        view.rerender(renderPage());
      }
    });

    expect(await screen.findByText("Fix inline diff comments")).toBeInTheDocument();
    expect(screen.getByText("#42")).toBeInTheDocument();
    expect(screen.getByText("3 comments")).toBeInTheDocument();
    expect(screen.getByText("1234567890")).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Slice navigation" })).toBeInTheDocument();

    // Header declutter: breadcrumb avoids repeating Issues while keeping an accessible h1.
    const breadcrumb = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(within(breadcrumb).queryByText("Issues")).toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: "gitslice/gitslice Issues" })).toBeInTheDocument();

    // Inline status dropdown updates URL search params (pushing history so Back returns here).
    const statusSelect = screen.getByRole("combobox", { name: "Issue status" });
    expect(statusSelect.tagName).toBe("BUTTON");
    expect(statusSelect).toHaveAttribute("data-value", "open");
    fireEvent.click(statusSelect);
    fireEvent.click(screen.getByRole("option", { name: /Closed/ }));
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(routerState.navigate).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "/slices/$account/$slice/issues",
        params: { account: "gitslice", slice: "gitslice" },
        replace: false
      })
    );
    expect(routerState.search).toEqual({ status: "closed" });
    expect(statusSelect).toHaveAttribute("data-value", "closed");
    await waitFor(() =>
      expect(api.listIssues).toHaveBeenCalledWith(
        expect.objectContaining({
          slice: { account: "gitslice", slice: "gitslice" },
          status: "closed"
        })
      )
    );

    // Typing search text replaces the current history entry.
    fireEvent.change(screen.getByRole("searchbox", { name: "Search issues" }), {
      target: { value: "diff" }
    });
    expect(routerState.navigate).toHaveBeenLastCalledWith(
      expect.objectContaining({ replace: true })
    );
    expect(routerState.search).toEqual({ status: "closed", q: "diff" });

    fireEvent.click(screen.getByRole("button", { name: "New issue" }));
    fireEvent.change(screen.getByLabelText("Issue title"), { target: { value: "Add dark mode" } });
    fireEvent.change(screen.getByLabelText("Labels"), { target: { value: "enhancement, ui" } });
    fireEvent.click(screen.getByRole("button", { name: "Create issue" }));

    await waitFor(() =>
      expect(api.createIssue).toHaveBeenCalledWith(
        expect.objectContaining({
          slice: { account: "gitslice", slice: "gitslice" },
          title: "Add dark mode",
          labels: ["enhancement", "ui"]
        })
      )
    );
  });

  it("restores closed status, label, and search query from URL search params on back navigation", async () => {
    routerState.search = { status: "closed", label: "bug", q: "diff" };
    api.resolveSlice.mockResolvedValue({
      id: "sl_1",
      ref: { account: "gitslice", slice: "gitslice" },
      visibility: "public"
    });
    api.listSlices.mockResolvedValue({ slices: [] });
    api.listIssues.mockResolvedValue({
      openCount: 0,
      closedCount: 1,
      issues: [
        {
          id: "iss_9",
          number: "9",
          title: "Closed diff bug",
          status: "closed",
          authorUsername: "alice",
          labels: ["bug"]
        }
      ]
    });

    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <SliceIssuesPage />
      </QueryClientProvider>
    );

    expect(await screen.findByText("Closed diff bug")).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Issue status" })).toHaveAttribute("data-value", "closed");
    expect(screen.getByRole("searchbox", { name: "Search issues" })).toHaveValue("diff");
    expect(screen.getByRole("button", { name: /Clear label: bug/ })).toBeInTheDocument();
    expect(api.listIssues).toHaveBeenCalledWith(
      expect.objectContaining({
        slice: { account: "gitslice", slice: "gitslice" },
        status: "closed",
        label: "bug",
        query: "diff"
      })
    );
  });

  it("aggregates issues across all account slices on <account>/home/issues, links to each issue's slice, and supports filtering to a slice or home only", async () => {
    routerState.params = { account: "gitslice", slice: "home" };
    api.resolveSlice.mockResolvedValue({
      id: "sl_home",
      ref: { account: "gitslice", slice: "home" },
      visibility: "public"
    });
    api.listSlices.mockResolvedValue({
      slices: [
        { id: "sl_home", ref: { account: "gitslice", slice: "home" } },
        { id: "sl_web", ref: { account: "gitslice", slice: "web" } },
        { id: "sl_src", ref: { account: "gitslice", slice: "gitslice" } }
      ]
    });
    api.listIssues.mockResolvedValue({
      openCount: 2,
      closedCount: 1,
      issues: [
        {
          id: "iss_web_1",
          number: "7",
          slice: { account: "gitslice", slice: "web" },
          title: "Aggregate home issues in UI",
          status: "open",
          authorUsername: "alice",
          labels: ["ui"]
        },
        {
          id: "iss_home_1",
          number: "1",
          slice: { account: "gitslice", slice: "home" },
          title: "Root monorepo checklist",
          status: "open",
          authorUsername: "bob"
        }
      ]
    });

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const renderPage = () => (
      <QueryClientProvider client={queryClient}>
        <SliceIssuesPage />
      </QueryClientProvider>
    );
    const view = render(renderPage());
    routerState.navigate.mockImplementation(
      (opts: {
        params?: { account: string; slice: string };
        search?: (prev: typeof routerState.search) => typeof routerState.search;
      }) => {
        if (opts.params) {
          routerState.params = opts.params;
        }
        if (typeof opts.search === "function") {
          const next = opts.search(routerState.search);
          routerState.search = {
            ...(next.status ? { status: next.status } : {}),
            ...(next.label ? { label: next.label } : {}),
            ...(next.q ? { q: next.q } : {}),
            ...(next.exact ? { exact: true } : {})
          };
        }
        view.rerender(renderPage());
      }
    );

    expect(await screen.findByText("Aggregate home issues in UI")).toBeInTheDocument();
    expect(screen.getByText("Root monorepo checklist")).toBeInTheDocument();

    // Aggregated home view sends account-only ListIssues (no slice).
    expect(api.listIssues).toHaveBeenCalledWith(
      expect.objectContaining({
        account: "gitslice",
        status: "open"
      })
    );
    expect(api.listIssues.mock.calls[0]?.[0]).not.toHaveProperty("slice");

    // Each issue link points to its own slice, not always home.
    expect(screen.getByRole("link", { name: "Aggregate home issues in UI" })).toHaveAttribute(
      "href",
      "/slices/gitslice/web/issues/7"
    );
    expect(screen.getByRole("link", { name: "Root monorepo checklist" })).toHaveAttribute(
      "href",
      "/slices/gitslice/home/issues/1"
    );

    // Slice dropdown defaults to All slices in gitslice and offers child slices + home only.
    const sliceSelect = await screen.findByRole("combobox", { name: "Filter by slice" });
    expect(sliceSelect).toHaveAttribute("data-value", "");
    fireEvent.click(sliceSelect);
    expect(screen.getByRole("option", { name: "All slices in gitslice" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "web" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "gitslice" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("option", { name: "home only" }));

    expect(routerState.params).toEqual({ account: "gitslice", slice: "home" });
    expect(routerState.search).toEqual({ exact: true });

    await waitFor(() =>
      expect(api.listIssues).toHaveBeenLastCalledWith(
        expect.objectContaining({
          slice: { account: "gitslice", slice: "home" },
          status: "open"
        })
      )
    );
  });

  it("navigates to a child slice when clicking an issue's slice badge on <account>/home/issues", async () => {
    routerState.params = { account: "gitslice", slice: "home" };
    api.resolveSlice.mockResolvedValue({
      id: "sl_home",
      ref: { account: "gitslice", slice: "home" },
      visibility: "public"
    });
    api.listSlices.mockResolvedValue({
      slices: [
        { id: "sl_home", ref: { account: "gitslice", slice: "home" } },
        { id: "sl_web", ref: { account: "gitslice", slice: "web" } }
      ]
    });
    api.listIssues.mockResolvedValue({
      openCount: 1,
      closedCount: 0,
      issues: [
        {
          id: "iss_web_2",
          number: "12",
          slice: { account: "gitslice", slice: "web" },
          title: "Badge click test",
          status: "open",
          authorUsername: "alice"
        }
      ]
    });

    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <SliceIssuesPage />
      </QueryClientProvider>
    );

    expect(await screen.findByText("Badge click test")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "web" }));

    expect(routerState.navigate).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "/slices/$account/$slice/issues",
        params: { account: "gitslice", slice: "web" }
      })
    );
  });
});
