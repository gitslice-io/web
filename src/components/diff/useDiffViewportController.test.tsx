import "@testing-library/jest-dom/vitest";

import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { diffFileId, type DiffFile } from "./parseDiff";
import { useDiffViewportController } from "./useDiffViewportController";

function makeFile(path: string): DiffFile {
  return {
    id: diffFileId(path),
    path,
    changeKind: "modified",
    additions: 1,
    deletions: 0,
    lines: [{ kind: "add", text: "+hello", content: "hello", newNumber: 1 }],
    rows: []
  };
}

describe("useDiffViewportController", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("tracks active file, toggles viewed/collapse state, and requests file diffs on demand", () => {
    const originalIO = globalThis.IntersectionObserver;
    // Simulate environment without IntersectionObserver to verify eager fallback too.
    // @ts-expect-error test stub
    globalThis.IntersectionObserver = undefined;

    try {
      const files = [makeFile("a.ts"), makeFile("b.ts")];
      const onFileNeeded = vi.fn();

      const { result } = renderHook(() =>
        useDiffViewportController({
          files,
          onFileNeeded
        })
      );

      expect(result.current.currentActiveId).toBe(files[0].id);
      expect(result.current.mountedDiffBodies.has(files[0].id)).toBe(true);
      expect(onFileNeeded).toHaveBeenCalledWith("a.ts");
      expect(onFileNeeded).toHaveBeenCalledWith("b.ts");

      act(() => {
        result.current.selectFile(files[1].id);
      });
      expect(result.current.currentActiveId).toBe(files[1].id);

      expect(result.current.isCollapsed(files[0])).toBe(false);
      act(() => {
        result.current.toggleViewed(files[0]);
      });
      expect(result.current.viewedIds.has(files[0].id)).toBe(true);
      expect(result.current.isCollapsed(files[0])).toBe(true);

      act(() => {
        result.current.toggleCollapsed(files[0]);
      });
      expect(result.current.isCollapsed(files[0])).toBe(false);
    } finally {
      globalThis.IntersectionObserver = originalIO;
    }
  });

  it("pins selectFile jumps against ResizeObserver layout shifts until the user scrolls manually", () => {
    vi.useFakeTimers();
    const originalRO = globalThis.ResizeObserver;
    const resizeCallbacks: ResizeObserverCallback[] = [];
    class FakeResizeObserver {
      callback: ResizeObserverCallback;
      constructor(callback: ResizeObserverCallback) {
        this.callback = callback;
        resizeCallbacks.push(callback);
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    globalThis.ResizeObserver = FakeResizeObserver;

    const files = [makeFile("a.ts"), makeFile("b.ts"), makeFile("c.ts")];
    const targetEl = document.createElement("article");
    targetEl.id = files[2].id;
    const scrollIntoView = vi.fn();
    targetEl.scrollIntoView = scrollIntoView;
    document.body.appendChild(targetEl);

    try {
      const { result } = renderHook(() => useDiffViewportController({ files }));
      act(() => {
        result.current.selectFile(files[2].id);
        vi.advanceTimersByTime(0);
      });

      expect(scrollIntoView).toHaveBeenCalledWith({ behavior: "auto", block: "start" });
      scrollIntoView.mockClear();

      // Surrounding lazy diff loads and resizes the list -> selected file stays pinned.
      act(() => {
        resizeCallbacks.forEach((cb) => cb([], {} as ResizeObserver));
      });
      expect(scrollIntoView).toHaveBeenCalledWith({ behavior: "auto", block: "start" });
      scrollIntoView.mockClear();

      // Manual wheel scroll releases the pin so further resizes don't snap back.
      act(() => {
        window.dispatchEvent(new Event("wheel"));
        resizeCallbacks.forEach((cb) => cb([], {} as ResizeObserver));
      });
      expect(scrollIntoView).not.toHaveBeenCalled();
    } finally {
      targetEl.remove();
      globalThis.ResizeObserver = originalRO;
      vi.useRealTimers();
    }
  });

  it("compensates scroll drift when panels above the visible anchor resize after manual scroll", () => {
    const originalRO = globalThis.ResizeObserver;
    const originalScrollY = Object.getOwnPropertyDescriptor(window, "scrollY");
    const resizeCallbacks: ResizeObserverCallback[] = [];
    class FakeResizeObserver {
      constructor(callback: ResizeObserverCallback) {
        resizeCallbacks.push(callback);
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    globalThis.ResizeObserver = FakeResizeObserver;

    const scrollBySpy = vi.spyOn(window, "scrollBy").mockImplementation(() => {});
    Object.defineProperty(window, "scrollY", { configurable: true, value: 4200 });

    const files = [makeFile("a.ts"), makeFile("b.ts")];
    const panelA = document.createElement("article");
    panelA.id = files[0].id;
    const panelB = document.createElement("article");
    panelB.id = files[1].id;
    document.body.append(panelA, panelB);

    let panelBTop = -120;
    panelA.getBoundingClientRect = () =>
      ({ bottom: -200, top: -3000 }) as DOMRect;
    panelB.getBoundingClientRect = () =>
      ({ bottom: panelBTop + 1200, top: panelBTop }) as DOMRect;

    try {
      const { result } = renderHook(() => useDiffViewportController({ files }));
      act(() => {
        result.current.setPanelRef(files[0].id, panelA);
        result.current.setPanelRef(files[1].id, panelB);
        window.dispatchEvent(new Event("scroll"));
      });

      // Late-loading diff in panelA shifts panelB downward by +1400px without native anchoring.
      panelBTop = 1280;
      act(() => {
        resizeCallbacks.forEach((cb) => cb([], {} as ResizeObserver));
      });
      expect(scrollBySpy).toHaveBeenCalledWith(0, 1400);

      // If browser anchoring already kept panelB at the same top, no extra scrollBy occurs.
      scrollBySpy.mockClear();
      act(() => {
        resizeCallbacks.forEach((cb) => cb([], {} as ResizeObserver));
      });
      expect(scrollBySpy).not.toHaveBeenCalled();
    } finally {
      panelA.remove();
      panelB.remove();
      globalThis.ResizeObserver = originalRO;
      if (originalScrollY) {
        Object.defineProperty(window, "scrollY", originalScrollY);
      }
    }
  });
});
