import "@testing-library/jest-dom/vitest";

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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

  it("portals its listbox inside an open ancestor <dialog> so it stays interactive in the top layer", () => {
    render(
      <dialog open>
        <Harness />
      </dialog>
    );
    const dialog = document.querySelector("dialog[open]")!;
    fireEvent.click(screen.getByRole("combobox", { name: "Issue status" }));
    const listbox = screen.getByRole("listbox", { name: "Issue status" });
    expect(dialog.contains(listbox)).toBe(true);
  });

  it("does not close-then-reopen when clicking a wrapping <label> while open", () => {
    render(
      <label>
        <span>Filter label</span>
        <SelectMenu aria-label="Status" onChange={vi.fn()} options={OPTIONS} value="open" />
      </label>
    );
    const trigger = screen.getByRole("combobox", { name: "Status" });
    fireEvent.click(trigger);
    expect(screen.getByRole("listbox")).toBeInTheDocument();

    // Pointer down on the label text should not dismiss before the synthetic click toggles it closed.
    const labelText = screen.getByText("Filter label");
    fireEvent.pointerDown(labelText);
    fireEvent.mouseDown(labelText);
    expect(screen.getByRole("listbox")).toBeInTheDocument();
  });

  it("positions listbox via top/left instead of transform so enter keyframes do not snap to 0,0", async () => {
    const origClientWidth = Object.getOwnPropertyDescriptor(document.documentElement, "clientWidth");
    const origClientHeight = Object.getOwnPropertyDescriptor(document.documentElement, "clientHeight");
    Object.defineProperty(document.documentElement, "clientWidth", { configurable: true, value: 1024 });
    Object.defineProperty(document.documentElement, "clientHeight", { configurable: true, value: 768 });

    try {
      render(<Harness />);
      const trigger = screen.getByRole("combobox", { name: "Issue status" });
      trigger.getBoundingClientRect = () =>
        ({
          x: 180,
          y: 260,
          top: 260,
          left: 180,
          right: 300,
          bottom: 296,
          width: 120,
          height: 36,
          toJSON: () => ({})
        }) as DOMRect;

      fireEvent.click(trigger);
      const listbox = screen.getByRole("listbox", { name: "Issue status" });
      expect(listbox).not.toHaveClass("surface-popover-enter");
      expect(listbox.style.transform).toBe("");

      await waitFor(() => {
        expect(listbox).toHaveClass("surface-popover-enter");
      });
      expect(listbox.style.transform).toBe("");
      expect(parseFloat(listbox.style.top)).toBe(300);
      expect(parseFloat(listbox.style.left)).toBe(180);
    } finally {
      if (origClientWidth) {
        Object.defineProperty(document.documentElement, "clientWidth", origClientWidth);
      } else {
        Reflect.deleteProperty(document.documentElement, "clientWidth");
      }
      if (origClientHeight) {
        Object.defineProperty(document.documentElement, "clientHeight", origClientHeight);
      } else {
        Reflect.deleteProperty(document.documentElement, "clientHeight");
      }
    }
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
