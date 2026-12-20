import { describe, expect, it } from "vitest";

import {
  buildCacheBadge,
  formatDurationMs,
  getMergedRunTimingStats,
  getRunTimingStats,
  summarizePatchsetStats
} from "./runStats";

describe("runStats", () => {
  it("formats millisecond durations compactly", () => {
    expect(formatDurationMs(450)).toBe("450ms");
    expect(formatDurationMs(29_000)).toBe("29s");
    expect(formatDurationMs(125_000)).toBe("2m05s");
    expect(formatDurationMs(3_725_000)).toBe("1h02m05s");
    expect(formatDurationMs(42_000, true)).toBe("42s…");
  });

  it("computes duration, queue wait, cache badge, and breakdown tooltip for a finished check", () => {
    const stats = getRunTimingStats({
      status: "passed",
      createdAt: "2026-12-20T09:00:00Z",
      startedAt: "2026-12-20T09:00:15Z",
      finishedAt: "2026-12-20T09:00:44Z",
      durationMs: "29000",
      metrics: {
        setupMs: "1200",
        runMs: "27800",
        imageCached: true,
        cacheHits: 2,
        cacheMisses: 0,
        runtime: "container"
      }
    });

    expect(stats.runLabel).toBe("29s");
    expect(stats.queueLabel).toBe("queued 15s");
    expect(stats.cacheBadge).toEqual({
      tone: "warm",
      label: "2/2 cached",
      title: "2/2 cache directories warm (100%) · container image cached"
    });
    expect(stats.tooltip).toContain("Queue: 15s");
    expect(stats.tooltip).toContain("Setup: 1s (image cached)");
    expect(stats.tooltip).toContain("Exec: 28s");
    expect(stats.tooltip).toContain("Runtime: container");
  });

  it("hides sub-2s queue wait and shows cold / partial / image-only cache badges", () => {
    const fast = getRunTimingStats({
      status: "passed",
      createdAt: "2026-12-20T09:00:00Z",
      startedAt: "2026-12-20T09:00:01Z",
      finishedAt: "2026-12-20T09:00:05Z",
      metrics: { cacheHits: 0, cacheMisses: 1 }
    });
    expect(fast.runLabel).toBe("4s");
    expect(fast.queueLabel).toBe("");
    expect(fast.cacheBadge?.tone).toBe("cold");
    expect(fast.cacheBadge?.label).toBe("cold cache");

    expect(buildCacheBadge({ cacheHits: 1, cacheMisses: 1 })).toMatchObject({
      tone: "partial",
      label: "1/2 cached"
    });
    expect(buildCacheBadge({ imageCached: true })).toMatchObject({
      tone: "warm",
      label: "image cached"
    });
  });

  it("aggregates patchset wall-clock duration and deduplicated cache hit rate across merged and standalone runs", () => {
    const summary = summarizePatchsetStats(
      [
        {
          automation: {
            id: "arun_1",
            automationId: "turbo/test",
            status: "succeeded",
            createdAt: "2026-12-20T09:00:00Z",
            startedAt: "2026-12-20T09:00:02Z",
            finishedAt: "2026-12-20T09:00:31Z",
            metrics: { cacheHits: 1, cacheMisses: 0 }
          },
          checks: [
            {
              id: "chk_1",
              checkName: "turbo/test",
              status: "passed",
              createdAt: "2026-12-20T09:00:00Z",
              startedAt: "2026-12-20T09:00:02Z",
              finishedAt: "2026-12-20T09:00:31Z",
              durationMs: "29000",
              metrics: { cacheHits: 1, cacheMisses: 0 }
            }
          ]
        }
      ],
      [
        {
          id: "chk_2",
          checkName: "crates/mitm",
          status: "passed",
          createdAt: "2026-12-20T09:00:05Z",
          startedAt: "2026-12-20T09:00:10Z",
          finishedAt: "2026-12-20T09:01:40Z",
          durationMs: "90000",
          metrics: { cacheHits: 2, cacheMisses: 1 }
        }
      ]
    );

    expect(summary.wallLabel).toBe("1m40s");
    expect(summary.cacheHits).toBe(3);
    expect(summary.cacheTotal).toBe(4);
    expect(summary.cacheRatePct).toBe(75);
    expect(summary.slowestName).toBe("crates/mitm");
    expect(summary.slowestLabel).toBe("1m30s");
  });

  it("merges check and automation metrics cleanly", () => {
    const merged = getMergedRunTimingStats(
      {
        id: "arun_1",
        automationId: "turbo/test",
        status: "succeeded",
        createdAt: "2026-12-20T09:00:00Z",
        startedAt: "2026-12-20T09:00:00Z",
        finishedAt: "2026-12-20T09:00:29Z",
        metrics: { cacheHits: 1, cacheMisses: 0, runMs: "28500" }
      },
      {
        id: "chk_1",
        checkName: "turbo/test",
        status: "passed"
      }
    );
    expect(merged.runLabel).toBe("29s");
    expect(merged.cacheBadge?.label).toBe("cached");
  });
});
