import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { startMockApiServer } from "./mockApiServer";

const DEFAULT_WEB_PORT = Number(process.env.E2E_PREVIEW_PORT || 4173);
const DEFAULT_API_PORT = Number(process.env.E2E_MOCK_API_PORT || 4174);

async function waitForHealth(url: string, timeoutMs = 20_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let lastError = "";
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) {
        return;
      }
      lastError = `HTTP ${res.status}`;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`Timed out waiting for ${url} (${lastError})`);
}

export default async function previewGlobalSetup() {
  if (process.env.E2E_LOCAL_PREVIEW !== "1") {
    return;
  }

  const serverEntry = path.resolve(process.cwd(), ".output/server/index.mjs");
  if (!fs.existsSync(serverEntry)) {
    throw new Error(
      `Missing Nitro node-server build at ${serverEntry}. Run "NITRO_PRESET=node-server pnpm run build" first.`
    );
  }

  const mockApi = await startMockApiServer({ port: DEFAULT_API_PORT });
  const webUrl = `http://127.0.0.1:${DEFAULT_WEB_PORT}`;

  let serverLogs = "";
  const webProc: ChildProcess = spawn(process.execPath, [serverEntry], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      NODE_ENV: "production",
      NITRO_HOST: "127.0.0.1",
      NITRO_PORT: String(DEFAULT_WEB_PORT),
      PUBLIC_AUTH_PROVIDER: "oidc",
      PUBLIC_SELF_HOSTED: "true",
      PUBLIC_API_BASE_URL: mockApi.url,
      INTERNAL_API_BASE_URL: mockApi.url
    },
    stdio: ["ignore", "pipe", "pipe"]
  });

  webProc.stdout?.on("data", (chunk: Buffer) => {
    serverLogs += chunk.toString("utf8");
  });
  webProc.stderr?.on("data", (chunk: Buffer) => {
    serverLogs += chunk.toString("utf8");
  });

  try {
    await waitForHealth(`${webUrl}/healthz`, 20_000);
  } catch (err) {
    webProc.kill("SIGTERM");
    await mockApi.close();
    throw new Error(
      `Preview server failed to start: ${err instanceof Error ? err.message : String(err)}\nLogs:\n${serverLogs}`
    );
  }

  return async () => {
    if (!webProc.killed) {
      webProc.kill("SIGTERM");
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          try {
            webProc.kill("SIGKILL");
          } catch {
            // Ignore kill errors.
          }
          resolve();
        }, 5_000);
        webProc.once("exit", () => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
    await mockApi.close();
  };
}
