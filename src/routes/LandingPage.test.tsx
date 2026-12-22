import "@testing-library/jest-dom/vitest";

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    children,
    className,
    params,
    search,
    to
  }: {
    children: ReactNode;
    className?: string;
    params?: Record<string, string>;
    search?: Record<string, string>;
    to: string;
  }) => {
    let href = to;
    for (const [key, value] of Object.entries(params ?? {})) {
      href = href.replace(`$${key}`, value);
    }
    if (search && Object.keys(search).length > 0) {
      href = `${href}?${new URLSearchParams(search).toString()}`;
    }
    return (
      <a className={className} href={href}>
        {children}
      </a>
    );
  }
}));
vi.mock("../components/ThemeToggle", () => ({ ThemeToggle: () => null }));

import { LandingPage } from "./LandingPage";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("LandingPage", () => {
  it("leads with clear positioning, GitHub and live repo CTAs, and the 3-concept mental model", () => {
    const { container } = render(<LandingPage />);
    const heroSection = container.querySelector("main > section") as HTMLElement;
    const hero = within(heroSection);

    expect(hero.getByText("Works with your existing GitHub repo")).toBeInTheDocument();
    expect(
      hero.getByRole("heading", {
        level: 1,
        name: "Give every coding agent its own workspace."
      })
    ).toBeInTheDocument();
    expect(
      hero.getByText(
        /Run coding agents side by side on one repository\. Give each agent the folders it needs, merge cleanly without branch collisions, and review pull requests right on GitHub\./
      )
    ).toBeInTheDocument();

    expect(hero.getByRole("link", { name: "Connect GitHub" })).toHaveAttribute(
      "href",
      "/connect/github"
    );
    expect(hero.getByRole("link", { name: "Explore live repo" })).toHaveAttribute(
      "href",
      "/slices/gitslice/gitslice"
    );
    expect(hero.getByRole("link", { name: "Read docs" })).toHaveAttribute("href", "/doc");

    const concepts = within(
      screen.getByRole("region", { name: "Three concepts to run agents in parallel." })
    );
    expect(concepts.getByText("01 · Slice")).toBeInTheDocument();
    expect(concepts.getByRole("heading", { name: "Which files you work on" })).toBeInTheDocument();
    expect(concepts.getByText("02 · Workspace")).toBeInTheDocument();
    expect(concepts.getByRole("heading", { name: "Where changes happen" })).toBeInTheDocument();
    expect(concepts.getByText("03 · Changeset")).toBeInTheDocument();
    expect(
      concepts.getByRole("heading", { name: "What gets reviewed & merged" })
    ).toBeInTheDocument();
    expect(concepts.getByRole("link", { name: /Read core concepts/ })).toHaveAttribute(
      "href",
      "/doc/concepts"
    );
  });

  it("links to the source, live changesets, GitHub mirror, docs deep dives, trust pages, and contact email", () => {
    render(<LandingPage />);
    expect(screen.getByRole("link", { name: "gitslice/gitslice" })).toHaveAttribute(
      "href",
      "/slices/gitslice/gitslice"
    );
    expect(screen.getByRole("link", { name: "live changesets" })).toHaveAttribute(
      "href",
      "/changesets?slice=gitslice%2Fgitslice"
    );
    expect(screen.getByRole("link", { name: /Read Gitslice vs\. Git worktrees/ })).toHaveAttribute(
      "href",
      "/doc/vs-worktrees"
    );
    expect(screen.getByRole("link", { name: /Search & SCIP navigation/ })).toHaveAttribute(
      "href",
      "/doc/search"
    );
    const footer = within(screen.getByRole("navigation", { name: "Footer" }));
    expect(footer.getByRole("link", { name: "Source" })).toHaveAttribute(
      "href",
      "/slices/gitslice/gitslice"
    );
    expect(footer.getByRole("link", { name: "GitHub Mirror" })).toHaveAttribute(
      "href",
      "https://github.com/gitslice-io/gitslice"
    );
    expect(footer.getByRole("link", { name: "Blog" })).toHaveAttribute("href", "/blogs");
    expect(footer.getByRole("link", { name: "Docs" })).toHaveAttribute("href", "/doc");
    expect(footer.getByRole("link", { name: "Security" })).toHaveAttribute("href", "/security");
    expect(footer.getByRole("link", { name: "Pricing" })).toHaveAttribute("href", "/pricing");
    expect(footer.getByRole("link", { name: "Changelog" })).toHaveAttribute("href", "/changelog");
    expect(footer.getByRole("link", { name: "Status" })).toHaveAttribute("href", "/status");
    expect(footer.getByRole("link", { name: "About" })).toHaveAttribute("href", "/about");
    expect(footer.getByRole("link", { name: "Privacy" })).toHaveAttribute("href", "/privacy");
    expect(footer.getByRole("link", { name: "Terms" })).toHaveAttribute("href", "/terms");
    const header = within(screen.getByRole("navigation", { name: "Landing page" }));
    expect(header.getByRole("link", { name: "Blog" })).toHaveAttribute("href", "/blogs");
    expect(header.getByRole("link", { name: "Docs" })).toHaveAttribute("href", "/doc");
    expect(header.getByRole("link", { name: "Pricing" })).toHaveAttribute("href", "/pricing");
    expect(header.getByRole("link", { name: "Security" })).toHaveAttribute("href", "/security");
    expect(footer.getByRole("link", { name: "contact@gitslice.io" })).toHaveAttribute(
      "href",
      "mailto:contact@gitslice.io"
    );
  });

  it("switches product interface preview tabs with keyboard and click", () => {
    render(<LandingPage />);
    const tablist = screen.getByRole("tablist", { name: "Product interface views" });
    const reviewTab = within(tablist).getByRole("tab", { name: "Changeset & Server Gates" });
    const autoTab = within(tablist).getByRole("tab", { name: "Folder Policy & Pipelines" });
    const mirrorTab = within(tablist).getByRole("tab", { name: "Zero-Lock-In Git Mirror" });

    expect(reviewTab).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel", { name: "Changeset & Server Gates" })).toBeVisible();

    fireEvent.keyDown(reviewTab, { key: "ArrowRight" });
    expect(autoTab).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel", { name: "Folder Policy & Pipelines" })).toBeVisible();

    fireEvent.click(mirrorTab);
    expect(mirrorTab).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel", { name: "Zero-Lock-In Git Mirror" })).toBeVisible();
  });

  it("renders the four engineering pillars with links to benchmarks and docs", () => {
    render(<LandingPage />);
    const pillars = within(screen.getByRole("region", { name: "Built for parallel coding agents." }));
    for (const title of [
      "Lightweight laptop workspaces",
      "Fast sandboxes & warm caches",
      "Works alongside GitHub today",
      "Clean merges & code intelligence"
    ]) {
      expect(pillars.getByRole("heading", { name: title })).toBeInTheDocument();
    }
  });

  it("shows real-repo workspace benchmarks by default and switches to parallel landing benchmarks", () => {
    render(<LandingPage />);

    // Tab 1 (default): Real-repository workspace benchmarks (Linux kernel APFS/XFS CoW + 100 GiB lazy mount).
    const wsTable = within(screen.getByRole("table", { name: /Linux kernel CoW workspaces/ }));
    const apfsRow = within(wsTable.getByRole("row", { name: /APFS clonefile CoW/ }));
    expect(apfsRow.getByText("36.5 MiB")).toBeInTheDocument();
    expect(apfsRow.getByText("39.7 s")).toBeInTheDocument();
    const lazyRow = within(wsTable.getByRole("row", { name: /NFSv3 \/ FUSE mount/ }));
    expect(lazyRow.getByText("~3 MiB")).toBeInTheDocument();
    expect(lazyRow.getByText("203 ms")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "CoW workspace benchmark" })).toHaveAttribute(
      "href",
      "/blogs/cow-shared-storage-workspaces"
    );
    expect(screen.getByRole("link", { name: "warm build-cache benchmark" })).toHaveAttribute(
      "href",
      "/blogs/warm-build-cache-slices"
    );
    expect(screen.getByRole("link", { name: "full benchmarks" })).toHaveAttribute(
      "href",
      "/slices/gitslice/gitslice?path=%2Fgitslice%2Fsrc%2Fdocs%2Fdesign%2F28_benchmarks.md"
    );

    // Tab 2: Parallel landing retries table (including honest disclosure where Git is faster).
    const benchTablist = screen.getByRole("tablist", { name: "Benchmark views" });
    const landingTab = within(benchTablist).getByRole("tab", {
      name: "Parallel Landing (Git vs Gitslice)"
    });
    fireEvent.click(landingTab);
    expect(landingTab).toHaveAttribute("aria-selected", "true");

    const table = within(screen.getByRole("table", { name: /retries/ }));
    const row16 = within(table.getByRole("row", { name: /own file 16/ }));
    expect(row16.getByText("120")).toBeInTheDocument();
    expect(row16.getByText("5.3 s")).toBeInTheDocument();
    expect(row16.getByText("2.4 s")).toBeInTheDocument();
    expect(row16.getByText("0")).toBeInTheDocument();
    const same8 = within(table.getByRole("row", { name: /One file.* 8 / }));
    expect(same8.getByText("1.4 s")).toBeInTheDocument();
    expect(same8.getByText("1.8 s")).toBeInTheDocument();
    expect(screen.getByText(/local directory/)).toBeInTheDocument();
  });

  it("does not promise a workspace in a second or mention removed config/CLI surfaces", () => {
    const { container } = render(<LandingPage />);
    expect(container.textContent).not.toMatch(/in (about )?a second/i);
    expect(container.textContent).not.toMatch(/merge\.yaml/i);
    expect(container.textContent).not.toMatch(/owners\.yaml/i);
    expect(container.textContent).not.toMatch(/local checkpoints/i);
    expect(container.textContent).not.toMatch(/advisory intents/i);
    expect(container.textContent).not.toMatch(/refs\/global\/main/i);
  });

  it("shows the 5-second parallel flow diagram by default and switches hero workflow tabs", () => {
    render(<LandingPage />);
    const tablist = screen.getByRole("tablist", { name: "Gitslice workflow examples" });
    const parallelTab = within(tablist).getByRole("tab", { name: "Parallel flow" });
    const cliTab = within(tablist).getByRole("tab", { name: "CLI walkthrough" });
    const mcpTab = within(tablist).getByRole("tab", { name: "Agents & MCP" });

    expect(parallelTab).toHaveAttribute("aria-selected", "true");
    expect(cliTab).toHaveAttribute("aria-selected", "false");

    const parallelPanel = screen.getByRole("tabpanel", { name: "Parallel flow" });
    expect(parallelPanel).toBeVisible();
    expect(within(parallelPanel).getByText("acme/storefront")).toBeInTheDocument();
    expect(within(parallelPanel).getByText("checkout/")).toBeInTheDocument();
    expect(within(parallelPanel).getByText("docs/")).toBeInTheDocument();
    expect(within(parallelPanel).getByText("GitHub PR #418")).toBeInTheDocument();
    expect(within(parallelPanel).getByText("GitHub PR #419")).toBeInTheDocument();

    fireEvent.keyDown(parallelTab, { key: "ArrowRight" });
    expect(cliTab).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel", { name: "CLI walkthrough" })).toBeVisible();

    fireEvent.click(mcpTab);
    expect(mcpTab).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel", { name: "Agents & MCP" })).toBeVisible();
  });

  it("toggles between Agent prompt and Terminal CLI and copies both commands", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText }
    });

    render(<LandingPage />);
    const installTablist = screen.getByRole("tablist", { name: "Install method" });
    const agentTab = within(installTablist).getByRole("tab", { name: "Agent prompt" });
    const cliTab = within(installTablist).getByRole("tab", { name: "Terminal CLI" });

    expect(agentTab).toHaveAttribute("aria-selected", "true");
    expect(cliTab).toHaveAttribute("aria-selected", "false");

    const heroPromptBtn = screen.getByRole("button", { name: "Copy agent install prompt" });
    fireEvent.click(heroPromptBtn);

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(
        "Read https://gitslice.io/llms.txt, install gs with GS_INSTALL_SKILL=1, and run gs onboard under my email."
      );
    });

    fireEvent.click(cliTab);
    expect(cliTab).toHaveAttribute("aria-selected", "true");

    const installBtn = screen.getByRole("button", { name: "Copy install command" });
    fireEvent.click(installBtn);

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(
        "curl -fsSL https://gitslice.io/install.sh | GS_INSTALL_SKILL=1 sh"
      );
    });

    const ctaPromptBtn = screen.getByRole("button", { name: "Copy agent prompt" });
    fireEvent.click(ctaPromptBtn);

    await waitFor(() => {
      expect(writeText).toHaveBeenLastCalledWith(
        "Read https://gitslice.io/llms.txt, install gs with GS_INSTALL_SKILL=1, and run gs onboard under my email."
      );
    });
  });

  it("bounds grid tracks and scrollable containers on narrow mobile viewports", () => {
    const { container } = render(<LandingPage />);
    const heroSection = container.querySelector("main > section");
    expect(heroSection).toHaveClass("grid-cols-1");
    expect(heroSection?.firstElementChild).toHaveClass("min-w-0");

    const wsBenchRegion = screen.getByRole("region", {
      name: "Real-repository workspace benchmark results"
    });
    expect(wsBenchRegion).toHaveClass("min-w-0", "overflow-x-auto");
    expect(wsBenchRegion.parentElement).toHaveClass("grid-cols-1");
  });
});
