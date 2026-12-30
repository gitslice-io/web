import "@testing-library/jest-dom/vitest";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ActionMenu } from "./ActionMenu";

afterEach(() => {
  cleanup();
});

describe("ActionMenu", () => {
  it("renders regular, toggle checkbox, phone-only, and danger items and handles selection & prefetch", () => {
    const onBlame = vi.fn();
    const onPrefetch = vi.fn();
    const onEdit = vi.fn();
    const onDelete = vi.fn();

    render(
      <ActionMenu
        items={[
          { label: "Blame", checked: true, onSelect: onBlame, onPrefetch },
          { label: "History", onSelect: vi.fn(), phoneOnly: true },
          { label: "Edit", onSelect: onEdit },
          { label: "Delete", onSelect: onDelete, tone: "danger" }
        ]}
        label="File actions"
      />
    );

    const trigger = screen.getByRole("button", { name: "File actions" });
    fireEvent.click(trigger);

    const blameItem = screen.getByRole("menuitemcheckbox", { name: "Blame" });
    expect(blameItem).toHaveAttribute("aria-checked", "true");
    fireEvent.mouseEnter(blameItem);
    expect(onPrefetch).toHaveBeenCalledTimes(1);

    const historyItem = screen.getByRole("menuitem", { name: "History" });
    expect(historyItem).toHaveClass("sm:hidden");

    const deleteItem = screen.getByRole("menuitem", { name: "Delete" });
    expect(deleteItem.className).toContain("text-rose-700");

    fireEvent.click(screen.getByRole("menuitem", { name: "Edit" }));
    expect(onEdit).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("does not invoke onSelect for disabled items", () => {
    const onRename = vi.fn();
    render(
      <ActionMenu
        items={[{ label: "Rename", disabled: true, onSelect: onRename, title: "Top-level folder" }]}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Actions" }));
    const renameItem = screen.getByRole("menuitem", { name: "Rename" });
    expect(renameItem).toBeDisabled();
    fireEvent.click(renameItem);
    expect(onRename).not.toHaveBeenCalled();
  });
});
