import "@testing-library/jest-dom/vitest";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  getSlice: vi.fn(),
  listIssues: vi.fn(),
  createIssue: vi.fn()
}));

const routerState = vi.hoisted(() => ({
  search: {} as { status?: "closed" | "all"; label?: string; q?: string },
  navigate: vi.fn()
}));

vi.mock("@clerk/tanstack-react-start", () => ({
  useAuth: () => ({ isLoaded: true, isSignedIn: true, getToken: vi.fn() })
}));
vi.mock("../api/useApi", () => ({ useApi: () => api }));
vi.mock("../state/selection", () => ({ useSelection: () => ({ accounts: ["gitslice"] }) }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to, ...rest }: { children: ReactNode; to: string }) => (
    <a {...(rest as Record<string, unknown>)} href={to}>
      {children}
    </a>
  ),
  useParams: () => ({ account: "gitslice", slice: "gitslice" }),
  useSearch: () => routerState.search,
  useNavigate: () => routerState.navigate
}));

import { SliceIssuesPage } from "./SliceIssuesPage";

afterEach(() => {
  cleanup();
  routerState.search = {};
  vi.clearAllMocks();
});

describe("SliceIssuesPage", () => {
  it("lists issues with labels, linked changesets, slice nav bar, inline status select, and creates a new issue", async () => {
    api.getSlice.mockResolvedValue({
      id: "sl_1",
      ref: { account: "gitslice", slice: "gitslice" },
      visibility: "public"
    });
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
          ...(next.q ? { q: next.q } : {})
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
    expect(screen.getByRole("heading", { level: 1, name: "gitslice:gitslice Issues" })).toBeInTheDocument();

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
    api.getSlice.mockResolvedValue({
      id: "sl_1",
      ref: { account: "gitslice", slice: "gitslice" },
      visibility: "public"
    });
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
});
