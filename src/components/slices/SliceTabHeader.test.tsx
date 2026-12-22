import "@testing-library/jest-dom/vitest";

import { cleanup, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../state/selection", () => ({
  useSelection: () => ({ accounts: ["okou-ai"] })
}));

vi.mock("../../state/homeTarget", () => ({
  useHomeTarget: () => ({ to: "/", params: undefined })
}));

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to, ...rest }: { children: ReactNode; to: string }) => (
    <a {...(rest as Record<string, unknown>)} href={to}>
      {children}
    </a>
  )
}));

import type { SliceNavTab } from "./SliceNavBar";
import { SliceTabHeader } from "./SliceTabHeader";

const ALL_SLICE_TABS: SliceNavTab[] = [
  "code",
  "changesets",
  "issues",
  "releases",
  "automations",
  "access",
  "settings"
];

afterEach(() => {
  cleanup();
});

describe("SliceTabHeader", () => {
  it("renders identical breadcrumbs and fixed-height PageHeader across all slice tabs with or without actions", () => {
    const snapshots = ALL_SLICE_TABS.map((tab) => {
      cleanup();
      render(
        <SliceTabHeader
          account="okou-ai"
          active={tab}
          primaryAction={
            tab === "code" || tab === "issues" || tab === "releases" ? (
              <button type="button">Action</button>
            ) : undefined
          }
          showSettings
          slice="okou"
        />
      );

      const header = screen.getByRole("banner");
      const breadcrumb = screen.getByRole("navigation", { name: "Breadcrumb" });
      const crumbs = within(breadcrumb)
        .getAllByRole("listitem")
        .map((item) => ({
          className: item.className,
          text: item.textContent?.replace(/\s+/g, " ").trim() ?? ""
        }));

      const nav = screen.getByRole("navigation", { name: "Slice navigation" });
      const activeTab = nav.querySelector('[aria-current="page"]')?.textContent?.trim();

      return {
        tab,
        headerClassName: header.className,
        layout: header.getAttribute("data-layout"),
        crumbs,
        activeTab
      };
    });

    const baseline = snapshots[0]!;
    expect(baseline.layout).toBe("tabs");
    expect(baseline.headerClassName).toContain("h-[3.25rem]");
    expect(baseline.headerClassName).toContain("min-h-[3.25rem]");
    expect(baseline.headerClassName).toContain("shrink-0");
    expect(baseline.crumbs.map((c) => c.text)).toEqual(["Home", "›@okou-ai", "›okou"]);
    // Home crumb stays visible at all breakpoints so mobile breadcrumbs match across every tab.
    expect(baseline.crumbs[0]!.className).not.toContain("hidden");

    for (const snapshot of snapshots) {
      expect(snapshot.layout).toBe("tabs");
      expect(snapshot.headerClassName).toBe(baseline.headerClassName);
      expect(snapshot.crumbs).toEqual(baseline.crumbs);
      expect(snapshot.activeTab).toBeTruthy();
    }
  });

  it("appends extraCrumbs after the slice trail without changing the fixed header geometry", () => {
    render(
      <SliceTabHeader
        account="okou-ai"
        active="issues"
        extraCrumbs={[
          { label: "Issues", to: "/slices/$account/$slice/issues", params: { account: "okou-ai", slice: "okou" } },
          { label: "#42" }
        ]}
        slice="okou"
      />
    );

    const header = screen.getByRole("banner");
    expect(header.className).toContain("h-[3.25rem]");
    const breadcrumb = screen.getByRole("navigation", { name: "Breadcrumb" });
    const labels = within(breadcrumb)
      .getAllByRole("listitem")
      .map((item) => item.textContent?.replace(/›/g, "").trim());
    expect(labels).toEqual(["Home", "@okou-ai", "okou", "Issues", "#42"]);
  });
});
