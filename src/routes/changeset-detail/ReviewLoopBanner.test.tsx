import { render, screen, fireEvent } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ReviewLoopBanner } from "./ReviewLoopBanner";
import { formatAgentNotificationSummary } from "../../components/notification-center/NotificationSettingsDrawer";
import { notificationKindMeta } from "../../components/notification-center/notificationMeta";
import { severityBadgeMeta } from "../../components/diff/InlineReviewWidgets";

describe("ReviewLoopBanner", () => {
  it("renders start control when no loop exists and user can control", () => {
    const onStart = vi.fn();
    render(
      <ReviewLoopBanner
        canControl={true}
        onPause={vi.fn()}
        onResume={vi.fn()}
        onStart={onStart}
      />
    );
    const btn = screen.getByRole("button", { name: /start review loop/i });
    fireEvent.click(btn);
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  it("renders active loop with round counter, waiting_on turn, and pause control", () => {
    const onPause = vi.fn();
    render(
      <ReviewLoopBanner
        canControl={true}
        loop={{
          changesetId: "cs_1",
          status: "active",
          round: 2,
          maxRounds: 5,
          severityGate: "p1",
          waitingOn: "author"
        }}
        onPause={onPause}
        onResume={vi.fn()}
        onStart={vi.fn()}
      />
    );
    expect(screen.getByText(/loop active/i)).toBeTruthy();
    expect(screen.getByText(/Round 2\/5/)).toBeTruthy();
    expect(screen.getByText(/Author \/ fixer agent/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /pause \/ take over/i }));
    expect(onPause).toHaveBeenCalledTimes(1);
  });

  it("renders escalated loop with +3 Rounds & Resume action", () => {
    const onResume = vi.fn();
    render(
      <ReviewLoopBanner
        canControl={true}
        loop={{
          changesetId: "cs_1",
          status: "escalated",
          round: 5,
          maxRounds: 5,
          severityGate: "p1",
          escalationReason: "max_rounds",
          waitingOn: "human"
        }}
        onPause={vi.fn()}
        onResume={onResume}
        onStart={vi.fn()}
      />
    );
    expect(screen.getByText(/escalated to human/i)).toBeTruthy();
    expect(screen.getByText(/reached round cap/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /\+3 rounds & resume/i }));
    expect(onResume).toHaveBeenCalledWith(3);
  });
});

describe("Multi-agent notification and severity helpers", () => {
  it("formats escalations-only default summary and custom overrides", () => {
    expect(formatAgentNotificationSummary(undefined)).toBe("Agent activity: Escalations only");
    expect(
      formatAgentNotificationSummary({
        agentComments: "all",
        agentReviews: "all"
      })
    ).toBe("Agent activity: All");
    expect(
      formatAgentNotificationSummary({
        agentComments: "muted",
        agentReviews: "muted"
      })
    ).toBe("Agent activity: Muted");
    expect(
      formatAgentNotificationSummary({
        agentComments: "mentions_only",
        agentReviews: "escalations_only"
      })
    ).toBe("Agent activity: Custom");
  });

  it("styles changeset.escalation notifications and severity badges", () => {
    const esc = notificationKindMeta("changeset.escalation");
    expect(esc.label).toBe("Escalation");
    expect(esc.icon).toBe("escalation");

    expect(severityBadgeMeta("p0")?.label).toBe("P0");
    expect(severityBadgeMeta("p1")?.label).toBe("P1");
    expect(severityBadgeMeta("nit")?.label).toBe("Nit");
    expect(severityBadgeMeta("")).toBeNull();
  });
});
