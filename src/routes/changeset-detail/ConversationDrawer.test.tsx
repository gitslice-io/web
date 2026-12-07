import "@testing-library/jest-dom/vitest";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  RouterContextProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter
} from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Patchset } from "../../api/types";
import type { ApiClient } from "../../api/useApi";
import {
  ConversationDrawer,
  ConversationTriggerBadge,
  formatHarnessTitle,
  formatTokenCount
} from "./ConversationDrawer";

function makePatchsets(): Patchset[] {
  return [
    {
      id: "ps_1",
      number: "1",
      conversationSummary: {
        changesetId: "cs_1",
        patchsetId: "ps_1",
        harness: "claude",
        harnessVersion: "2.1.42",
        externalSessionId: "sess-1234",
        models: ["claude-opus-4-6", "claude-sonnet-4-6"],
        turnCount: 3,
        mode: "full",
        redacted: true,
        startCursor: "u2",
        endCursor: "a4",
        inputTokens: "14200",
        outputTokens: "640"
      }
    },
    {
      id: "ps_2",
      number: "2",
      conversationSummary: {
        changesetId: "cs_1",
        patchsetId: "ps_2",
        harness: "codex",
        harnessVersion: "0.48.0",
        models: ["gpt-5.4"],
        turnCount: 2,
        mode: "messages",
        redacted: true
      }
    }
  ];
}

function renderDrawer(
  props: Partial<Parameters<typeof ConversationDrawer>[0]> = {},
  getPatchsetConversation = vi.fn()
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } }
  });
  const router = createRouter({
    history: createMemoryHistory(),
    routeTree: createRootRoute()
  });
  const api = { getPatchsetConversation } as unknown as ApiClient;
  const onClose = vi.fn();
  const onSelectPatchset = vi.fn();
  const onFocusFile = vi.fn();

  const view = render(
    <QueryClientProvider client={queryClient}>
      <RouterContextProvider router={router}>
        <ConversationDrawer
          api={api}
          changedPaths={["/acme/app/handler.go"]}
          changesetId="cs_1"
          onClose={onClose}
          onFocusFile={onFocusFile}
          onSelectPatchset={onSelectPatchset}
          open={true}
          patchsets={makePatchsets()}
          selectedPatchsetId="ps_1"
          {...props}
        />
      </RouterContextProvider>
    </QueryClientProvider>
  );
  return { ...view, getPatchsetConversation, onClose, onSelectPatchset, onFocusFile };
}

describe("ConversationDrawer", () => {
  afterEach(cleanup);

  it("formats harness labels and token counts cleanly", () => {
    expect(formatHarnessTitle("claude", "2.1.42")).toBe("Claude Code 2.1.42");
    expect(formatHarnessTitle("codex", "0.48.0")).toBe("Codex CLI 0.48.0");
    expect(formatHarnessTitle("cursor", "1.8.2")).toBe("Cursor 1.8.2");
    expect(formatHarnessTitle("opencode", "0.14.1")).toBe("OpenCode 0.14.1");
    expect(formatHarnessTitle("agy", "2.0")).toBe("Antigravity 2.0");
    expect(formatTokenCount(640)).toBe("640");
    expect(formatTokenCount(14200)).toBe("14.2k");
  });

  it("renders trigger badge with harness version, model, and turn count", () => {
    const onOpen = vi.fn();
    const summary = makePatchsets()[0]!.conversationSummary!;
    render(
      <ConversationTriggerBadge
        onOpen={onOpen}
        patchsetNumber={1}
        summary={summary}
      />
    );
    const btn = screen.getByRole("button");
    expect(btn).toHaveTextContent("Claude Code 2.1.42");
    expect(btn).toHaveTextContent("claude-opus-4-6");
    expect(btn).toHaveTextContent("+1");
    expect(btn).toHaveTextContent("3 turns");
    fireEvent.click(btn);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("lazy-fetches conversation turns, shows per-reply models, and links touched diff files", async () => {
    const getPatchsetConversation = vi.fn().mockResolvedValue({
      conversation: {
        summary: makePatchsets()[0]!.conversationSummary,
        turns: [
          {
            index: 0,
            role: "user",
            content: "Add retry logic to handler.go",
            sourceEventId: "u2"
          },
          {
            index: 1,
            role: "assistant",
            model: "claude-opus-4-6",
            provider: "anthropic",
            thinking: "Need exponential backoff with jitter.",
            content: "I added bounded retries in `handler.go`.",
            inputTokens: 12000,
            outputTokens: 420,
            sourceEventId: "a3",
            toolCalls: [
              {
                name: "Edit",
                path: "acme/app/handler.go",
                summary: "Add retry loop",
                output: "updated 14 lines"
              }
            ]
          },
          {
            index: 2,
            role: "assistant",
            model: "claude-sonnet-4-6",
            provider: "anthropic",
            content: "All unit tests pass.",
            inputTokens: 2200,
            outputTokens: 220,
            sourceEventId: "a4"
          }
        ]
      }
    });

    const { onClose, onFocusFile, onSelectPatchset } = renderDrawer(
      {},
      getPatchsetConversation
    );

    await waitFor(() =>
      expect(getPatchsetConversation).toHaveBeenCalledWith({
        changesetId: "cs_1",
        patchsetId: "ps_1"
      })
    );

    expect(await screen.findByText("Add retry logic to handler.go")).toBeInTheDocument();
    expect(screen.getAllByText("claude-opus-4-6").length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText("claude-sonnet-4-6").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("Secrets redacted")).toBeInTheDocument();
    expect(screen.getByText("14.2k in · 640 out")).toBeInTheDocument();

    // Clicking a touched file path closes the drawer and focuses the file in the diff.
    fireEvent.click(screen.getByRole("button", { name: "acme/app/handler.go" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onFocusFile).toHaveBeenCalledWith("/acme/app/handler.go");

    // Switching patchset tab delegates to onSelectPatchset.
    fireEvent.click(screen.getByRole("tab", { name: /Patchset 2/ }));
    expect(onSelectPatchset).toHaveBeenCalledWith("ps_2");
  });

  it("does not fetch while closed", () => {
    const getPatchsetConversation = vi.fn();
    renderDrawer({ open: false }, getPatchsetConversation);
    expect(getPatchsetConversation).not.toHaveBeenCalled();
  });
});
