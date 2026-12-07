import { act, fireEvent, render, screen } from "@testing-library/react";
import {
  Outlet,
  RouterProvider,
  createRootRoute,
  createRoute,
  createRouter,
  useRouterState
} from "@tanstack/react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./highlight", () => ({
  highlightToHtml: vi.fn(async (code: string) => `<pre><code>${code}</code></pre>`)
}));

import { SourceCodeViewer } from "./SourceCodeViewer";

describe("SourceCodeViewer line selection", () => {
  const originalScrollIntoView = Element.prototype.scrollIntoView;
  const originalScrollTo = window.scrollTo;

  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn();
    window.scrollTo = vi.fn();
  });

  afterEach(() => {
    Element.prototype.scrollIntoView = originalScrollIntoView;
    window.scrollTo = originalScrollTo;
    History.prototype.replaceState.call(window.history, null, "", "/");
  });

  it("updates the URL hash on line click without triggering TanStack Router reload, shell re-render, or scroll jump", async () => {
    const initialPath = "/cs/9f876e4266?to=ps_1&side=changed&view=foo.go#L2";
    History.prototype.replaceState.call(window.history, null, "", initialPath);

    let shellRenders = 0;
    const sampleCode = "package main\n\nfunc main() {}\n";

    const root = createRootRoute({
      shellComponent: ({ children }: { children: React.ReactNode }) => {
        shellRenders += 1;
        useRouterState({ select: (state) => state.matches[0]?.loaderData });
        return <div data-shell="1">{children}</div>;
      },
      component: () => <Outlet />
    });

    const csRoute = createRoute({
      getParentRoute: () => root,
      path: "/cs/$id",
      validateSearch: (search: Record<string, unknown>) => search,
      component: () => <SourceCodeViewer code={sampleCode} path="/gitslice/src/foo.go" />
    });

    const router = createRouter({
      routeTree: root.addChildren([csRoute]),
      scrollRestoration: true
    });

    render(<RouterProvider router={router} />);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 60));
    });

    // Initial hash (#L2) highlights line 2 and scrolls it to center.
    expect(screen.getByRole("button", { name: "2" }).getAttribute("aria-current")).toBe("location");
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith({ block: "center" });

    const stateBefore = window.history.state;
    expect(stateBefore).toBeTruthy();
    const shellRendersBefore = shellRenders;
    vi.mocked(Element.prototype.scrollIntoView).mockClear();
    vi.mocked(window.scrollTo).mockClear();

    // Clicking line 3 updates hash to #L3 without re-rendering the root shell or scrolling.
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "3" }));
      await new Promise((resolve) => setTimeout(resolve, 60));
    });

    expect(window.location.hash).toBe("#L3");
    expect(window.history.state).toEqual(stateBefore);
    expect(screen.getByRole("button", { name: "3" }).getAttribute("aria-current")).toBe("location");
    expect(shellRenders).toBe(shellRendersBefore);
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
    expect(window.scrollTo).not.toHaveBeenCalled();

    // Clicking line 3 again clears the hash without scrolling to top or re-rendering the shell.
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "3" }));
      await new Promise((resolve) => setTimeout(resolve, 60));
    });

    expect(window.location.hash).toBe("");
    expect(window.history.state).toEqual(stateBefore);
    expect(screen.getByRole("button", { name: "3" }).getAttribute("aria-current")).toBeNull();
    expect(shellRenders).toBe(shellRendersBefore);
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
    expect(window.scrollTo).not.toHaveBeenCalled();
  });
});
