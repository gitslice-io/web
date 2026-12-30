import "@testing-library/jest-dom/vitest";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  reconcileSliceGitMirror: vi.fn(),
  pushSliceGitMirror: vi.fn()
}));

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to, ...rest }: { children: ReactNode; to: string }) => (
    <a {...(rest as Record<string, unknown>)} href={to}>
      {children}
    </a>
  )
}));
vi.mock("../../api/useApi", () => ({ useApi: () => api }));

import { MirrorReconciliation } from "./MirrorReconciliation";

function renderReconciliation(props?: { compact?: boolean; paused?: boolean }) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } }
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MirrorReconciliation
        compact={props?.compact}
        paused={props?.paused}
        slice={{ account: "acme", slice: "app" }}
      />
    </QueryClientProvider>
  );
}

afterEach(() => {
  cleanup();
  api.reconcileSliceGitMirror.mockReset();
  api.pushSliceGitMirror.mockReset();
  vi.clearAllMocks();
});

describe("MirrorReconciliation", () => {
  it("compares diverged trees and applies marker commit reconciliation when trees match", async () => {
    api.reconcileSliceGitMirror
      .mockResolvedValueOnce({
        url: "https://github.com/acme/app.git",
        branch: "main",
        state: "diverged",
        remoteCommits: 2,
        remoteHead: "aaaa111122223333",
        nativeCommit: "bbbb444455556666",
        treesMatch: true,
        previewId: "prev_1"
      })
      .mockResolvedValueOnce({
        markerCommit: "cccc777788889999",
        treesMatch: true
      });

    renderReconciliation();
    fireEvent.click(screen.getByRole("button", { name: "Compare files" }));

    expect(await screen.findByText("Files match")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reconcile mirror" }));

    await waitFor(() => {
      expect(api.reconcileSliceGitMirror).toHaveBeenLastCalledWith({
        slice: { account: "acme", slice: "app" },
        apply: true,
        previewId: "prev_1"
      });
    });
    expect(await screen.findByRole("status")).toHaveTextContent(/Added commit/i);
  });

  it("handles differing trees with overwrite confirmation dialog in full settings mode", async () => {
    api.reconcileSliceGitMirror
      .mockResolvedValueOnce({
        url: "https://github.com/acme/app.git",
        branch: "main",
        state: "history_rewritten",
        lastPushedCommit: "1111222233334444",
        remoteHead: "aaaa111122223333",
        nativeCommit: "bbbb444455556666",
        treesMatch: false,
        overwritePreviewId: "ow_prev_1"
      })
      .mockResolvedValueOnce({
        markerCommit: "dddd999988887777",
        treesMatch: false
      });

    renderReconciliation({ compact: false });
    fireEvent.click(screen.getByRole("button", { name: "Compare files" }));

    expect(await screen.findByText("Files differ")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Overwrite remote files…" }));
    expect(
      await screen.findByText("Overwrite remote files to match Gitslice?")
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Overwrite remote files" }));
    await waitFor(() => {
      expect(api.reconcileSliceGitMirror).toHaveBeenLastCalledWith({
        slice: { account: "acme", slice: "app" },
        apply: true,
        previewId: "ow_prev_1",
        mode: "overwrite"
      });
    });
    expect(await screen.findByRole("status")).toHaveTextContent(/Added commit/i);
  });

  it("offers Push now when remote branch is already syncable and queues push", async () => {
    api.reconcileSliceGitMirror.mockResolvedValue({
      branch: "main",
      state: "already_syncable"
    });
    api.pushSliceGitMirror.mockResolvedValue({});

    renderReconciliation();
    fireEvent.click(screen.getByRole("button", { name: "Compare files" }));

    expect(await screen.findByText("Branch is ready to sync")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Push now" }));

    await waitFor(() => {
      expect(api.pushSliceGitMirror).toHaveBeenCalledWith({
        slice: { account: "acme", slice: "app" }
      });
    });
    expect(await screen.findByRole("status")).toHaveTextContent(/Push queued/i);
  });

  it("renders error feedback in compact mode and clears it via Clear error", async () => {
    api.reconcileSliceGitMirror.mockRejectedValue(new Error("Remote auth expired"));

    renderReconciliation({ compact: true });
    fireEvent.click(screen.getByRole("button", { name: "Compare files" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Remote auth expired");
    fireEvent.click(screen.getByRole("button", { name: "Clear error" }));
    await waitFor(() => {
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });
  });
});
