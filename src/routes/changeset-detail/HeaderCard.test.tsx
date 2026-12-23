import "@testing-library/jest-dom/vitest";

import {
  RouterContextProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter
} from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { HeaderCard } from "./HeaderCard";

function renderCard(props: Partial<Parameters<typeof HeaderCard>[0]> = {}) {
  const router = createRouter({
    history: createMemoryHistory(),
    routeTree: createRootRoute()
  });
  const base = {
    abandonPending: false,
    abandonReason: "",
    actionBusy: false,
    actionError: "",
    canUseReviewActions: true,
    changeset: {
      description: "Why it **changed**.",
      id: "cs_1",
      status: "draft",
      title: "Tighten authorization"
    },
    dependentChangesets: [],
    mergePending: false,
    onAbandon: vi.fn(),
    onAbandonReasonChange: vi.fn(),
    onMerge: vi.fn(),
    terminal: false
  };
  return render(
    <RouterContextProvider router={router}>
      <HeaderCard {...base} {...props} />
    </RouterContextProvider>
  );
}

function openOptions() {
  fireEvent.click(screen.getByRole("button", { name: "Changeset options" }));
}

describe("HeaderCard title and description", () => {
  afterEach(cleanup);

  it("shows the title and renders the description as Markdown", async () => {
    renderCard();
    expect(screen.getByRole("heading", { name: "Tighten authorization" })).toBeInTheDocument();
    expect(await screen.findByText("changed")).toBeInstanceOf(HTMLElement);
    expect((await screen.findByText("changed")).tagName).toBe("STRONG");
  });

  it("offers no edit without permission or once the changeset is no longer a draft", () => {
    renderCard();
    openOptions();
    expect(screen.queryByRole("menuitem", { name: /^Edit/ })).toBeNull();
    cleanup();
    renderCard({
      changeset: { id: "cs_1", status: "published", title: "t" },
      onSaveInfo: vi.fn()
    });
    openOptions();
    expect(screen.queryByRole("menuitem", { name: /^Edit/ })).toBeNull();
  });

  it("keeps copy actions in the options menu and the id inline", () => {
    renderCard({
      changeset: {
        baseCommitId: "sha256:c9828db24968abcdef1234",
        id: "cs_1",
        status: "draft",
        title: "t"
      }
    });
    expect(screen.getByRole("button", { name: /^Copy changeset ID/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Details|Hide/ })).toBeNull();
    openOptions();
    expect(screen.getByRole("menuitem", { name: "Copy link" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /^Copy ID/ })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /^Copy base commit c9828db24968/ })).toBeInTheDocument();
  });

  it("saves an edited title and description", async () => {
    const onSaveInfo = vi.fn().mockResolvedValue(undefined);
    renderCard({ onSaveInfo });
    openOptions();
    fireEvent.click(screen.getByRole("menuitem", { name: /^Edit/ }));
    fireEvent.change(await screen.findByLabelText(/^Title/), {
      target: { value: "  Tighten auth  " }
    });
    fireEvent.change(screen.getByLabelText("Description"), {
      target: { value: "New body" }
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(onSaveInfo).toHaveBeenCalledWith("Tighten auth", "New body"));
    await waitFor(() => expect(screen.queryByLabelText("Description")).toBeNull());
  });

  it("keeps the editor open and shows the error when saving fails", async () => {
    const onSaveInfo = vi.fn().mockRejectedValue(new Error("only while it is open"));
    renderCard({ onSaveInfo });
    openOptions();
    fireEvent.click(screen.getByRole("menuitem", { name: /^Edit/ }));
    fireEvent.change(await screen.findByLabelText(/^Title/), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/only while it is open/)).toBeInTheDocument();
    expect(screen.getByLabelText("Description")).toBeInTheDocument();
  });

  it("hides review actions including Merge on terminal changesets and strips sha256 prefix from base commit", () => {
    renderCard({
      canSubmit: true,
      canUseReviewActions: true,
      changeset: {
        baseCommitId: "sha256:c9828db24968abcdef1234",
        id: "cs_1",
        status: "submitted",
        title: "Landed change"
      },
      terminal: true
    });
    expect(screen.queryByRole("button", { name: "Submit" })).not.toBeInTheDocument();
    openOptions();
    expect(screen.getByRole("menuitem", { name: /^Copy base commit c9828db24968/ })).toBeInTheDocument();
  });

  it("omits the linked issues strip when no issues are linked", () => {
    renderCard();
    expect(screen.queryByText("Linked issues")).toBeNull();
  });

  it("renders linked issues with relation, status, and slice issue links", () => {
    renderCard({
      changeset: {
        authoringSlice: { account: "acme", slice: "payment" },
        id: "cs_1",
        linkedIssues: [
          {
            issueId: "iss_1",
            number: "4",
            relation: "fixes",
            slice: { account: "acme", slice: "payment" },
            status: "closed",
            title: "Fix public slice auto-compute"
          },
          {
            issueId: "iss_2",
            number: "12",
            relation: "mentions",
            slice: { account: "acme", slice: "payment" },
            status: "open",
            title: "Add telemetry hooks"
          },
          {
            issueId: "iss_3",
            number: "7",
            relation: "mentions",
            slice: { account: "acme", slice: "web" },
            status: "open",
            title: "Surface linked issues in UI"
          }
        ],
        status: "submitted",
        title: "Fix public slice auto-compute"
      },
      terminal: true
    });

    const list = screen.getByRole("list", { name: "Linked issues" });
    const links = list.querySelectorAll("a");
    expect(links).toHaveLength(3);

    expect(links[0]).toHaveAttribute("href", "/slices/acme/payment/issues/4");
    expect(links[0]).toHaveTextContent("Fixes");
    expect(links[0]).toHaveTextContent("#4");
    expect(links[0]).toHaveTextContent("Fix public slice auto-compute");
    expect(links[0]).toHaveTextContent("closed");

    expect(links[1]).toHaveAttribute("href", "/slices/acme/payment/issues/12");
    expect(links[1]).not.toHaveTextContent("Fixes");
    expect(links[1]).toHaveTextContent("#12");
    expect(links[1]).toHaveTextContent("Add telemetry hooks");
    expect(links[1]).toHaveTextContent("open");

    expect(links[2]).toHaveAttribute("href", "/slices/acme/web/issues/7");
    expect(links[2]).toHaveTextContent("acme/web#7");
  });
});
