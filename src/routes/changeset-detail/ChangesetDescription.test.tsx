import "@testing-library/jest-dom/vitest";

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ChangesetDescription } from "./ChangesetDescription";

describe("ChangesetDescription", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("keeps Show less under the reader after collapsing a long description", async () => {
    // Pretend the clamped box overflows so the toggle appears.
    vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(2000);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(150);
    const scrollBy = vi.fn();
    vi.stubGlobal("scrollBy", scrollBy);

    render(<ChangesetDescription source={"A long description.\n\n- one\n- two"} />);
    const toggle = await screen.findByRole("button", { name: /Show more/ });
    fireEvent.click(toggle);
    expect(toggle).toHaveTextContent("Show less");
    expect(toggle).toHaveAttribute("aria-expanded", "true");

    // Expanded, the toggle sits far down the page; collapsing moves it up.
    let top = 1800;
    vi.spyOn(toggle, "getBoundingClientRect").mockImplementation(
      () => ({ top }) as DOMRect
    );
    act(() => {
      fireEvent.click(toggle);
      top = 120;
    });

    expect(toggle).toHaveTextContent("Show more");
    expect(scrollBy).toHaveBeenCalledWith({ top: 120 - 1800, behavior: "instant" });
    expect(toggle).toHaveFocus();
    vi.unstubAllGlobals();
  });
});
