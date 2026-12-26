import {
  HeadContent,
  Outlet,
  Scripts,
  createRootRouteWithContext,
  useRouter,
  useRouterState
} from "@tanstack/react-router";
import {
  HydrationBoundary,
  QueryClient,
  QueryClientProvider,
  type DehydratedState
} from "@tanstack/react-query";
import { useEffect, type ReactNode } from "react";

import appCss from "../index.css?url";
import { PostHogProvider } from "../analytics/PostHogProvider";
import { useApi, type ApiClient } from "../api/useApi";
import { AppAuthProvider, useAppAuth } from "../auth/AppAuthProvider";
import { ClerkAuthProvider } from "../auth/ClerkAuthProvider";
import { RpcError } from "../api/rpcError";
import { AppShell } from "../components/AppShell";
import { LiveEventsProvider } from "../components/LiveEventsProvider";
import { Toaster } from "../components/ui/Toaster";
import { VisitorBanner } from "../components/VisitorBanner";
import type { AgentSessionPublic } from "../lib/agentSession";
import { CLERK_UI_ATTRIBUTE, clerkUiInDocument, clerkUiWanted } from "../lib/clerkUi";
import { hasSessionCookie } from "../lib/sessionCookie";
import type { OidcSessionPublic } from "../lib/oidcSession";
import {
  getPublicRuntimeConfig,
  serializeRuntimeConfigScript,
  type PublicRuntimeConfig
} from "../lib/runtimeConfig";
import { SITE_DESCRIPTION, SITE_TITLE, defaultSocialImageMeta } from "../lib/socialMeta";
import { isStaticPublicPath } from "../lib/staticPaths";
import { SelectionProvider, useSelection } from "../state/selection";
import { THEME_BOOTSTRAP_SCRIPT } from "../theme";
import { UsernameGate } from "./UsernameGate";

export interface RouterContext {
  getClientApi?: () => ApiClient | undefined;
  getDehydratedQueryState: () => DehydratedState | undefined;
  queryClient: QueryClient;
  setClientApi?: (api: ApiClient | undefined) => void;
}

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 15_000,
        // SSR route loaders await ensureQueryData before the HTML is flushed.
        // react-query's default retry waits ~1s before the single retry, so a
        // failing prefetch (e.g. an RPC that 401s for a signed-out request)
        // blocks the document response for a full second. These prefetches are
        // best-effort — the component refetches client-side on a miss — so we
        // never retry during SSR. The browser keeps one retry.
        // Client errors (401/403/404, e.g. the optimistic readFile on a path
        // that turns out to be a directory) will not succeed on retry, so only
        // transient failures get the single browser retry.
        retry: import.meta.env.SSR
          ? false
          : (failureCount, error) =>
              failureCount < 1 &&
              !(error instanceof RpcError && error.status >= 400 && error.status < 500),
        refetchOnWindowFocus: false
      }
    }
  });
}

// Single-pass undefined-stripping serializer for SSR DehydratedState, avoiding
// a full JSON.parse(JSON.stringify(...)) round-trip while keeping seroval
// hydration clean.
export function stripUndefined<T>(value: T): T {
  if (value === null || typeof value !== "object") {
    return value;
  }
  if (value instanceof Date) {
    return value.toISOString() as unknown as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => (item === undefined ? null : stripUndefined(item))) as unknown as T;
  }
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (entry !== undefined) {
      out[key] = stripUndefined(entry);
    }
  }
  return out as T;
}

// apiOriginPreconnect emits a <link rel="preconnect"> to the cross-origin API
// host so TLS setup overlaps with HTML/JS download on first visit.
function apiOriginPreconnect(apiBaseUrl: string) {
  const trimmed = apiBaseUrl.trim();
  if (!trimmed) {
    return undefined;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return undefined;
    }
    return { rel: "preconnect", href: parsed.origin, crossOrigin: "anonymous" as const };
  } catch {
    return undefined;
  }
}

const SIGNED_IN_ATTRIBUTE = "data-signed-in";

function signedInInDocument(): boolean | undefined {
  if (typeof document === "undefined") {
    return undefined;
  }
  const value = document.documentElement.getAttribute(SIGNED_IN_ATTRIBUTE);
  if (value === "1") {
    return true;
  }
  if (value === "0") {
    return false;
  }
  return undefined;
}

export const rootRoute = createRootRouteWithContext<RouterContext>()({
  // Root document metadata (runtime config, clerkUi, SSR session snapshot) is
  // fixed for the lifetime of the loaded document; never re-run on client-side
  // navigations or search-param updates so RootDocument does not re-render.
  shouldReload: false,
  // Whether this document asks Clerk for its UI script (lib/clerkUi), plus any
  // active agent web session metadata (never the bearer token). The server
  // decides from the address and the cookies; the browser keeps to what the
  // document was served with.
  loader: async ({ location }) => {
    const runtimeConfig = getPublicRuntimeConfig();
    if (import.meta.env.SSR) {
      const { getRequestHeader } = await import("@tanstack/react-start/server");
      const {
        getServerAgentSession,
        getServerClerkAvatarUrl,
        getServerOidcSession,
        isServerSignedIn
      } = await import("../api/serverApi");
      const cookieHeader = getRequestHeader("cookie") ?? "";
      const [serverSignedIn, initialClerkAvatarUrl, oidcSession, agentSession] = await Promise.all([
        isServerSignedIn(),
        getServerClerkAvatarUrl(cookieHeader),
        getServerOidcSession(),
        getServerAgentSession()
      ]);
      const clerkUi =
        runtimeConfig.authProvider === "clerk"
          ? clerkUiWanted(location.pathname, cookieHeader)
          : false;
      const initialSignedIn = serverSignedIn || hasSessionCookie(cookieHeader);
      let clerkPreloadLink:
        | {
            readonly rel: "preload";
            readonly as: "script";
            readonly href: string;
            readonly crossOrigin: "anonymous";
          }
        | undefined;
      if (runtimeConfig.authProvider === "clerk" && (clerkUi || initialSignedIn)) {
        const { clerkScriptPreload } = await import("../auth/clerkScript");
        clerkPreloadLink = clerkScriptPreload(runtimeConfig.clerkPublishableKey);
      }
      return {
        runtimeConfig,
        clerkUi,
        clerkPreloadLink,
        initialClerkAvatarUrl,
        initialSignedIn,
        oidcSession,
        agentSession
      };
    }
    return {
      runtimeConfig,
      clerkUi: runtimeConfig.authProvider === "clerk" ? clerkUiInDocument() : false,
      clerkPreloadLink: undefined as
        | {
            readonly rel: "preload";
            readonly as: "script";
            readonly href: string;
            readonly crossOrigin: "anonymous";
          }
        | undefined,
      initialClerkAvatarUrl: undefined as string | null | undefined,
      initialSignedIn: signedInInDocument(),
      oidcSession: undefined as OidcSessionPublic | null | undefined,
      agentSession: undefined as AgentSessionPublic | null | undefined
    };
  },
  head: ({ loaderData, matches }) => {
    const runtime = loaderData?.runtimeConfig ?? getPublicRuntimeConfig();
    const clerkPreload = loaderData?.clerkPreloadLink ? [loaderData.clerkPreloadLink] : [];
    const leafPathname = matches[matches.length - 1]?.pathname ?? "";
    const needsApiPreconnect =
      Boolean(loaderData?.initialSignedIn) || !leafPathname || !isStaticPublicPath(leafPathname);
    const apiPreconnect = needsApiPreconnect ? apiOriginPreconnect(runtime.apiBaseUrl) : undefined;
    return {
      meta: [
        { charSet: "utf-8" },
        { name: "viewport", content: "width=device-width, initial-scale=1.0" },
        { name: "theme-color", content: "#f8fafc" },
        { title: "Gitslice" },
        // Defaults for link previews; specific routes override these (lib/socialMeta).
        { name: "description", content: SITE_DESCRIPTION },
        { property: "og:type", content: "website" },
        { property: "og:site_name", content: "Gitslice" },
        { property: "og:title", content: SITE_TITLE },
        { property: "og:description", content: SITE_DESCRIPTION },
        { name: "twitter:title", content: SITE_TITLE },
        { name: "twitter:description", content: SITE_DESCRIPTION },
        ...defaultSocialImageMeta()
      ],
      links: [
        {
          rel: "preload",
          href: "/fonts/geist-latin-wght-normal.woff2",
          as: "font",
          type: "font/woff2",
          crossOrigin: "anonymous"
        },
        { rel: "stylesheet", href: appCss },
        ...(apiPreconnect ? [apiPreconnect] : []),
        ...clerkPreload,
        { rel: "icon", href: "/favicon.ico", sizes: "48x48" },
        { rel: "icon", type: "image/png", sizes: "48x48", href: "/favicon-48.png" },
        { rel: "icon", type: "image/png", sizes: "96x96", href: "/favicon-96.png" },
        { rel: "icon", type: "image/png", sizes: "192x192", href: "/icon-192.png" },
        { rel: "apple-touch-icon", sizes: "180x180", href: "/apple-touch-icon.png" },
        { rel: "manifest", href: "/site.webmanifest" },
        // Plain-text guide for agents: install gs and sign up without a browser.
        { rel: "alternate", type: "text/plain", title: "llms.txt", href: "/llms.txt" }
      ]
    };
  },
  shellComponent: RootDocument,
  component: RootLayout
});

type ShellMode = "none" | "index" | "app" | "public" | "public-banner";

function RootLayout() {
  const { isLoaded, isSignedIn } = useAppAuth();
  const shellMode: ShellMode = useRouterState({
    select: (state): ShellMode => {
      for (const match of state.matches) {
        if (match.routeId === "/publicApp") {
          const data = match.loaderData as { visitorBanner?: boolean } | undefined;
          return data?.visitorBanner ? "public-banner" : "public";
        }
        if (match.routeId === "/app") {
          return "app";
        }
        if (match.routeId === "/") {
          return "index";
        }
      }
      if (state.matches.length === 1 && state.matches[0]?.routeId === "__root__") {
        return "public";
      }
      return "none";
    }
  });

  // Share one persistent SelectionProvider + AppShell across /, /app/*, and
  // /publicApp/* so switching between Home, Docs, Settings, Notifications, and
  // slices never unmounts TopBar, AccountSwitcher, Clerk UserButton, or Footer.
  const isPublic = shellMode === "public" || shellMode === "public-banner";
  const isSignedInGated = (shellMode === "app" || shellMode === "index") && isLoaded && isSignedIn;
  if (isPublic || isSignedInGated) {
    return (
      <SelectionProvider>
        <PersistentShell
          gated={isSignedInGated}
          showVisitorBanner={shellMode === "public-banner"}
        />
      </SelectionProvider>
    );
  }

  return <Outlet />;
}

function PersistentShell({
  gated,
  showVisitorBanner
}: {
  gated: boolean;
  showVisitorBanner: boolean;
}) {
  const api = useApi();
  const { isLoaded } = useAppAuth();
  const router = useRouter();
  useEffect(() => {
    const ctx = router.options.context as RouterContext;
    ctx.setClientApi?.(isLoaded ? api : undefined);
    return () => {
      ctx.setClientApi?.(undefined);
    };
  }, [api, isLoaded, router]);

  const { error, isLoading, needsUsername } = useSelection();
  if (gated && (isLoading || error || needsUsername)) {
    return (
      <UsernameGate>
        <Outlet />
      </UsernameGate>
    );
  }
  return (
    <AppShell banner={showVisitorBanner ? <VisitorBanner show /> : undefined}>
      <Outlet />
    </AppShell>
  );
}

function RootDocument({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { getDehydratedQueryState, queryClient } = router.options
    .context as RouterContext;
  const rootData = useRouterState({
    select: (state) => state.matches.find((match) => match.routeId === rootRoute.id)?.loaderData
  }) as
    | {
        runtimeConfig?: PublicRuntimeConfig;
        clerkUi?: boolean;
        initialClerkAvatarUrl?: string | null;
        initialSignedIn?: boolean;
        oidcSession?: OidcSessionPublic | null;
        agentSession?: AgentSessionPublic | null;
      }
    | undefined;
  const runtimeConfig = rootData?.runtimeConfig ?? getPublicRuntimeConfig();
  // Unknown (an error before the loader ran) means load it when Clerk is active.
  const clerkUi =
    runtimeConfig.authProvider === "clerk" ? (rootData?.clerkUi ?? clerkUiInDocument()) : false;
  const initialSignedIn = rootData?.initialSignedIn ?? signedInInDocument();
  // Anonymous public visits (server confirmed no session and no Clerk UI) skip
  // mounting ClerkProvider altogether, avoiding Clerk's ~100 KB JS + FAPI boot.
  const clerkActive =
    runtimeConfig.authProvider === "clerk" && (clerkUi || initialSignedIn !== false);

  const appTree = (
    <QueryClientProvider client={queryClient}>
      <AppAuthProvider
        clerkEnabled={clerkActive}
        initialAgentSession={rootData?.agentSession ?? null}
        initialClerkAvatarUrl={rootData?.initialClerkAvatarUrl ?? null}
        initialOidcSession={rootData?.oidcSession}
        initialSignedIn={initialSignedIn}
      >
        <LiveEventsProvider>
          <HydrationBoundary state={getDehydratedQueryState()}>
            {children}
          </HydrationBoundary>
        </LiveEventsProvider>
      </AppAuthProvider>
    </QueryClientProvider>
  );

  return (
    <html
      lang="en"
      suppressHydrationWarning
      {...{
        [CLERK_UI_ATTRIBUTE]: clerkUi ? "1" : "0",
        ...(initialSignedIn !== undefined
          ? { [SIGNED_IN_ATTRIBUTE]: initialSignedIn ? "1" : "0" }
          : {})
      }}
    >
      <head>
        <HeadContent />
        <script
          dangerouslySetInnerHTML={{ __html: serializeRuntimeConfigScript(runtimeConfig) }}
        />
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP_SCRIPT }} />
      </head>
      <body>
        <PostHogProvider />
        {clerkActive ? <ClerkAuthProvider ui={clerkUi}>{appTree}</ClerkAuthProvider> : appTree}
        <Toaster />
        <Scripts />
      </body>
    </html>
  );
}
