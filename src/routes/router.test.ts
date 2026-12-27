import { describe, expect, it } from "vitest";

import { readActiveAccountCookie } from "../lib/accounts";
import { readSliceSortCookie } from "../lib/sliceOrder";
import { getRouter } from "./router";

describe("login routing", () => {
  it.each([
    "/login",
    "/login/sso-callback",
    "/login/verify-email-address"
  ])(
    "mounts the Clerk sign-in flow at %s",
    (pathname) => {
      const matches = getRouter().matchRoutes(pathname);
      const leafMatch = matches[matches.length - 1];

      expect(leafMatch?.routeId).toBe("/login/$");
    }
  );
});

describe("anti-flicker layout and preloading routing", () => {
  it("keeps a single persistent doc layout route across /doc and /doc/$section", () => {
    const router = getRouter();
    const indexMatches = router.matchRoutes("/doc");
    const sectionMatches = router.matchRoutes("/doc/lazy");

    expect(indexMatches.map((m) => m.routeId)).toEqual(["__root__", "/publicApp", "/publicApp/doc", "/publicApp/doc/"]);
    expect(sectionMatches.map((m) => m.routeId)).toEqual(["__root__", "/publicApp", "/publicApp/doc", "/publicApp/doc/$section"]);
  });

  it("enables intent preloading with short debounce and reuse window", () => {
    const router = getRouter();
    expect(router.options.defaultPreload).toBe("intent");
    expect(router.options.defaultPreloadDelay).toBe(50);
    expect(router.options.defaultPreloadStaleTime).toBe(30_000);
  });

  it("preserves /app and /publicApp route IDs under the shared root shell", () => {
    const router = getRouter();
    expect(router.matchRoutes("/slices/gitslice/gitslice").map((m) => m.routeId)).toEqual([
      "__root__",
      "/publicApp",
      "/publicApp/slices/$account/$slice"
    ]);
    expect(router.matchRoutes("/slices/gitslice/gitslice/settings").map((m) => m.routeId)).toEqual([
      "__root__",
      "/app",
      "/app/slices/$account/$slice/settings"
    ]);
    expect(router.matchRoutes("/runs/arun_01abc").map((m) => m.routeId)).toEqual([
      "__root__",
      "/publicApp",
      "/publicApp/runs/$runId"
    ]);
    expect(router.matchRoutes("/runs/run_01xyz").map((m) => m.routeId)).toEqual([
      "__root__",
      "/publicApp",
      "/publicApp/runs/$runId"
    ]);
    expect(
      router.matchRoutes("/accounts/gitslice/workflows/web/deploy-web").map((m) => m.routeId)
    ).toEqual([
      "__root__",
      "/publicApp",
      "/publicApp/accounts/$account/workflows/$"
    ]);
    expect(
      router.matchRoutes("/accounts/gitslice/workflows/daily-security-review").map((m) => m.routeId)
    ).toEqual([
      "__root__",
      "/publicApp",
      "/publicApp/accounts/$account/workflows/$"
    ]);
  });

  it("parses SSR preference cookies safely for slice sort and active account", () => {
    expect(readSliceSortCookie("foo=1; gs_slice_sort=active; bar=2")).toBe("active");
    expect(readSliceSortCookie("gs_slice_sort=newest")).toBe("newest");
    expect(readSliceSortCookie("gs_slice_sort=bogus")).toBe("name");
    expect(readSliceSortCookie("")).toBe("name");

    expect(readActiveAccountCookie("foo=1; gs_active_account=gitslice")).toBe("gitslice");
    expect(readActiveAccountCookie("gs_active_account=bad/path")).toBe("");
    expect(readActiveAccountCookie("")).toBe("");
  });
});
