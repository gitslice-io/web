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
  formatTokenCount,
  groupConversationTurns,
  isPureToolCallTurn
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
      expect(getPatchsetConversation).toHaveBeenCalledWith(
        {
          changesetId: "cs_1",
          patchsetId: "ps_1"
        },
        expect.any(AbortSignal)
      )
    );

    expect(await screen.findByText("Add retry logic to handler.go")).toBeInTheDocument();
    expect(screen.getAllByText("claude-opus-4-6").length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText("claude-sonnet-4-6").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("Secrets redacted")).toBeInTheDocument();
    expect(screen.getByText("14.2k in · 640 out")).toBeInTheDocument();

    // Clicking a touched file path delegates atomically to onFocusFile (which
    // clears ?conversation and sets ?file= without racing history.back()).
    fireEvent.click(screen.getByRole("button", { name: "acme/app/handler.go" }));
    expect(onClose).not.toHaveBeenCalled();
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

  it("groups runs of 2+ consecutive pure tool-call assistant turns while keeping single tool turns and text turns ungrouped", () => {
    const turns = [
      { index: 0, role: "user", content: "Audit local CI" },
      {
        index: 1,
        role: "assistant",
        content: "",
        toolCalls: [{ name: "read_file", path: "a.go" }]
      },
      {
        index: 2,
        role: "assistant",
        content: "   ",
        toolCalls: [
          { name: "read_file", path: "b.go" },
          { name: "run_command", summary: "grep foo" }
        ]
      },
      {
        index: 3,
        role: "assistant",
        content: "Found the root cause.",
        toolCalls: [{ name: "edit_file", path: "a.go" }]
      },
      {
        index: 4,
        role: "assistant",
        content: "",
        toolCalls: [{ name: "run_command", summary: "go test ./..." }]
      },
      { index: 5, role: "assistant", content: "All tests pass." }
    ];

    expect(isPureToolCallTurn(turns[0]!)).toBe(false);
    expect(isPureToolCallTurn(turns[1]!)).toBe(true);
    expect(isPureToolCallTurn(turns[2]!)).toBe(true);
    expect(isPureToolCallTurn(turns[3]!)).toBe(false);
    expect(isPureToolCallTurn(turns[4]!)).toBe(true);

    const groups = groupConversationTurns(turns);
    expect(groups).toHaveLength(5);
    expect(groups[0]).toMatchObject({ kind: "turn", index: 0 });
    expect(groups[1]).toMatchObject({ kind: "tool-batch", startIndex: 1, endIndex: 2 });
    if (groups[1]?.kind === "tool-batch") {
      expect(groups[1].turns).toHaveLength(2);
    }
    expect(groups[2]).toMatchObject({ kind: "turn", index: 3 });
    // Single isolated pure tool-call turn stays ungrouped.
    expect(groups[3]).toMatchObject({ kind: "turn", index: 4 });
    expect(groups[4]).toMatchObject({ kind: "turn", index: 5 });
  });

  it("renders consecutive pure tool-call turns collapsed by default and expands on click", async () => {
    const getPatchsetConversation = vi.fn().mockResolvedValue({
      conversation: {
        summary: makePatchsets()[0]!.conversationSummary,
        turns: [
          { index: 0, role: "user", content: "Fix stale base handling", sourceEventId: "u1" },
          {
            index: 1,
            role: "assistant",
            model: "gemini-4-neon-high",
            content: "",
            sourceEventId: "a1",
            toolCalls: [{ name: "read_file", path: "acme/app/handler.go" }]
          },
          {
            index: 2,
            role: "assistant",
            model: "gemini-4-neon-high",
            content: "",
            sourceEventId: "a2",
            toolCalls: [
              { name: "read_file", path: "acme/app/other.go" },
              { name: "run_command", summary: "go test ./...", isError: true }
            ]
          },
          {
            index: 3,
            role: "assistant",
            model: "gemini-4-neon-high",
            content: "Implemented the fix and verified tests.",
            sourceEventId: "a3"
          }
        ]
      }
    });

    const { onClose, onFocusFile } = renderDrawer({}, getPatchsetConversation);

    expect(await screen.findByText("Fix stale base handling")).toBeInTheDocument();
    expect(screen.getByText("Implemented the fix and verified tests.")).toBeInTheDocument();

    const summaryText = screen.getByText("2 consecutive tool turns · 3 calls");
    const details = summaryText.closest("details");
    expect(details).not.toBeNull();
    expect(details).not.toHaveAttribute("open");
    expect(screen.getByText("read_file ×2")).toBeInTheDocument();
    expect(screen.getByText("run_command ×1")).toBeInTheDocument();
    expect(screen.getByText("1 error")).toBeInTheDocument();
    expect(screen.getByText("#2–#3")).toBeInTheDocument();

    // Expanding reveals the inner tool-call turn cards with clickable diff links.
    fireEvent.click(summaryText);
    expect(details).toHaveAttribute("open");
    fireEvent.click(screen.getByRole("button", { name: "acme/app/handler.go" }));
    expect(onClose).not.toHaveBeenCalled();
    expect(onFocusFile).toHaveBeenCalledWith("/acme/app/handler.go");
  });
});
