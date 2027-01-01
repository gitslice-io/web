import "@testing-library/jest-dom/vitest";

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ReviewDiscussionPanel } from "./ReviewDiscussionPanel";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, ...rest }: { children: React.ReactNode }) => <a {...(rest as Record<string, unknown>)}>{children}</a>
}));

afterEach(() => cleanup());

describe("ReviewDiscussionPanel", () => {
  it("renders formal reviews, unresolved inline jump links, and general comment threads", async () => {
    const onCreateGeneralThread = vi.fn().mockResolvedValue(undefined);
    const onReplyThread = vi.fn().mockResolvedValue(undefined);
    const onSetThreadStatus = vi.fn().mockResolvedValue(undefined);
    const onJumpToFile = vi.fn();

    render(
      <ReviewDiscussionPanel
        canComment
        onCreateGeneralThread={onCreateGeneralThread}
        onJumpToFile={onJumpToFile}
        onReplyThread={onReplyThread}
        onSetThreadStatus={onSetThreadStatus}
        pathPrefix="/gitslice/src"
        reviews={[
          {
            id: "rev_1",
            username: "alice",
            verdict: "changes_requested",
            body: "Please use structured logging",
            createdAt: "2026-12-07T18:00:00Z"
          }
        ]}
        threads={[
          {
            id: "thr_inline",
            path: "/gitslice/src/server/main.go",
            side: "new",
            startLine: 42,
            endLine: 42,
            status: "open",
            comments: [
              {
                id: "rcm_1",
                authorUsername: "alice",
                body: "Avoid println here",
                suggestion: `slog.Info("ready")`
              }
            ]
          },
          {
            id: "thr_gen",
            path: "",
            status: "open",
            comments: [
              {
                id: "rcm_2",
                authorUsername: "bob",
                body: "Overall architecture looks solid"
              }
            ]
          }
        ]}
      />
    );

    expect(screen.getByText("Requested changes")).toBeInTheDocument();
    expect(screen.getByText("2 unresolved")).toBeInTheDocument();
    expect(screen.getByText("server/main.go:42")).toBeInTheDocument();
    expect(screen.getByText("Copy unresolved for agent")).toBeInTheDocument();

    fireEvent.click(screen.getByText("server/main.go:42"));
    expect(onJumpToFile).toHaveBeenCalledWith("/gitslice/src/server/main.go", "thr_inline");

    fireEvent.click(screen.getByRole("button", { name: "Resolve" }));
    await waitFor(() =>
      expect(onSetThreadStatus).toHaveBeenCalledWith({ threadId: "thr_gen", status: "resolved" })
    );
  });
});
