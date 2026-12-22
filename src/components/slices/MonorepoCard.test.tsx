import "@testing-library/jest-dom/vitest";

import { cleanup, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Slice } from "../../api/types";
import { MonorepoCard } from "./MonorepoCard";

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    children,
    params,
    to,
    ...rest
  }: {
    children: ReactNode;
    params?: Record<string, string>;
    to: string;
  }) => {
    let href = to;
    if (params) {
      for (const [key, value] of Object.entries(params)) {
        href = href.replace(`$${key}`, encodeURIComponent(value));
      }
    }
    return (
      <a {...(rest as Record<string, unknown>)} href={href}>
        {children}
      </a>
    );
  }
}));

afterEach(cleanup);

describe("MonorepoCard", () => {
  const homeSlice: Slice = {
    id: "slice_acme_home",
    ref: { account: "acme", slice: "home" },
    definition: { includedPaths: ["/acme"], visibility: "private" }
  };

  it("labels the root slice clearly as All files while preserving accessible region and links", () => {
    render(<MonorepoCard account="acme" homeSlice={homeSlice} />);

    const region = screen.getByRole("region", { name: "Monorepo" });
    const browseLink = within(region).getByRole("link", { name: "Browse //acme" });
    expect(browseLink).toHaveAttribute("href", "/slices/acme/home");
    expect(within(browseLink).getByText("All files")).toBeInTheDocument();
    expect(within(browseLink).getByText("//acme")).toBeInTheDocument();
    expect(
      within(browseLink).getByText("Every file in this account · scoped slices below")
    ).toBeInTheDocument();
    expect(within(region).queryByText("Monorepo")).toBeNull();
    expect(within(region).getByRole("button", { name: "About Monorepo" })).toBeInTheDocument();
    expect(within(region).getByRole("link", { name: "Changesets" })).toBeInTheDocument();
    expect(within(region).getByRole("link", { name: "Folder policy" })).toBeInTheDocument();
  });
});
