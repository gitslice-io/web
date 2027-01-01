import "@testing-library/jest-dom/vitest";

import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ChangesetDetailPage } from "./ChangesetDetailPage";
import {
  apiMock,
  changeset,
  cleanupChangesetTestHooks,
  makeChangesetApi,
  mockReviewScroll,
  renderChangesetRoute,
  resetChangesetTestHooks,
  routerMock,
  selectionMock
} from "./changesetDetailTestHelpers";

vi.mock("../api/useApi", async () => {
  const { apiMock } = await import("./changesetDetailTestHelpers");
  return {
    useApi: () => apiMock.current
  };
});

vi.mock("@clerk/tanstack-react-start", () => ({
  useAuth: () => ({
    isLoaded: true,
    isSignedIn: true
  })
}));

vi.mock("@tanstack/react-router", async () => {
  const [React, { makeRouterLink, routerMock }] = await Promise.all([
    import("react"),
    import("./changesetDetailTestHelpers")
  ]);
  return {
    Link: makeRouterLink,
    useNavigate: () => routerMock.navigate,
    useParams: () => routerMock.params,
    useRouter: () => ({ history: { back: routerMock.back, push: vi.fn() } }),
    useSearch: () =>
      React.useSyncExternalStore(
        routerMock.subscribe,
        () => routerMock.search,
        () => routerMock.search
      )
  };
});

vi.mock("../state/selection", async () => {
  const { selectionMock } = await import("./changesetDetailTestHelpers");
  return {
    useSelection: () => selectionMock.current
  };
});

vi.mock("../components/diff/DiffViewer", async () => {
  const { MockDiffViewer } = await import("./changesetDetailTestHelpers");
  return {
    DiffViewer: MockDiffViewer
  };
});

describe("changeset detail dependencies, errors, and review gating", () => {
  beforeEach(() => resetChangesetTestHooks());
  afterEach(() => cleanupChangesetTestHooks());

  it("shows dependent (child) changesets on changeset detail", async () => {
    routerMock.params = { id: "cs_child" };
    routerMock.search = {};
    const api = makeChangesetApi();
    api.getChangeset = vi.fn().mockResolvedValue(
      changeset("cs_child", "use parser in payment API", {
        parentChangesetId: "cs_root",
        parentPatchsetId: "ps_root_1"
      })
    );
    // cs_grandchild is based on cs_child; the slice's changeset list is how
    // dependents are resolved.
    api.listChangesets = vi.fn().mockResolvedValue({
      changesets: [
        changeset("cs_child", "use parser in payment API", {
          parentChangesetId: "cs_root"
        }),
        changeset("cs_grandchild", "update tests for API behavior", {
          parentChangesetId: "cs_child"
        }),
        changeset("cs_sibling", "expose parser metrics", {
          parentChangesetId: "cs_root"
        })
      ]
    });
    apiMock.current = api;

    renderChangesetRoute(<ChangesetDetailPage />);

    expect(
      await screen.findByRole("heading", { level: 1, name: "use parser in payment API" })
    ).toBeInTheDocument();
    // Exactly one dependent (cs_grandchild), alongside the base link to cs_root.
    expect(screen.getByText("Base changeset")).toBeInTheDocument();
    expect(await screen.findByText("Dependent")).toBeInTheDocument();
    expect(screen.getAllByText("Dependent")).toHaveLength(1);
    // StackStrip renders all 4 stack layers with position and Prev/Next links.
    const stackStrip = await screen.findByTestId("stack-strip");
    expect(stackStrip).toHaveTextContent("2 of 4");
    expect(stackStrip).toHaveTextContent("introduce parser");
    expect(stackStrip).toHaveTextContent("update tests for API behavior");
    expect(stackStrip).toHaveTextContent("expose parser metrics");
    expect(api.listChangesets).toHaveBeenCalledWith({
      authoringSlice: { account: "acme", slice: "payment" },
      limit: 200,
      summary: true
    });
  });

  it("shows guidance message for merge network errors", async () => {
    routerMock.params = { id: "cs_child" };
    routerMock.search = {};
    const api = makeChangesetApi();
    api.submitChangeset = vi.fn().mockRejectedValue(
      new TypeError("Failed to fetch")
    );
    api.getChangeset = vi.fn().mockResolvedValue(
      changeset("cs_child", "use parser in payment API", {
        patchsetId: "ps_child_1",
        patchsetNumber: "1"
      })
    );
    apiMock.current = api;

    renderChangesetRoute(<ChangesetDetailPage />);

    const [submitButton] = await screen.findAllByRole("button", { name: "Submit" });
    fireEvent.click(submitButton);

    expect(
      await screen.findByText(
        "The submit request did not complete. Large changesets can take a couple of minutes — keep this tab in the foreground and try again."
      )
    ).toBeInTheDocument();
  });

  it("shows server error message for non-network submit errors", async () => {
    routerMock.params = { id: "cs_child" };
    routerMock.search = {};
    const api = makeChangesetApi();
    api.submitChangeset = vi.fn().mockRejectedValue(
      new Error("Changeset conflicts with base")
    );
    api.getChangeset = vi.fn().mockResolvedValue(
      changeset("cs_child", "use parser in payment API", {
        patchsetId: "ps_child_1",
        patchsetNumber: "1"
      })
    );
    apiMock.current = api;

    renderChangesetRoute(<ChangesetDetailPage />);

    const [submitButton] = await screen.findAllByRole("button", { name: "Submit" });
    fireEvent.click(submitButton);

    expect(
      await screen.findByText("Changeset conflicts with base")
    ).toBeInTheDocument();
  });

  it("gates Submit, Abandon, and Edit on changeset ownership, collaborators, controller attribution, and contributor role", async () => {
    routerMock.params = { id: "cs_child" };
    routerMock.search = {};

    // 1. Non-owner writer on acme cannot submit, abandon, or edit alice's changeset.
    selectionMock.current = {
      account: "nic",
      accounts: ["nic", "acme"],
      memberships: [
        { account: "nic", kind: "personal", role: "owner" },
        { account: "acme", kind: "organization", role: "writer" }
      ],
      subjectId: "user_nic"
    };
    const api = makeChangesetApi();
    api.getChangeset = vi.fn().mockResolvedValue(changeset("cs_child", "alice work"));
    apiMock.current = api;

    renderChangesetRoute(<ChangesetDetailPage />);
    expect(await screen.findByRole("heading", { level: 1, name: "alice work" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Submit" })).toBeNull();
    // A reviewer can still approve the stack, but cannot abandon someone else's work.
    const more = screen.getByRole("button", { name: "More changeset actions" });
    fireEvent.click(more);
    expect(screen.getByRole("button", { name: /Approve stack/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Abandon" })).toBeNull();
    fireEvent.click(more);
    fireEvent.click(screen.getByRole("button", { name: "Changeset options" }));
    expect(screen.queryByRole("menuitem", { name: /^Edit/ })).toBeNull();
    cleanup();

    // 2. Collaborator with shared contributor role can edit & abandon, but not submit.
    selectionMock.current = {
      account: "nic",
      accounts: ["nic"],
      memberships: [{ account: "nic", kind: "personal", role: "owner" }],
      subjectId: "user_nic"
    };
    const contribApi = makeChangesetApi();
    contribApi.listSharedSlices = vi.fn().mockResolvedValue({
      slices: [{ role: "contributor", slice: { ref: { account: "acme", slice: "payment" } } }]
    });
    contribApi.getChangeset = vi.fn().mockResolvedValue({
      ...changeset("cs_child", "collab work"),
      collaborators: ["nic"]
    });
    apiMock.current = contribApi;

    renderChangesetRoute(<ChangesetDetailPage />);
    const contributorActions = await screen.findByRole("button", { name: "More changeset actions" });
    fireEvent.click(contributorActions);
    expect(screen.getByRole("button", { name: "Abandon" })).toBeInTheDocument();
    fireEvent.click(contributorActions);
    fireEvent.click(screen.getByRole("button", { name: "Changeset options" }));
    expect(screen.getByRole("menuitem", { name: /^Edit/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Submit" })).toBeNull();
    cleanup();

    // 3. Human controller of an agent author gets Edit, Submit, and Abandon via attribution.controllerUsername.
    const ctrlApi = makeChangesetApi();
    ctrlApi.getChangeset = vi.fn().mockResolvedValue({
      ...changeset("cs_child", "agent work"),
      author: "web-agent",
      attribution: {
        actingSubjectId: "agent_web",
        actingUsername: "web-agent",
        controllerSubjectId: "user_nic",
        controllerUsername: "nic"
      }
    });
    apiMock.current = ctrlApi;

    renderChangesetRoute(<ChangesetDetailPage />);
    expect((await screen.findAllByRole("button", { name: "Submit" })).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "More changeset actions" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Changeset options" }));
    expect(screen.getByRole("menuitem", { name: /^Edit/ })).toBeInTheDocument();
  });

  it("defaults to Files changed tab and renders a single ReviewDiscussionPanel on Discussion & Reviews tab without duplicate sibling keys", async () => {
    routerMock.params = { id: "cs_child" };
    routerMock.search = {};

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const api = makeChangesetApi();
      api.getChangeset = vi.fn().mockResolvedValue(changeset("cs_child", "single discussion banner"));
      apiMock.current = api;

      renderChangesetRoute(<ChangesetDetailPage />);
      expect(
        await screen.findByRole("heading", { level: 1, name: "single discussion banner" })
      ).toBeInTheDocument();

      // Files changed tab is active by default so the diff starts immediately near the top.
      const filesTab = screen.getByRole("tab", { name: /Files changed/i });
      const discussionTab = screen.getByRole("tab", { name: /Discussion & Reviews/i });
      expect(filesTab).toHaveAttribute("aria-selected", "true");
      expect(discussionTab).toHaveAttribute("aria-selected", "false");
      expect(screen.getByTestId("diff-viewer")).toBeVisible();
      expect(screen.queryByRole("button", { name: "Add comment" })).toBeNull();

      fireEvent.keyDown(filesTab, { key: "ArrowRight" });
      expect(discussionTab).toHaveFocus();
      fireEvent.keyDown(discussionTab, { key: "Home" });
      expect(filesTab).toHaveFocus();

      // Switch to Discussion & Reviews tab.
      fireEvent.click(discussionTab);
      expect(discussionTab).toHaveAttribute("aria-selected", "true");
      expect(filesTab).toHaveAttribute("aria-selected", "false");

      // Trigger multiple re-renders that toggle siblings inside <section>
      // (which previously caused React's keyed reconciliation to orphan
      // duplicate ReviewDiscussionPanel nodes when it shared DiffViewer's key).
      fireEvent.click(screen.getByRole("button", { name: "Changeset options" }));
      fireEvent.click(screen.getByRole("button", { name: "Changeset options" }));
      fireEvent.click(screen.getByRole("button", { name: "Changeset options" }));

      expect(screen.getAllByRole("button", { name: "Add comment" })).toHaveLength(1);
      const duplicateKeyCalls = errorSpy.mock.calls.filter((args) =>
        args.some((arg) => typeof arg === "string" && arg.includes("same key"))
      );
      expect(duplicateKeyCalls).toHaveLength(0);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("shows live unresolved thread count on Discussion tab and surfaces contextual Approve CTA in the sticky decision bar", async () => {
    routerMock.params = { id: "cs_review" };
    routerMock.search = {};

    const approveChangeset = vi.fn().mockResolvedValue({});
    const api = {
      ...makeChangesetApi(),
      approveChangeset,
      listChangesetReviews: vi.fn().mockResolvedValue({
        reviews: [
          {
            id: "rev_1",
            verdict: "commented",
            username: "bob",
            body: "Looks close!"
          }
        ]
      }),
      listReviewThreads: vi.fn().mockResolvedValue({
        threads: [
          {
            id: "th_1",
            path: "/acme/payment/parser.go",
            startLine: 12,
            status: "open",
            comments: [{ id: "c_1", body: "Handle empty input", username: "bob" }]
          }
        ]
      })
    };
    api.getChangeset = vi.fn().mockResolvedValue({
      ...changeset("cs_review", "guard empty parser payload", {
        patchsetId: "ps_review_2",
        patchsetNumber: "2"
      }),
      unresolvedThreadCount: 1
    });
    apiMock.current = api;

    const scrollReviewTabs = mockReviewScroll();
    renderChangesetRoute(<ChangesetDetailPage />);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByTestId("decision-bar")).toBeNull();
    scrollReviewTabs(-1);
    const bar = await screen.findByTestId("decision-bar");
    expect(within(bar).getByText("v2")).toBeInTheDocument();
    // Reviewer (nic on alice's changeset) gets dominant Approve CTA in decision bar.
    const approveBtn = within(bar).getByRole("button", { name: "Approve" });
    fireEvent.click(approveBtn);
    await waitFor(() =>
      expect(approveChangeset).toHaveBeenCalledWith({ changesetId: "cs_review" })
    );

    scrollReviewTabs(24);
    expect(screen.queryByTestId("decision-bar")).toBeNull();

    // Discussion tab reflects live review + thread count and unresolved badge.
    const discussionTab = screen.getByRole("tab", { name: /Discussion & Reviews/i });
    await waitFor(() => expect(discussionTab).toHaveTextContent("2"));
    expect(discussionTab).toHaveTextContent("1 unresolved");

    // Clicking an unresolved inline thread jump link switches back to Files changed tab.
    fireEvent.click(discussionTab);
    const jumpButton = await screen.findByRole("button", { name: /parser\.go:12/i });
    fireEvent.click(jumpButton);
    expect(screen.getByRole("tab", { name: /Files changed/i })).toHaveAttribute(
      "aria-selected",
      "true"
    );
  });

  it("shows server summary discussion count immediately while review queries are still pending and avoids flashing 0", async () => {
    routerMock.params = { id: "cs_summary" };
    routerMock.search = {};

    let resolveThreads!: (value: { threads: unknown[] }) => void;
    let resolveReviews!: (value: { reviews: unknown[] }) => void;
    const api = {
      ...makeChangesetApi(),
      listReviewThreads: vi.fn(
        () =>
          new Promise((resolve) => {
            resolveThreads = resolve;
          })
      ),
      listChangesetReviews: vi.fn(
        () =>
          new Promise((resolve) => {
            resolveReviews = resolve;
          })
      )
    };
    api.getChangeset = vi.fn().mockResolvedValue({
      ...changeset("cs_summary", "dozens of discussions"),
      reviewThreadCount: 19,
      reviewCount: 5,
      unresolvedThreadCount: 3
    });
    apiMock.current = api;

    renderChangesetRoute(<ChangesetDetailPage />);
    await screen.findByRole("heading", { level: 1, name: "dozens of discussions" });

    // Before listReviewThreads / listChangesetReviews resolve, the tab already shows 24 (never 0).
    const discussionTab = screen.getByRole("tab", { name: /Discussion & Reviews \(24\), 3 unresolved/i });
    expect(discussionTab).toHaveTextContent("24");
    expect(discussionTab).not.toHaveTextContent("0");

    // Once the live lists resolve, live counts take over.
    resolveThreads({
      threads: [
        { id: "t1", status: "open", comments: [] },
        { id: "t2", status: "resolved", comments: [] }
      ]
    });
    resolveReviews({
      reviews: [{ id: "r1", verdict: "commented", username: "bob", body: "hi" }]
    });
    await waitFor(() => expect(discussionTab).toHaveTextContent("3"));
  });

  it("shows a loading ellipsis instead of 0 when summary counts are absent and review queries are pending", async () => {
    routerMock.params = { id: "cs_pending_zero" };
    routerMock.search = {};

    let resolveThreads!: (value: { threads: unknown[] }) => void;
    let resolveReviews!: (value: { reviews: unknown[] }) => void;
    const api = {
      ...makeChangesetApi(),
      listReviewThreads: vi.fn(
        () =>
          new Promise((resolve) => {
            resolveThreads = resolve;
          })
      ),
      listChangesetReviews: vi.fn(
        () =>
          new Promise((resolve) => {
            resolveReviews = resolve;
          })
      )
    };
    api.getChangeset = vi.fn().mockResolvedValue(changeset("cs_pending_zero", "cold changeset"));
    apiMock.current = api;

    renderChangesetRoute(<ChangesetDetailPage />);
    await screen.findByRole("heading", { level: 1, name: "cold changeset" });

    const discussionTab = screen.getByRole("tab", { name: /^Discussion & Reviews$/i });
    expect(discussionTab).toHaveTextContent("…");
    expect(discussionTab).not.toHaveTextContent("0");

    resolveThreads({ threads: [] });
    resolveReviews({ reviews: [] });
    await waitFor(() =>
      expect(screen.getByRole("tab", { name: /Discussion & Reviews \(0\)/i })).toHaveTextContent("0")
    );
  });
});
