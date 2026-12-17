import { afterEach, describe, expect, it, vi } from "vitest";

import {
  CHUNK_RELOAD_COOLDOWN_MS,
  getPendingNavigationHref,
  isChunkLoadError,
  setPendingNavigationHref,
  tryReloadStaleChunk
} from "./chunkRecovery";

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    }
  };
}

describe("chunkRecovery", () => {
  afterEach(() => {
    setPendingNavigationHref(null);
  });

  it("detects browser dynamic import and CSS preload errors", () => {
    expect(isChunkLoadError(new TypeError("Failed to fetch dynamically imported module: https://gitslice.io/assets/GitUsersDoc-old.js"))).toBe(true);
    expect(isChunkLoadError(new TypeError("Importing a module script failed."))).toBe(true);
    expect(isChunkLoadError(new Error("error loading dynamically imported module"))).toBe(true);
    expect(isChunkLoadError(new Error("Unable to preload CSS for /assets/foo.css"))).toBe(true);
    const named = new Error("missing");
    named.name = "ChunkLoadError";
    expect(isChunkLoadError(named)).toBe(true);

    expect(isChunkLoadError(new Error("Unauthorized"))).toBe(false);
    expect(isChunkLoadError(null)).toBe(false);
  });

  it("reloads on stale chunk, throttles immediate loops, and allows reloading after a later deploy", () => {
    const storage = memoryStorage();
    const reload = vi.fn();
    let now = 1_000_000;

    // First deploy mismatch: reloads cleanly.
    expect(tryReloadStaleChunk({ now: () => now, reload, storage })).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);

    // Immediate retry within cooldown: suppressed to prevent reload loops.
    now += 2_000;
    expect(tryReloadStaleChunk({ now: () => now, reload, storage })).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);

    // Later deploy in the same long-lived tab (after cooldown): reloads again!
    now += CHUNK_RELOAD_COOLDOWN_MS + 1;
    expect(tryReloadStaleChunk({ now: () => now, reload, storage })).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it("navigates directly to the pending SPA target instead of reloading the previous route", () => {
    const storage = memoryStorage();
    const assign = vi.fn();
    const reload = vi.fn();
    setPendingNavigationHref("/slices/gitslice/workers");

    expect(
      tryReloadStaleChunk({
        assign,
        currentHref: "/accounts/gitslice",
        now: () => 2_000_000,
        reload,
        storage
      })
    ).toBe(true);
    expect(assign).toHaveBeenCalledWith("/slices/gitslice/workers");
    expect(reload).not.toHaveBeenCalled();
  });

  it("ignores unsafe external or protocol-relative pending hrefs", () => {
    setPendingNavigationHref("//evil.example/phish");
    expect(getPendingNavigationHref()).toBeNull();
    setPendingNavigationHref("https://evil.example/phish");
    expect(getPendingNavigationHref()).toBeNull();

    const storage = memoryStorage();
    const assign = vi.fn();
    const reload = vi.fn();
    expect(
      tryReloadStaleChunk({
        assign,
        currentHref: "/accounts/gitslice",
        now: () => 3_000_000,
        reload,
        storage,
        targetHref: "//evil.example/phish"
      })
    ).toBe(true);
    expect(assign).not.toHaveBeenCalled();
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
