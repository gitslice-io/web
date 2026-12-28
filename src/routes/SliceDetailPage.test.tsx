import "@testing-library/jest-dom/vitest";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SliceDetailPage } from "./SliceDetailPage";
import { SliceSettingsPage } from "./SliceSettingsPage";
import {
  apiMock,
  authMock,
  cleanupSlicePagesHooks,
  expectHealthy,
  flushAsync,
  makeSlicePagesApi,
  renderSliceRoute,
  resetSlicePagesHooks,
  routerMock,
  selectionMock
} from "./slicePagesTestHelpers";

vi.mock("../api/useApi", async () => {
  const { apiMock } = await import("./slicePagesTestHelpers");
  return { useApi: () => apiMock.current };
});

vi.mock("@clerk/tanstack-react-start", async () => {
  const { authMock } = await import("./slicePagesTestHelpers");
  return { useAuth: () => authMock.current };
});

vi.mock("@tanstack/react-router", async () => {
  const { makeRouterLink, routerMock } = await import("./slicePagesTestHelpers");
  return {
    Link: makeRouterLink,
    useNavigate: () => routerMock.navigate,
    useParams: () => routerMock.params,
    useRouter: () => ({ history: { back: routerMock.back, push: routerMock.push } }),
    useSearch: () => routerMock.search
  };
});

vi.mock("../state/selection", async () => {
  const { selectionMock } = await import("./slicePagesTestHelpers");
  return { useSelection: () => selectionMock.current };
});

describe("slice detail route page", () => {
  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    consoleError = resetSlicePagesHooks();
  });

  afterEach(() => {
    cleanupSlicePagesHooks(consoleError);
  });

  it("explains account access even when a lower slice grant exists", async () => {
    authMock.current = { isLoaded: true, isSignedIn: true };
    routerMock.search = { sliceView: "access" };
    selectionMock.current.memberships = [{ account: "nic", kind: "organization", role: "writer" }];
    apiMock.current.listSharedSlices = vi.fn().mockResolvedValue({
      slices: [{ role: "reader", slice: { ref: routerMock.params } }]
    });
    renderSliceRoute(<SliceDetailPage />);
    expect(await screen.findByText("Effective role · writer")).toBeInTheDocument();
    expect(screen.getByText("reader")).toBeInTheDocument();
    expect(screen.getByText("Manage account secrets and runners").parentElement).toHaveTextContent("Restricted");
    expect(screen.getByText("Submit changes").parentElement).toHaveTextContent("Allowed");
  });

  it("scopes automation browsing, filters workflows and keeps visitors read only", async () => {
    routerMock.search = { sliceView: "automations", folder: "/nic-other" };
    const getFolderPolicy = vi.fn().mockResolvedValue({
      automations: [
        { id: "publish", on: ["manual"], action: "http" },
        { id: "lint", on: ["push"], action: "check" }
      ]
    });
    const listAutomationRuns = vi.fn().mockResolvedValue({ runs: [] });
    Object.assign(apiMock.current, { getFolderPolicy, listAutomationRuns });
    renderSliceRoute(<SliceDetailPage />);
    expect(await screen.findByText("Sign in to run")).toBeInTheDocument();
    expect(getFolderPolicy).toHaveBeenCalledWith({ path: "/nic" });
    expect(screen.queryByRole("button", { name: "Run" })).toBeNull();
    expect(listAutomationRuns).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Find a workflow"), { target: { value: "LINT" } });
    expect(screen.queryByText("Sign in to run")).toBeNull();
    expect(screen.getByRole("button", { name: /lint/ })).toHaveAttribute("aria-pressed", "true");
    fireEvent.change(screen.getByLabelText("Find a workflow"), { target: { value: "missing" } });
    expect(screen.getByText("No matching workflows")).toBeInTheDocument();
    expect(listAutomationRuns).not.toHaveBeenCalled();
  });

  it("loads recent runs for signed-in workflow viewers", async () => {
    authMock.current = { isLoaded: true, isSignedIn: true };
    routerMock.search = { sliceView: "automations" };
    const listAutomationRuns = vi.fn().mockResolvedValue({ runs: [] });
    Object.assign(apiMock.current, {
      getFolderPolicy: vi.fn().mockResolvedValue({
        automations: [{ id: "lint", on: ["push"], action: "check" }]
      }),
      listAutomationRuns
    });
    renderSliceRoute(<SliceDetailPage />);
    expect(await screen.findByText("No runs yet.")).toBeInTheDocument();
    expect(listAutomationRuns).toHaveBeenCalledWith({ account: "nic", automationId: "lint", limit: 5 });
  });

  it("queries slice_related workflows and folder_effective_checks for public slice discovery while preserving folder policy inspector", async () => {
    authMock.current = { isLoaded: true, isSignedIn: false };
    routerMock.search = { sliceView: "automations" };
    const listAutomations = vi.fn().mockImplementation(async (req: { scope?: string }) => {
      if (req.scope === "folder_effective_checks") {
        return {
          automations: [
            {
              id: "web/build",
              folder: "/nic/web",
              on: ["changeset.created"],
              action: "bash",
              checks: ["web/build"],
              required: true,
              lastRun: { id: "arun_eff_1", status: "succeeded" }
            }
          ]
        };
      }
      return {
        automations: [
          {
            id: "web/deploy",
            displayName: "Deploy Web",
            folder: "/nic/web",
            on: ["push", "manual"],
            action: "bash"
          }
        ],
        commitId: "sha256:11223344",
        sourceRef: "refs/accounts/nic/main"
      };
    });
    const getFolderPolicy = vi.fn().mockResolvedValue({
      ref: "refs/accounts/nic/main",
      commitId: "sha256:11223344",
      checks: [],
      automations: []
    });
    Object.assign(apiMock.current, { listAutomations, getFolderPolicy });
    renderSliceRoute(<SliceDetailPage />);

    expect(await screen.findByRole("link", { name: "Deploy Web" })).toBeInTheDocument();
    expect(listAutomations).toHaveBeenCalledWith(
      expect.objectContaining({
        scope: "slice_related",
        account: "nic",
        slice: "nic/home"
      })
    );
    expect(listAutomations).toHaveBeenCalledWith(
      expect.objectContaining({
        scope: "folder_effective_checks",
        path: "/nic"
      })
    );
    expect(screen.getByText(/Folder policy inspector/)).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: /succeeded/i })).toHaveAttribute(
      "href",
      "/runs/arun_eff_1"
    );
  });

  it("keeps identical breadcrumbs, fixed-height PageHeader, and container width across Code, Automations, Access, and Settings tabs", async () => {
    authMock.current = { isLoaded: true, isSignedIn: true };
    Object.assign(apiMock.current, {
      getFolderPolicy: vi.fn().mockResolvedValue({ automations: [], checks: [] }),
      listAutomationRuns: vi.fn().mockResolvedValue({ runs: [] }),
      listSliceMembers: vi.fn().mockResolvedValue({ members: [], groupMembers: [] })
    });

    const inspectTab = async (setup: () => void, waitForReady: () => Promise<unknown>, el: JSX.Element) => {
      cleanup();
      setup();
      renderSliceRoute(el);
      await waitForReady();
      const header = screen.getByRole("banner");
      const section = header.closest("section");
      const breadcrumb = screen.getByRole("navigation", { name: "Breadcrumb" });
      const crumbs = Array.from(breadcrumb.querySelectorAll("li")).map((li) =>
        (li.textContent ?? "").replace(/›/g, "").trim()
      );
      return {
        layout: header.getAttribute("data-layout"),
        headerClassName: header.className,
        sectionClassName: section?.className ?? "",
        crumbs
      };
    };

    const code = await inspectTab(
      () => {
        routerMock.search = {};
      },
      () => screen.findAllByText("Files"),
      <SliceDetailPage />
    );
    const automations = await inspectTab(
      () => {
        routerMock.search = { sliceView: "automations" };
      },
      () => screen.findByRole("heading", { level: 1, name: "Automations" }),
      <SliceDetailPage />
    );
    const access = await inspectTab(
      () => {
        routerMock.search = { sliceView: "access" };
      },
      () => screen.findByRole("heading", { level: 1, name: "Your access" }),
      <SliceDetailPage />
    );
    const settings = await inspectTab(
      () => {
        routerMock.search = {};
      },
      () => screen.findByRole("heading", { name: "People" }),
      <SliceSettingsPage />
    );

    for (const tab of [code, automations, access, settings]) {
      expect(tab.layout).toBe("tabs");
      expect(tab.crumbs).toEqual(["Home", "@nic", "home"]);
      expect(tab.headerClassName).toBe(code.headerClassName);
      expect(tab.headerClassName).toContain("h-[3.25rem]");
      expect(tab.sectionClassName).toContain("max-w-[100rem]");
      expect(tab.sectionClassName).not.toContain("max-w-6xl");
    }
  });

  it("renders the slice detail page past the slice-loaded guard", async () => {
    // This page held the conditional-hook crash: the `useMemo` after the
    // `if (!slice) return` guard only ran once resolveSlice resolved.
    renderSliceRoute(<SliceDetailPage />);
    await waitFor(() => expect(apiMock.current.resolveSlice).toHaveBeenCalled());
    await flushAsync();
    expect((await screen.findAllByText("Files")).length).toBeGreaterThan(0);
    expectHealthy(consoleError);
  });

  it("opens the go-to-file dialog with t or its button, lists the slice's files, and opens one", async () => {
    Element.prototype.scrollIntoView = vi.fn();
    const files = ["/nic/notes/todo.md", "/nic/src/main.go"];
    // The page's api mock, which the test makes recursive-aware.
    const api = apiMock.current as unknown as { listDirectory: ReturnType<typeof vi.fn> };
    const plain = api.listDirectory as unknown as (request: { recursive?: boolean }) => Promise<unknown>;
    api.listDirectory = vi.fn((request: { recursive?: boolean }) =>
      request.recursive
        ? Promise.resolve({ recursive: true, entries: files.map((path) => ({ kind: "ENTRY_KIND_FILE", path })) })
        : plain(request)
    );
    renderSliceRoute(<SliceDetailPage />);
    await waitFor(() => expect(apiMock.current.resolveSlice).toHaveBeenCalled());
    await flushAsync();
    expect(screen.queryByRole("dialog", { name: "Find file" })).toBeNull();
    // Nothing is listed until it is wanted.
    expect((api.listDirectory.mock.calls as Array<[{ recursive?: boolean }]>).some(([request]) => request.recursive)).toBe(false);

    // Typing into a field is not a command.
    const field = document.createElement("input");
    document.body.appendChild(field);
    fireEvent.keyDown(field, { key: "t" });
    fireEvent.keyDown(window, { key: "t", ctrlKey: true });
    expect(screen.queryByRole("dialog", { name: "Find file" })).toBeNull();
    field.remove();

    fireEvent.keyDown(window, { key: "t" });
    const dialog = await screen.findByRole("dialog", { name: "Find file" });
    expect(await within(dialog).findByTitle("src/main.go")).toBeInTheDocument();
    expect(api.listDirectory).toHaveBeenCalledWith(
      expect.objectContaining({ commitId: "commit_1", path: "/nic", recursive: true, slice: { account: "nic", slice: "home" } })
    );

    fireEvent.change(within(dialog).getByRole("combobox"), { target: { value: "todo" } });
    fireEvent.keyDown(within(dialog).getByRole("combobox"), { key: "Enter" });
    expect(screen.queryByRole("dialog", { name: "Find file" })).toBeNull();
    expect(routerMock.navigate).toHaveBeenCalledWith(expect.objectContaining({ search: { path: "/nic/notes/todo.md" } }));

    // The header's button does the same.
    fireEvent.click(screen.getByRole("button", { name: "Find file" }));
    expect(await screen.findByRole("dialog", { name: "Find file" })).toBeInTheDocument();
    expectHealthy(consoleError);
  });

  it("shows whose slice it is in the breadcrumb", async () => {
    renderSliceRoute(<SliceDetailPage />);
    await waitFor(() => expect(apiMock.current.resolveSlice).toHaveBeenCalled());
    await flushAsync();
    // Own slice: your account, then the slice.
    const own = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(within(own).getByRole("link", { name: "@nic" })).toBeInTheDocument();
    expect(own).toHaveTextContent("home");
    cleanup();

    // Someone else's slice names the owner, then the slice.
    routerMock.params = { account: "gitslice", slice: "gitslice" };
    const api = makeSlicePagesApi();
    api.resolveSlice = vi.fn().mockResolvedValue({
      id: "slice_gitslice",
      ref: { account: "gitslice", slice: "gitslice" },
      definition: { includedPaths: ["/gitslice/gitslice"], visibility: "public" }
    });
    apiMock.current = api;
    renderSliceRoute(<SliceDetailPage />);
    await waitFor(() => expect(api.resolveSlice).toHaveBeenCalled());
    await flushAsync();
    const other = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(other).toHaveTextContent("Home");
    // The owner links to the owner's page.
    expect(within(other).getByRole("link", { name: "@gitslice" })).toBeInTheDocument();
    expect(within(other).getByText("gitslice")).toBeInTheDocument();
  });

  it("moves a renamed slice's old address to the current one", async () => {
    routerMock.params = { account: "nic", slice: "bot-channels" };
    // As the route's validateSearch (searchSchemas) hands it over: normalized.
    routerMock.search = { path: "/readme.md" };
    const api = makeSlicePagesApi();
    api.resolveSlice = vi.fn().mockResolvedValue({
      id: "slice_nic_bot_channels",
      ref: { account: "nic", slice: "botparley" },
      formerNames: ["bot-channels"],
      definition: { includedPaths: ["/nic/botparley"], visibility: "private" }
    });
    apiMock.current = api;
    renderSliceRoute(<SliceDetailPage />);
    await waitFor(() => expect(api.resolveSlice).toHaveBeenCalled());
    await flushAsync();
    expect(routerMock.navigate).toHaveBeenCalledWith(
      expect.objectContaining({
        params: { account: "nic", slice: "botparley" },
        replace: true,
        search: { path: "/readme.md" },
        to: "/slices/$account/$slice"
      })
    );
    expectHealthy(consoleError);
  });

  it("says when a slice is archived", async () => {
    const api = makeSlicePagesApi();
    api.resolveSlice = vi.fn().mockResolvedValue({
      id: "slice_nic_home",
      ref: { account: "nic", slice: "home" },
      archived: true,
      definition: { includedPaths: ["/nic"], visibility: "private" }
    });
    apiMock.current = api;
    renderSliceRoute(<SliceDetailPage />);
    await waitFor(() => expect(api.resolveSlice).toHaveBeenCalled());
    await flushAsync();
    expect(screen.getByText("This slice is archived")).toBeInTheDocument();
    expect(routerMock.navigate).not.toHaveBeenCalled();
    expectHealthy(consoleError);
  });

  describe("the root of a slice, on a phone", () => {
    function rootApi(tree: Record<string, object[]>) {
      const api = makeSlicePagesApi();
      routerMock.search = {};
      api.listDirectory = vi.fn(async (request: { path?: string }) => ({ entries: tree[request.path ?? ""] ?? [] }));
      api.readFile = vi.fn().mockResolvedValue({ data: btoa("# Hello root\n\nIntro.\n") });
      apiMock.current = api;
      return api;
    }
    const dir = { kind: "ENTRY_KIND_DIRECTORY", name: "nic", path: "/nic" };
    const file = (name: string) => ({ kind: "ENTRY_KIND_FILE", name, path: `/nic/${name}`, size: "20" });

    it("puts the Files bar above the README on a phone, so the tree is not at the end of it", async () => {
      rootApi({ "": [dir], "/nic": [file("README.md"), file("main.go")] });
      renderSliceRoute(<SliceDetailPage />);
      const heading = await screen.findByRole("heading", { name: "Hello root" }, { timeout: 5000 });
      // On a phone: the Files bar, the tree it opens, then the README, which
      // is not hidden there.
      const column = heading.closest(".max-lg\\:order-3");
      expect(column).not.toBeNull();
      expect(column?.className).not.toMatch(/(^|\s)hidden(\s|$)/);
      expect(screen.getByRole("button", { name: /^Files/ }).className).toMatch(/(^|\s)order-1(\s|$)/);
      expect(document.getElementById("slice-file-tree-panel")?.className).toMatch(/max-lg:order-2/);
    });

    it("folds the whole tree behind a Files bar under the README, until asked for", async () => {
      rootApi({ "": [dir], "/nic": [file("README.md"), file("main.go")] });
      renderSliceRoute(<SliceDetailPage />);
      await screen.findByRole("heading", { name: "Hello root" }, { timeout: 5000 });
      const bar = screen.getByRole("button", { name: /^Files/ });
      expect(bar).toHaveAttribute("aria-expanded", "false");
      expect(bar.className).toMatch(/lg:hidden/);
      expect(document.getElementById("slice-file-tree-panel")?.className).toMatch(/(^|\s)hidden(\s|$)/);
      fireEvent.click(bar);
      expect(bar).toHaveAttribute("aria-expanded", "true");
      expect(document.getElementById("slice-file-tree-panel")?.className).toMatch(/(^|\s)block(\s|$)/);
      // And folds again.
      fireEvent.click(bar);
      expect(bar).toHaveAttribute("aria-expanded", "false");
    });

    it("has no Files bar where the root has no README: the open tree is the page", async () => {
      rootApi({ "": [dir], "/nic": [file("main.go"), file("util.go")] });
      renderSliceRoute(<SliceDetailPage />);
      await screen.findByText("Content hash");
      expect(screen.queryByRole("button", { name: /^Files/ })).toBeNull();
      expect(document.getElementById("slice-file-tree-panel")?.className).toMatch(/(^|\s)block(\s|$)/);
    });

    it("leaves the tree alone when the root has no README, not repeating it as a listing", async () => {
      rootApi({ "": [dir], "/nic": [file("main.go"), file("util.go")] });
      renderSliceRoute(<SliceDetailPage />);
      const table = await screen.findByText("Content hash");
      // The folder listing is for wider screens only.
      expect(table.closest(".max-lg\\:hidden")).not.toBeNull();
    });

    it("shows a visible loading skeleton on a phone while the root listing is pending instead of a blank page", async () => {
      const api = makeSlicePagesApi();
      routerMock.search = {};
      api.listDirectory = vi.fn(() => new Promise(() => {})) as typeof api.listDirectory;
      apiMock.current = api;
      renderSliceRoute(<SliceDetailPage />);
      const skeleton = await screen.findByRole("status", { name: "Loading source" });
      expect(document.getElementById("slice-file-tree-panel")?.className).toMatch(/(^|\s)hidden(\s|$)/);
      expect(skeleton.closest(".max-lg\\:hidden")).toBeNull();
    });
  });

  describe("blame on a file page", () => {
    const filePath = "/nic/app/main.go";
    function fileApi() {
      const api = makeSlicePagesApi() as ReturnType<typeof makeSlicePagesApi> & { blameFile: ReturnType<typeof vi.fn> };
      routerMock.search = { path: filePath };
      api.resolvePath = vi.fn().mockResolvedValue({ entry: { kind: "ENTRY_KIND_FILE", path: filePath, size: "30" } });
      api.readFile = vi.fn().mockResolvedValue({ data: btoa("package app\nfunc A() {}\nfunc B() {}\n") });
      api.blameFile = vi.fn().mockResolvedValue({
        commitId: "sha256:head",
        lineCount: 3,
        path: filePath,
        ranges: [
          { startLine: 1, lineCount: 1, commitId: "sha256:aaaaaaaaaaaa1111" },
          { startLine: 2, lineCount: 2, commitId: "sha256:bbbbbbbbbbbb2222" }
        ],
        commits: [
          { id: "sha256:aaaaaaaaaaaa1111", author: "alice", message: "Start", createdAt: "2026-10-01T00:00:00Z" },
          { id: "sha256:bbbbbbbbbbbb2222", author: "bob", message: "Add funcs", createdAt: "2026-10-05T00:00:00Z" }
        ]
      });
      apiMock.current = api;
      return api;
    }

    it("is turned on from the file's menu, and written to the address without a new history entry", async () => {
      fileApi();
      renderSliceRoute(<SliceDetailPage />);
      // First file view dynamically imports EditableFileView + SourceCodeViewer.
      fireEvent.click(await screen.findByRole("button", { name: "File actions" }, { timeout: 5000 }));
      fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "Blame" }));
      expect(routerMock.navigate).toHaveBeenCalledWith(
        expect.objectContaining({ replace: true, resetScroll: false, search: { blame: true, path: filePath } })
      );
    });

    it("comes back as it was: blame on and the change selected, from the address alone", async () => {
      const api = fileApi();
      routerMock.search = { blame: true, blameAt: "bbbbbbbbbbbb", path: filePath };
      renderSliceRoute(<SliceDetailPage />);
      expect(await screen.findByLabelText("Blame", {}, { timeout: 5000 })).toBeInTheDocument();
      expect(api.blameFile).toHaveBeenCalled();
      await waitFor(() => expect(document.querySelector("[data-blame-highlight] [data-lines]")).toHaveAttribute("data-lines", "2-3"));
      // The menu shows it on.
      fireEvent.click(screen.getByRole("button", { name: "File actions" }));
      expect(screen.getByRole("menuitemcheckbox", { name: "Blame" })).toHaveAttribute("aria-checked", "true");
    });

    it("writes a tapped change to the address, and keeps blame on", async () => {
      fileApi();
      routerMock.search = { blame: true, path: filePath };
      renderSliceRoute(<SliceDetailPage />);
      const rows = within(await screen.findByLabelText("Blame", {}, { timeout: 5000 })).getAllByRole("row");
      fireEvent.click(rows[1]);
      expect(routerMock.navigate).toHaveBeenCalledWith(
        expect.objectContaining({ replace: true, search: { blame: true, blameAt: "bbbbbbbbbbbb", path: filePath } })
      );
    });
  });

  it("shows the current mirror problem only on an administered slice", async () => {
    authMock.current = { isLoaded: true, isSignedIn: true };
    const listNotifications = vi.fn().mockResolvedValue({
      mirrorAlerts: [
        { slice: { account: "other", slice: "home" }, reason: "authentication" },
        { slice: { account: "nic", slice: "home" }, reason: "diverged" }
      ]
    });
    apiMock.current.listNotifications = listNotifications;
    renderSliceRoute(<SliceDetailPage />);
    expect(await screen.findByText(/remote branch has diverged/)).toBeInTheDocument();
    expect(screen.queryByText(/denied access/)).toBeNull();
    cleanup();
    listNotifications.mockClear();
    selectionMock.current = { ...selectionMock.current, memberships: [{ account: "nic", kind: "org", role: "writer" }] };
    renderSliceRoute(<SliceDetailPage />);
    await screen.findByLabelText("Directory actions");
    expect(screen.queryByText(/remote branch has diverged/)).toBeNull();
    expect(listNotifications).not.toHaveBeenCalled();
  });

  it("offers editing and settings only to those the slice's account allows", async () => {
    authMock.current = { isLoaded: true, isSignedIn: true };
    renderSliceRoute(<SliceDetailPage />);
    await waitFor(() => expect(apiMock.current.resolveSlice).toHaveBeenCalled());
    await flushAsync();
    // Your own slice: you own the account.
    expect(screen.getByText("Settings")).toBeInTheDocument();
    expect(await screen.findByLabelText("Directory actions")).toBeInTheDocument();
    expect(screen.queryByLabelText("Create item")).not.toBeInTheDocument();
    cleanup();

    // Someone else's public slice: signed-in users can propose edits, not configure settings.
    routerMock.params = { account: "gitslice", slice: "gitslice" };
    const api = makeSlicePagesApi();
    api.resolveSlice = vi.fn().mockResolvedValue({
      id: "slice_gitslice",
      ref: { account: "gitslice", slice: "gitslice" },
      definition: { includedPaths: ["/gitslice/gitslice"], visibility: "public" }
    });
    apiMock.current = api;
    renderSliceRoute(<SliceDetailPage />);
    await waitFor(() => expect(api.resolveSlice).toHaveBeenCalled());
    await flushAsync();
    expect(screen.queryByText("Settings")).not.toBeInTheDocument();
    expect(await screen.findByLabelText("Directory actions")).toBeInTheDocument();
    cleanup();

    // Signed-out viewer on a public slice: read only.
    authMock.current = { isLoaded: true, isSignedIn: false };
    renderSliceRoute(<SliceDetailPage />);
    await waitFor(() => expect(api.resolveSlice).toHaveBeenCalled());
    await flushAsync();
    expect(screen.queryByText("Settings")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Directory actions")).not.toBeInTheDocument();
  });

  it("lets an organization writer edit but not configure", async () => {
    authMock.current = { isLoaded: true, isSignedIn: true };
    selectionMock.current = {
      ...selectionMock.current,
      accounts: ["nic", "acme"],
      memberships: [...selectionMock.current.memberships, { account: "acme", kind: "organization", role: "writer" }]
    };
    routerMock.params = { account: "acme", slice: "payment" };
    const api = makeSlicePagesApi();
    api.resolveSlice = vi.fn().mockResolvedValue({
      id: "slice_acme_payment",
      ref: { account: "acme", slice: "payment" },
      definition: { includedPaths: ["/acme/payment"], visibility: "private" }
    });
    apiMock.current = api;
    renderSliceRoute(<SliceDetailPage />);
    await waitFor(() => expect(api.resolveSlice).toHaveBeenCalled());
    await flushAsync();
    expect(screen.queryByText("Settings")).not.toBeInTheDocument();
    expect(await screen.findByLabelText("Directory actions")).toBeInTheDocument();
  });

  it("lets an external slice contributor propose edits and an external slice admin manage members", async () => {
    authMock.current = { isLoaded: true, isSignedIn: true };
    routerMock.params = { account: "acme", slice: "payment" };
    const paymentSlice = {
      id: "slice_acme_payment",
      ref: { account: "acme", slice: "payment" },
      definition: { includedPaths: ["/acme/payment"], visibility: "private" }
    };
    const api = makeSlicePagesApi();
    api.resolveSlice = vi.fn().mockResolvedValue(paymentSlice);
    api.listDirectory = vi.fn().mockResolvedValue({
      entries: [{ kind: "ENTRY_KIND_DIRECTORY", name: "payment", path: "/acme/payment" }]
    });
    api.resolvePath = vi.fn().mockResolvedValue({
      entry: { kind: "ENTRY_KIND_DIRECTORY", path: "/acme/payment" }
    });
    api.listSharedSlices = vi.fn().mockResolvedValue({
      slices: [{ role: "contributor", slice: paymentSlice }]
    });
    apiMock.current = api;

    renderSliceRoute(<SliceDetailPage />);
    await waitFor(() => expect(api.listSharedSlices).toHaveBeenCalled());
    await flushAsync();
    // Contributors can propose changesets (Directory actions) without account membership,
    // and cannot configure slice settings.
    expect(await screen.findByLabelText("Directory actions")).toBeInTheDocument();
    expect(screen.queryByText("Settings")).not.toBeInTheDocument();
    cleanup();

    // Shared as slice admin (direct or @group): sees Settings + People panel,
    // without account-owner-only Secrets/GitMirror/Definition forms.
    const adminApi = makeSlicePagesApi();
    adminApi.resolveSlice = vi.fn().mockResolvedValue(paymentSlice);
    adminApi.listSharedSlices = vi.fn().mockResolvedValue({
      slices: [{ role: "admin", slice: paymentSlice }]
    });
    adminApi.listSliceMembers = vi.fn().mockResolvedValue({ members: [], groupMembers: [] });
    apiMock.current = adminApi;

    renderSliceRoute(<SliceDetailPage />);
    expect(await screen.findByText("Settings")).toBeInTheDocument();
    cleanup();

    renderSliceRoute(<SliceSettingsPage />);
    expect(await screen.findByRole("heading", { name: "People" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save definition" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Secrets" })).not.toBeInTheDocument();
    expectHealthy(consoleError);
  });

  it("creates a changeset and redirects after a folder operation", async () => {
    authMock.current = { isLoaded: true, isSignedIn: true };
    const api = makeSlicePagesApi();
    api.createChangeset = vi
      .fn()
      .mockResolvedValue({ id: "cs_abcdef123456", currentPatchsetId: "ps_1" });
    api.updateChangeset = vi.fn().mockResolvedValue({ id: "ps_2" });
    apiMock.current = api;

    renderSliceRoute(<SliceDetailPage />);
    await waitFor(() => expect(api.resolveSlice).toHaveBeenCalled());
    await flushAsync();

    // Open the single "Directory actions" menu and start a new folder (no duplicate dropdown).
    // The menu appears once the slice permissions load; wait for it.
    expect(await screen.findAllByLabelText("Directory actions")).toHaveLength(1);
    expect(screen.queryByLabelText("Create item")).not.toBeInTheDocument();
    fireEvent.click(await screen.findByLabelText("Directory actions"));
    fireEvent.click(await screen.findByRole("menuitem", { name: "New folder" }));
    fireEvent.change(screen.getByPlaceholderText(/docs or/i), {
      target: { value: "images" }
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    // The operation creates the draft changeset and stages the mkdir edit...
    await waitFor(() => expect(api.createChangeset).toHaveBeenCalled());
    await waitFor(() => expect(api.updateChangeset).toHaveBeenCalled());

    // ...then redirects to the changeset it landed in.
    await waitFor(() =>
      expect(routerMock.navigate).toHaveBeenCalledWith(
        expect.objectContaining({ to: "/cs/$id" })
      )
    );
    expectHealthy(consoleError);
  });

  describe("drawer closing on direct links vs in-app opens", () => {
    function drawerApi() {
      const api = Object.assign(makeSlicePagesApi(), {
        getFolderPolicy: vi.fn().mockResolvedValue({
          account: "nic",
          automations: [],
          checks: [],
          ciDaemonIds: [],
          ciDaemonNames: [],
          ownerRules: [],
          problems: [],
          secrets: []
        }),
        listTags: vi.fn().mockResolvedValue({ tags: [] })
      });
      apiMock.current = api;
      return api;
    }

    it("replaces URL without history.back when closing direct-linked history, tags, and policy drawers", async () => {
      const cases = [
        {
          closeLabel: "Close history",
          expectedRemaining: { at: "commit_0", path: "/nic" },
          initialSearch: { at: "commit_0", history: true, path: "/nic" }
        },
        {
          closeLabel: "Close tags",
          expectedRemaining: { path: "/nic" },
          initialSearch: { path: "/nic", tags: true }
        },
        {
          closeLabel: "Close folder policy",
          expectedRemaining: { path: "/nic" },
          initialSearch: { path: "/nic", policy: true, triggers: true }
        }
      ];

      for (const { closeLabel, expectedRemaining, initialSearch } of cases) {
        drawerApi();
        routerMock.navigate = vi.fn();
        routerMock.back = vi.fn();
        routerMock.search = initialSearch;
        renderSliceRoute(<SliceDetailPage />);
        fireEvent.click(await screen.findByRole("button", { name: closeLabel }));

        expect(routerMock.back).not.toHaveBeenCalled();
        expect(routerMock.navigate).toHaveBeenCalledTimes(1);
        const navArg = routerMock.navigate.mock.calls[0][0] as {
          params: { account: string; slice: string };
          replace?: boolean;
          search: (prev: Record<string, unknown>) => Record<string, unknown>;
          to: string;
        };
        expect(navArg.replace).toBe(true);
        expect(navArg.to).toBe("/slices/$account/$slice");
        expect(navArg.params).toEqual({ account: "nic", slice: "home" });
        expect(navArg.search(initialSearch)).toEqual(expectedRemaining);
        cleanup();
      }
      expectHealthy(consoleError);
    });

    it("uses history.back when closing a drawer that was opened in-app", async () => {
      drawerApi();
      const queryClient = new QueryClient({
        defaultOptions: { mutations: { retry: false }, queries: { retry: false } }
      });
      routerMock.search = { path: "/nic" };
      routerMock.navigate = vi.fn((options?: { search?: Record<string, unknown> }) => {
        if (options?.search && typeof options.search === "object") {
          routerMock.search = options.search;
        }
      });

      const view = render(
        <QueryClientProvider client={queryClient}>
          <SliceDetailPage />
        </QueryClientProvider>
      );

      // Header declutter: separate Tags button is folded into the Releases tab.
      const historyButton = await screen.findByRole("button", { name: "History" });
      expect(screen.queryByRole("button", { name: "Tags" })).toBeNull();

      fireEvent.click(historyButton);
      expect(routerMock.search).toEqual({ path: "/nic", history: true });

      view.rerender(
        <QueryClientProvider client={queryClient}>
          <SliceDetailPage />
        </QueryClientProvider>
      );

      fireEvent.click(await screen.findByRole("button", { name: "Close history" }));
      expect(routerMock.back).toHaveBeenCalledTimes(1);
      expectHealthy(consoleError);
    });
  });

  it("puts code first with no top quickstart banner and folds CLI install + checkout into the Checkout menu", async () => {
    authMock.current = { ...authMock.current, isLoaded: true, isSignedIn: false };
    renderSliceRoute(<SliceDetailPage />);
    await waitFor(() => expect(apiMock.current.resolveSlice).toHaveBeenCalled());
    await flushAsync();

    // No bulky signed-out promo strip stacked above the header or code.
    expect(screen.queryByRole("region", { name: "Gitslice quickstart" })).toBeNull();

    const checkoutButton = screen.getByRole("button", { name: "Checkout" });
    fireEvent.click(checkoutButton);

    const menu = await screen.findByRole("menu");
    expect(within(menu).getByLabelText("gs command to check out this slice")).toHaveValue(
      "gs init nic/home"
    );
    expect(within(menu).getByLabelText("gs command to mount this slice")).toHaveValue(
      "gs init --lazy nic/home ./home"
    );
    expect(within(menu).getByLabelText("install gs CLI and check out this slice")).toHaveValue(
      "curl -fsSL https://gitslice.io/install.sh | sh && gs init nic/home"
    );
    const gitCloneInput = within(menu).getByLabelText("git clone command") as HTMLInputElement;
    expect(gitCloneInput.value).toContain("git clone ");
    expect(gitCloneInput.value).toContain("/git/nic/home.git");
    expect(within(menu).getByRole("link", { name: "CLI docs" })).toBeInTheDocument();
    expect(within(menu).getByRole("link", { name: "vs. Git" })).toBeInTheDocument();
    expectHealthy(consoleError);
  });

  it("shows a SCIP code intelligence badge in the slice header when indexes exist and stays silent otherwise", async () => {
    // Default API without listCodeIntelIndexes: no badge and no errors.
    renderSliceRoute(<SliceDetailPage />);
    await waitFor(() => expect(apiMock.current.resolveSlice).toHaveBeenCalled());
    await flushAsync();
    expect(screen.queryByText("SCIP")).toBeNull();
    expectHealthy(consoleError);
    cleanup();

    // Single indexer: compact SCIP badge with indexer tooltip.
    const singleApi = Object.assign(makeSlicePagesApi(), {
      listCodeIntelIndexes: vi.fn().mockResolvedValue({
        indexes: [{ id: "idx_1", indexerName: "scip-go", commitId: "commit_1" }]
      })
    });
    apiMock.current = singleApi;
    renderSliceRoute(<SliceDetailPage />);
    const singleBadge = await screen.findByText("SCIP");
    expect(singleBadge.closest("span[title]")).toHaveAttribute(
      "title",
      expect.stringContaining("scip-go")
    );
    expect(screen.queryByText(/languages/)).toBeNull();
    expectHealthy(consoleError);
    cleanup();

    // Multiple distinct indexers (deduplicated): shows language count and full tooltip.
    const multiApi = Object.assign(makeSlicePagesApi(), {
      listCodeIntelIndexes: vi.fn().mockResolvedValue({
        indexes: [
          { id: "idx_1", indexerName: "scip-go", commitId: "commit_1" },
          { id: "idx_2", indexerName: "scip-typescript", commitId: "commit_1" },
          { id: "idx_3", indexerName: "scip-go", commitId: "commit_0" }
        ]
      })
    });
    apiMock.current = multiApi;
    renderSliceRoute(<SliceDetailPage />);
    const multiBadge = await screen.findByText("SCIP");
    expect(screen.getByText("· 2 languages")).toBeInTheDocument();
    expect(multiBadge.closest("span[title]")).toHaveAttribute(
      "title",
      expect.stringContaining("scip-go, scip-typescript")
    );
    expectHealthy(consoleError);
  });

  it("renders files from a per-account ref even when refs/global/main is empty", async () => {
    routerMock.params = { account: "arvoredo", slice: "showcase" };
    const api = makeSlicePagesApi();
    api.resolveSlice = vi.fn().mockResolvedValue({
      id: "sl_arvoredo",
      ref: { account: "arvoredo", slice: "showcase" },
      targetRef: "refs/accounts/arvoredo/main",
      headCommitId: "commit_arvoredo_head",
      definition: {
        includedPaths: ["/arvoredo/showcase"],
        visibility: "public"
      }
    });
    api.getRef = vi
      .fn()
      .mockImplementation(async (req: { refName?: string; slice?: { account?: string; slice?: string } }) => {
        if (req.slice?.account === "arvoredo" && req.slice?.slice === "showcase") {
          return { name: "refs/accounts/arvoredo/main", commitId: "commit_arvoredo_head" };
        }
        return { name: "refs/global/main", commitId: "commit_global_empty" };
      });
    api.listDirectory = vi.fn().mockImplementation(async ({ commitId, path }: { commitId: string; path: string }) => {
      if (commitId !== "commit_arvoredo_head") {
        return { entries: [], nextPageToken: "" };
      }
      if (path === "" || path === "/") {
        return {
          entries: [{ name: "arvoredo", path: "/arvoredo", kind: "ENTRY_KIND_DIRECTORY" }],
          nextPageToken: ""
        };
      }
      if (path === "/arvoredo") {
        return {
          entries: [{ name: "showcase", path: "/arvoredo/showcase", kind: "ENTRY_KIND_DIRECTORY" }],
          nextPageToken: ""
        };
      }
      if (path === "/arvoredo/showcase") {
        return {
          entries: [
            { name: "Encaixe-A4.html", path: "/arvoredo/showcase/Encaixe-A4.html", kind: "ENTRY_KIND_FILE", size: "120" },
            { name: "README.md", path: "/arvoredo/showcase/README.md", kind: "ENTRY_KIND_FILE", size: "120" },
            { name: "Leia-me.txt", path: "/arvoredo/showcase/Leia-me.txt", kind: "ENTRY_KIND_FILE", size: "48" }
          ],
          nextPageToken: ""
        };
      }
      return { entries: [], nextPageToken: "" };
    });
    api.renderFile = vi.fn().mockImplementation(async ({ commitId }: { commitId: string }) => {
      if (commitId !== "commit_arvoredo_head") {
        throw new Error("not found at global ref");
      }
      return { html: "<h1>Arvoredo Showcase</h1><p>Visible on public URL.</p>" };
    });
    apiMock.current = api;

    renderSliceRoute(<SliceDetailPage />);

    expect(await screen.findByText("Encaixe-A4.html")).toBeInTheDocument();
    expect(screen.getByText("Leia-me.txt")).toBeInTheDocument();
    expect(await screen.findByText("Visible on public URL.")).toBeInTheDocument();
    expect(api.getRef).toHaveBeenCalledWith({ slice: { account: "arvoredo", slice: "showcase" } });
    expect(api.getRef).not.toHaveBeenCalledWith({ refName: "refs/global/main" });
    expectHealthy(consoleError);
  });

  it("renders the file tree sidebar on a pinned revision (?at=) without hanging in loading state", async () => {
    routerMock.params = { account: "nic", slice: "web" };
    routerMock.search = { at: "sha256:pinned123456" };
    const api = makeSlicePagesApi();
    api.resolveSlice = vi.fn().mockResolvedValue({
      id: "sl_nic_web",
      ref: { account: "nic", slice: "web" },
      definition: { includedPaths: ["/nic/web"], visibility: "public" }
    });
    api.getRef = vi.fn();
    api.listDirectory = vi.fn().mockImplementation(async ({ path }: { path: string }) => {
      if (path === "" || path === "/") {
        return { entries: [{ name: "nic", path: "/nic", kind: "ENTRY_KIND_DIRECTORY" }], nextPageToken: "" };
      }
      if (path === "/nic") {
        return { entries: [{ name: "web", path: "/nic/web", kind: "ENTRY_KIND_DIRECTORY" }], nextPageToken: "" };
      }
      if (path === "/nic/web") {
        return {
          entries: [
            { name: "README.md", path: "/nic/web/README.md", kind: "ENTRY_KIND_FILE", size: "40" },
            { name: "index.ts", path: "/nic/web/index.ts", kind: "ENTRY_KIND_FILE", size: "24" }
          ],
          nextPageToken: ""
        };
      }
      return { entries: [], nextPageToken: "" };
    });
    api.renderFile = vi.fn().mockResolvedValue({ html: "<h1>Pinned Web</h1><p>Pinned README.</p>" });
    apiMock.current = api;

    renderSliceRoute(<SliceDetailPage />);

    expect(await screen.findByText("Pinned README.")).toBeInTheDocument();
    const sidebar = document.getElementById("slice-file-tree-panel");
    expect(sidebar).not.toBeNull();
    expect(await within(sidebar!).findByText("index.ts")).toBeInTheDocument();
    expect(within(sidebar!).queryByText(/Loading/i)).toBeNull();
    expect(api.getRef).not.toHaveBeenCalled();
    expectHealthy(consoleError);
  });

  it("falls back to slice.headCommitId when getRef fails transiently", async () => {
    routerMock.params = { account: "arvoredo", slice: "showcase" };
    const api = makeSlicePagesApi();
    api.resolveSlice = vi.fn().mockResolvedValue({
      id: "sl_arvoredo",
      ref: { account: "arvoredo", slice: "showcase" },
      targetRef: "refs/accounts/arvoredo/main",
      headCommitId: "commit_fallback_head",
      definition: { includedPaths: ["/arvoredo/showcase"], visibility: "public" }
    });
    api.getRef = vi.fn().mockRejectedValue(new Error("temporary service failure"));
    api.listDirectory = vi.fn().mockImplementation(async ({ commitId, path }: { commitId: string; path: string }) => {
      if (commitId !== "commit_fallback_head") {
        return { entries: [], nextPageToken: "" };
      }
      if (path === "" || path === "/") {
        return { entries: [{ name: "arvoredo", path: "/arvoredo", kind: "ENTRY_KIND_DIRECTORY" }], nextPageToken: "" };
      }
      if (path === "/arvoredo") {
        return { entries: [{ name: "showcase", path: "/arvoredo/showcase", kind: "ENTRY_KIND_DIRECTORY" }], nextPageToken: "" };
      }
      if (path === "/arvoredo/showcase") {
        return {
          entries: [{ name: "README.md", path: "/arvoredo/showcase/README.md", kind: "ENTRY_KIND_FILE", size: "60" }],
          nextPageToken: ""
        };
      }
      return { entries: [], nextPageToken: "" };
    });
    api.renderFile = vi.fn().mockResolvedValue({ html: "<h1>Fallback OK</h1><p>Loaded from headCommitId.</p>" });
    apiMock.current = api;

    renderSliceRoute(<SliceDetailPage />);

    expect(await screen.findByText("Loaded from headCommitId.")).toBeInTheDocument();
    expect(screen.queryByText("Could not resolve latest source")).toBeNull();
    expectHealthy(consoleError);
  });
});
