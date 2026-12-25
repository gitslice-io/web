import type { CaptureResult } from "posthog-js";
import { describe, expect, it } from "vitest";

import { sanitizeAnalyticsEvent, sanitizeAnalyticsUrl } from "./posthog";

describe("posthog analytics URL sanitization", () => {
  it("redacts sensitive query parameters and URL fragments while keeping benign params", () => {
    expect(
      sanitizeAnalyticsUrl(
        "/claims?email=ewong2823%40gmail.com&claim=agent_123&token=tok_1&tab=pending#key=gsk_secret",
        "https://gitslice.io",
      ),
    ).toBe("https://gitslice.io/claims?tab=pending");

    expect(
      sanitizeAnalyticsUrl(
        "https://gitslice.io/agent-login#key=gsk_secret_key",
      ),
    ).toBe("https://gitslice.io/agent-login");

    expect(
      sanitizeAnalyticsUrl(
        "https://gitslice.io/slices/gitslice/web?at=abc123&owner_email=a@b.com&state=xyz&code=123",
      ),
    ).toBe("https://gitslice.io/slices/gitslice/web?at=abc123");
  });

  it("sanitizes top-level identify properties without mutating the SDK's person data", () => {
    const raw = "/claims?claim=agent_1&email=owner%40example.com&tab=pending#secret";
    const event: CaptureResult = {
      uuid: "identify-test",
      event: "$identify",
      properties: {},
      $set: { $referrer: raw },
      $set_once: { $initial_current_url: raw, $initial_referrer: "$direct", plan: "free" },
    };

    const sanitized = sanitizeAnalyticsEvent(event, "https://gitslice.io");
    expect(sanitized?.$set?.$referrer).toBe("https://gitslice.io/claims?tab=pending");
    expect(sanitized?.$set_once).toEqual({
      $initial_current_url: "https://gitslice.io/claims?tab=pending",
      $initial_referrer: "$direct",
      plan: "free",
    });
    expect(event.$set_once?.$initial_current_url).toBe(raw);
    expect(sanitizeAnalyticsEvent(sanitized, "https://gitslice.io")).toBe(sanitized);
  });

  it("redacts $current_url, $referrer, $initial_referrer, and $set_once URLs in before_send", () => {
    const rawEvent = {
      event: "$pageview",
      properties: {
        $current_url: "https://gitslice.io/claims?email=owner@example.com&claim=agent_1",
        $referrer: "https://gitslice.io/claims?email=owner@example.com&agent=bot-1",
        $initial_referrer: "https://gitslice.io/agent-login#key=gsk_live",
        $set_once: {
          $initial_current_url: "https://gitslice.io/claims?claim=agent_1",
          $initial_referrer: "https://gitslice.io/claims?email=owner@example.com",
        },
        keep: "ok",
      },
    } as unknown as CaptureResult;

    const sanitized = sanitizeAnalyticsEvent(rawEvent, "https://gitslice.io");
    expect(sanitized?.properties?.$current_url).toBe("https://gitslice.io/claims");
    expect(sanitized?.properties?.$referrer).toBe("https://gitslice.io/claims?agent=bot-1");
    expect(sanitized?.properties?.$initial_referrer).toBe("https://gitslice.io/agent-login");
    expect(
      (sanitized?.properties?.$set_once as Record<string, unknown> | undefined)?.$initial_referrer,
    ).toBe("https://gitslice.io/claims");
    expect(sanitized?.properties?.keep).toBe("ok");
    expect(sanitized?.properties.$set_once.$initial_current_url).toBe("https://gitslice.io/claims");
  });
});
