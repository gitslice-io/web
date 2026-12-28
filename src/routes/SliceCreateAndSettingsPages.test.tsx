import "@testing-library/jest-dom/vitest";

import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RpcError } from "../api/rpcError";
import { validateIncludedPaths } from "../components/slices/SliceDefinitionForm";
import { SliceCreatePage } from "./SliceCreatePage";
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
import { chooseSelectOption } from "../components/ui/selectMenuTestUtils";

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

describe("slice creation and settings route pages", () => {
  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    consoleError = resetSlicePagesHooks();
  });

  afterEach(() => {
    cleanupSlicePagesHooks(consoleError);
  });

  it("creates a slice in an organization the viewer administers", async () => {
    selectionMock.current = {
      ...selectionMock.current,
      accounts: ["nic", "gitslice", "acme"],
      memberships: [
        ...selectionMock.current.memberships,
        { account: "gitslice", kind: "organization", role: "owner" },
        { account: "acme", kind: "organization", role: "reader" }
      ]
    };
    routerMock.search = { account: "gitslice" };
    renderSliceRoute(<SliceCreatePage />);
    await flushAsync();
    const select = screen.getByRole("combobox", { name: /Account/i });
    expect(select).toHaveAttribute("data-value", "gitslice");
    // Only accounts you own or administer are offered.
    fireEvent.click(select);
    expect(within(screen.getByRole("listbox")).getAllByRole("option").map((o) => o.getAttribute("data-value"))).toEqual([
      "nic",
      "gitslice"
    ]);
  });

  it("renders the slice settings page", async () => {
    authMock.current = { isLoaded: true, isSignedIn: true };
    renderSliceRoute(<SliceSettingsPage />);
    await waitFor(() => expect(apiMock.current.resolveSlice).toHaveBeenCalled());
    await flushAsync();
    expectHealthy(consoleError);
  });

  function renderDivergedMirror() {
    authMock.current = { isLoaded: true, isSignedIn: true };
    const reconcile = vi.fn();
    apiMock.current = {
      ...makeSlicePagesApi(),
      getSliceGitMirror: vi.fn().mockResolvedValue({
        mode: "push", url: "https://example.com/project.git", branch: "main",
        lastPushedCommit: "abcdef1234567890", pending: true, diverged: true, lastError: "diverged"
      }),
      reconcileSliceGitMirror: reconcile
    };
    renderSliceRoute(<SliceSettingsPage />);
    return reconcile;
  }

  it("requires a fresh comparison and confirmation before reconciling", async () => {
    const reconcile = renderDivergedMirror();
    const match = {
      treesMatch: true, previewId: "snapshot", remoteCommits: 9, branch: "main",
      remoteHead: "abc1234", nativeCommit: "sha256:def1234", url: "https://example.com/project.git"
    };
    reconcile.mockResolvedValueOnce(match).mockResolvedValueOnce(match);
    fireEvent.click(await screen.findByRole("button", { name: "Compare files" }));
    expect(await screen.findByText("Files match")).toBeInTheDocument();
    expect(screen.queryByText("Syncing")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Push now" })).toBeInTheDocument();
    expect(reconcile).toHaveBeenCalledWith({ slice: { account: "nic", slice: "home" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(reconcile).toHaveBeenCalledTimes(1);
    fireEvent.click(await screen.findByRole("button", { name: "Compare files" }));
    let resolveApply!: (value: { markerCommit: string }) => void;
    reconcile.mockImplementationOnce(
      () => new Promise((resolve) => {
        resolveApply = resolve;
      })
    );
    fireEvent.click(await screen.findByRole("button", { name: "Reconcile mirror" }));
    expect(await screen.findByRole("button", { name: "Reconciling…" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument();
    resolveApply({ markerCommit: "1234567890" });
    expect(await screen.findByText(/Mirror verification queued/)).toBeInTheDocument();
    expect(reconcile).toHaveBeenLastCalledWith({
      slice: { account: "nic", slice: "home" }, apply: true, previewId: "snapshot"
    });
  });

  it("blocks reconciliation for different files and discards stale confirmations", async () => {
    const reconcile = renderDivergedMirror();
    reconcile.mockResolvedValueOnce({ treesMatch: false, remoteCommits: 1 })
      .mockResolvedValueOnce({ treesMatch: true, previewId: "snapshot", remoteCommits: 1 })
      .mockRejectedValueOnce(new Error("Compare files again"));
    fireEvent.click(await screen.findByRole("button", { name: "Compare files" }));
    expect(await screen.findByText("Files differ")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reconcile mirror" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Compare files" }));
    fireEvent.click(await screen.findByRole("button", { name: "Reconcile mirror" }));
    expect(await screen.findByText(/Compare files again/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reconcile mirror" })).not.toBeInTheDocument();
  });

  it("supports confirmed overwrite sync and pause/resume on a rewritten diverged mirror", async () => {
    authMock.current = { isLoaded: true, isSignedIn: true };
    const reconcile = vi.fn()
      .mockResolvedValueOnce({
        state: "history_rewritten",
        treesMatch: false,
        overwritePreviewId: "ow_snapshot",
        branch: "main",
        url: "https://example.com/project.git",
        remoteHead: "deadbeef1234",
        nativeCommit: "sha256:cafe00001111",
        lastPushedCommit: "111122223333"
      })
      .mockResolvedValueOnce({ markerCommit: "999988887777" });
    const setPaused = vi.fn()
      .mockResolvedValueOnce({
        mode: "push", url: "https://example.com/project.git", branch: "main",
        diverged: true, paused: true, lastError: "diverged"
      })
      .mockResolvedValueOnce({
        mode: "push", url: "https://example.com/project.git", branch: "main",
        diverged: false, paused: false, pending: true
      });
    const getMirror = vi.fn().mockResolvedValue({
      mode: "push", url: "https://example.com/project.git", branch: "main",
      diverged: true, lastError: "diverged"
    });
    apiMock.current = {
      ...makeSlicePagesApi(),
      getSliceGitMirror: getMirror,
      reconcileSliceGitMirror: reconcile,
      setSliceGitMirrorPaused: setPaused
    };
    renderSliceRoute(<SliceSettingsPage />);

    // Compare works even without lastPushedCommit and offers confirmed overwrite.
    fireEvent.click(await screen.findByRole("button", { name: "Compare files" }));
    expect(await screen.findByText("Files differ")).toBeInTheDocument();
    expect(screen.getByText(/Remote history on/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Overwrite remote files…" }));
    expect(await screen.findByText("Overwrite remote files to match Gitslice?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Overwrite remote files" }));
    expect(await screen.findByText(/Mirror verification queued/)).toBeInTheDocument();
    expect(reconcile).toHaveBeenLastCalledWith({
      slice: { account: "nic", slice: "home" },
      apply: true,
      previewId: "ow_snapshot",
      mode: "overwrite"
    });

    // Pause and resume toggle cleanly.
    getMirror.mockResolvedValueOnce({
      mode: "push", url: "https://example.com/project.git", branch: "main",
      diverged: true, paused: true, lastError: "diverged"
    });
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    expect(await screen.findByRole("button", { name: "Resume mirror" })).toBeInTheDocument();
    expect(setPaused).toHaveBeenCalledWith({ slice: { account: "nic", slice: "home" }, paused: true });

    getMirror.mockResolvedValueOnce({
      mode: "push", url: "https://example.com/project.git", branch: "main",
      diverged: false, paused: false, pending: true
    });
    fireEvent.click(screen.getByRole("button", { name: "Resume mirror" }));
    expect(await screen.findByRole("button", { name: "Push now" })).toBeInTheDocument();
    expect(setPaused).toHaveBeenLastCalledWith({ slice: { account: "nic", slice: "home" }, paused: false });
  });

  it("renders links to file-backed config and updates visibility from settings", async () => {
    authMock.current = { isLoaded: true, isSignedIn: true };
    const api = makeSlicePagesApi();
    const slice = {
      id: "slice_nic_billing",
      ref: { account: "nic", slice: "billing" },
      definition: {
        sliceId: "slice_nic_billing",
        version: "2",
        includedPaths: ["/nic/billing", "/nic/shared"],
        visibility: "private",
        requiredApprovals: 0
      },
      definitionHash: "sha256:abc"
    };
    api.resolveSlice = vi.fn().mockResolvedValue(slice);
    api.updateSliceDefinition = vi.fn().mockResolvedValue({
      ...slice.definition,
      visibility: "public"
    });
    api.getSliceGitMirror = vi.fn().mockResolvedValue({
      slice: { account: "nic", slice: "billing" },
      url: "https://github.com/nic/billing.git",
      branch: "main",
      mode: "push",
      lastPushedCommit: "abcdef1234567890"
    });
    api.pushSliceGitMirror = vi.fn().mockResolvedValue({
      slice: { account: "nic", slice: "billing" },
      url: "https://github.com/nic/billing.git",
      branch: "main",
      mode: "push",
      pending: true
    });
    apiMock.current = api;

    renderSliceRoute(<SliceSettingsPage />);

    // Links directly to the unified folder config and account-root slice manifest (no legacy fallback links).
    expect(await screen.findByText("//nic/.gitslice/config.yaml")).toBeInTheDocument();
    expect(screen.getByText("//nic/.gitslice/slices/billing.yaml")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "automations.yaml" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "owners.yaml" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "merge.yaml" })).not.toBeInTheDocument();

    // Displays read-only Git mirror status and Push now without rendering a config form.
    expect(await screen.findByText(/https:\/\/github\.com\/nic\/billing\.git/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Push now" }));
    await waitFor(() =>
      expect(api.pushSliceGitMirror).toHaveBeenCalledWith({
        slice: { account: "nic", slice: "billing" }
      })
    );

    // Visibility can still be updated via the control plane.
    chooseSelectOption(screen.getByLabelText("Visibility"), "public");
    fireEvent.click(screen.getByRole("button", { name: "Save visibility" }));
    await waitFor(() =>
      expect(api.updateSliceDefinition).toHaveBeenCalledWith({
        definition: {
          ...slice.definition,
          visibility: "public"
        },
        expectedDefinitionHash: "sha256:abc",
        sliceId: "slice_nic_billing"
      })
    );
  });

  it("shows a Git mirror empty state with setup command when no mirror is configured", async () => {
    authMock.current = { isLoaded: true, isSignedIn: true };
    const api = makeSlicePagesApi();
    api.resolveSlice = vi.fn().mockResolvedValue({
      id: "slice_nic_billing",
      ref: { account: "nic", slice: "billing" },
      definition: {
        sliceId: "slice_nic_billing",
        version: "1",
        includedPaths: ["/nic/billing"],
        visibility: "public",
        requiredApprovals: 0
      },
      definitionHash: "sha256:abc"
    });
    api.getSliceGitMirror = vi
      .fn()
      .mockRejectedValue(new RpcError(404, { code: "not_found", message: "none" }));
    apiMock.current = api;

    renderSliceRoute(<SliceSettingsPage />);

    expect(await screen.findByText("Not configured")).toBeInTheDocument();
    expect(screen.getByText(/No Git mirror is configured for this slice yet/)).toBeInTheDocument();
    expect(
      screen.getByText(/gs slice mirror set nic\/billing --url/)
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Mirror setup docs" })).toBeInTheDocument();
  });

  it("renders the new slice page", async () => {
    renderSliceRoute(<SliceCreatePage />);
    await flushAsync();
    expectHealthy(consoleError);
  });

  it("marks non-existent included paths as New dir and creates the slice directly", async () => {
    selectionMock.current = {
      ...selectionMock.current,
      accounts: ["nic", "gitslice"],
      memberships: [
        ...selectionMock.current.memberships,
        { account: "gitslice", kind: "organization", role: "owner" }
      ]
    };
    routerMock.search = { account: "gitslice" };
    const api = makeSlicePagesApi();
    api.resolvePath = vi.fn().mockImplementation(async ({ path }: { path: string }) => {
      if (path === "/gitslice/existing") {
        return { entry: { kind: "ENTRY_KIND_DIRECTORY", path } };
      }
      throw new RpcError(404, { code: "not_found", message: "path not found" });
    });
    api.createSlice = vi.fn().mockResolvedValue({
      id: "slice_glassbox",
      ref: { account: "gitslice", slice: "glassbox" }
    });
    apiMock.current = api;

    renderSliceRoute(<SliceCreatePage />);

    fireEvent.change(screen.getByLabelText(/Slice name/), { target: { value: "glassbox" } });

    const addInput = screen.getByLabelText(/Add path/);
    fireEvent.change(addInput, { target: { value: "//gitslice/glassbox" } });
    // Even before clicking Add path, the draft indicates it's a new directory.
    expect(await screen.findByText(/does not exist yet and will be created as a new directory/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Add path" }));
    expect(await screen.findByRole("status")).toHaveTextContent("New directory will be created: //gitslice/glassbox");
    expect(screen.getByText("New dir")).toBeInTheDocument();

    // Adding an existing path (legacy single-slash input also accepted) distinguishes it from the new directory.
    fireEvent.change(addInput, { target: { value: "/gitslice/existing" } });
    fireEvent.click(screen.getByRole("button", { name: "Add path" }));
    expect(await screen.findByText("Existing dir")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Create slice" }));
    await waitFor(() =>
      expect(api.createSlice).toHaveBeenCalledWith({
        includedPaths: ["/gitslice/glassbox", "/gitslice/existing"],
        ref: { account: "gitslice", slice: "glassbox" },
        visibility: "private"
      })
    );
    await waitFor(() =>
      expect(routerMock.navigate).toHaveBeenCalledWith({
        params: { account: "gitslice", slice: "glassbox" },
        to: "/slices/$account/$slice"
      })
    );
    expect(api.getRef).toHaveBeenCalledWith({ account: "gitslice" });
    expect(api.getRef).not.toHaveBeenCalledWith({ refName: "refs/global/main" });
  });

  it("rejects the account root and account-root .gitslice paths for custom slices", () => {
    expect(validateIncludedPaths(["//gitslice"]).errors).toEqual([
      "//gitslice must include a folder under //gitslice (the account root is reserved for the home slice)."
    ]);
    expect(validateIncludedPaths(["/gitslice"]).errors).toEqual([
      "/gitslice must include a folder under //gitslice (the account root is reserved for the home slice)."
    ]);
    expect(validateIncludedPaths(["//gitslice/.gitslice"]).errors).toEqual([
      "//gitslice/.gitslice cannot target account-root .gitslice configuration."
    ]);
    expect(validateIncludedPaths(["//gitslice/.gitslice/slices"]).errors).toEqual([
      "//gitslice/.gitslice/slices cannot target account-root .gitslice configuration."
    ]);
    expect(validateIncludedPaths(["//gitslice/src"]).errors).toEqual([]);
    expect(validateIncludedPaths(["/gitslice/src"]).errors).toEqual([]);
  });
});
