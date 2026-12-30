import "@testing-library/jest-dom/vitest";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { MoreActionsMenu } from "./MoreActionsMenu";

afterEach(() => {
  cleanup();
});

describe("MoreActionsMenu", () => {
  it("toggles its portal panel open and closed on trigger click and Escape", () => {
    render(
      <MoreActionsMenu label="More changeset actions">
        <button type="button">Abandon changeset</button>
      </MoreActionsMenu>
    );

    const trigger = screen.getByRole("button", { name: "More changeset actions" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("menu")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Abandon changeset" })).toBeInTheDocument();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("prevents opening when disabled", () => {
    render(
      <MoreActionsMenu disabled>
        <span>Hidden content</span>
      </MoreActionsMenu>
    );

    const trigger = screen.getByRole("button", { name: "More actions" });
    expect(trigger).toBeDisabled();
    fireEvent.click(trigger);
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });
});
