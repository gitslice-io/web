import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import { nitro } from "nitro/vite";

import { blogContentPlugin } from "./scripts/vite-blog-plugin.mjs";

const nitroPreset =
  (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env
    ?.NITRO_PRESET || "cloudflare-module";

// A unique URL-safe identifier per build so edge-cached HTML never outlives
// the build whose hashed /assets/* bundles it references (src/server/pageCache.ts).
const buildEntropy =
  (globalThis as { crypto?: { randomUUID?: () => string } }).crypto
    ?.randomUUID?.()
    .replace(/-/g, "")
    .slice(0, 8) ?? Math.random().toString(36).slice(2, 10);
const buildId = `${Date.now().toString(36)}-${buildEntropy}`;

export default defineConfig({
  define: {
    __BUILD_ID__: JSON.stringify(buildId)
  },
  plugins: [
    blogContentPlugin(),
    tanstackStart({
      router: {
        entry: "routes/router",
        generatedRouteTree: "start-routeTree.gen.ts",
        quoteStyle: "double",
        routesDirectory: "start-routes",
        semicolons: true
      }
    }),
    react(),
    nitro({
      preset: nitroPreset,
      compatibilityDate: "2026-06-13",
      ...(nitroPreset.indexOf("cloudflare") === 0
        ? {
            cloudflare: {
              deployConfig: false
            }
          }
        : {})
    })
  ],
  environments: {
    ssr: {
      build: {
        rollupOptions: {
          input: "./src/server.ts"
        }
      }
    }
  }
});
