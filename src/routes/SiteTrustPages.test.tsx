import "@testing-library/jest-dom/vitest";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    children,
    className,
    params,
    to
  }: {
    children: ReactNode;
    className?: string;
    params?: Record<string, string>;
    to: string;
  }) => {
    let href = to;
    for (const [key, value] of Object.entries(params ?? {})) {
      href = href.replace(`$${key}`, value);
    }
    return (
      <a className={className} href={href}>
        {children}
      </a>
    );
  }
}));

import { AboutPage } from "./AboutPage";
import { ChangelogPage } from "./ChangelogPage";
import { PricingPage } from "./PricingPage";
import { PrivacyPage } from "./PrivacyPage";
import { SecurityPage } from "./SecurityPage";
import { StatusPage } from "./StatusPage";
import { TermsPage } from "./TermsPage";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Institutional trust & legal pages", () => {
  it("renders SecurityPage with controls, verified install, and disclosure email", () => {
    render(<SecurityPage />);
    expect(screen.getByRole("heading", { level: 1, name: "Security at Gitslice" })).toBeInTheDocument();
    expect(screen.getByText(/protect_agent_harness: true/)).toBeInTheDocument();
    expect(screen.getByText(/owners\.agent_approval/)).toBeInTheDocument();
    expect(screen.getByText(/gs cs approve-ci/)).toBeInTheDocument();
    expect(screen.getByText(/gs cs allow-secrets/)).toBeInTheDocument();
    expect(screen.getByText(/--from-changeset/)).toBeInTheDocument();
    expect(screen.getByText(/gs workflow grant-slice/)).toBeInTheDocument();
    expect(screen.getByText(/fail closed pre-launch if any declared secret is missing/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "security@gitslice.io" })).toHaveAttribute(
      "href",
      "mailto:security@gitslice.io"
    );
    expect(screen.getByRole("link", { name: "/.well-known/security.txt" })).toHaveAttribute(
      "href",
      "/.well-known/security.txt"
    );
  });

  it("renders PricingPage with three tiers and accessible FAQ disclosures", () => {
    const { container } = render(<PricingPage />);
    expect(screen.getByRole("heading", { level: 1, name: "Simple, transparent plans" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Personal & Open Source" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Team" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Self-Hosted & Enterprise" })).toBeInTheDocument();
    expect(screen.getByText(/Will free accounts lose access/)).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/owners\.yaml/i);
    expect(container.textContent).not.toMatch(/local checkpoints/i);
  });

  it("renders ChangelogPage with dated milestones, CLI releases, and native Gitslice releases link", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        releases: [
          {
            tagName: "v0.4.99",
            commitId: "sha256:fedcba9876543210",
            title: "gs v0.4.99",
            body: "Live native CLI release\n\n- cli: served straight from ReleaseService (fedcba987654)",
            publishedAt: "2026-12-09T01:00:00Z",
            draft: false,
            prerelease: false
          }
        ]
      })
    });
    vi.stubGlobal("fetch", fetchMock);
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <ChangelogPage />
      </QueryClientProvider>
    );
    expect(screen.getByRole("heading", { level: 1, name: "What we've shipped" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "CLI Releases" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "gs v0.4.41" })).toHaveAttribute("href", "/releases/tag/v0.4.41");
    expect(
      screen.getByText(
        "Native multi-agent review loops, cross-model approval gates & standalone polyglot build engine"
      )
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Auto-retries on transient workflow errors & deep-linked review comment notifications"
      )
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Focused Folder Policy (merge & schema rules), fail-closed secrets & runner reconnect recovery"
      )
    ).toBeInTheDocument();
    expect(
      screen.getByText("Semantic changeset impact, peer conflict overlaps & signature code maps")
    ).toBeInTheDocument();
    expect(
      screen.getByText("Workflows & Checks v2: unified version: 2 YAML, gs workflow, CheckVerdicts & //gitslice/templates")
    ).toBeInTheDocument();
    expect(
      screen.getByText("Standalone .gitslice/workflows/*.yaml, Account Workflows Hub, push-driven gs auto & slice: bindings")
    ).toBeInTheDocument();
    expect(
      screen.getByText("Actionable push mirror reconciliation, pause/resume, inbox alerts & real-time Work Inbox")
    ).toBeInTheDocument();
    expect(
      screen.getByText("Canonical /runs/<id> detail page, clickable CLI run links & Stage 1 automation hardening")
    ).toBeInTheDocument();
    expect(
      screen.getByText("Unified .gitslice/config.yaml, flat ./ checkouts & gs push / gs land")
    ).toBeInTheDocument();
    expect(
      screen.getByText("Fail-safe AST merge across 48 languages on server and CLI")
    ).toBeInTheDocument();
    expect(screen.getByText("Reusable automation templates & multi-step pipelines")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Browse Gitslice CLI releases/i })).toHaveAttribute(
      "href",
      "/releases"
    );
    await waitFor(() => {
      expect(screen.getByRole("link", { name: "gs v0.4.99" })).toHaveAttribute("href", "/releases/tag/v0.4.99");
    });
    expect(screen.getByText("Live native CLI release")).toBeInTheDocument();
    expect(screen.getByText("cli: served straight from ReleaseService (fedcba987654)")).toBeInTheDocument();
  });

  it("renders StatusPage and probes same-origin /api/status", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        overall: "operational",
        checkedAt: "2026-11-25T03:30:00.000Z",
        api: { status: "operational", latencyMs: 42, httpStatus: 200 }
      })
    });
    vi.stubGlobal("fetch", fetchMock);
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <StatusPage />
      </QueryClientProvider>
    );
    expect(screen.getByRole("heading", { level: 1, name: "Gitslice Status" })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText("All core systems operational")).toBeInTheDocument();
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/status",
      expect.objectContaining({ method: "GET", cache: "no-store" })
    );
    expect(screen.getByText(/42 ms/)).toBeInTheDocument();
  });

  it("renders AboutPage, PrivacyPage, and TermsPage with clear headings", () => {
    render(<AboutPage />);
    expect(screen.getByRole("heading", { level: 1, name: "Source infrastructure built for parallel work" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Documentation & quickstart" })).toHaveAttribute("href", "/doc");
    expect(screen.getByRole("link", { name: "Gitslice vs. Git worktrees" })).toHaveAttribute(
      "href",
      "/doc/vs-worktrees"
    );
    expect(screen.getByRole("link", { name: "Engineering blog & benchmarks" })).toHaveAttribute("href", "/blogs");
    expect(screen.getByRole("link", { name: "Release changelog" })).toHaveAttribute("href", "/changelog");
    cleanup();

    render(<PrivacyPage />);
    expect(screen.getByRole("heading", { level: 1, name: "Privacy Policy" })).toBeInTheDocument();
    expect(screen.getByText(/do not sell your personal information/i)).toBeInTheDocument();
    cleanup();

    render(<TermsPage />);
    expect(screen.getByRole("heading", { level: 1, name: "Terms of Service" })).toBeInTheDocument();
    expect(screen.getByText(/retain full ownership/i)).toBeInTheDocument();
  });
});
