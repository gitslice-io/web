import "@testing-library/jest-dom/vitest";

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ResolveSymbolResponse } from "../../api/types";
import { SymbolPopover, type SymbolPopoverAnchor } from "./SymbolPopover";

const DEFAULT_ANCHOR: SymbolPopoverAnchor = {
  line: 14,
  col: 10,
  symbolHint: "ResolveSymbol",
  rect: {
    top: 120,
    left: 200,
    bottom: 140,
    right: 300,
    width: 100,
    height: 20
  }
};

function sampleResponse(overrides: Partial<ResolveSymbolResponse> = {}): ResolveSymbolResponse {
  return {
    precision: "precise",
    indexedCommitId: "sha256:abc123",
    symbol: "scip-go gomod gitslice.io/gitslice `server/service`/CodeIntelService#ResolveSymbol().",
    displayName: "ResolveSymbol",
    kind: "method",
    hoverMarkdown: "```go\nfunc (s *Service) ResolveSymbol(ctx context.Context) error\n```\nResolves definitions and references.",
    indexerName: "scip-go",
    indexerVersion: "0.1.24",
    definitions: [
      {
        path: "/gitslice/src/server/service/codeintel.go",
        startLine: 88,
        startCol: 18,
        endLine: 88,
        endCol: 31,
        linePreview: "func (s *Service) ResolveSymbol(ctx context.Context) error {",
        commitId: "sha256:abc123"
      }
    ],
    implementations: [],
    references: [
      {
        path: "/gitslice/src/server/service/codeintel_test.go",
        startLine: 42,
        startCol: 9,
        endLine: 42,
        endCol: 22,
        linePreview: "res, err := svc.ResolveSymbol(ctx, req)",
        commitId: "sha256:abc123"
      },
      {
        path: "/gitslice/src/server/service/codeintel_test.go",
        startLine: 99,
        startCol: 9,
        endLine: 99,
        endCol: 22,
        linePreview: "_, err = svc.ResolveSymbol(ctx, badReq)",
        commitId: "sha256:abc123"
      },
      {
        path: "/gitslice/src/cli/codeintel.go",
        startLine: 120,
        startCol: 15,
        endLine: 120,
        endCol: 28,
        linePreview: "resp, err := client.ResolveSymbol(ctx, req)",
        commitId: "sha256:abc123"
      }
    ],
    totalReferences: 3,
    ...overrides
  };
}

describe("SymbolPopover", () => {
  const originalInnerWidth = window.innerWidth;
  const originalInnerHeight = window.innerHeight;
  const originalShowModal = HTMLDialogElement.prototype.showModal;
  const originalClose = HTMLDialogElement.prototype.close;

  beforeEach(() => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1280 });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 800 });
    // jsdom does not implement showModal()/close() natively on <dialog>.
    HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
    });
    HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
      this.removeAttribute("open");
    });
  });

  afterEach(() => {
    cleanup();
    Object.defineProperty(window, "innerWidth", { configurable: true, value: originalInnerWidth });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: originalInnerHeight });
    HTMLDialogElement.prototype.showModal = originalShowModal;
    HTMLDialogElement.prototype.close = originalClose;
    vi.restoreAllMocks();
  });

  it("renders Precise, Mapped, and Heuristic badges with kind and sanitized hover markdown", async () => {
    const { rerender } = render(
      <SymbolPopover
        anchor={DEFAULT_ANCHOR}
        data={sampleResponse({
          precision: "precise",
          hoverMarkdown:
            '```go\nfunc ResolveSymbol()\n```\nDoc text <img src=x onerror="window.__xss=1" /><script>window.__xss=2</script>'
        })}
        isLoading={false}
        onClose={vi.fn()}
        onJumpToLocation={vi.fn()}
      />
    );

    const dialog = screen.getByTestId("symbol-popover");
    expect(within(dialog).getByText("Precise")).toBeInTheDocument();
    expect(within(dialog).getByText("method")).toBeInTheDocument();
    expect(within(dialog).getByText("scip-go 0.1.24")).toBeInTheDocument();

    // Hover markdown renders via DOMPurify with scripts and event handlers stripped,
    // and sets high-contrast code block text in both light and dark modes.
    await waitFor(() => {
      const hover = screen.getByTestId("symbol-hover-markdown");
      expect(hover.textContent).toContain("func ResolveSymbol()");
      expect(hover.innerHTML).not.toContain("<script");
      expect(hover.innerHTML).not.toContain("onerror");
      expect(hover).toHaveClass("prose-pre:text-slate-900");
      expect(hover).toHaveClass("dark:prose-pre:text-zinc-100");
    });

    rerender(
      <SymbolPopover
        anchor={DEFAULT_ANCHOR}
        data={sampleResponse({ precision: "precise_mapped" })}
        isLoading={false}
        onClose={vi.fn()}
        onJumpToLocation={vi.fn()}
      />
    );
    expect(screen.getByText("Mapped")).toBeInTheDocument();

    rerender(
      <SymbolPopover
        anchor={DEFAULT_ANCHOR}
        data={sampleResponse({ precision: "heuristic", indexerName: "", indexerVersion: "" })}
        isLoading={false}
        onClose={vi.fn()}
        onJumpToLocation={vi.fn()}
      />
    );
    expect(screen.getByText("Heuristic")).toBeInTheDocument();
  });

  it("switches between Definitions, Implementations (when non-empty), and file-grouped References and jumps on click", () => {
    const onClose = vi.fn();
    const onJump = vi.fn();
    const data = sampleResponse({
      implementations: [
        {
          path: "/gitslice/src/server/service/scip_impl.go",
          startLine: 21,
          startCol: 6,
          endLine: 21,
          endCol: 20,
          linePreview: "type SCIPResolver struct{}",
          commitId: "sha256:abc123"
        }
      ],
      totalReferences: 12
    });

    render(
      <SymbolPopover
        anchor={DEFAULT_ANCHOR}
        data={data}
        isLoading={false}
        onClose={onClose}
        onJumpToLocation={onJump}
        pathPrefix="/gitslice/"
      />
    );

    // Definitions tab is active by default and shows shortened path + line.
    expect(screen.getByRole("tab", { name: /Definitions/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: /Implementations/ })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /References/ })).toHaveTextContent("12");

    // Click Definitions row -> jumps and closes.
    fireEvent.click(screen.getByRole("button", { name: /codeintel\.go/ }));
    expect(onJump).toHaveBeenCalledWith(data.definitions![0]);
    expect(onClose).toHaveBeenCalledTimes(1);

    // Switch to Implementations tab.
    fireEvent.click(screen.getByRole("tab", { name: /Implementations/ }));
    fireEvent.click(screen.getByRole("button", { name: /scip_impl\.go/ }));
    expect(onJump).toHaveBeenCalledWith(data.implementations![0]);

    // Switch to References tab -> grouped by file with total count note.
    fireEvent.click(screen.getByRole("tab", { name: /References/ }));
    expect(screen.getByText("Showing 3 of 12 references")).toBeInTheDocument();
    expect(screen.getByText("codeintel_test.go")).toBeInTheDocument();
    expect(screen.getByText("codeintel.go")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /L99/ }));
    expect(onJump).toHaveBeenCalledWith(data.references![1]);
  });

  it("hides Implementations tab when implementations list is empty", () => {
    render(
      <SymbolPopover
        anchor={DEFAULT_ANCHOR}
        data={sampleResponse({ implementations: [] })}
        isLoading={false}
        onClose={vi.fn()}
        onJumpToLocation={vi.fn()}
      />
    );
    expect(screen.queryByRole("tab", { name: /Implementations/ })).toBeNull();
  });

  it("closes on Escape and outside click, but stays open when clicking inside", () => {
    const onClose = vi.fn();
    render(
      <div>
        <button type="button">Outside</button>
        <SymbolPopover
          anchor={DEFAULT_ANCHOR}
          data={sampleResponse()}
          isLoading={false}
          onClose={onClose}
          onJumpToLocation={vi.fn()}
        />
      </div>
    );

    const dialog = screen.getByTestId("symbol-popover");
    fireEvent.mouseDown(dialog);
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.mouseDown(screen.getByRole("button", { name: "Outside" }));
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("renders inside native ModalDialog on mobile viewports (< 640px) to prevent clipping on 390px phones", () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 844 });

    const onClose = vi.fn();
    render(
      <SymbolPopover
        anchor={DEFAULT_ANCHOR}
        data={sampleResponse()}
        isLoading={false}
        onClose={onClose}
        onJumpToLocation={vi.fn()}
      />
    );

    expect(screen.queryByTestId("symbol-popover")).toBeNull();
    const nativeDialog = document.querySelector("dialog");
    expect(nativeDialog).not.toBeNull();
    expect(HTMLDialogElement.prototype.showModal).toHaveBeenCalled();
    expect(within(nativeDialog as HTMLElement).getByText("Precise")).toBeInTheDocument();
    expect(within(nativeDialog as HTMLElement).getByRole("button", { name: "Close" })).toBeInTheDocument();
  });

  it("positions desktop popover via top/left instead of transform so enter keyframes stay anchored", async () => {
    const origClientWidth = Object.getOwnPropertyDescriptor(document.documentElement, "clientWidth");
    const origClientHeight = Object.getOwnPropertyDescriptor(document.documentElement, "clientHeight");
    Object.defineProperty(document.documentElement, "clientWidth", { configurable: true, value: 1280 });
    Object.defineProperty(document.documentElement, "clientHeight", { configurable: true, value: 800 });

    try {
      render(
        <SymbolPopover
          anchor={DEFAULT_ANCHOR}
          data={sampleResponse()}
          isLoading={false}
          onClose={vi.fn()}
          onJumpToLocation={vi.fn()}
        />
      );

      const popover = screen.getByTestId("symbol-popover");
      expect(popover.style.transform).toBe("");

      await waitFor(() => {
        expect(popover).toHaveClass("surface-popover-enter");
      });

      expect(popover.style.transform).toBe("");
      expect(parseFloat(popover.style.top)).toBe(146);
      expect(parseFloat(popover.style.left)).toBe(200);
    } finally {
      if (origClientWidth) {
        Object.defineProperty(document.documentElement, "clientWidth", origClientWidth);
      } else {
        Reflect.deleteProperty(document.documentElement, "clientWidth");
      }
      if (origClientHeight) {
        Object.defineProperty(document.documentElement, "clientHeight", origClientHeight);
      } else {
        Reflect.deleteProperty(document.documentElement, "clientHeight");
      }
    }
  });
});
