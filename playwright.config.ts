import { defineConfig, devices } from "@playwright/test";

const localPreview = process.env.E2E_LOCAL_PREVIEW === "1";
const previewPort = Number(process.env.E2E_PREVIEW_PORT || 4173);
const baseURL = (
  process.env.E2E_BASE_URL ||
  (localPreview ? `http://127.0.0.1:${previewPort}` : "http://localhost:8080")
).replace(/\/+$/, "");

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  timeout: 90_000,
  expect: {
    timeout: 15_000
  },
  ...(localPreview ? { globalSetup: "./e2e/previewGlobalSetup.ts" } : {}),
  reporter: process.env.CI
    ? [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]]
    : [["list"]],
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure"
  },
  projects: [
    {
      name: "public-desktop",
      testMatch: /public-smoke\.spec\.ts/,
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1280, height: 800 }
      }
    },
    {
      name: "public-mobile",
      testMatch: /public-smoke\.spec\.ts/,
      use: {
        ...devices["Pixel 7"]
      }
    },
    {
      name: "app-desktop",
      testMatch: /app-flows\.spec\.ts/,
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1280, height: 800 }
      }
    },
    {
      name: "app-mobile",
      testMatch: /app-flows\.spec\.ts/,
      use: {
        ...devices["Pixel 7"]
      }
    },
    {
      name: "selfhost",
      testMatch: /selfhost-e2e\.spec\.ts/,
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1280, height: 800 }
      }
    }
  ]
});
