import "@testing-library/jest-dom/vitest";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PageHeader } from "../PageHeader";
import { Select } from "./Select";
import { SelectMenu, type SelectMenuOption } from "./SelectMenu";
import { chooseSelectOption } from "./selectMenuTestUtils";

type Status = "open" | "closed" | "all";

const OPTIONS: SelectMenuOption<Status>[] = [
  { value: "open", label: "Open", count: 3 },
  { value: "closed", label: "Closed", count: 12 },
  { value: "all", label: "All", count: 15 }
];

function Harness({ onChange }: { onChange?: (value: Status) => void }) {
  const [value, setValue] = useState<Status>("open");
  return (
    <>
      <SelectMenu
        aria-label="Issue status"
        onChange={(next) => {
          setValue(next);
          onChange?.(next);
        }}
        options={OPTIONS}
        value={value}
      />
      <button type="button">Outside</button>
    </>
  );
}

describe("SelectMenu", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders a combobox button instead of a native select and opens a listbox on click", () => {
    const onChange = vi.fn();
    const { container } = render(<Harness onChange={onChange} />);
    expect(container.querySelector("select")).toBeNull();

    const trigger = screen.getByRole("combobox", { name: "Issue status" });
    expect(trigger.tagName).toBe("BUTTON");
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(trigger).toHaveAttribute("data-value", "open");

    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    const listbox = screen.getByRole("listbox", { name: "Issue status" });
    expect(trigger).toHaveAttribute("aria-controls", listbox.id);
    expect(screen.getByRole("option", { name: /Open/ })).toHaveAttribute("aria-selected", "true");

    fireEvent.click(screen.getByRole("option", { name: /Closed/ }));
    expect(onChange).toHaveBeenCalledWith("closed");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(trigger).toHaveAttribute("data-value", "closed");
    expect(trigger).toHaveFocus();
  });

  it("supports keyboard navigation, typeahead, and Escape", () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    const trigger = screen.getByRole("combobox", { name: "Issue status" });

    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    const listbox = screen.getByRole("listbox");
    expect(listbox).toHaveFocus();
    expect(listbox).toHaveAttribute("aria-activedescendant", screen.getByRole("option", { name: /Open/ }).id);

    fireEvent.keyDown(listbox, { key: "ArrowDown" });
    fireEvent.keyDown(listbox, { key: "ArrowDown" });
    expect(listbox).toHaveAttribute("aria-activedescendant", screen.getByRole("option", { name: /All/ }).id);
    // Wraps around.
    fireEvent.keyDown(listbox, { key: "ArrowDown" });
    expect(listbox).toHaveAttribute("aria-activedescendant", screen.getByRole("option", { name: /Open/ }).id);
    fireEvent.keyDown(listbox, { key: "End" });
    fireEvent.keyDown(listbox, { key: "Enter" });
    expect(onChange).toHaveBeenLastCalledWith("all");
    expect(screen.queryByRole("listbox")).toBeNull();

    fireEvent.keyDown(trigger, { key: "c" });
    expect(screen.getByRole("listbox")).toHaveAttribute(
      "aria-activedescendant",
      screen.getByRole("option", { name: /Closed/ }).id
    );
    fireEvent.keyDown(screen.getByRole("listbox"), { key: "Escape" });
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(trigger).toHaveFocus();
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("closes on outside pointer down without changing the value", () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    const trigger = screen.getByRole("combobox", { name: "Issue status" });
    fireEvent.click(trigger);
    expect(screen.getByRole("listbox")).toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("button", { name: "Outside" }));
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("reserves the widest option's width so the trigger never resizes on selection", () => {
    render(<Harness />);
    const trigger = screen.getByRole("combobox", { name: "Issue status" });
    // Every label is laid out in the same grid cell; only the selected one is visible.
    const stacked = trigger.querySelectorAll(".col-start-1.row-start-1");
    expect(stacked).toHaveLength(OPTIONS.length);
    expect(Array.from(stacked).filter((node) => !node.classList.contains("invisible"))).toHaveLength(1);
    expect(trigger).toHaveTextContent("Open3");
  });
});

describe("Select (option-children API)", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders SelectMenu from <option> children and calls onChange with a native-shaped event", () => {
    const onChange = vi.fn((event: { target: { value: string } }) => event.target.value);
    const { container } = render(
      <form>
        <label>
          Role
          <Select name="role" onChange={onChange} value="reader">
            <>
              <option value="reader">reader</option>
              {["writer", "admin"].map((role) => (
                <option key={role} value={role}>
                  {role} — can {role === "admin" ? "manage" : "write"}
                </option>
              ))}
            </>
            <option disabled value="owner">
              owner
            </option>
          </Select>
        </label>
      </form>
    );
    expect(container.querySelector("select")).toBeNull();
    const trigger = screen.getByRole("combobox", { name: /Role/ });
    expect(trigger).toHaveAttribute("data-value", "reader");
    expect(container.querySelector<HTMLInputElement>('input[type="hidden"][name="role"]')?.value).toBe("reader");

    fireEvent.click(trigger);
    expect(screen.getAllByRole("option").map((option) => option.getAttribute("data-value"))).toEqual([
      "reader",
      "writer",
      "admin",
      "owner"
    ]);
    expect(screen.getByRole("option", { name: "admin — can manage" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "owner" })).toHaveAttribute("aria-disabled", "true");

    chooseSelectOption(trigger, "admin");
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.results[0]?.value).toBe("admin");
  });
});

describe("PageHeader tabs layout", () => {
  afterEach(() => {
    cleanup();
  });

  it("keeps breadcrumb and actions on one fixed-height row whether or not there is an action", () => {
    const { rerender } = render(<PageHeader breadcrumb={<span>crumbs</span>} layout="tabs" />);
    const withoutAction = screen.getByRole("banner").className;

    rerender(
      <PageHeader
        breadcrumb={<span>crumbs</span>}
        layout="tabs"
        primaryAction={<button type="button">New issue</button>}
      />
    );
    const header = screen.getByRole("banner");
    expect(header.className).toBe(withoutAction);
    expect(header.className).toContain("min-h-[3.25rem]");
    expect(header.className).toContain("flex-row");
    expect(header.className).not.toContain("flex-col");
  });
});
