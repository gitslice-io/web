import "@testing-library/jest-dom/vitest";

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { InfoPopover } from "./InfoPopover";

afterEach(cleanup);

describe("InfoPopover", () => {
  it("wires popovertarget to a native popover panel and toggles via fallback in jsdom", () => {
    render(
      <div>
        <button type="button">Outside</button>
        <InfoPopover label="About Monorepo">
          One unified source tree for every folder in this account.
        </InfoPopover>
      </div>
    );

    const trigger = screen.getByRole("button", { name: "About Monorepo" });
    const panelId = trigger.getAttribute("aria-controls");
    expect(panelId).toBeTruthy();
    expect(trigger).toHaveAttribute("popovertarget", panelId!);
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(trigger).not.toHaveAttribute("aria-haspopup");

    const panel = document.getElementById(panelId!);
    expect(panel).toHaveAttribute("popover", "auto");
    expect(panel).not.toHaveAttribute("data-fallback-open");

    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(panel).toHaveAttribute("data-fallback-open", "true");

    fireEvent.keyDown(document, { key: "Escape" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(panel).not.toHaveAttribute("data-fallback-open");
    expect(document.activeElement).toBe(trigger);

    fireEvent.click(trigger);
    expect(panel).toHaveAttribute("data-fallback-open", "true");

    fireEvent.mouseDown(screen.getByRole("button", { name: "Outside" }));
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(panel).not.toHaveAttribute("data-fallback-open");
  });

  it("renders a fallback anchor for docSection and docHash outside RouterProvider", () => {
    render(
      <>
        <InfoPopover docSection="concepts" label="About Slices">
          Focused views over an account monorepo.
        </InfoPopover>
        <InfoPopover docHash="groups" docSection="concepts" label="About Groups">
          Reusable lists of people and agents.
        </InfoPopover>
      </>
    );

    const links = screen.getAllByRole("link", { name: /Learn more/, hidden: true });
    expect(links[0]).toHaveAttribute("href", "/doc/concepts");
    expect(links[1]).toHaveAttribute("href", "/doc/concepts#groups");
  });

  it("sets positioned coordinates and side in fallback mode and clears them on close", async () => {
    const origClientWidth = Object.getOwnPropertyDescriptor(document.documentElement, "clientWidth");
    const origClientHeight = Object.getOwnPropertyDescriptor(document.documentElement, "clientHeight");
    Object.defineProperty(document.documentElement, "clientWidth", { configurable: true, value: 1024 });
    Object.defineProperty(document.documentElement, "clientHeight", { configurable: true, value: 768 });

    try {
      render(
        <InfoPopover label="About Fallback">
          Fallback positioned info popover.
        </InfoPopover>
      );

      const trigger = screen.getByRole("button", { name: "About Fallback" });
      trigger.getBoundingClientRect = () =>
        ({
          x: 240,
          y: 180,
          top: 180,
          left: 240,
          right: 264,
          bottom: 204,
          width: 24,
          height: 24,
          toJSON: () => ({})
        }) as DOMRect;

      const panel = document.getElementById(trigger.getAttribute("aria-controls")!)!;
      expect(panel).not.toHaveAttribute("data-positioned");

      fireEvent.click(trigger);

      await waitFor(() => {
        expect(panel).toHaveAttribute("data-positioned", "true");
      });
      expect(panel).toHaveAttribute("data-side", "bottom");
      expect(panel.style.getPropertyValue("--info-popover-top")).toBe("210px");
      expect(panel.style.getPropertyValue("--info-popover-left")).toBe("240px");

      fireEvent.keyDown(document, { key: "Escape" });
      expect(panel).not.toHaveAttribute("data-positioned");
      expect(panel).not.toHaveAttribute("data-side");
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
