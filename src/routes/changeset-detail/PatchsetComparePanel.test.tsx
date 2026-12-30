import "@testing-library/jest-dom/vitest";

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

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
  beforeAll(async () => {
    await import("./PatchsetTimeline");
  });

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

  it("uses mobile-safe responsive containers, stacked selectors, wrapping legend, and bounded scrollable timeline", async () => {
    const patchsets = rebasedPatchsets();
    const { container } = render(
      <PatchsetComparePanel
        align="right"
        currentPatchsetId="ps_3"
        fromPatchset=""
        onCompareChange={vi.fn()}
        patchsets={patchsets}
        toPatchset="ps_3"
      />
    );

    const root = container.firstElementChild as HTMLElement;
    expect(root).toHaveClass("w-full", "min-w-0", "max-w-full", "lg:w-auto");

    const trigger = screen.getByRole("button", { name: /Rebase base \(0684177\)\s*→/i });
    expect(trigger).toHaveClass("min-w-0", "max-w-full");
    expect(trigger.querySelector(".truncate")).not.toBeNull();

    const rebaseBadge = screen.getByText("1 rebase");
    expect(rebaseBadge).toHaveClass("shrink-0");
    expect(rebaseBadge.parentElement).toHaveClass("flex-wrap", "min-w-0", "max-w-full");

    fireEvent.click(trigger);

    const panel = document.getElementById("patchset-timeline") as HTMLElement;
    expect(panel).toHaveClass(
      "w-full",
      "min-w-0",
      "max-w-full",
      "lg:absolute",
      "lg:w-max",
      "lg:min-w-[28rem]",
      "lg:right-0"
    );

    const fromSelect = await screen.findByLabelText("Diff base");
    const toSelect = screen.getByLabelText("Target patchset");
    expect(fromSelect).toHaveClass("w-full", "min-w-0", "max-w-full");
    expect(toSelect).toHaveClass("w-full", "min-w-0", "max-w-full");

    const selectorGrid = fromSelect.closest("label")?.parentElement as HTMLElement;
    expect(selectorGrid).toHaveClass(
      "grid",
      "grid-cols-1",
      "sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]",
      "min-w-0"
    );
    const arrow = Array.from(selectorGrid.children).find((el) => el.textContent === "→");
    expect(arrow).toHaveClass("hidden", "sm:inline");

    const clickTargetGroup = screen.getByRole("group", { name: "Timeline click target" });
    const controlsRow = clickTargetGroup.parentElement as HTMLElement;
    expect(controlsRow).toHaveClass("flex-wrap", "min-w-0", "gap-y-2");
    expect(within(controlsRow).getByText("Base")).toHaveClass("whitespace-nowrap");
    expect(within(controlsRow).getByText("Rebase checkpoint")).toHaveClass("whitespace-nowrap");
    expect(within(controlsRow).getByText("Patchset")).toHaveClass("whitespace-nowrap");

    const timelineScroll = screen.getByTestId("patchset-timeline-scroll");
    expect(timelineScroll).toHaveClass(
      "w-full",
      "min-w-0",
      "max-w-full",
      "overflow-x-auto",
      "pb-1"
    );
    const innerTrackFrame = timelineScroll.firstElementChild as HTMLElement;
    expect(innerTrackFrame).toHaveClass("w-max", "min-w-full", "px-3", "sm:px-6");
  });

  it("auto-scrolls the active To step into view when the timeline overflows horizontally", async () => {
    const patchsets: Patchset[] = [
      ...rebasedPatchsets(),
      {
        id: "ps_4",
        number: "4",
        baseCommitId: "sha256:9999999abcdef123",
        baseTreeId: "tree_base_4",
        resultTreeId: "tree_res_4",
        kind: "restack"
      },
      {
        id: "ps_5",
        number: "5",
        baseCommitId: "sha256:9999999abcdef123",
        baseTreeId: "tree_base_4",
        resultTreeId: "tree_res_5",
        kind: ""
      }
    ];

    const { rerender } = render(
      <PatchsetComparePanel
        currentPatchsetId="ps_5"
        fromPatchset=""
        onCompareChange={vi.fn()}
        patchsets={patchsets}
        toPatchset="ps_1"
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /Base \(85fd311\)\s*→/i }));
    const timelineScroll = await screen.findByTestId("patchset-timeline-scroll");

    Object.defineProperty(timelineScroll, "scrollWidth", { configurable: true, value: 640 });
    Object.defineProperty(timelineScroll, "clientWidth", { configurable: true, value: 320 });
    timelineScroll.scrollLeft = 0;
    vi.spyOn(timelineScroll, "getBoundingClientRect").mockReturnValue({
      bottom: 80,
      height: 80,
      left: 0,
      right: 320,
      top: 0,
      width: 320,
      x: 0,
      y: 0,
      toJSON: () => ({})
    });

    const latestStep = screen.getByRole("button", { name: "Compare Patchset 5" });
    vi.spyOn(latestStep, "getBoundingClientRect").mockReturnValue({
      bottom: 70,
      height: 60,
      left: 520,
      right: 580,
      top: 10,
      width: 60,
      x: 520,
      y: 10,
      toJSON: () => ({})
    });

    rerender(
      <PatchsetComparePanel
        currentPatchsetId="ps_5"
        fromPatchset=""
        onCompareChange={vi.fn()}
        patchsets={patchsets}
        toPatchset="ps_5"
      />
    );

    expect(timelineScroll.scrollLeft).toBe(276);
  });

  it("keeps the compare panel open when mousedown hits a portaled Select option", async () => {
    const onCompareChange = vi.fn();
    render(
      <PatchsetComparePanel
        currentPatchsetId="ps_3"
        fromPatchset=""
        onCompareChange={onCompareChange}
        patchsets={rebasedPatchsets()}
        toPatchset="ps_3"
      />
    );

    const trigger = screen.getByRole("button", { name: /Rebase base \(0684177\)\s*→/i });
    fireEvent.click(trigger);

    const fromSelect = await screen.findByLabelText("Diff base");
    fireEvent.click(fromSelect);

    const listbox = screen.getByRole("listbox");
    const option = listbox.querySelector<HTMLElement>('[role="option"][data-value="base:ps_1"]');
    expect(option).not.toBeNull();
    fireEvent.mouseDown(option!);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(option!);
    expect(onCompareChange).toHaveBeenLastCalledWith({ from: "base:ps_1" });
    expect(trigger).toHaveAttribute("aria-expanded", "true");
  });
});
