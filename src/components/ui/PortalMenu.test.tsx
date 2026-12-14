import "@testing-library/jest-dom/vitest";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { Alert } from "./Alert";
import { PortalMenu } from "./PortalMenu";

afterEach(cleanup);

describe("PortalMenu", () => {
  it("opens in a portal, closes on Escape, and closes on outside click", () => {
    render(
      <div>
        <button type="button">Outside</button>
        <PortalMenu
          renderTrigger={({ open, ref, toggle }) => (
            <button aria-expanded={open} onClick={toggle} ref={ref} type="button">
              Trigger
            </button>
          )}
        >
          {({ close }) => (
            <button onClick={close} role="menuitem" type="button">
              Action
            </button>
          )}
        </PortalMenu>
      </div>
    );

    const trigger = screen.getByRole("button", { name: "Trigger" });
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();

    fireEvent.click(trigger);
    expect(screen.getByRole("menu")).toBeInTheDocument();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();

    fireEvent.click(trigger);
    expect(screen.getByRole("menu")).toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("button", { name: "Outside" }));
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("portals inside an open ancestor <dialog> and ignores scrolling inside the menu", () => {
    render(
      <dialog open>
        <PortalMenu
          renderTrigger={({ open, ref, toggle }) => (
            <button aria-expanded={open} onClick={toggle} ref={ref} type="button">
              Dialog trigger
            </button>
          )}
        >
          <div data-testid="scrollable-menu-content">Item</div>
        </PortalMenu>
      </dialog>
    );
    const dialog = document.querySelector("dialog[open]")!;
    fireEvent.click(screen.getByRole("button", { name: "Dialog trigger" }));
    const menu = screen.getByRole("menu");
    expect(dialog.contains(menu)).toBe(true);

    // Scrolling inside the menu keeps it open.
    fireEvent.scroll(screen.getByTestId("scrollable-menu-content"));
    expect(screen.getByRole("menu")).toBeInTheDocument();

    // Scrolling outside closes it.
    fireEvent.scroll(window);
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("moves focus across enabled menu items with ArrowDown, ArrowUp, Home, End, and restores focus on Escape", () => {
    render(
      <PortalMenu
        renderTrigger={({ open, ref, toggle }) => (
          <button aria-expanded={open} aria-haspopup="menu" onClick={toggle} ref={ref} type="button">
            Open menu
          </button>
        )}
      >
        <button role="menuitem" type="button">
          First
        </button>
        <button disabled role="menuitem" type="button">
          Disabled
        </button>
        <button role="menuitemradio" type="button">
          Second
        </button>
        <button role="menuitem" type="button">
          Third
        </button>
      </PortalMenu>
    );

    const trigger = screen.getByRole("button", { name: "Open menu" });
    fireEvent.click(trigger);

    const first = screen.getByRole("menuitem", { name: "First" });
    const second = screen.getByRole("menuitemradio", { name: "Second" });
    const third = screen.getByRole("menuitem", { name: "Third" });

    fireEvent.keyDown(document, { key: "ArrowDown" });
    expect(document.activeElement).toBe(first);

    // Skips the disabled item.
    fireEvent.keyDown(document, { key: "ArrowDown" });
    expect(document.activeElement).toBe(second);

    fireEvent.keyDown(document, { key: "End" });
    expect(document.activeElement).toBe(third);

    // Wraps around from End to First.
    fireEvent.keyDown(document, { key: "ArrowDown" });
    expect(document.activeElement).toBe(first);

    // Wraps backward from First to Third.
    fireEvent.keyDown(document, { key: "ArrowUp" });
    expect(document.activeElement).toBe(third);

    fireEvent.keyDown(document, { key: "Home" });
    expect(document.activeElement).toBe(first);

    // Escape closes the menu and restores focus to the trigger.
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(document.activeElement).toBe(trigger);
  });
});

describe("Alert", () => {
  it("sets role=alert for error tone and role=status for success tone", () => {
    const { rerender } = render(
      <Alert title="Failed" tone="error">
        Something went wrong
      </Alert>
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Failed");

    rerender(
      <Alert title="Saved" tone="success">
        Changes persisted
      </Alert>
    );
    expect(screen.getByRole("status")).toHaveTextContent("Saved");
  });
});
