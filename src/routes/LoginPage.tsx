import { SignIn } from "@clerk/tanstack-react-start";
import { Navigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { useAppAuth } from "../auth/AppAuthProvider";
import { CLI_LOGIN_SEARCH_STORAGE_KEY } from "../auth/cliLogin";
import { clearReturnTo, peekReturnTo } from "../auth/returnTo";
import { AgentSignInForm } from "../components/AgentSignInForm";
import { AuthFrame } from "../components/AuthFrame";
import { clerkUiInDocument, reloadForClerkUi } from "../lib/clerkUi";
import { cn } from "../lib/cn";

type LoginMode = "human" | "agent";

function readPendingCliLoginSearch(): string | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    return sessionStorage.getItem(CLI_LOGIN_SEARCH_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function LoginPage() {
  const { authKind, authProvider, isLoaded, isSignedIn } = useAppAuth();
  // Defer reading window.location.search and sessionStorage until after
  // hydration so SSR and initial client markup always match (no React #418).
  const [mode, setMode] = useState<LoginMode>("human");
  const [returnTo, setReturnTo] = useState<string | null>(null);
  const [oidcError, setOidcError] = useState<string | null>(null);
  const [pendingCliLoginSearch, setPendingCliLoginSearch] = useState<string | null>(null);
  const [clientStateReady, setClientStateReady] = useState(false);
  const isHumanAuth = authKind === "clerk" || authKind === "oidc";

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("mode") === "agent") {
      setMode("agent");
    }
    setOidcError(params.get("error"));
    setReturnTo(peekReturnTo());
    setPendingCliLoginSearch(readPendingCliLoginSearch());
    setClientStateReady(true);
  }, []);

  useEffect(() => {
    if (!isLoaded || !isSignedIn || !isHumanAuth || !pendingCliLoginSearch) {
      return;
    }

    try {
      sessionStorage.removeItem(CLI_LOGIN_SEARCH_STORAGE_KEY);
    } catch {
      // Ignore storage failures.
    }
    window.location.replace(`/cli-login${pendingCliLoginSearch}`);
  }, [isHumanAuth, isLoaded, isSignedIn, pendingCliLoginSearch]);

  useEffect(() => {
    if (!isLoaded || !isSignedIn || (isHumanAuth && pendingCliLoginSearch) || !returnTo) {
      return;
    }
    clearReturnTo();
    window.location.replace(returnTo);
  }, [isHumanAuth, isLoaded, isSignedIn, pendingCliLoginSearch, returnTo]);

  // Reached from a page that did not load Clerk's UI: load this one from the
  // server, which includes it (lib/clerkUi). OIDC and agent sign-in never need it.
  const [needsUi] = useState(() => authProvider === "clerk" && !clerkUiInDocument());
  useEffect(() => {
    if (clientStateReady && authProvider === "clerk" && mode === "human" && needsUi) {
      reloadForClerkUi();
    }
  }, [authProvider, clientStateReady, mode, needsUi]);

  if (mode === "human" && (!isLoaded || needsUi)) {
    return (
      <AuthFrame reserve="sign-in" title="Sign in">
        <p className="text-sm text-slate-600 dark:text-zinc-400">Loading session...</p>
      </AuthFrame>
    );
  }

  if (isSignedIn && isHumanAuth && pendingCliLoginSearch) {
    return (
      <AuthFrame title="Authorizing CLI">
        <p className="text-sm text-slate-600 dark:text-zinc-400">Returning to CLI login...</p>
      </AuthFrame>
    );
  }

  if (isSignedIn && returnTo) {
    return (
      <AuthFrame title="Signed in">
        <p className="text-sm text-slate-600 dark:text-zinc-400">Returning to your page...</p>
      </AuthFrame>
    );
  }

  if (isSignedIn && !clientStateReady) {
    return (
      <AuthFrame title="Signed in">
        <p className="text-sm text-slate-600 dark:text-zinc-400">Returning to your page...</p>
      </AuthFrame>
    );
  }

  if (isSignedIn) {
    return <Navigate replace to="/" />;
  }

  return (
    <AuthFrame
      reserve={mode === "human" ? "sign-in" : undefined}
      title="Sign in"
      titleIsHeading={mode === "agent" || authProvider === "oidc"}
    >
      <div
        aria-label="Sign-in method"
        className="mb-4 grid grid-cols-2 rounded-md border border-slate-200 bg-slate-100 p-1 text-xs font-semibold dark:border-zinc-800 dark:bg-zinc-950"
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            event.preventDefault();
            setMode((current) => (current === "human" ? "agent" : "human"));
          }
        }}
        role="tablist"
      >
        <button
          aria-selected={mode === "human"}
          className={cn(
            "rounded px-3 py-1.5 outline-none transition focus-visible:ring-2 focus-visible:ring-sky-500",
            mode === "human"
              ? "bg-white text-zinc-950 shadow-sm dark:bg-zinc-800 dark:text-zinc-50"
              : "text-slate-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-100"
          )}
          onClick={() => setMode("human")}
          role="tab"
          tabIndex={mode === "human" ? 0 : -1}
          type="button"
        >
          Human
        </button>
        <button
          aria-selected={mode === "agent"}
          className={cn(
            "rounded px-3 py-1.5 outline-none transition focus-visible:ring-2 focus-visible:ring-sky-500",
            mode === "agent"
              ? "bg-white text-zinc-950 shadow-sm dark:bg-zinc-800 dark:text-zinc-50"
              : "text-slate-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-100"
          )}
          onClick={() => setMode("agent")}
          role="tab"
          tabIndex={mode === "agent" ? 0 : -1}
          type="button"
        >
          Agent API key
        </button>
      </div>

      {mode === "agent" ? (
        <AgentSignInForm
          onSignedIn={() => {
            if (returnTo) {
              clearReturnTo();
              window.location.replace(returnTo);
            }
          }}
        />
      ) : authProvider === "oidc" ? (
        <div className="space-y-4">
          {oidcError ? (
            <div
              className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200"
              role="alert"
            >
              {oidcError}
            </div>
          ) : null}
          <p className="text-sm text-slate-600 dark:text-zinc-400">
            Sign in with your organization&apos;s OpenID Connect identity provider.
          </p>
          <a
            className="inline-flex w-full items-center justify-center rounded-md bg-zinc-950 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-zinc-800 active:scale-[0.98] dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white"
            href={`/auth/oidc/login${
              pendingCliLoginSearch
                ? `?return_to=${encodeURIComponent(`/cli-login${pendingCliLoginSearch}`)}`
                : returnTo
                  ? `?return_to=${encodeURIComponent(returnTo)}`
                  : ""
            }`}
          >
            Sign in with SSO
          </a>
        </div>
      ) : (
        <SignIn
          appearance={{
            elements: {
              // Clerk's card is a fixed 25rem wide by default, which gets
              // clipped by AuthFrame's overflow-hidden card on narrow phones.
              rootBox: { width: "100%" },
              cardBox: { width: "100%" }
            }
          }}
          path="/login"
          routing="path"
          signUpUrl="/signup"
        />
      )}
    </AuthFrame>
  );
}
