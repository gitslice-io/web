import { describe, expect, it } from "vitest";

import { daemonName, formatRunnerCacheUsage, runnerSpecChips } from "./runners";

const GiB = 1024 ** 3;

describe("runnerSpecChips", () => {
  it("shows single-slot and multi-slot limits in the full view", () => {
    for (const checkConcurrency of [1, 4]) {
      expect(runnerSpecChips({ checkConcurrency })).toContainEqual({
        key: "concurrency",
        label: `${checkConcurrency} parallel`
      });
    }
  });

  it("omits automatic limits and keeps the compact view unchanged", () => {
    expect(runnerSpecChips({})).toEqual([]);
    expect(runnerSpecChips({ checkConcurrency: 0 })).toEqual([]);
    expect(runnerSpecChips({ checkConcurrency: 1 }, { compact: true })).toEqual([]);
  });
});

describe("daemonName", () => {
  it("prefers displayName, then name, then id, then fallback", () => {
    expect(daemonName({ id: "d1", name: "runner-1", displayName: "Prod Runner" })).toBe("Prod Runner");
    expect(daemonName({ id: "d1", name: "runner-1" })).toBe("runner-1");
    expect(daemonName({ id: "d1" })).toBe("d1");
    expect(daemonName(undefined, "unknown")).toBe("unknown");
  });
});

describe("formatRunnerCacheUsage", () => {
  it("formats used and max byte values across string, number, and bigint inputs", () => {
    expect(formatRunnerCacheUsage(String(18 * GiB), String(200 * GiB))).toEqual({
      label: "18 GiB / 200 GiB",
      usedBytes: 18 * GiB,
      maxBytes: 200 * GiB,
      ratio: 18 / 200,
      high: false
    });
    expect(formatRunnerCacheUsage(BigInt(12 * GiB), BigInt(50 * GiB))).toEqual({
      label: "12 GiB / 50 GiB",
      usedBytes: 12 * GiB,
      maxBytes: 50 * GiB,
      ratio: 12 / 50,
      high: false
    });
    expect(formatRunnerCacheUsage("0", String(200 * GiB))).toEqual({
      label: "0 B / 200 GiB",
      usedBytes: 0,
      maxBytes: 200 * GiB,
      ratio: 0,
      high: false
    });
  });

  it("formats explicit zero max as unlimited", () => {
    expect(formatRunnerCacheUsage(BigInt(18 * GiB), 0n)).toEqual({
      label: "18 GiB / unlimited",
      usedBytes: 18 * GiB,
      maxBytes: 0,
      ratio: null,
      high: false
    });
    expect(formatRunnerCacheUsage("0", "0")).toEqual({
      label: "0 B / unlimited",
      usedBytes: 0,
      maxBytes: 0,
      ratio: null,
      high: false
    });
    expect(formatRunnerCacheUsage(undefined, 0n)).toEqual({
      label: "unlimited",
      usedBytes: null,
      maxBytes: 0,
      ratio: null,
      high: false
    });
  });

  it("formats partial cache telemetry when only max or only used is present", () => {
    expect(formatRunnerCacheUsage(undefined, String(200 * GiB))).toEqual({
      label: "200 GiB max",
      usedBytes: null,
      maxBytes: 200 * GiB,
      ratio: null,
      high: false
    });
    expect(formatRunnerCacheUsage(String(18 * GiB), undefined)).toEqual({
      label: "18 GiB",
      usedBytes: 18 * GiB,
      maxBytes: null,
      ratio: null,
      high: false
    });
  });

  it("flags cache pressure at or above 85% of a positive limit", () => {
    expect(formatRunnerCacheUsage(169 * GiB, 200 * GiB)?.high).toBe(false);
    expect(formatRunnerCacheUsage(170 * GiB, 200 * GiB)).toMatchObject({
      label: "170 GiB / 200 GiB",
      ratio: 0.85,
      high: true
    });
  });

  it("returns null when cache fields are unset or invalid so older runners omit cache rows", () => {
    expect(formatRunnerCacheUsage(undefined, undefined)).toBeNull();
    expect(formatRunnerCacheUsage(null, null)).toBeNull();
    expect(formatRunnerCacheUsage("", "")).toBeNull();
    expect(formatRunnerCacheUsage("NaN", "NaN")).toBeNull();
    expect(formatRunnerCacheUsage(-1, -1)).toBeNull();
  });
});
