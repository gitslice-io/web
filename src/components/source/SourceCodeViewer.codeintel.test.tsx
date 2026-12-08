import "@testing-library/jest-dom/vitest";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RpcError } from "../../api/rpcError";
import type { GetFileCodeIntelResponse, ResolveSymbolResponse } from "../../api/types";
import { AppAuthContext, type AppAuthState } from "../../auth/AppAuthProvider";

const apiMocks = vi.hoisted(() => ({
  getFileCodeIntel: vi.fn(),
  resolveSymbol: vi.fn()
}));

vi.mock("../../api/useApi", () => ({
  useApi: () => apiMocks
}));

vi.mock("./highlight", () => ({
  highlightToHtml: vi.fn(async (code: string) => {
    const lines = code.split("\n");
    return `<pre class="shiki"><code>${lines
      .map((line) => `<span class="line"><span>${line}</span></span>`)
      .join("\n")}</code></pre>`;
  })
}));

import { SourceCodeViewer } from "./SourceCodeViewer";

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

function renderWithProviders(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <AppAuthContext.Provider value={AUTH_STATE}>
      <QueryClientProvider client={qc}>{ui}</QueryClientProvider>
    </AppAuthContext.Provider>
  );
}

describe("SourceCodeViewer semantic symbol navigation", () => {
  const originalScrollIntoView = Element.prototype.scrollIntoView;

  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn();
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1280 });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 800 });
    apiMocks.getFileCodeIntel.mockReset();
    apiMocks.resolveSymbol.mockReset();
  });

  afterEach(() => {
    cleanup();
    Element.prototype.scrollIntoView = originalScrollIntoView;
    History.prototype.replaceState.call(window.history, null, "", "/");
    vi.restoreAllMocks();
  });

  it("loads GetFileCodeIntel occurrences, opens SymbolPopover on click, and navigates to definition", async () => {
    const fileIntel: GetFileCodeIntelResponse = {
      commitId: "sha256:commit1",
      path: "/gitslice/src/main.go",
      precision: "precise",
      indexedCommitId: "sha256:commit1",
      indexerName: "scip-go",
      indexerVersion: "0.1.24",
      occurrences: [
        {
          startLine: 2,
          startCol: 10,
          endLine: 2,
          endCol: 23,
          symbol: "scip-go ResolveSymbol",
          precision: "precise"
        }
      ]
    };
    const resolved: ResolveSymbolResponse = {
      precision: "precise",
      symbol: "scip-go ResolveSymbol",
      displayName: "ResolveSymbol",
      kind: "function",
      hoverMarkdown: "```go\nfunc ResolveSymbol()\n```",
      definitions: [
        {
          path: "/gitslice/src/service/codeintel.go",
          startLine: 55,
          startCol: 6,
          endLine: 55,
          endCol: 19,
          linePreview: "func ResolveSymbol() {}",
          commitId: "sha256:commit1"
        }
      ],
      references: [],
      totalReferences: 0
    };
    apiMocks.getFileCodeIntel.mockResolvedValue(fileIntel);
    apiMocks.resolveSymbol.mockResolvedValue(resolved);

    const onOpenLocation = vi.fn();
    const onOpenPath = vi.fn();
    renderWithProviders(
      <SourceCodeViewer
        code={"package main\nfunc run() { ResolveSymbol() }\n"}
        path="/gitslice/src/main.go"
        repo={{
          commitId: "sha256:commit1",
          onOpenLocation,
          onOpenPath,
          slice: { account: "gitslice", slice: "gitslice" }
        }}
      />
    );

    // Wait for GetFileCodeIntel + annotated token span.
    const token = await waitFor(() => {
      const el = document.querySelector<HTMLElement>('[data-ci-line="2"][data-ci-col="10"]');
      expect(el).not.toBeNull();
      return el!;
    });
    expect(screen.getByText("Precise")).toBeInTheDocument();

    // Normal click opens SymbolPopover and calls ResolveSymbol.
    fireEvent.click(token);

    await waitFor(() => {
      expect(apiMocks.resolveSymbol).toHaveBeenCalledWith(
        expect.objectContaining({
          commitId: "sha256:commit1",
          path: "/gitslice/src/main.go",
          line: 2,
          col: 10,
          slice: { account: "gitslice", slice: "gitslice" }
        }),
        expect.anything()
      );
    });

    expect(await screen.findByTestId("symbol-popover")).toBeInTheDocument();
    const defButton = await screen.findByRole("button", { name: /codeintel\.go/ });
    fireEvent.click(defButton);

    expect(onOpenLocation).toHaveBeenCalledWith({
      commitId: "sha256:commit1",
      line: 55,
      path: "/gitslice/src/service/codeintel.go"
    });
  });

  it("jumps directly to the primary definition on Cmd+Click and Ctrl+Click without opening the popover", async () => {
    apiMocks.getFileCodeIntel.mockResolvedValue({
      commitId: "sha256:commit1",
      path: "/gitslice/src/main.go",
      precision: "precise",
      occurrences: [
        {
          startLine: 2,
          startCol: 3,
          endLine: 2,
          endCol: 16,
          symbol: "scip-go HelperFunc",
          precision: "precise"
        }
      ]
    });
    apiMocks.resolveSymbol.mockResolvedValue({
      precision: "precise",
      displayName: "HelperFunc",
      definitions: [
        {
          path: "/gitslice/src/helper.go",
          startLine: 19,
          startCol: 6,
          endLine: 19,
          endCol: 16,
          commitId: "sha256:commit1"
        }
      ]
    });

    const onOpenLocation = vi.fn();
    renderWithProviders(
      <SourceCodeViewer
        code={"package main\n  HelperFunc()\n"}
        path="/gitslice/src/main.go"
        repo={{
          commitId: "sha256:commit1",
          onOpenLocation,
          onOpenPath: vi.fn(),
          slice: { account: "gitslice", slice: "gitslice" }
        }}
      />
    );

    const token = await waitFor(() => {
      const el = document.querySelector<HTMLElement>('[data-ci-line="2"][data-ci-col="3"]');
      expect(el).not.toBeNull();
      return el!;
    });

    fireEvent.click(token, { metaKey: true });

    await waitFor(() => {
      expect(onOpenLocation).toHaveBeenCalledWith({
        commitId: "sha256:commit1",
        line: 19,
        path: "/gitslice/src/helper.go"
      });
    });
    expect(screen.queryByTestId("symbol-popover")).toBeNull();

    onOpenLocation.mockClear();
    fireEvent.click(token, { ctrlKey: true });
    await waitFor(() => {
      expect(onOpenLocation).toHaveBeenCalledWith({
        commitId: "sha256:commit1",
        line: 19,
        path: "/gitslice/src/helper.go"
      });
    });
  });

  it("jumps cleanly to a same-file definition by updating #L<line> and scrolling", async () => {
    apiMocks.getFileCodeIntel.mockResolvedValue({
      commitId: "sha256:commit1",
      path: "/gitslice/src/main.go",
      precision: "precise",
      occurrences: [
        {
          startLine: 3,
          startCol: 3,
          endLine: 3,
          endCol: 9,
          symbol: "localFn",
          precision: "precise"
        }
      ]
    });
    apiMocks.resolveSymbol.mockResolvedValue({
      precision: "precise",
      displayName: "localFn",
      definitions: [
        {
          path: "/gitslice/src/main.go",
          startLine: 1,
          startCol: 6,
          endLine: 1,
          endCol: 13,
          commitId: "sha256:commit1"
        }
      ]
    });

    const onOpenLocation = vi.fn();
    renderWithProviders(
      <SourceCodeViewer
        code={"func localFn() {}\nfunc main() {\n  localFn()\n}\n"}
        path="/gitslice/src/main.go"
        repo={{
          commitId: "sha256:commit1",
          onOpenLocation,
          onOpenPath: vi.fn(),
          slice: { account: "gitslice", slice: "gitslice" }
        }}
      />
    );

    const token = await waitFor(() => {
      const el = document.querySelector<HTMLElement>('[data-ci-line="3"][data-ci-col="3"]');
      expect(el).not.toBeNull();
      return el!;
    });

    fireEvent.click(token, { metaKey: true });

    await waitFor(() => {
      expect(window.location.hash).toBe("#L1");
    });
    expect(onOpenLocation).not.toHaveBeenCalled();
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith({ block: "center" });
  });

  it("degrades silently when backend returns Unimplemented", async () => {
    apiMocks.getFileCodeIntel.mockRejectedValue(
      new RpcError(501, { code: "Unimplemented", message: "not yet implemented" })
    );

    renderWithProviders(
      <SourceCodeViewer
        code={"package main\nfunc main() {}\n"}
        path="/gitslice/src/main.go"
        repo={{
          commitId: "sha256:commit1",
          onOpenPath: vi.fn(),
          slice: { account: "gitslice", slice: "gitslice" }
        }}
      />
    );

    await waitFor(() => {
      expect(apiMocks.getFileCodeIntel).toHaveBeenCalled();
    });
    expect(screen.getByText(/package main/)).toBeInTheDocument();
    expect(screen.queryByText(/Syntax highlighting unavailable/)).toBeNull();
  });
});
