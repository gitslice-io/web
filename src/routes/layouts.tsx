import { Outlet, createRoute, notFound } from "@tanstack/react-router";

import { isNotFoundError } from "../api/rpcError";
import { RequireAuth } from "../auth/RequireAuth";
import { visitorBannerWanted } from "../lib/visitorBanner";
import { authStatusQuery } from "../queries/auth";
import { raceWithBudget, SSR_AUTH_BUDGET_MS } from "./loaders/ssrBudget";
import { rootRoute } from "./root";

// lookupOrNotFound runs the server render's lookup of the page's own subject
// (the slice, the changeset, the account). When the server says there is no
// such thing and the request has no session, the page is a 404 (a crawler, curl
// or an agent is told so, instead of being sent a page); for anyone who may be
// signed in, the browser decides, as it always did.
export async function lookupOrNotFound<T>(lookup: () => Promise<T>): Promise<T> {
  try {
    return await lookup();
  } catch (error) {
    if (isNotFoundError(error)) {
      const { isAnonymousRequest } = await import("../api/serverApi");
      if (await isAnonymousRequest()) {
        throw notFound();
      }
    }
    throw error;
  }
}

// SelectionProvider, AppShell, VisitorBanner, and UsernameGate are hoisted into
// RootLayout (routes/root.tsx) so navigating between /, /app/*, and /publicApp/*
// keeps the header, account switcher, and footer mounted without flickering.
export const appRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "app",
  loader: async ({ context }) => {
    if (import.meta.env.SSR) {
      try {
        const { createServerApiClient, isServerSignedIn } = await import("../api/serverApi");
        // Signed-out visitors are redirected to /login by RequireAuth; skip
        // the RPC that would be guaranteed to fail without a session token.
        if (!(await isServerSignedIn())) return;
        const api = await createServerApiClient();
        const work = context.queryClient
          .ensureQueryData(authStatusQuery(api))
          .catch(() => undefined);
        await raceWithBudget(work, SSR_AUTH_BUDGET_MS);
      } catch {
        // The component keeps the existing client-side load/error behavior.
      }
    }
  },
  component: () => (
    <RequireAuth>
      <Outlet />
    </RequireAuth>
  )
});

export const publicAppRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "publicApp",
  // VisitorBanner already tracks auth, pathname, and dismissal reactively;
  // avoid re-running this layout loader on search-param updates.
  shouldReload: false,
  // Whether to offer a visitor with no session an introduction: from the
  // cookies, which the server render and the browser both see.
  loader: async ({ context }) => {
    if (import.meta.env.SSR) {
      const { getRequestHeader } = await import("@tanstack/react-start/server");
      const visitorBanner = visitorBannerWanted(getRequestHeader("cookie") ?? "");
      try {
        const { createServerApiClient, isServerSignedIn } = await import("../api/serverApi");
        if (await isServerSignedIn()) {
          const work = context.queryClient
            .ensureQueryData(authStatusQuery(await createServerApiClient()))
            .catch(() => undefined);
          await raceWithBudget(work, SSR_AUTH_BUDGET_MS);
        }
      } catch {
        // The component keeps the existing client-side load/error behavior.
      }
      return { visitorBanner };
    }
    return { visitorBanner: visitorBannerWanted(document.cookie) };
  },
  component: () => <Outlet />
});
