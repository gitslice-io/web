import { describe, expect, it } from "vitest";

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
  });
});
