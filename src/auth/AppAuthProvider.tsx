import { useAuth as useClerkAuth, useClerk } from "@clerk/tanstack-react-start";
import { useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  startTransition,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from "react";

import { ACTIVE_ACCOUNT_KEY, clearActiveAccountCookie } from "../lib/accounts";
import { clearClerkAvatarCookie } from "../lib/clerkAvatar";
import {
  AGENT_AUTH_HEADER,
  isAgentSessionExpired,
  type AgentAuthResponseBody,
  type AgentSessionPublic
} from "../lib/agentSession";
import {
  OIDC_AUTH_HEADER,
  isOidcSessionExpired,
  type OidcSessionPublic,
  type OidcTokenResponseBody
} from "../lib/oidcSession";
import { getPublicRuntimeConfig, type WebAuthProvider } from "../lib/runtimeConfig";

export type AuthKind = "clerk" | "oidc" | "agent" | null;

export interface SignOutOptions {
  redirectUrl?: string;
}

export interface AppAuthState {
  agentAccount: string | null;
  agentExpiresAt: string | null;
  agentKeyId: string | null;
  authKind: AuthKind;
  authProvider?: WebAuthProvider;
  clerkAvatarUrl?: string | null;
  getToken: () => Promise<string | null>;
  initialSignedIn?: boolean;
  isLoaded: boolean;
  isSignedIn: boolean;
  oidcEmail?: string | null;
  oidcName?: string | null;
  openUserProfile?: () => void;
  signInWithAgentKey: (apiKey: string) => Promise<AgentSessionPublic>;
  signOut: (options?: SignOutOptions) => Promise<void>;
  userId: string | null;
}

export const AppAuthContext = createContext<AppAuthState | null>(null);

interface AppAuthProviderProps {
  children: ReactNode;
  clerkEnabled?: boolean;
  initialAgentSession?: AgentSessionPublic | null;
  initialClerkAvatarUrl?: string | null;
  initialOidcSession?: OidcSessionPublic | null;
  initialSignedIn?: boolean;
}

interface HumanAdapter {
  authKind: "clerk" | "oidc" | null;
  authProvider: WebAuthProvider;
  getToken: () => Promise<string | null>;
  isLoaded: boolean;
  isSignedIn: boolean;
  oidcEmail: string | null;
  oidcName: string | null;
  openUserProfile?: () => void;
  signOut: (options?: SignOutOptions) => Promise<void>;
  userId: string | null;
}

const ANONYMOUS_CLERK_HUMAN: HumanAdapter = {
  authKind: null,
  authProvider: "clerk",
  isLoaded: true,
  isSignedIn: false,
  userId: null,
  oidcEmail: null,
  oidcName: null,
  getToken: async () => null,
  signOut: async () => undefined
};

async function parseErrorMessage(response: Response, fallback: string): Promise<string> {
  try {
    const body = (await response.json()) as { error?: unknown };
    if (typeof body.error === "string" && body.error.trim()) {
      return body.error;
    }
  } catch {
    // Ignore parse errors and fall back to status text.
  }
  return fallback;
}

export function AppAuthProvider(props: AppAuthProviderProps) {
  const provider = getPublicRuntimeConfig().authProvider;
  if (provider === "oidc") {
    return <OidcAppAuthProvider {...props} />;
  }
  if (props.clerkEnabled === false) {
    return (
      <UnifiedAuthProvider
        human={ANONYMOUS_CLERK_HUMAN}
        initialAgentSession={props.initialAgentSession ?? null}
        initialClerkAvatarUrl={null}
        initialSignedIn={props.initialSignedIn}
      >
        {props.children}
      </UnifiedAuthProvider>
    );
  }
  return <ClerkAppAuthProvider {...props} />;
}

function ClerkAppAuthProvider({
  children,
  initialAgentSession = null,
  initialClerkAvatarUrl = null,
  initialSignedIn
}: AppAuthProviderProps) {
  const clerk = useClerkAuth();
  const clerkClient = typeof useClerk === "function" ? useClerk() : null;
  const signedIn = Boolean(clerk.isLoaded && clerk.isSignedIn);
  const human = useMemo<HumanAdapter>(
    () => ({
      authKind: signedIn ? "clerk" : null,
      authProvider: "clerk",
      isLoaded: Boolean(clerk.isLoaded),
      isSignedIn: signedIn,
      userId: signedIn ? (clerk.userId ?? null) : null,
      oidcEmail: null,
      oidcName: null,
      openUserProfile:
        signedIn && clerkClient && typeof clerkClient.openUserProfile === "function"
          ? () => {
              clerkClient.openUserProfile();
            }
          : undefined,
      getToken: async () => (signedIn ? ((await clerk.getToken()) ?? null) : null),
      signOut: async (options?: SignOutOptions) => {
        if (signedIn && typeof clerk.signOut === "function") {
          if (options?.redirectUrl) {
            await clerk.signOut({ redirectUrl: options.redirectUrl });
          } else {
            await clerk.signOut();
          }
        }
      }
    }),
    [clerk, clerkClient, signedIn]
  );

  return (
    <UnifiedAuthProvider
      human={human}
      initialAgentSession={initialAgentSession}
      initialClerkAvatarUrl={initialClerkAvatarUrl}
      initialSignedIn={initialSignedIn}
    >
      {children}
    </UnifiedAuthProvider>
  );
}

function OidcAppAuthProvider({
  children,
  initialAgentSession = null,
  initialOidcSession,
  initialSignedIn
}: AppAuthProviderProps) {
  const [oidcSession, setOidcSession] = useState<OidcSessionPublic | null>(() =>
    initialOidcSession && !isOidcSessionExpired(initialOidcSession.expiresAt)
      ? initialOidcSession
      : null
  );
  // Treat an explicit SSR result (session or null) identically on server and
  // client so initial hydration matches SSR HTML without a React #418 mismatch
  // or a redundant signed-out 401 probe to /auth/oidc/token.
  const [isLoaded, setIsLoaded] = useState<boolean>(
    () => initialOidcSession !== undefined || typeof window === "undefined"
  );
  const tokenRef = useRef<string | null>(null);
  const sessionExpiresAtRef = useRef<string | null>(
    initialOidcSession && !isOidcSessionExpired(initialOidcSession.expiresAt)
      ? initialOidcSession.expiresAt
      : null
  );
  const pendingRef = useRef<Promise<string | null> | null>(null);
  const sessionGenRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const fetchOidcToken = useCallback(async (): Promise<string | null> => {
    const activeExpiresAt = sessionExpiresAtRef.current ?? oidcSession?.expiresAt ?? null;
    if (tokenRef.current && activeExpiresAt && !isOidcSessionExpired(activeExpiresAt)) {
      return tokenRef.current;
    }
    if (pendingRef.current) {
      return pendingRef.current;
    }
    const gen = sessionGenRef.current;
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    abortRef.current = controller;
    let req: Promise<string | null> | null = null;
    req = (async () => {
      try {
        const response = await fetch("/auth/oidc/token", {
          method: "POST",
          credentials: "same-origin",
          signal: controller?.signal,
          headers: {
            [OIDC_AUTH_HEADER]: "1"
          }
        });
        if (sessionGenRef.current !== gen) {
          return null;
        }
        if (!response.ok) {
          if (response.status === 401) {
            tokenRef.current = null;
            sessionExpiresAtRef.current = null;
            startTransition(() => {
              setOidcSession(null);
            });
          }
          return null;
        }
        const body = (await response.json()) as OidcTokenResponseBody;
        if (sessionGenRef.current !== gen) {
          return null;
        }
        tokenRef.current = body.token;
        if (body.session) {
          sessionExpiresAtRef.current = body.session.expiresAt;
          // Preserve state identity across sliding-expiry token refreshes and mark
          // session updates as non-urgent so they never abort hydrating Suspense
          // boundaries with React #421 on SSR pages with lazy children.
          startTransition(() => {
            setOidcSession((prev) =>
              prev &&
              prev.subjectId === body.session!.subjectId &&
              (prev.email ?? null) === (body.session!.email ?? null) &&
              (prev.name ?? null) === (body.session!.name ?? null) &&
              !isOidcSessionExpired(prev.expiresAt)
                ? prev
                : body.session!
            );
          });
        }
        return body.token;
      } catch {
        return null;
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
        if (pendingRef.current === req) {
          pendingRef.current = null;
        }
        startTransition(() => {
          setIsLoaded(true);
        });
      }
    })();
    pendingRef.current = req;
    return req;
  }, [oidcSession]);

  useEffect(() => {
    if (typeof window === "undefined" || isLoaded) {
      return;
    }
    void fetchOidcToken();
  }, [fetchOidcToken, isLoaded]);

  const signOutOidc = useCallback(async (): Promise<void> => {
    const response = await fetch("/auth/oidc/logout", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        [OIDC_AUTH_HEADER]: "1"
      }
    });
    if (!response.ok) {
      throw new Error(await parseErrorMessage(response, "Could not sign out."));
    }
    sessionGenRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    tokenRef.current = null;
    sessionExpiresAtRef.current = null;
    pendingRef.current = null;
    setOidcSession(null);
  }, []);

  const signedIn = Boolean(oidcSession && !isOidcSessionExpired(oidcSession.expiresAt));
  const human = useMemo<HumanAdapter>(
    () => ({
      authKind: signedIn ? "oidc" : null,
      authProvider: "oidc",
      isLoaded,
      isSignedIn: signedIn,
      userId: signedIn && oidcSession ? oidcSession.subjectId : null,
      oidcEmail: signedIn && oidcSession ? (oidcSession.email ?? null) : null,
      oidcName: signedIn && oidcSession ? (oidcSession.name ?? null) : null,
      getToken: fetchOidcToken,
      signOut: signOutOidc
    }),
    [fetchOidcToken, isLoaded, oidcSession, signOutOidc, signedIn]
  );

  return (
    <UnifiedAuthProvider
      human={human}
      initialAgentSession={initialAgentSession}
      initialSignedIn={initialSignedIn}
    >
      {children}
    </UnifiedAuthProvider>
  );
}

function UnifiedAuthProvider({
  children,
  human,
  initialAgentSession,
  initialClerkAvatarUrl = null,
  initialSignedIn
}: {
  children: ReactNode;
  human: HumanAdapter;
  initialAgentSession: AgentSessionPublic | null;
  initialClerkAvatarUrl?: string | null;
  initialSignedIn?: boolean;
}) {
  const queryClient = useQueryClient();
  const [agentSession, setAgentSession] = useState<AgentSessionPublic | null>(() =>
    initialAgentSession && !isAgentSessionExpired(initialAgentSession.expiresAt)
      ? initialAgentSession
      : null
  );
  // Kept strictly in memory for the lifetime of this tab; the HttpOnly
  // `gs_agent_session` cookie restores it across reloads via POST /auth/agent/token.
  const agentTokenRef = useRef<string | null>(null);
  const pendingTokenFetchRef = useRef<Promise<string | null> | null>(null);
  const sessionGenRef = useRef(0);
  const tokenAbortRef = useRef<AbortController | null>(null);
  const prevIdentityRef = useRef<{ authKind: AuthKind; userId: string | null } | null>(null);

  const fetchAgentToken = useCallback(async (): Promise<string | null> => {
    if (!agentSession) {
      return null;
    }
    if (isAgentSessionExpired(agentSession.expiresAt)) {
      agentTokenRef.current = null;
      setAgentSession(null);
      return null;
    }
    if (agentTokenRef.current) {
      return agentTokenRef.current;
    }
    if (pendingTokenFetchRef.current) {
      return pendingTokenFetchRef.current;
    }
    const gen = sessionGenRef.current;
    const controller = new AbortController();
    tokenAbortRef.current = controller;
    let request: Promise<string | null> | null = null;
    request = (async () => {
      try {
        const response = await fetch("/auth/agent/token", {
          method: "POST",
          credentials: "same-origin",
          signal: controller.signal,
          headers: {
            [AGENT_AUTH_HEADER]: "1"
          }
        });
        if (sessionGenRef.current !== gen || controller.signal.aborted) {
          return null;
        }
        if (!response.ok) {
          if (response.status === 401) {
            agentTokenRef.current = null;
            setAgentSession(null);
          }
          return null;
        }
        const body = (await response.json()) as AgentAuthResponseBody;
        if (sessionGenRef.current !== gen || controller.signal.aborted) {
          return null;
        }
        agentTokenRef.current = body.token;
        if (body.session) {
          setAgentSession(body.session);
        }
        return body.token;
      } catch {
        return null;
      } finally {
        if (pendingTokenFetchRef.current === request) {
          pendingTokenFetchRef.current = null;
        }
        if (tokenAbortRef.current === controller) {
          tokenAbortRef.current = null;
        }
      }
    })();
    pendingTokenFetchRef.current = request;
    return request;
  }, [agentSession]);

  const signInWithAgentKey = useCallback(
    async (apiKey: string): Promise<AgentSessionPublic> => {
      const response = await fetch("/auth/agent/login", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          [AGENT_AUTH_HEADER]: "1"
        },
        body: JSON.stringify({ apiKey })
      });
      if (!response.ok) {
        throw new Error(await parseErrorMessage(response, "Could not sign in with that API key."));
      }
      const body = (await response.json()) as AgentAuthResponseBody;
      sessionGenRef.current += 1;
      tokenAbortRef.current?.abort();
      tokenAbortRef.current = null;
      pendingTokenFetchRef.current = null;
      agentTokenRef.current = body.token;
      setAgentSession(body.session);
      queryClient.clear();
      return body.session;
    },
    [queryClient]
  );

  const signOutAgent = useCallback(async (): Promise<void> => {
    const response = await fetch("/auth/agent/logout", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        [AGENT_AUTH_HEADER]: "1"
      }
    });
    if (!response.ok) {
      throw new Error(await parseErrorMessage(response, "Could not sign out."));
    }
    sessionGenRef.current += 1;
    tokenAbortRef.current?.abort();
    tokenAbortRef.current = null;
    agentTokenRef.current = null;
    pendingTokenFetchRef.current = null;
    await queryClient.cancelQueries();
    setAgentSession(null);
    queryClient.clear();
    if (typeof window !== "undefined") {
      try {
        window.localStorage.removeItem(ACTIVE_ACCOUNT_KEY);
      } catch {
        // Ignore storage errors.
      }
      clearActiveAccountCookie();
    }
  }, [queryClient]);

  const humanSignedIn = Boolean(human.isLoaded && human.isSignedIn);
  const agentActive = !humanSignedIn && Boolean(agentSession);

  useEffect(() => {
    if (humanSignedIn && agentSession) {
      sessionGenRef.current += 1;
      tokenAbortRef.current?.abort();
      tokenAbortRef.current = null;
      agentTokenRef.current = null;
      pendingTokenFetchRef.current = null;
      setAgentSession(null);
    }
  }, [humanSignedIn, agentSession]);

  const activeAuthKind: AuthKind = humanSignedIn
    ? human.authKind
    : agentActive
      ? "agent"
      : null;
  const activeUserId = humanSignedIn
    ? human.userId
    : agentActive && agentSession
      ? agentSession.subjectId
      : null;

  useEffect(() => {
    if (!human.isLoaded && !agentActive) {
      return;
    }
    const prev = prevIdentityRef.current;
    prevIdentityRef.current = { authKind: activeAuthKind, userId: activeUserId };
    if (!prev) {
      return;
    }
    if (prev.authKind !== activeAuthKind || prev.userId !== activeUserId) {
      if (typeof window !== "undefined") {
        try {
          window.localStorage.removeItem(ACTIVE_ACCOUNT_KEY);
        } catch {
          // Ignore storage errors.
        }
      }
      void queryClient.cancelQueries();
      queryClient.clear();
      if (activeAuthKind !== null) {
        void queryClient.refetchQueries({ type: "active" });
      }
    }
  }, [activeAuthKind, activeUserId, agentActive, human.isLoaded, queryClient]);

  const getToken = useCallback(async (): Promise<string | null> => {
    if (humanSignedIn) {
      return human.getToken();
    }
    if (agentActive) {
      return fetchAgentToken();
    }
    return null;
  }, [agentActive, fetchAgentToken, human, humanSignedIn]);

  const signOut = useCallback(async (options?: SignOutOptions): Promise<void> => {
    if (humanSignedIn) {
      await queryClient.cancelQueries();
      await human.signOut(options);
      clearClerkAvatarCookie();
      queryClient.clear();
      if (typeof window !== "undefined") {
        try {
          window.localStorage.removeItem(ACTIVE_ACCOUNT_KEY);
        } catch {
          // Ignore storage errors in sandboxed/private contexts.
        }
        clearActiveAccountCookie();
      }
      return;
    }
    if (agentActive) {
      await signOutAgent();
    }
  }, [agentActive, human, humanSignedIn, queryClient, signOutAgent]);

  const value = useMemo<AppAuthState>(() => {
    if (humanSignedIn) {
      return {
        clerkAvatarUrl: human.authKind === "clerk" ? initialClerkAvatarUrl : null,
        initialSignedIn,
        isLoaded: true,
        isSignedIn: true,
        authKind: human.authKind,
        authProvider: human.authProvider,
        userId: human.userId,
        oidcEmail: human.oidcEmail,
        oidcName: human.oidcName,
        openUserProfile: human.openUserProfile,
        agentAccount: null,
        agentExpiresAt: null,
        agentKeyId: null,
        getToken,
        signInWithAgentKey,
        signOut
      };
    }
    if (agentActive && agentSession) {
      return {
        clerkAvatarUrl: null,
        initialSignedIn,
        isLoaded: true,
        isSignedIn: true,
        authKind: "agent",
        authProvider: human.authProvider,
        userId: agentSession.subjectId,
        oidcEmail: null,
        oidcName: null,
        agentAccount: agentSession.account || null,
        agentExpiresAt: agentSession.expiresAt ?? null,
        agentKeyId: agentSession.keyId ?? null,
        getToken,
        signInWithAgentKey,
        signOut
      };
    }
    return {
      clerkAvatarUrl: human.isLoaded ? null : initialClerkAvatarUrl,
      initialSignedIn,
      isLoaded: human.isLoaded,
      isSignedIn: false,
      authKind: null,
      authProvider: human.authProvider,
      userId: null,
      oidcEmail: null,
      oidcName: null,
      agentAccount: null,
      agentExpiresAt: null,
      agentKeyId: null,
      getToken,
      signInWithAgentKey,
      signOut
    };
  }, [
    agentActive,
    agentSession,
    getToken,
    human,
    humanSignedIn,
    initialClerkAvatarUrl,
    initialSignedIn,
    signInWithAgentKey,
    signOut
  ]);

  return <AppAuthContext.Provider value={value}>{children}</AppAuthContext.Provider>;
}

// useAppAuth returns the unified session state across human (Clerk or OIDC)
// and agent API-key web sessions. When rendered outside AppAuthProvider (for
// example in isolated component unit tests that only mock Clerk), it falls back
// cleanly to Clerk's useAuth().
export function useAppAuth(): AppAuthState {
  const ctx = useContext(AppAuthContext);
  if (ctx) {
    return ctx;
  }
  const clerk = useClerkAuth();
  const isSignedIn = Boolean(clerk.isSignedIn);
  return {
    isLoaded: Boolean(clerk.isLoaded),
    isSignedIn,
    authKind: isSignedIn ? "clerk" : null,
    authProvider: "clerk",
    userId: clerk.userId ?? null,
    oidcEmail: null,
    oidcName: null,
    agentAccount: null,
    agentExpiresAt: null,
    agentKeyId: null,
    getToken: async () =>
      isSignedIn && typeof clerk.getToken === "function" ? ((await clerk.getToken()) ?? null) : null,
    signInWithAgentKey: async () => {
      throw new Error("AppAuthProvider is required to sign in as an agent.");
    },
    signOut: async (options?: SignOutOptions) => {
      if (typeof clerk.signOut === "function") {
        if (options?.redirectUrl) {
          await clerk.signOut({ redirectUrl: options.redirectUrl });
        } else {
          await clerk.signOut();
        }
      }
    }
  };
}
