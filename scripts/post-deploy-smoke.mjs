#!/usr/bin/env node
/**
 * Post-deploy HTTP/SSR + asset integrity smoke check (plus optional Playwright
 * browser smoke check when Chromium is installed or REQUIRE_BROWSER_SMOKE=1).
 *
 * Usage:
 *   node scripts/post-deploy-smoke.mjs [https://gitslice.io]
 */
import { spawnSync } from "node:child_process";
import process from "node:process";

const baseURL = (process.argv[2] || process.env.SMOKE_BASE_URL || "https://gitslice.io").replace(
  /\/+$/,
  ""
);
const target = process.env.E2E_TARGET || (baseURL.includes("localhost") ? "selfhost" : "prod");
const expectedBuildId = (process.env.EXPECTED_BUILD_ID || "").trim();

const routes =
  target === "selfhost"
    ? [
        { path: "/", mustContain: ["Sign in with SSO"] },
        { path: "/doc", mustContain: ["Start Here"] },
        { path: "/doc/git-users", mustContain: ["For Git Users"] },
        { path: "/doc/workflows", mustContain: ["Workflows"] },
        { path: "/doc/cli", mustContain: ["CLI Reference"] },
        { path: "/doc/mirrors", mustContain: ["mirror"] },
        { path: "/status", mustContain: ["Status"] }
      ]
    : [
        { path: "/", mustContain: ["Gitslice"] },
        { path: "/doc", mustContain: ["Start Here"] },
        { path: "/doc/git-users", mustContain: ["For Git Users"] },
        { path: "/doc/workflows", mustContain: ["Workflows"] },
        { path: "/doc/cli", mustContain: ["CLI Reference"] },
        { path: "/doc/mirrors", mustContain: ["mirror"] },
        { path: "/blogs", mustContain: ["Blog"] },
        { path: "/status", mustContain: ["Status"] }
      ];

const forbiddenTexts = [
  "Something went wrong",
  "A newer version of Gitslice is live",
  "Couldn't load this page"
];
const assetPattern = /(?:src|href)="(\/assets\/[^"?#]+)"/g;
const ogImagePattern = /<meta[^>]+property="og:image"[^>]+content="([^"]+)"/i;
const twitterCardPattern = /<meta[^>]+name="twitter:card"[^>]+content="([^"]+)"/i;

class RolloutSkewError extends Error {}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithRetry(url, attempts = 3) {
  let lastError;
  for (let i = 0; i < attempts; i += 1) {
    try {
      const res = await fetch(url, { redirect: "follow" });
      if (res.status < 500 || i === attempts - 1) {
        return res;
      }
    } catch (err) {
      lastError = err;
    }
    await sleep(1000 * (i + 1));
  }
  throw lastError || new Error(`Failed to fetch ${url}`);
}

// Wait until the edge PoP consistently serves the newly deployed Worker version
// before checking SSR HTML + hashed /assets/* bundles. Cloudflare Workers
// propagation across isolates and static-asset manifests takes a few seconds
// after `wrangler deploy` returns.
async function waitForBuildConvergence(origin, wantBuildId, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  const requiredConsecutive = 3;
  let consecutive = 0;
  let lastSeen = "";

  console.log(`==> Waiting for ${origin}/healthz to converge on build ${wantBuildId}`);
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${origin}/healthz?probe=${Date.now()}`, { redirect: "follow" });
      const seen = (res.headers.get("x-gitslice-build") || "").trim();
      lastSeen = seen;
      if (res.status === 200 && seen === wantBuildId) {
        consecutive += 1;
        if (consecutive >= requiredConsecutive) {
          console.log(`  OK  /healthz converged on build ${wantBuildId} (${consecutive}/${requiredConsecutive})`);
          return;
        }
        await sleep(1000);
        continue;
      }
      consecutive = 0;
      console.log(`  WAIT  /healthz reported build=${seen || "<none>"} (status=${res.status}), expecting ${wantBuildId}`);
    } catch (err) {
      consecutive = 0;
      console.log(`  WAIT  /healthz probe error: ${err instanceof Error ? err.message : String(err)}`);
    }
    await sleep(2000);
  }
  throw new Error(
    `Timed out waiting for ${origin}/healthz to serve build ${wantBuildId} (last seen: ${lastSeen || "<none>"})`
  );
}

async function verifyRoutesAndAssets() {
  const assets = new Set();
  const ogImages = new Set();

  for (const route of routes) {
    const url = `${baseURL}${route.path}`;
    const res = await fetchWithRetry(url);
    const html = await res.text();
    if (res.status !== 200) {
      throw new Error(`GET ${url} returned HTTP ${res.status}, expected 200`);
    }
    const routeBuild = (
      res.headers.get("x-gitslice-page-cache-build") ||
      res.headers.get("x-gitslice-build") ||
      ""
    ).trim();
    const cacheState = (res.headers.get("x-gitslice-page-cache") || "").trim();
    if (expectedBuildId && routeBuild !== expectedBuildId) {
      throw new RolloutSkewError(
        `GET ${url} returned build "${routeBuild || "<none>"}", expected "${expectedBuildId}"`
      );
    }
    for (const bad of forbiddenTexts) {
      if (html.includes(bad)) {
        throw new Error(`GET ${url} rendered error text "${bad}"`);
      }
    }
    const lower = html.toLowerCase();
    for (const want of route.mustContain) {
      if (!lower.includes(want.toLowerCase())) {
        throw new Error(`GET ${url} SSR HTML missing expected text "${want}"`);
      }
    }
    if (target === "prod" && (route.path === "/" || route.path === "/doc/git-users")) {
      const cardMatch = html.match(twitterCardPattern);
      if (!cardMatch || cardMatch[1] !== "summary_large_image") {
        throw new Error(`GET ${url} missing twitter:card=summary_large_image`);
      }
      const ogMatch = html.match(ogImagePattern);
      if (!ogMatch || !ogMatch[1]) {
        throw new Error(`GET ${url} missing og:image meta tag`);
      }
      ogImages.add(ogMatch[1]);
    }
    for (const match of html.matchAll(assetPattern)) {
      assets.add(match[1]);
    }
    const meta = [routeBuild && `build=${routeBuild}`, cacheState && `cache=${cacheState}`]
      .filter(Boolean)
      .join(", ");
    console.log(`  OK  ${route.path}${meta ? ` (${meta})` : ""}`);
  }

  for (const imageUrl of ogImages) {
    const res = await fetchWithRetry(imageUrl);
    if (res.status !== 200) {
      throw new Error(`GET OG image ${imageUrl} returned HTTP ${res.status}, expected 200`);
    }
    const contentType = (res.headers.get("content-type") || "").toLowerCase();
    if (!contentType.includes("image/")) {
      throw new Error(`OG image ${imageUrl} returned unexpected Content-Type "${contentType}"`);
    }
    console.log(`  OK  OG image ${imageUrl} (${contentType})`);
  }

  if (assets.size === 0) {
    throw new Error(`No /assets/* references found in SSR HTML from ${baseURL}`);
  }

  for (const assetPath of assets) {
    const url = `${baseURL}${assetPath}`;
    const res = await fetchWithRetry(url);
    if (res.status === 404) {
      throw new RolloutSkewError(`GET ${url} returned HTTP 404, expected 200`);
    }
    if (res.status !== 200) {
      throw new Error(`GET ${url} returned HTTP ${res.status}, expected 200`);
    }
    const contentType = (res.headers.get("content-type") || "").toLowerCase();
    if ((assetPath.endsWith(".js") || assetPath.endsWith(".mjs")) && !contentType.includes("javascript")) {
      throw new Error(`Asset ${assetPath} returned unexpected Content-Type "${contentType}"`);
    }
    if (assetPath.endsWith(".css") && !contentType.includes("text/css")) {
      throw new Error(`Asset ${assetPath} returned unexpected Content-Type "${contentType}"`);
    }
  }
  console.log(`  OK  Verified ${assets.size} hashed /assets/* bundles`);
}

async function main() {
  console.log(`==> Post-deploy SSR + asset smoke check against ${baseURL} (${target})`);
  if (expectedBuildId) {
    await waitForBuildConvergence(baseURL, expectedBuildId);
  }

  // Cloudflare Workers Static Assets can take ~10-30s to finish propagating
  // across edge nodes even after the new Worker isolate is serving HTML.
  const propagationTimeoutMs = target === "prod" ? 60_000 : 15_000;
  const retryIntervalMs = target === "prod" ? 4_000 : 2_000;
  const deadline = Date.now() + propagationTimeoutMs;
  let pass = 0;
  for (;;) {
    pass += 1;
    try {
      await verifyRoutesAndAssets();
      break;
    } catch (err) {
      if (!(err instanceof RolloutSkewError) || Date.now() >= deadline) {
        throw err;
      }
      const remainingSec = Math.max(1, Math.ceil((deadline - Date.now()) / 1000));
      console.log(
        `  RETRY (pass ${pass}, ${remainingSec}s left) ${err.message} — waiting ${retryIntervalMs}ms for edge asset propagation`
      );
      await sleep(retryIntervalMs);
    }
  }

  if (process.env.SKIP_BROWSER_SMOKE === "1") {
    console.log("==> Skipping Playwright browser smoke check (SKIP_BROWSER_SMOKE=1)");
    return;
  }

  // Run Playwright real-browser public smoke check if Chromium is installed (or required).
  const browserCheck = spawnSync(
    "node",
    [
      "-e",
      "import('@playwright/test').then(async ({chromium}) => { const fs = await import('node:fs'); process.exit(fs.existsSync(chromium.executablePath()) ? 0 : 2); }).catch(() => process.exit(2))"
    ],
    { stdio: "ignore" }
  );
  if (browserCheck.status !== 0) {
    if (process.env.REQUIRE_BROWSER_SMOKE === "1") {
      throw new Error(
        "Playwright Chromium binary is not installed and REQUIRE_BROWSER_SMOKE=1 (run `pnpm exec playwright install chromium`)"
      );
    }
    console.log(
      "==> Playwright Chromium binary not installed; skipping browser smoke check (run `pnpm exec playwright install chromium` or set REQUIRE_BROWSER_SMOKE=1 to enforce)"
    );
    return;
  }

  console.log(`==> Running Playwright public browser smoke check against ${baseURL}`);
  const run = spawnSync(
    "pnpm",
    ["exec", "playwright", "test", "--project=public-desktop", "--project=public-mobile"],
    {
      stdio: "inherit",
      env: {
        ...process.env,
        E2E_BASE_URL: baseURL,
        E2E_TARGET: target
      }
    }
  );
  if (run.status !== 0) {
    throw new Error(`Playwright browser smoke check failed with exit code ${run.status}`);
  }
}

main().catch((err) => {
  console.error(`FAIL: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
