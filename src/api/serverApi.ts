import { auth } from "@clerk/tanstack-react-start/server";

import {
  readAgentSessionCookie,
  toPublicAgentSession,
  type AgentSessionPublic
} from "../lib/agentSession";
import {
  OIDC_AUTH_HEADER,
  type OidcSessionPublic,
  type OidcTokenResponseBody
} from "../lib/oidcSession";
import { readClerkAvatarCookie } from "../lib/clerkAvatar";
import { getInternalApiBaseUrl, getPublicRuntimeConfig } from "../lib/runtimeConfig";
import { hasClerkSessionCookie, hasOidcSessionCookie, hasSessionCookie } from "../lib/sessionCookie";
import { createApiClient } from "./client";
import type { ApiClient } from "./useApi";

interface ServerClerkAuthState {
  isAuthenticated: boolean;
  userId: string | null;
  getToken: () => Promise<string | null>;
}

const UNAUTHENTICATED_CLERK_STATE: ServerClerkAuthState = {
  isAuthenticated: false,
  userId: null,
  getToken: async () => null
};

async function readServerCookieHeader(): Promise<string> {
  const { getRequestHeader } = await import("@tanstack/react-start/server");
  return getRequestHeader("cookie") ?? "";
}

async function readServerRequest(): Promise<Request | undefined> {
  try {
    const { getRequest } = await import("@tanstack/react-start/server");
    return getRequest();
  } catch {
    return undefined;
  }
}

async function readServerAgentCookie() {
  return readAgentSessionCookie(await readServerCookieHeader());
}

// Deduplicate POST /auth/oidc/token and Clerk auth() across rootRoute and child
// loaders within the same SSR request.
const oidcSessionByRequest = new WeakMap<Request, Promise<OidcTokenResponseBody | null>>();
const clerkAuthByRequest = new WeakMap<Request, Promise<ServerClerkAuthState>>();

async function fetchServerOidcSession(): Promise<OidcTokenResponseBody | null> {
  const cookieHeader = await readServerCookieHeader();
  if (!hasOidcSessionCookie(cookieHeader)) {
    return null;
  }
  const base = getInternalApiBaseUrl();
  if (!base) {
    return null;
  }
  try {
    const response = await fetch(`${base}/auth/oidc/token`, {
      method: "POST",
      redirect: "follow",
      headers: {
        cookie: cookieHeader,
        [OIDC_AUTH_HEADER]: "1"
      }
    });
    if (!response.ok) {
      return null;
    }
    const body = (await response.json()) as Partial<OidcTokenResponseBody>;
    if (typeof body.token !== "string" || !body.token || !body.session?.subjectId) {
      return null;
    }
    return { token: body.token, session: body.session };
  } catch {
    return null;
  }
}

async function readServerOidcSession(): Promise<OidcTokenResponseBody | null> {
  const req = await readServerRequest();
  if (!req) {
    return fetchServerOidcSession();
  }
  const existing = oidcSessionByRequest.get(req);
  if (existing) {
    return existing;
  }
  const pending = fetchServerOidcSession();
  oidcSessionByRequest.set(req, pending);
  return pending;
}

async function fetchServerClerkAuth(req?: Request): Promise<ServerClerkAuthState> {
  const cookieHeader = req?.headers.get("cookie") ?? (await readServerCookieHeader());
  const hasAuthorization = Boolean(req?.headers.get("authorization"));
  // Anonymous requests with neither a Clerk session cookie nor an Authorization
  // header cannot authenticate via Clerk — skip invoking Clerk auth().
  if (!hasClerkSessionCookie(cookieHeader) && !hasAuthorization) {
    return UNAUTHENTICATED_CLERK_STATE;
  }
  return auth();
}

async function readServerClerkAuth(): Promise<ServerClerkAuthState> {
  if (getPublicRuntimeConfig().authProvider !== "clerk") {
    return UNAUTHENTICATED_CLERK_STATE;
  }
  const req = await readServerRequest();
  if (!req) {
    return fetchServerClerkAuth();
  }
  const existing = clerkAuthByRequest.get(req);
  if (existing) {
    return existing;
  }
  const pending = fetchServerClerkAuth(req);
  clerkAuthByRequest.set(req, pending);
  return pending;
}

// getServerClerkAvatarUrl reads the userId-scoped Clerk avatar cookie when the
// request carries an authenticated Clerk session so TopBar paints the user's
// real photo immediately on SSR without an extra Clerk API round trip.
export async function getServerClerkAvatarUrl(cookieHeader?: string): Promise<string | null> {
  const clerkAuth = await readServerClerkAuth();
  if (!clerkAuth.isAuthenticated || !clerkAuth.userId) {
    return null;
  }
  const cookies = cookieHeader ?? (await readServerCookieHeader());
  return readClerkAvatarCookie(cookies, clerkAuth.userId);
}

// getServerOidcSession returns public metadata for an active OIDC web session
// cookie during SSR (never the raw bearer token).
export async function getServerOidcSession(): Promise<OidcSessionPublic | null> {
  if (getPublicRuntimeConfig().authProvider !== "oidc") {
    return null;
  }
  const resolved = await readServerOidcSession();
  return resolved ? resolved.session : null;
}

// getServerAgentSession returns public metadata for an active agent web session
// cookie during SSR, or null when unauthenticated or signed in via human auth.
// Never returns the raw bearer token.
export async function getServerAgentSession(): Promise<AgentSessionPublic | null> {
  if ((await readServerClerkAuth()).isAuthenticated) {
    return null;
  }
  if (getPublicRuntimeConfig().authProvider === "oidc" && (await readServerOidcSession()) !== null) {
    return null;
  }
  const session = await readServerAgentCookie();
  return session ? toPublicAgentSession(session) : null;
}

export async function createServerApiClient(
  baseUrl = getInternalApiBaseUrl()
): Promise<ApiClient> {
  const authState = await readServerClerkAuth();
  const oidcSession =
    !authState.isAuthenticated && getPublicRuntimeConfig().authProvider === "oidc"
      ? await readServerOidcSession()
      : null;
  const agentSession =
    authState.isAuthenticated || oidcSession ? null : await readServerAgentCookie();

  return createApiClient({
    baseUrl,
    // connect-web calls fetch with `redirect: "error"`, which the Cloudflare
    // Workers runtime rejects outright ("follow"/"manual" only), failing every
    // SSR RPC. The API never redirects, so following is equivalent.
    fetch: (input, init) => fetch(input, { ...init, redirect: "follow" }),
    getToken: async () => {
      if (authState.isAuthenticated) {
        return authState.getToken();
      }
      if (oidcSession) {
        return oidcSession.token;
      }
      return agentSession?.token ?? null;
    }
  });
}

// isAnonymousRequest says the request being rendered has no session at all:
// the server did not authenticate it and it carries no cookie of one.
export async function isAnonymousRequest(): Promise<boolean> {
  if (await isServerSignedIn()) {
    return false;
  }
  return !hasSessionCookie(await readServerCookieHeader());
}

// isServerSignedIn says whether the request being rendered is signed in (via
// Clerk, OIDC, or an agent web session cookie), so the server render can
// prefetch what only a signed-in viewer needs.
export async function isServerSignedIn(): Promise<boolean> {
  if ((await readServerClerkAuth()).isAuthenticated) {
    return true;
  }
  if (getPublicRuntimeConfig().authProvider === "oidc" && (await readServerOidcSession()) !== null) {
    return true;
  }
  return (await readServerAgentCookie()) !== null;
}
