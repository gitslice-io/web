import "@testing-library/jest-dom/vitest";

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ReviewActions } from "./ReviewActions";

describe("ReviewActions finish-review modal dialog", () => {
  afterEach(cleanup);

  function renderActions(props: Partial<Parameters<typeof ReviewActions>[0]> = {}) {
    const base: Parameters<typeof ReviewActions>[0] = {
      abandonPending: false,
      abandonReason: "",
      actionBusy: false,
      canApprove: false,
      canComment: true,
      canMerge: true,
      mergePending: false,
      onAbandon: vi.fn(),
      onAbandonReasonChange: vi.fn(),
      onMerge: vi.fn(),
      onSubmitReview: vi.fn().mockResolvedValue(undefined),
      terminal: false
    };
    return render(<ReviewActions {...base} {...props} />);
  }

  it("keeps bulk approval in More without exposing an unauthorized abandon action", () => {
    const onApproveStack = vi.fn();
    renderActions({ canAbandon: false, approveStackCount: 3, onApproveStack });
    expect(screen.queryByText("Approve stack (3)")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "More changeset actions" }));
    expect(screen.queryByText("Abandon changeset")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Approve stack (3)" }));
    expect(onApproveStack).toHaveBeenCalledOnce();
  });

  it("opens Finish review inside a centered native modal dialog instead of an edge-clipped popover", () => {
    renderActions();
    const trigger = screen.getByRole("button", { name: "Review" });
    expect(trigger).toHaveAttribute("aria-haspopup", "dialog");
    expect(trigger).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(trigger);

    expect(trigger).toHaveAttribute("aria-expanded", "true");
    const dialog = document.querySelector("dialog");
    expect(dialog).not.toBeNull();
    expect(dialog).toHaveTextContent("Finish review");
    expect(screen.getByLabelText("Review summary")).toBeInTheDocument();
  });

  it("validates non-empty comment and submits review then closes the modal", async () => {
    const onSubmitReview = vi.fn().mockResolvedValue(undefined);
    renderActions({ onSubmitReview });

    fireEvent.click(screen.getByRole("button", { name: "Review" }));
    fireEvent.click(screen.getByRole("button", { name: "Submit comment" }));

    expect(await screen.findByText("Add a summary comment.")).toBeInTheDocument();
    expect(onSubmitReview).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Review summary"), {
      target: { value: "Looks solid overall." }
    });
    fireEvent.click(screen.getByRole("button", { name: "Submit comment" }));

    await waitFor(() =>
      expect(onSubmitReview).toHaveBeenCalledWith({
        body: "Looks solid overall.",
        verdict: "commented"
      })
    );
    await waitFor(() => expect(document.querySelector("dialog")).toBeNull());
  });

  it("defaults to Request changes when canApprove is true and allows switching to Approve", async () => {
    const onSubmitReview = vi.fn().mockResolvedValue(undefined);
    renderActions({ canApprove: true, onSubmitReview });

    fireEvent.click(screen.getByRole("button", { name: "Review" }));
    expect(screen.getByRole("button", { name: "Request changes" })).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText(/Approve current patchset/));
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));

    await waitFor(() =>
      expect(onSubmitReview).toHaveBeenCalledWith({
        body: "",
        verdict: "approved"
      })
    );
  });

  it("still allows requesting changes when reviewer already approved (canApprove=false, canRequestChanges=true)", async () => {
    const onSubmitReview = vi.fn().mockResolvedValue(undefined);
    renderActions({ canApprove: false, canRequestChanges: true, onSubmitReview });

    fireEvent.click(screen.getByRole("button", { name: "Review" }));
    expect(screen.queryByLabelText(/Approve current patchset/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Request changes" })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Review summary"), {
      target: { value: "Found an edge case after approving." }
    });
    fireEvent.click(screen.getByRole("button", { name: "Request changes" }));

    await waitFor(() =>
      expect(onSubmitReview).toHaveBeenCalledWith({
        body: "Found an edge case after approving.",
        verdict: "changes_requested"
      })
    );
  });
});
