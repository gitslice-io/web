import "@testing-library/jest-dom/vitest";

import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RpcError } from "../api/rpcError";
import { ChangesetDetailPage } from "./ChangesetDetailPage";
import {
  apiMock,
  changeset,
  cleanupChangesetTestHooks,
  makeChangesetApi,
  mockReviewScroll,
  renderChangesetRoute,
  resetChangesetTestHooks,
  routerMock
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

describe("changeset detail links and errors", () => {
  beforeEach(() => resetChangesetTestHooks());
  afterEach(() => cleanupChangesetTestHooks());

  it("moves a link made from a landed commit's id to the changeset's own link", async () => {
    routerMock.params = { id: "2d15cca3e1b1" };
    const api = makeChangesetApi();
    api.diffChangeset = vi.fn().mockResolvedValue({ changedPaths: [], diff: "" });
    api.getChangeset = vi
      .fn()
      .mockResolvedValue(changeset("cs_cf52df6ccbcb849a1b29b76c6b98335f", "add expenses"));
    apiMock.current = api;

    renderChangesetRoute(<ChangesetDetailPage />);

    expect(
      await screen.findByRole("heading", { level: 1, name: "add expenses" })
    ).toBeInTheDocument();
    expect(api.getChangeset).toHaveBeenCalledWith({ changesetId: "2d15cca3e1b1" });
    await waitFor(() =>
      expect(routerMock.navigate).toHaveBeenCalledWith(
        expect.objectContaining({ params: { id: "cf52df6ccb" }, replace: true, to: "/cs/$id" })
      )
    );
  });

  it("says why a changeset did not load", async () => {
    for (const [status, title, action] of [
      [404, "No changeset 2d15cca3e1b1", null],
      [403, "You can't see this changeset", "Claim agents"],
      [401, "Sign in to see this changeset", "Sign in"],
      [500, "Unable to load changeset", null]
    ] as const) {
      routerMock.params = { id: "2d15cca3e1b1" };
      const api = makeChangesetApi();
      api.getChangeset = vi.fn().mockRejectedValue(new RpcError(status, { message: "nope" }));
      apiMock.current = api;
      renderChangesetRoute(<ChangesetDetailPage />);
      expect(await screen.findByRole("heading", { name: title })).toBeInTheDocument();
      if (action) {
        expect(screen.getByRole("link", { name: action })).toBeInTheDocument();
      }
      cleanup();
    }
  });

  it("keeps a changeset's own link", async () => {
    routerMock.params = { id: "cf52df6ccb" };
    const api = makeChangesetApi();
    api.diffChangeset = vi.fn().mockResolvedValue({ changedPaths: [], diff: "" });
    api.getChangeset = vi
      .fn()
      .mockResolvedValue(changeset("cs_cf52df6ccbcb849a1b29b76c6b98335f", "add expenses"));
    apiMock.current = api;

    renderChangesetRoute(<ChangesetDetailPage />);

    expect(
      await screen.findByRole("heading", { level: 1, name: "add expenses" })
    ).toBeInTheDocument();
    expect(routerMock.navigate).not.toHaveBeenCalledWith(expect.objectContaining({ to: "/cs/$id" }));
  });

  it("names the browser tab after the changeset once it has loaded", async () => {
    routerMock.params = { id: "cf52df6ccb" };
    const api = makeChangesetApi();
    api.diffChangeset = vi.fn().mockResolvedValue({ changedPaths: [], diff: "" });
    api.getChangeset = vi
      .fn()
      .mockResolvedValue(changeset("cs_cf52df6ccbcb849a1b29b76c6b98335f", "add expenses"));
    apiMock.current = api;
    document.title = "Gitslice";

    renderChangesetRoute(<ChangesetDetailPage />);

    expect(
      await screen.findByRole("heading", { level: 1, name: "add expenses" })
    ).toBeInTheDocument();
    await waitFor(() => expect(document.title).toBe("add expenses · acme/payment · Gitslice"));
  });

  it("exposes Agent context, version pill, and Open GitHub PR in the sticky decision bar", async () => {
    routerMock.params = { id: "cs_conv" };
    routerMock.search = {};
    const api = makeChangesetApi();
    const detail = changeset("cs_conv", "ship agent-authored fix", {
      patchsetId: "ps_conv_3",
      patchsetNumber: "3",
      status: "submitted"
    });
    detail.externalPr = {
      number: 412,
      state: "merged",
      url: "https://github.com/acme/payment/pull/412"
    };
    detail.patchsets![0].conversationSummary = {
      harness: "claude_code",
      models: ["claude-sonnet-4"],
      turnCount: 7
    };
    api.getChangeset = vi.fn().mockResolvedValue(detail);
    apiMock.current = api;

    const scrollReviewTabs = mockReviewScroll();
    renderChangesetRoute(<ChangesetDetailPage />);
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByTestId("decision-bar")).toBeNull();
    scrollReviewTabs(-1);
    const bar = await screen.findByTestId("decision-bar");
    expect(within(bar).getByText("Submitted")).toBeInTheDocument();
    expect(within(bar).getByText("ship agent-authored fix")).toBeInTheDocument();
    expect(within(bar).getByText("v3")).toBeInTheDocument();
    expect(within(bar).getAllByRole("link")).toHaveLength(1);
    expect(within(bar).getByRole("link", { name: "Open GitHub PR" })).toHaveAttribute(
      "href",
      "https://github.com/acme/payment/pull/412"
    );

    fireEvent.click(within(bar).getByRole("button", { name: /Agent context/i }));
    expect(routerMock.search).toEqual({ conversation: "ps_conv_3" });
  });

  it("displays linked issues in the changeset header", async () => {
    routerMock.params = { id: "cs_issues" };
    const api = makeChangesetApi();
    api.diffChangeset = vi.fn().mockResolvedValue({ changedPaths: [], diff: "" });
    const detail = changeset("cs_issues", "fix payment retries");
    detail.linkedIssues = [
      {
        issueId: "iss_9",
        number: "9",
        relation: "fixes",
        slice: { account: "acme", slice: "payment" },
        status: "open",
        title: "Retry idempotency bug"
      }
    ];
    api.getChangeset = vi.fn().mockResolvedValue(detail);
    apiMock.current = api;

    renderChangesetRoute(<ChangesetDetailPage />);

    const list = await screen.findByRole("list", { name: "Linked issues" });
    expect(within(list).getByText("Fixes")).toBeInTheDocument();
    expect(within(list).getByText("#9")).toBeInTheDocument();
    expect(within(list).getByText("Retry idempotency bug")).toBeInTheDocument();
    expect(within(list).getByText("open")).toBeInTheDocument();
  });
});
