import { expect, test } from "@playwright/test";

import { assertNoErrorBoundary, attachPageHealthGuard, readRuntimeConfig } from "./helpers";

test.describe("Public web routes and asset health", () => {
  test("SSR routes hydrate cleanly with zero console/page/asset errors", async ({ page }) => {
    const guard = attachPageHealthGuard(page);

    await page.goto("/", { waitUntil: "load" });
    await assertNoErrorBoundary(page);

    const cfg = await readRuntimeConfig(page);
    const isSelfHosted =
      process.env.E2E_TARGET === "selfhost" ||
      (process.env.E2E_TARGET !== "prod" && Boolean(cfg.selfHosted));

    if (isSelfHosted) {
      await expect(page.getByRole("link", { name: "Sign in with SSO" })).toBeVisible();
      // Self-hosted OIDC builds must never load Clerk's hosted browser script.
      const hasClerk = await page.evaluate(() =>
        Array.from(document.scripts).some((s) => s.src.includes("clerk.browser.js"))
      );
      expect(hasClerk).toBe(false);
    }

    const routes: Array<{ path: string; textMatch: RegExp }> = [
      { path: "/doc", textMatch: /Start Here/i },
      { path: "/doc/git-users", textMatch: /For Git Users/i },
      { path: "/doc/workflows", textMatch: /Workflows/i },
      { path: "/doc/cli", textMatch: /CLI Reference/i },
      { path: "/doc/mirrors", textMatch: /Git mirrors/i },
      { path: "/status", textMatch: /Status/i }
    ];

    if (!isSelfHosted) {
      routes.push(
        { path: "/blogs", textMatch: /Blog/i },
        { path: "/pricing", textMatch: /Pricing/i },
        { path: "/security", textMatch: /Security/i }
      );
    }

    for (const route of routes) {
      const response = await page.goto(route.path, { waitUntil: "load" });
      expect(response?.status(), `HTTP status for ${route.path}`).toBe(200);
      await assertNoErrorBoundary(page);
      await expect(page.locator("body")).toContainText(route.textMatch);
    }

    guard.assertClean();
  });

  test("client-side navigation loads lazy doc route chunks cleanly", async ({ page }) => {
    const guard = attachPageHealthGuard(page);
    const isMobile = test.info().project.name === "public-mobile";

    await page.goto("/doc", { waitUntil: "load" });
    await assertNoErrorBoundary(page);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/Start Here/i);

    // Assert primary top-bar navigation stays inside the viewport without horizontal clipping.
    const primaryNav = page.getByRole("navigation", { name: "Primary" });
    await expect(primaryNav).toBeVisible();
    const navBox = await primaryNav.boundingBox();
    const viewport = page.viewportSize();
    expect(navBox, "Primary navigation should have a bounding box").not.toBeNull();
    expect(viewport, "Viewport size should be set").not.toBeNull();
    if (navBox && viewport) {
      expect(navBox.x).toBeGreaterThanOrEqual(0);
      expect(navBox.x + navBox.width).toBeLessThanOrEqual(viewport.width + 1);
    }

    // Target the viewport-appropriate doc navigation landmark directly without falling back
    // to a full page.goto(), ensuring both mobile pill navigation and desktop sidebar work.
    const docNav = page.getByRole("navigation", {
      name: isMobile ? "Documentation sections" : "Documentation sidebar"
    });
    await expect(docNav).toBeVisible();

    const gitUsersLink = docNav.getByRole("link", { name: "For Git Users" });
    await gitUsersLink.scrollIntoViewIfNeeded();
    await expect(gitUsersLink).toBeVisible();
    await gitUsersLink.click();

    await expect(page).toHaveURL(/\/doc\/git-users$/);
    await assertNoErrorBoundary(page);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/For Git Users/i);
    await expect(page.locator("body")).toContainText(/\.gitslice\/config\.yaml\s*\(hooks: section\)/i);

    // Verify client-side navigation to a second lazy doc section (Workflows & Checks).
    const workflowsLink = docNav.getByRole("link", { name: /Workflows/i });
    await workflowsLink.scrollIntoViewIfNeeded();
    await expect(workflowsLink).toBeVisible();
    await workflowsLink.click();

    await expect(page).toHaveURL(/\/doc\/workflows$/);
    await assertNoErrorBoundary(page);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/Workflows/i);

    guard.assertClean();
  });

  test("stale lazy chunk auto-recovers once and falls back to styled RouteErrorPage on persistent failure", async ({
    page
  }) => {
    // Runs on BOTH public-desktop and public-mobile (Pixel 7) to verify stale-chunk
    // recovery works on desktop and mobile viewports alike.
    const initialChunks = new Set<string>();
    page.on("response", (res) => {
      if (res.url().includes("/assets/") && res.url().endsWith(".js")) {
        initialChunks.add(new URL(res.url()).pathname);
      }
    });

    await page.goto("/doc", { waitUntil: "load" });
    await assertNoErrorBoundary(page);
    await page.evaluate(() => {
      sessionStorage.removeItem("gitslice:chunk-reload-ts");
    });

    // 2. Transient stale deploy: fail the FIRST new lazy route chunk (StatusPage) once with 404 HTML,
    //    then allow the reload to succeed cleanly.
    let interceptedOnce = false;
    await page.route("**/assets/*.js", async (route) => {
      const pathname = new URL(route.request().url()).pathname;
      if (!interceptedOnce && !initialChunks.has(pathname) && /StatusPage/i.test(pathname)) {
        interceptedOnce = true;
        await route.fulfill({
          status: 404,
          contentType: "text/html; charset=utf-8",
          body: "<!doctype html><html><body>404 Not Found</body></html>"
        });
        return;
      }
      await route.continue();
    });

    // Click the footer Status link (visible on both desktop and mobile viewports;
    // triggers client-side dynamic import of StatusPage).
    const footerNav = page.getByRole("navigation", { name: "Footer" });
    const statusLink = footerNav.getByRole("link", { name: /^Status$/i });
    await statusLink.scrollIntoViewIfNeeded();
    await expect(statusLink).toBeVisible();
    await statusLink.click();

    // After auto-reload recovery, /status renders cleanly with zero error boundary.
    await expect(page).toHaveURL(/\/status$/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/Status/i);
    await assertNoErrorBoundary(page);
    expect(interceptedOnce, "Expected StatusPage lazy chunk to be intercepted once").toBe(true);

    // 3. Persistent failure after cooldown: navigate back to /doc, block SecurityPage chunk persistently,
    //    and verify our styled RouteErrorPage renders instead of a raw TanStack crash.
    await page.unroute("**/assets/*.js");
    await page.goto("/doc", { waitUntil: "load" });
    await page.evaluate(() => {
      sessionStorage.setItem("gitslice:chunk-reload-ts", String(Date.now()));
    });

    await page.route("**/assets/*SecurityPage*.js", async (route) => {
      await route.fulfill({
        status: 500,
        contentType: "text/plain",
        body: "simulated persistent chunk error"
      });
    });

    // Explicitly click the footer Security link (TopBar hides Security below lg).
    const securityLink = footerNav.getByRole("link", { name: /^Security$/i });
    await securityLink.scrollIntoViewIfNeeded();
    await expect(securityLink).toBeVisible();
    await securityLink.click();

    await expect(page.getByRole("button", { name: "Reload page" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Show Error" })).toHaveCount(0);
  });
});
