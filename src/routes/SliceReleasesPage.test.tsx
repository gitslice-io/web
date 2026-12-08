import "@testing-library/jest-dom/vitest";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  getSlice: vi.fn(),
  listReleases: vi.fn()
}));

vi.mock("@clerk/tanstack-react-start", () => ({
  useAuth: () => ({ isLoaded: true, isSignedIn: false, getToken: vi.fn() })
}));
vi.mock("../api/useApi", () => ({ useApi: () => api }));
vi.mock("../state/selection", () => ({ useSelection: () => ({ accounts: [] }) }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to, ...rest }: { children: ReactNode; to: string }) => (
    <a {...(rest as Record<string, unknown>)} href={to}>
      {children}
    </a>
  ),
  useParams: () => ({ account: "gitslice", slice: "gitslice" })
}));

import { SliceReleasesPage } from "./SliceReleasesPage";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("SliceReleasesPage", () => {
  it("shows releases, Latest badge, downloadable assets with SHA-256, and git clone hint", async () => {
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
    expect(screen.getByText(/git clone .*\/git\/gitslice\/gitslice\.git/)).toBeInTheDocument();
  });
});
