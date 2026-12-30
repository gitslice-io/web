import handler, { createServerEntry } from "@tanstack/react-start/server-entry";
import { handleIngestProxy } from "./analytics/ingestProxy";
import { getInternalApiBaseUrl } from "./lib/runtimeConfig";
import { handleAgentAuthRequest } from "./server/agentAuthHandler";
import { gitProxyTarget } from "./server/gitProxy";
import { llmsAliasResponse } from "./server/llmsAlias";
import { handleMCPProxyRequest } from "./server/mcpProxy";
import { handleOidcProxyRequest } from "./server/oidcProxy";
import { apiSliceLookup, goImportResponse, sliceGoImportResponse } from "./server/goImport";
import { servePage, type PageCacheStore } from "./server/pageCache";
import { releaseResponse, type ReleaseBucket } from "./server/releases";
import { crawlerDeepBrowseResponse, malformedUriResponse } from "./server/requestGuard";
import { withSecurityHeaders } from "./server/securityHeaders";
import { sitemapResponse } from "./server/sitemap";
import { socialImageResponse } from "./server/socialImage";
import { handleStatusRequest } from "./server/statusHandler";

export interface WorkerEnvBindings {
  RELEASES?: ReleaseBucket;
  CF_VERSION_METADATA?: {
    id?: string;
    tag?: string;
    timestamp?: string;
  };
}

export const BUILD_HEADER = "x-gitslice-build";

// Prefer Cloudflare's per-deployment Worker Version ID when bound, falling back
// to the Vite build-time __BUILD_ID__ constant (and "dev" in Vitest/dev).
export function resolveBuildId(
  bindings?: WorkerEnvBindings,
  bakedBuildId: string | undefined = typeof __BUILD_ID__ === "string" ? __BUILD_ID__ : undefined
): string {
  const cfVersionId = bindings?.CF_VERSION_METADATA?.id?.trim();
  if (cfVersionId) {
    return cfVersionId;
  }
  const baked = bakedBuildId?.trim();
  return baked || "dev";
}

export default createServerEntry({
  async fetch(request) {
    const malformed = malformedUriResponse(request);
    if (malformed) {
      return malformed;
    }

    // Nitro's Cloudflare entry puts the Worker's bindings on globalThis.__env__.
    const bindings = (globalThis as { __env__?: WorkerEnvBindings }).__env__;
    const buildId = resolveBuildId(bindings);

    const reqUrl = new URL(request.url);
    if (reqUrl.pathname === "/healthz" && (request.method === "GET" || request.method === "HEAD")) {
      return withSecurityHeaders(
        request,
        new Response(request.method === "GET" ? "ok\n" : null, {
          status: 200,
          headers: {
            "Content-Type": "text/plain; charset=utf-8",
            "Cache-Control": "no-store",
            [BUILD_HEADER]: buildId
          }
        })
      );
    }

    const apiBaseUrl = getInternalApiBaseUrl();

    // Proxy first-party PostHog ingestion (`/ingest/*`) before the app handler.
    const ingestResponse = await handleIngestProxy(request);
    if (ingestResponse) {
      return ingestResponse;
    }

    // Hosted Streamable HTTP MCP endpoint (`/mcp`).
    const mcpResponse = await handleMCPProxyRequest(request, apiBaseUrl);
    if (mcpResponse) {
      return mcpResponse;
    }

    // Same-origin OIDC auth endpoints (`/auth/oidc/*`) proxied to gitslice-server.
    const oidcResponse = await handleOidcProxyRequest(request, apiBaseUrl);
    if (oidcResponse) {
      return oidcResponse;
    }

    // Same-origin agent web session endpoints (`/auth/agent/login`, `/token`, `/logout`).
    const agentAuthResponse = await handleAgentAuthRequest(request, apiBaseUrl);
    if (agentAuthResponse) {
      return withSecurityHeaders(request, agentAuthResponse);
    }

    const llmsAlias = llmsAliasResponse(request);
    if (llmsAlias) {
      return withSecurityHeaders(request, llmsAlias);
    }

    const sitemap = sitemapResponse(request);
    if (sitemap) {
      return withSecurityHeaders(request, sitemap);
    }

    // Same-origin live health probe (`/api/status`) for the Status page.
    const statusResponse = await handleStatusRequest(request, apiBaseUrl);
    if (statusResponse) {
      return withSecurityHeaders(request, statusResponse);
    }

    // Short-circuit bulk crawlers on non-indexable deep paths (source trees,
    // changesets, historical release tags/assets) before Go-import RPCs, R2
    // release reads, or SSR run (keeping /releases and /releases/latest open).
    const crawlerBlocked = crawlerDeepBrowseResponse(request);
    if (crawlerBlocked) {
      return crawlerBlocked;
    }

    // `go get` discovery for gitslice.io import paths and stable release
    // download URLs. Both are answered here, never by the app.
    const goImport =
      goImportResponse(request) ??
      (await sliceGoImportResponse(request, apiSliceLookup(apiBaseUrl)));
    if (goImport) {
      return withSecurityHeaders(request, goImport);
    }
    const release = await releaseResponse(request, bindings?.RELEASES, {
      apiBaseUrl,
      waitUntil: backgroundWork(request)
    });
    if (release) {
      return withSecurityHeaders(request, release);
    }

    // Link-preview images (/og/), account pictures (/avatars/), and public
    // repository images (/repo-images/), served by the API and cached at the edge.
    const socialImage = await socialImageResponse(request, apiBaseUrl);
    if (socialImage) {
      return socialImage;
    }

    const target = gitProxyTarget(request);
    if (target) {
      const init: RequestInit & { duplex?: "half" } = {
        method: request.method,
        headers: request.headers,
        redirect: "manual"
      };

      if (
        request.method !== "GET" &&
        request.method !== "HEAD" &&
        request.body !== null
      ) {
        init.body = request.body;
        init.duplex = "half";
      }

      return fetch(target, init);
    }

    // Pages for visitors with no session are kept briefly at the edge
    // (server/pageCache); everything else is rendered for the request.
    return withSecurityHeaders(
      request,
      await servePage(request, {
        buildId,
        cache: edgePageCache(),
        render: async (toRender) => handler.fetch(toRender),
        waitUntil: backgroundWork(request)
      })
    );
  }
});

// The Workers cache of this data center, by key; absent anywhere else.
function edgePageCache(): PageCacheStore | undefined {
  const cache = (globalThis as { caches?: { default?: Cache } }).caches?.default;
  if (!cache) {
    return undefined;
  }
  return {
    match: (key) => cache.match(key),
    put: (key, response) => cache.put(key, response)
  };
}

// Nitro's Cloudflare entry puts the Worker's waitUntil on the request.
function backgroundWork(request: Request): ((work: Promise<unknown>) => void) | undefined {
  const waitUntil = (request as { waitUntil?: (work: Promise<unknown>) => void }).waitUntil;
  return typeof waitUntil === "function" ? (work) => waitUntil(work) : undefined;
}
