import "@testing-library/jest-dom/vitest";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Patchset } from "../../api/types";
import { PatchsetComparePanel } from "./PatchsetComparePanel";
import { chooseSelectOption } from "../../components/ui/selectMenuTestUtils";

function rebasedPatchsets(): Patchset[] {
  return [
    {
      id: "ps_1",
      number: "1",
      baseCommitId: "sha256:85fd311fb519b65d",
      baseTreeId: "tree_base_1",
      resultTreeId: "tree_res_1",
      kind: ""
    },
    {
      id: "ps_2",
      number: "2",
      baseCommitId: "sha256:0684177abcdef123",
      baseTreeId: "tree_base_2",
      resultTreeId: "tree_res_2",
      kind: "restack"
    },
    {
      id: "ps_3",
      number: "3",
      baseCommitId: "sha256:0684177abcdef123",
      baseTreeId: "tree_base_2",
      resultTreeId: "tree_res_3",
      kind: ""
    }
  ];
}

describe("PatchsetComparePanel and rebase checkpoints", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("inserts a distinct rebase checkpoint when base changes and allows diffing arbitrary start/end points", async () => {
    const onCompareChange = vi.fn();
    const patchsets = rebasedPatchsets();

    render(
      <PatchsetComparePanel
        currentPatchsetId="ps_3"
        fromPatchset=""
        onCompareChange={onCompareChange}
        patchsets={patchsets}
        toPatchset="ps_3"
      />
    );

    // Summary bar highlights the active base checkpoint and surfaces the rebase count.
    expect(screen.getByRole("heading", { name: "Versions" })).toBeInTheDocument();
    expect(screen.getByText("1 rebase")).toBeInTheDocument();
    const trigger = screen.getByRole("button", { name: /Rebase base \(0684177\)\s*→/i });
    expect(trigger).toHaveTextContent("Rebase base (0684177)");
    expect(trigger).toHaveTextContent("Version 3");

    // Open popover.
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Compare versions")).toBeInTheDocument();

    // Scrolling the window must not unexpectedly close the popover while picking start/end.
    fireEvent.scroll(window);
    expect(trigger).toHaveAttribute("aria-expanded", "true");

    // Distinct rebase-base checkpoint node is inserted between P1 and P2.
    const rebaseCheckpointBtn = await screen.findByRole("button", {
      name: "Select rebase checkpoint Rebase base (0684177)"
    });
    expect(rebaseCheckpointBtn).toHaveAttribute("data-step-kind", "rebase-base");
    expect(
      screen.getByRole("button", { name: "Compare Patchset 2 (rebased)" })
    ).toHaveAttribute("data-step-kind", "rebase-patchset");

    // Visible From/To dropdowns allow comparing original base -> latest change.
    const fromSelect = screen.getByLabelText("Diff base");
    const toSelect = screen.getByLabelText("Target patchset");
    expect(fromSelect).toHaveAttribute("data-value", "base:ps_2");
    expect(toSelect).toHaveAttribute("data-value", "ps_3");

    chooseSelectOption(fromSelect, "base:ps_1");
    expect(onCompareChange).toHaveBeenLastCalledWith({ from: "base:ps_1" });

    // Compare against the rebase base checkpoint itself (e.g. Base 1 -> Rebase base 2).
    chooseSelectOption(toSelect, "base:ps_2");
    expect(onCompareChange).toHaveBeenLastCalledWith({ from: "", to: "base:ps_2" });

    // Timeline click target toggle lets users click any patchset dot as Start (From).
    fireEvent.click(screen.getByRole("button", { name: "From" }));
    fireEvent.click(screen.getByRole("button", { name: "Compare Patchset 1" }));
    expect(onCompareChange).toHaveBeenLastCalledWith({ from: "ps_1" });
  });

  it("supports clicking patchsets in default End mode and resetting custom ranges", async () => {
    const onCompareChange = vi.fn();
    const patchsets = rebasedPatchsets();

    const { rerender } = render(
      <PatchsetComparePanel
        currentPatchsetId="ps_3"
        fromPatchset=""
        onCompareChange={onCompareChange}
        patchsets={patchsets}
        toPatchset="ps_3"
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /Rebase base \(0684177\)\s*→/i }));

    // Clicking P1 in default End mode switches cleanly to P1 against its own base.
    fireEvent.click(await screen.findByRole("button", { name: "Compare Patchset 1" }));
    expect(onCompareChange).toHaveBeenLastCalledWith({ from: "", to: "ps_1" });

    // Shift+clicking P2 sets From directly even in default End mode.
    fireEvent.click(screen.getByRole("button", { name: "Compare Patchset 2 (rebased)" }), {
      shiftKey: true
    });
    expect(onCompareChange).toHaveBeenLastCalledWith({ from: "ps_2" });

    // Clicking the initial Base node sets From to base:ps_1.
    fireEvent.click(screen.getByRole("button", { name: "Select Base (85fd311)" }));
    expect(onCompareChange).toHaveBeenLastCalledWith({ from: "base:ps_1" });

    // Rerender with custom range and verify Reset clears both from and to.
    rerender(
      <PatchsetComparePanel
        currentPatchsetId="ps_3"
        fromPatchset="base:ps_1"
        onCompareChange={onCompareChange}
        patchsets={patchsets}
        toPatchset="ps_2"
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(onCompareChange).toHaveBeenLastCalledWith({ from: "", to: "" });
  });
});
