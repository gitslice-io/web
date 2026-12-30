import "@testing-library/jest-dom/vitest";

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { HeaderOptionsMenu } from "./HeaderOptionsMenu";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("HeaderOptionsMenu", () => {
  it("opens options menu, invokes onEdit, and copies link, changeset ID, and base commit", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText }
    });
    const onEdit = vi.fn();

    render(
      <HeaderOptionsMenu
        baseCommit={{ full: "abcdef1234567890", short: "abcdef12" }}
        changesetId="cs_12345678"
        onEdit={onEdit}
        shareUrl="https://gitslice.io/cs/12345678"
      />
    );

    const trigger = screen.getByRole("button", { name: "Changeset options" });
    fireEvent.click(trigger);

    expect(screen.getByRole("menu")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("menuitem", { name: /Copy link/i }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith("https://gitslice.io/cs/12345678");
    });

    fireEvent.click(screen.getByRole("menuitem", { name: /Copy ID/i }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith("cs_12345678");
    });

    fireEvent.click(screen.getByRole("menuitem", { name: /Copy base commit/i }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith("abcdef1234567890");
    });

    fireEvent.click(screen.getByRole("menuitem", { name: /Edit/i }));
    expect(onEdit).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("omits Edit action when onEdit is not provided", () => {
    render(<HeaderOptionsMenu changesetId="cs_readonly" />);

    fireEvent.click(screen.getByRole("button", { name: "Changeset options" }));
    expect(screen.queryByRole("menuitem", { name: /Edit/i })).not.toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /Copy ID/i })).toBeInTheDocument();
  });
});
