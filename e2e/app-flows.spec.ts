import path from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";

import { assertNoErrorBoundary, attachPageHealthGuard } from "./helpers";

const MOCK_API_PORT = Number(process.env.E2E_MOCK_API_PORT || 4174);
const MOCK_API_URL = `http://127.0.0.1:${MOCK_API_PORT}`;
const SCREENSHOT_DIR = process.env.E2E_SCREENSHOT_DIR || "";

async function maybeCapture(page: Page, name: string): Promise<void> {
  if (!SCREENSHOT_DIR) return;
  const project = test.info().project.name;
  await page.screenshot({
    path: path.join(SCREENSHOT_DIR, `${project}-${name}.png`),
    fullPage: false
  });
}

async function signInAsMockOidcUser(page: Page): Promise<void> {
  const baseURL = new URL(test.info().project.use.baseURL || "http://127.0.0.1:4173");
  await page.context().addCookies([
    {
      name: "gs_oidc_session",
      value: "e2e-session-alice",
      domain: baseURL.hostname,
      path: "/",
      httpOnly: false,
      sameSite: "Lax"
    }
  ]);
}

async function resetMockBackend(page: Page): Promise<void> {
  const res = await page.request.post(`${MOCK_API_URL}/__e2e/reset`);
  expect(res.ok(), `Failed to reset mock API: ${res.status()}`).toBe(true);
}

/**
 * Navigates to an authenticated SSR route and waits until React hydration has
 * completed (evidenced by the client-fetched NotificationCenter badge) so tests
 * never click SSR-rendered controls mid-hydration while still catching any real
 * hydration errors via the health guard.
 */
async function gotoHydrated(page: Page, url: string): Promise<void> {
  await page.goto(url, { waitUntil: "load" });
  await assertNoErrorBoundary(page);
  await expect(page.getByTestId("notification-badge")).toBeVisible();
}

/**
 * Verifies a floating overlay/popover/menu is rendered with real browser layout
 * inside viewport bounds, anchored near its trigger, and NEVER jumped to (0, 0).
 */
async function assertAnchoredWithinViewport(
  page: Page,
  trigger: Locator,
  overlay: Locator,
  label: string
): Promise<void> {
  await expect(trigger, `${label}: trigger should be visible`).toBeVisible();
  await expect(overlay, `${label}: overlay should be visible`).toBeVisible();

  // Wait a frame so Floating UI / useLayoutEffect positioning settles.
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));

  const [triggerRect, overlayRect, viewport] = await Promise.all([
    trigger.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    }),
    overlay.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    }),
    page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }))
  ]);

  expect(overlayRect.width, `${label}: overlay width should be > 40px`).toBeGreaterThan(40);
  expect(overlayRect.height, `${label}: overlay height should be > 24px`).toBeGreaterThan(24);

  // Must NOT jump to top-left corner (0, 0).
  const stuckAtOrigin = overlayRect.left <= 2 && overlayRect.top <= 2;
  expect(
    stuckAtOrigin,
    `${label}: overlay jumped to origin (${overlayRect.left}, ${overlayRect.top}); trigger was at (${triggerRect.left}, ${triggerRect.top})`
  ).toBe(false);

  // Must stay completely inside the viewport bounds.
  expect(overlayRect.left, `${label}: left edge clipped (${overlayRect.left})`).toBeGreaterThanOrEqual(0);
  expect(overlayRect.top, `${label}: top edge clipped (${overlayRect.top})`).toBeGreaterThanOrEqual(0);
  expect(
    overlayRect.right,
    `${label}: right edge overflowed viewport (${overlayRect.right} > ${viewport.width})`
  ).toBeLessThanOrEqual(viewport.width + 1);
  expect(
    overlayRect.bottom,
    `${label}: bottom edge overflowed viewport (${overlayRect.bottom} > ${viewport.height})`
  ).toBeLessThanOrEqual(viewport.height + 1);

  // Must be vertically anchored near the trigger (either below or flipped above).
  const gapBelow = Math.abs(overlayRect.top - triggerRect.bottom);
  const gapAbove = Math.abs(triggerRect.top - overlayRect.bottom);
  expect(
    Math.min(gapBelow, gapAbove),
    `${label}: overlay too far from trigger vertically (overlay top=${overlayRect.top}, bottom=${overlayRect.bottom}; trigger top=${triggerRect.top}, bottom=${triggerRect.bottom})`
  ).toBeLessThanOrEqual(32);
}

test.describe("Web app real-browser E2E flows (desktop & mobile)", () => {
  test.beforeEach(async ({ page }) => {
    await resetMockBackend(page);
    await signInAsMockOidcUser(page);
  });

  test("a. floating menus, popovers & overflow menus anchor near triggers within viewport bounds", async ({
    page
  }) => {
    const guard = attachPageHealthGuard(page);

    // 1. Slice page floating menus: NotificationCenter, OidcAccountMenu, CheckoutMenu (PortalMenu),
    //    and Directory actions (ActionMenu -> PortalMenu).
    await gotoHydrated(page, "/slices/acme/app");
    await expect(page.getByText("Welcome to Acme.").first()).toBeVisible();
    await expect(page.locator('button[aria-label^="Account menu:"]')).toBeVisible();

    // NotificationCenter popover
    const bellTrigger = page.getByRole("button", { name: /^Notifications/i });
    await bellTrigger.click();
    const notifDialog = page.getByRole("dialog", { name: "Notification center" });
    await assertAnchoredWithinViewport(page, bellTrigger, notifDialog, "NotificationCenter");
    await maybeCapture(page, "notification-center");
    await page.keyboard.press("Escape");
    await expect(notifDialog).toBeHidden();

    // OidcAccountMenu
    const accountTrigger = page.locator('button[aria-label^="Account menu:"]');
    await accountTrigger.click();
    const accountMenu = page.getByRole("menu").filter({ hasText: "Sign out" });
    await assertAnchoredWithinViewport(page, accountTrigger, accountMenu, "OidcAccountMenu");
    await page.keyboard.press("Escape");
    await expect(accountMenu).toBeHidden();

    // CheckoutMenu (PortalMenu)
    const checkoutTrigger = page.getByRole("button", { name: /^Checkout$/i });
    await checkoutTrigger.click();
    const checkoutMenu = page.getByRole("menu").filter({ hasText: "Lazy mount" });
    await assertAnchoredWithinViewport(page, checkoutTrigger, checkoutMenu, "CheckoutMenu (PortalMenu)");
    await maybeCapture(page, "checkout-menu");
    await page.keyboard.press("Escape");
    await expect(checkoutMenu).toBeHidden();

    // Directory overflow ActionMenu (PortalMenu)
    const dirActionsTrigger = page.getByRole("button", { name: "Directory actions" });
    await dirActionsTrigger.scrollIntoViewIfNeeded();
    await dirActionsTrigger.click();
    const dirActionsMenu = page.getByRole("menu").filter({ hasText: "New file" });
    await assertAnchoredWithinViewport(page, dirActionsTrigger, dirActionsMenu, "Directory ActionMenu");
    await page.keyboard.press("Escape");
    await expect(dirActionsMenu).toBeHidden();

    // 2. Changeset detail floating menus: HeaderOptionsMenu & MoreActionsMenu (both PortalMenu).
    await gotoHydrated(page, "/cs/cs_review01");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Trim empty greet input");

    const csOptionsTrigger = page.getByRole("button", { name: "Changeset options" });
    await csOptionsTrigger.click();
    const csOptionsMenu = page.getByRole("menu").filter({ hasText: "Copy ID" });
    await assertAnchoredWithinViewport(page, csOptionsTrigger, csOptionsMenu, "HeaderOptionsMenu");
    await page.keyboard.press("Escape");
    await expect(csOptionsMenu).toBeHidden();

    const moreActionsTrigger = page.getByRole("button", { name: "More changeset actions" });
    await moreActionsTrigger.click();
    const moreActionsMenu = page.getByRole("menu").filter({ hasText: "Abandon" });
    await assertAnchoredWithinViewport(page, moreActionsTrigger, moreActionsMenu, "MoreActionsMenu");
    await maybeCapture(page, "changeset-more-menu");
    await page.keyboard.press("Escape");
    await expect(moreActionsMenu).toBeHidden();

    guard.assertClean();
  });

  test("b. slice browser & web file editing: create/edit/save into draft changeset, view diff, submit", async ({
    page
  }) => {
    const guard = attachPageHealthGuard(page);
    const isMobile = test.info().project.name === "app-mobile";

    // 1. Open slice and create a new file via Directory actions -> New file.
    await gotoHydrated(page, "/slices/acme/app");
    await expect(page.getByText("Welcome to Acme.").first()).toBeVisible();

    const dirActionsTrigger = page.getByRole("button", { name: "Directory actions" });
    await dirActionsTrigger.scrollIntoViewIfNeeded();
    await dirActionsTrigger.click();
    await page.getByRole("menuitem", { name: "New file" }).click();

    await page.getByLabel("File name").fill("release-notes.md");
    await page.getByLabel("Content").fill("# Release Notes\n\nShipped browser E2E.\n");
    await page.getByRole("button", { name: /^Save$/i }).click();

    // Persisted into a draft changeset and navigated to /cs/<id>.
    await expect(page).toHaveURL(/\/cs\/web01$/);
    await assertNoErrorBoundary(page);
    await expect(page.locator("body")).toContainText("release-notes.md");
    await expect(page.locator("body")).toContainText("Shipped browser E2E.");

    // Submit the new-file changeset.
    await page.getByRole("button", { name: /^Submit$/i }).first().click();
    await expect(page.locator("body")).toContainText(/Submitted/i);
    await assertNoErrorBoundary(page);

    // 2. Open existing README.md, edit it in the web editor, save into draft, view diff, submit.
    await gotoHydrated(page, "/slices/acme/app?path=/acme/app/README.md");
    await expect(page.locator("body")).toContainText("Welcome to Acme.");

    if (isMobile) {
      // On mobile viewports, file actions fold behind the MobileFileBar Details toggle.
      const detailsToggle = page.getByRole("button", { name: /details/i }).first();
      if (await detailsToggle.isVisible().catch(() => false)) {
        await detailsToggle.click();
      }
    }

    const fileActionsTrigger = page.getByRole("button", { name: "File actions" });
    await expect(fileActionsTrigger).toBeVisible();
    await fileActionsTrigger.click();
    await page.getByRole("menuitem", { name: "Edit" }).click();

    const editor = page.getByLabel("File content");
    await expect(editor).toBeVisible();
    await editor.fill("# Acme App\n\nUpdated via real browser E2E.\n");
    await page.getByRole("button", { name: /^Save$/i }).click();

    await expect(page).toHaveURL(/\/cs\/web02$/);
    await assertNoErrorBoundary(page);
    await expect(page.locator("body")).toContainText("Updated via real browser E2E.");

    await page.getByRole("button", { name: /^Submit$/i }).first().click();
    await expect(page.locator("body")).toContainText(/Submitted/i);
    await assertNoErrorBoundary(page);

    guard.assertClean();
  });

  test("c. changeset diff & review: unified/split toggle, inline comment, error banner dismiss & recovery, approve/land", async ({
    page
  }) => {
    // Allow the expected HTTP 400 console log from our one-shot SubmitChangeset fault injection.
    const guard = attachPageHealthGuard(page, {
      allowConsoleError: /status of 400/i
    });
    const isMobile = test.info().project.name === "app-mobile";

    await gotoHydrated(page, "/cs/cs_review01");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Trim empty greet input");
    await expect(page.locator('button[aria-label^="Account menu:"]')).toBeVisible();
    await expect(page.locator("body")).toContainText("Hello, ${clean}!");

    // 1. Unified / Split toggle on desktop; mobile file picker on narrow screens.
    if (!isMobile) {
      const splitBtn = page.getByRole("button", { name: /^split$/i });
      const unifiedBtn = page.getByRole("button", { name: /^unified$/i });
      await expect(unifiedBtn).toHaveAttribute("aria-pressed", "true");
      await splitBtn.click();
      await expect(splitBtn).toHaveAttribute("aria-pressed", "true");
      await maybeCapture(page, "diff-split");
      await unifiedBtn.click();
      await expect(unifiedBtn).toHaveAttribute("aria-pressed", "true");
    } else {
      // On mobile, verify the mobile file switcher button is usable and opens the picker sheet.
      const switcher = page.getByRole("button", { name: /main\.ts/i }).first();
      await expect(switcher).toBeVisible();
    }

    // 2. Add an inline comment on a changed diff line.
    const commentBtn = page.locator('button[aria-label^="Comment on line"]').first();
    await commentBtn.focus();
    await commentBtn.click({ force: true });
    const commentBox = page.getByLabel("Review comment");
    await expect(commentBox).toBeVisible();
    await commentBox.fill("Nice cleanup — consider adding a unit test.");
    await page.getByRole("button", { name: /^Comment$/i }).click();

    await expect(page.locator("body")).toContainText("Nice cleanup — consider adding a unit test.");
    await expect(page.locator("body")).toContainText("Open");

    // 3. Inject a one-shot SubmitChangeset failure -> verify error banner, dismiss, then recover!
    const faultRes = await page.request.post(`${MOCK_API_URL}/__e2e/fault`, {
      data: {
        method: "SubmitChangeset",
        code: "failed_precondition",
        message: "Base commit moved on main — retry submit.",
        remaining: 1
      }
    });
    expect(faultRes.ok()).toBe(true);

    await page.getByRole("button", { name: /^Submit$/i }).first().click();
    const alertBanner = page.getByRole("alert").filter({ hasText: "Base commit moved on main" });
    await expect(alertBanner).toBeVisible();

    await alertBanner.getByRole("button", { name: /Dismiss/i }).click();
    await expect(alertBanner).toBeHidden();

    // 4. Approve and land cleanly after error dismissal/recovery.
    await page.getByRole("button", { name: /^Approve$/i }).first().click();
    await expect(page.locator("body")).toContainText(/Approved/i);

    await page.getByRole("button", { name: /^Submit$/i }).first().click();
    await expect(page.locator("body")).toContainText(/Submitted/i);
    await assertNoErrorBoundary(page);

    guard.assertClean();
  });

  test("d. workflows v2 UI: hub, workflow detail, run detail, live log viewer, cancel & rerun controls", async ({
    page
  }) => {
    const guard = attachPageHealthGuard(page);

    // 1. Account Workflows Hub
    await gotoHydrated(page, "/accounts/acme?tab=workflows");
    await expect(page.getByRole("heading", { name: "Workflows" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Deploy Web" })).toBeVisible();

    // Switch capability tabs (Scheduled, Checks) and back to Manual.
    await page.getByRole("tab", { name: /Scheduled/i }).click();
    await expect(page.getByRole("link", { name: "Nightly Backup" })).toBeVisible();
    await page.getByRole("tab", { name: /Checks/i }).click();
    await expect(page.getByRole("link", { name: "CI Build" })).toBeVisible();
    await page.getByRole("tab", { name: /Manual/i }).click();

    // 2. Navigate to Workflow Detail
    await page.getByRole("link", { name: "Deploy Web" }).click();
    await expect(page).toHaveURL(/\/accounts\/acme\/workflows\/deploy-web$/);
    await assertNoErrorBoundary(page);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Deploy Web");

    // 3. Open live active Run Detail (/runs/wrun_live01)
    await gotoHydrated(page, "/runs/wrun_live01");
    await expect(page.getByTestId("run-id-value")).toHaveText("wrun_live01");
    await expect(page.locator("body")).toContainText("Installing dependencies...");
    await expect(page.locator("body")).toContainText("Building production bundle...");

    // Wait for Live WatchEvents connection, then push a real-time log chunk and verify it streams in!
    await expect(page.locator('[data-log-state="live"]')).toBeVisible({ timeout: 10_000 });
    const pushRes = await page.request.post(`${MOCK_API_URL}/__e2e/push-log`, {
      data: {
        runId: "wrun_live01",
        stream: "stdout",
        chunk: "Streaming live E2E log line #3\n"
      }
    });
    expect(pushRes.ok()).toBe(true);
    await expect(page.locator("body")).toContainText("Streaming live E2E log line #3");
    await maybeCapture(page, "run-detail-live-logs");

    // 4. Cancel the running workflow -> transitions to Canceled and reveals Rerun button.
    const cancelBtn = page.getByRole("button", { name: /^Cancel$/i });
    await expect(cancelBtn).toBeVisible();
    await cancelBtn.click();
    await expect(page.locator("body")).toContainText(/Canceled/i);

    const rerunBtn = page.getByRole("button", { name: /^Rerun$/i });
    await expect(rerunBtn).toBeVisible();
    await rerunBtn.click();

    await expect(page).toHaveURL(/\/runs\/wrun_rerun01$/);
    await assertNoErrorBoundary(page);
    await expect(page.getByTestId("run-id-value")).toHaveText("wrun_rerun01");
    await expect(page.locator("body")).toContainText("Rerun wrun_rerun01 started...");

    guard.assertClean();
  });

  test("e. git mirror alerts & reconciliation: NotificationCenter diverged alert -> preview -> apply", async ({
    page
  }) => {
    const guard = attachPageHealthGuard(page);

    await gotoHydrated(page, "/slices/acme/app");

    // Open NotificationCenter bell and verify mirror alert card renders inside anchored popover.
    const bellTrigger = page.getByRole("button", { name: /^Notifications/i });
    await bellTrigger.click();

    const notifDialog = page.getByRole("dialog", { name: "Notification center" });
    await assertAnchoredWithinViewport(page, bellTrigger, notifDialog, "Mirror Alert NotificationCenter");
    await expect(notifDialog).toContainText("acme/app");
    await expect(notifDialog).toContainText("The remote branch has diverged");

    // Step 1: Compare files (preview)
    await notifDialog.getByRole("button", { name: "Compare files" }).click();
    await expect(notifDialog).toContainText("Files match");
    await expect(notifDialog.getByRole("button", { name: "Reconcile mirror" })).toBeVisible();
    await maybeCapture(page, "mirror-reconcile-preview");

    // Step 2: Apply reconciliation -> mirror alert clears from inbox and badge decrements from 2 to 1.
    await expect(page.getByTestId("notification-badge")).toHaveText("2");
    await notifDialog.getByRole("button", { name: "Reconcile mirror" }).click();
    await expect(notifDialog).not.toContainText("The remote branch has diverged");
    await expect(page.getByTestId("notification-badge")).toHaveText("1");
    await assertNoErrorBoundary(page);

    guard.assertClean();
  });
});
