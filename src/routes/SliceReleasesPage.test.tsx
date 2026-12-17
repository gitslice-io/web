import "@testing-library/jest-dom/vitest";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  getSlice: vi.fn(),
  listReleases: vi.fn(),
  listTags: vi.fn(),
  createTag: vi.fn()
}));

const auth = vi.hoisted(() => ({
  isLoaded: true,
  isSignedIn: false,
  getToken: vi.fn()
}));

const selection = vi.hoisted(() => ({
  accounts: [] as string[]
}));

const routerState = vi.hoisted(() => ({
  search: {} as { view?: "tags" },
  navigate: vi.fn()
}));

vi.mock("@clerk/tanstack-react-start", () => ({
  useAuth: () => auth
}));
vi.mock("../api/useApi", () => ({ useApi: () => api }));
vi.mock("../state/selection", () => ({ useSelection: () => selection }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({
    children,
    params,
    search,
    to,
    ...rest
  }: {
    children: ReactNode;
    params?: { account?: string; slice?: string };
    search?: { at?: string };
    to: string;
  }) => (
    <a
      {...(rest as Record<string, unknown>)}
      href={`${to.replace("$account", params?.account ?? "").replace("$slice", params?.slice ?? "")}${search?.at ? `?at=${search.at}` : ""}`}
    >
      {children}
    </a>
  ),
  useNavigate: () => routerState.navigate,
  useParams: () => ({ account: "gitslice", slice: "gitslice" }),
  useSearch: () => routerState.search
}));

import { SliceReleasesPage } from "./SliceReleasesPage";

beforeEach(() => {
  auth.isLoaded = true;
  auth.isSignedIn = false;
  selection.accounts = [];
  routerState.search = {};
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("SliceReleasesPage", () => {
  it("shows releases, Latest badge, downloadable assets with SHA-256, and decluttered header without git clone hint", async () => {
    api.getSlice.mockResolvedValue({
      id: "sl_1",
      ref: { account: "gitslice", slice: "gitslice" },
      visibility: "public"
    });
    api.listReleases.mockResolvedValue({
      releases: [
        {
          id: "rel_1",
          tagName: "v1.0.0",
          title: "v1.0.0 — General Availability",
          body: "First stable release!",
          authorUsername: "alice",
          publishedAt: "2026-12-07T18:00:00Z",
          assets: [
            {
              id: "ras_1",
              name: "gs-linux-amd64.tar.gz",
              sizeBytes: "1048576",
              sha256: "abcdef1234567890",
              downloadCount: "12",
              downloadUrl: "/v1/releases/rel_1/assets/gs-linux-amd64.tar.gz"
            }
          ]
        }
      ]
    });

    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <SliceReleasesPage />
      </QueryClientProvider>
    );

    expect(await screen.findByText("v1.0.0 — General Availability")).toBeInTheDocument();
    expect(screen.getByText("Latest")).toBeInTheDocument();
    expect(screen.getByText("gs-linux-amd64.tar.gz")).toBeInTheDocument();
    expect(screen.getByText("1.00 MB")).toBeInTheDocument();
    expect(screen.queryByText(/git clone/i)).toBeNull();
    expect(screen.getByText(/Releases package release notes and binary assets/i)).toBeInTheDocument();

    // Header declutter: breadcrumb avoids repeating Releases while keeping accessible h1.
    const breadcrumb = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(within(breadcrumb).queryByText("Releases")).toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: "gitslice/gitslice Releases & Tags" })).toBeInTheDocument();
  });

  it("switches to Tags view, lists tags with links to browse commits, and lets writers create a tag", async () => {
    auth.isSignedIn = true;
    selection.accounts = ["gitslice"];
    const commitId = "sha256:0981ca7be4206ee191ef6d1aa91bec60687821f765af7814d5e401dc32b13d97";

    api.getSlice.mockResolvedValue({
      id: "sl_1",
      ref: { account: "gitslice", slice: "gitslice" },
      visibility: "public"
    });
    api.listReleases.mockResolvedValue({ releases: [] });
    api.listTags.mockResolvedValue({
      tags: [
        {
          slice: { account: "gitslice", slice: "gitslice" },
          name: "v1.0.0",
          commitId,
          message: "Initial release tag",
          createdBy: "alice",
          createdAt: "2026-12-07T18:00:00Z"
        }
      ]
    });
    api.createTag.mockResolvedValue({
      slice: { account: "gitslice", slice: "gitslice" },
      name: "v1.1.0",
      commitId,
      message: "Patch release"
    });

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const renderPage = () => (
      <QueryClientProvider client={queryClient}>
        <SliceReleasesPage />
      </QueryClientProvider>
    );
    const view = render(renderPage());
    routerState.navigate.mockImplementation((opts: { search?: { view?: "tags" } }) => {
      routerState.search = opts.search?.view === "tags" ? { view: "tags" } : {};
      view.rerender(renderPage());
    });

    const viewSwitcher = await screen.findByRole("group", { name: "Releases and tags view" });
    const tagsTab = within(viewSwitcher).getByRole("button", { name: /Tags/i });
    fireEvent.click(tagsTab);

    expect(tagsTab).toHaveAttribute("aria-pressed", "true");
    expect(await screen.findByText(/Tags are lightweight version pointers/i)).toBeInTheDocument();

    const tagLink = await screen.findByRole("link", { name: "v1.0.0" });
    expect(tagLink).toHaveAttribute("href", `/slices/gitslice/gitslice?at=${commitId}`);
    expect(screen.getByText("Initial release tag")).toBeInTheDocument();

    // Writer sees "New tag" CTA and can create a lightweight tag.
    fireEvent.click(screen.getByRole("button", { name: "New tag" }));
    fireEvent.change(await screen.findByLabelText("Tag name"), { target: { value: "v1.1.0" } });
    fireEvent.change(screen.getByLabelText("Tag message"), { target: { value: "Patch release" } });
    fireEvent.click(screen.getByRole("button", { name: "Create tag" }));

    await waitFor(() =>
      expect(api.createTag).toHaveBeenCalledWith({
        slice: { account: "gitslice", slice: "gitslice" },
        name: "v1.1.0",
        message: "Patch release"
      })
    );
  });
});
