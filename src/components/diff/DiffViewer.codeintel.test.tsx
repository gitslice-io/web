import "@testing-library/jest-dom/vitest";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppAuthContext, type AppAuthState } from "../../auth/AppAuthProvider";

const apiMocks = vi.hoisted(() => ({
  resolveSymbol: vi.fn()
}));

vi.mock("../../api/useApi", () => ({
  useApi: () => apiMocks
}));

import { DiffViewer } from "./DiffViewer";

const AUTH_STATE: AppAuthState = {
  agentAccount: null,
  agentExpiresAt: null,
  agentKeyId: null,
  authKind: "oidc",
  getToken: async () => "tok_123",
  isLoaded: true,
  isSignedIn: true,
  signInWithAgentKey: async () => {
    throw new Error("unused");
  },
  signOut: async () => {},
  userId: "usr_1"
};

const SAMPLE_DIFF = [
  "diff --git a/gitslice/src/server/handler.go b/gitslice/src/server/handler.go",
  "--- a/gitslice/src/server/handler.go",
  "+++ b/gitslice/src/server/handler.go",
  "@@ -10,3 +10,3 @@",
  " func serve() {",
  "-  oldCall(req)",
  "+  ResolveSymbol(req)",
  " }",
  ""
].join("\n");

function renderWithProviders(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <AppAuthContext.Provider value={AUTH_STATE}>
      <QueryClientProvider client={qc}>{ui}</QueryClientProvider>
    </AppAuthContext.Provider>
  );
}

describe("DiffViewer semantic symbol navigation", () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn();
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1280 });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 800 });
    apiMocks.resolveSymbol.mockReset();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("opens SymbolPopover on unified diff symbol click with changeset/patchset context and jumps to definition", async () => {
    apiMocks.resolveSymbol.mockResolvedValue({
      precision: "precise_mapped",
      displayName: "ResolveSymbol",
      kind: "function",
      hoverMarkdown: "```go\nfunc ResolveSymbol(req Request)\n```",
      definitions: [
        {
          path: "/gitslice/src/server/codeintel.go",
          startLine: 44,
          startCol: 6,
          endLine: 44,
          endCol: 19,
          linePreview: "func ResolveSymbol(req Request) {",
          commitId: "sha256:base1"
        }
      ],
      references: [],
      totalReferences: 0
    });

    const onOpenLocation = vi.fn();
    renderWithProviders(
      <DiffViewer
        codeIntel={{
          changedTreeId: "tree_new",
          changesetId: "cs_42",
          commitId: "sha256:base1",
          onOpenLocation,
          originalTreeId: "tree_old",
          patchsetId: "ps_3",
          slice: { account: "gitslice", slice: "gitslice" }
        }}
        diffResponse={{
          changedPaths: ["gitslice/src/server/handler.go"],
          diff: SAMPLE_DIFF
        }}
        error={null}
        isError={false}
        isLoading={false}
        viewMode="unified"
      />
    );

    const token = screen.getByText("ResolveSymbol");
    fireEvent.click(token);

    await waitFor(() => {
      expect(apiMocks.resolveSymbol).toHaveBeenCalledWith(
        expect.objectContaining({
          changesetId: "cs_42",
          commitId: "sha256:base1",
          patchsetId: "ps_3",
          rootTreeId: "tree_new",
          path: "/gitslice/src/server/handler.go",
          line: 11,
          col: 3,
          symbolHint: "ResolveSymbol",
          slice: { account: "gitslice", slice: "gitslice" }
        }),
        expect.anything()
      );
    });

    expect(await screen.findByTestId("symbol-popover")).toBeInTheDocument();
    expect(screen.getByText("Mapped")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /codeintel\.go/ }));
    expect(onOpenLocation).toHaveBeenCalledWith(
      expect.objectContaining({
        path: "/gitslice/src/server/codeintel.go",
        startLine: 44,
        commitId: "sha256:base1"
      })
    );
  });

  it("resolves deleted (old-side) symbols in split diff against originalTreeId and supports Cmd+Click direct jump", async () => {
    apiMocks.resolveSymbol.mockResolvedValue({
      precision: "precise",
      displayName: "oldCall",
      definitions: [
        {
          path: "/gitslice/src/server/legacy.go",
          startLine: 18,
          startCol: 6,
          endLine: 18,
          endCol: 13,
          commitId: "sha256:base1"
        }
      ]
    });

    const onOpenLocation = vi.fn();
    renderWithProviders(
      <DiffViewer
        codeIntel={{
          changedTreeId: "tree_new",
          changesetId: "cs_42",
          commitId: "sha256:base1",
          onOpenLocation,
          originalTreeId: "tree_old",
          patchsetId: "ps_3",
          slice: { account: "gitslice", slice: "gitslice" }
        }}
        diffResponse={{
          changedPaths: ["gitslice/src/server/handler.go"],
          diff: SAMPLE_DIFF
        }}
        error={null}
        isError={false}
        isLoading={false}
        viewMode="split"
      />
    );

    const oldToken = screen.getByText("oldCall");
    fireEvent.click(oldToken, { metaKey: true });

    await waitFor(() => {
      expect(apiMocks.resolveSymbol).toHaveBeenCalledWith(
        expect.objectContaining({
          changesetId: undefined,
          commitId: "sha256:base1",
          patchsetId: undefined,
          rootTreeId: "tree_old",
          path: "/gitslice/src/server/handler.go",
          line: 11,
          col: 3,
          symbolHint: "oldCall"
        }),
        expect.anything()
      );
    });

    await waitFor(() => {
      expect(onOpenLocation).toHaveBeenCalledWith(
        expect.objectContaining({
          path: "/gitslice/src/server/legacy.go",
          startLine: 18
        })
      );
    });
    expect(screen.queryByTestId("symbol-popover")).toBeNull();
  });
});
