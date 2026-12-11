import { useMutation } from "@tanstack/react-query";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";

import { useApi } from "../api/useApi";
import { useAppAuth } from "../auth/AppAuthProvider";
import { buildCliCallbackRedirectUrl, CLI_LOGIN_SEARCH_STORAGE_KEY, safeCliCallbackUrl } from "../auth/cliLogin";
import { AuthFrame } from "../components/AuthFrame";
import { Button } from "../components/ui/Button";

export function CliLoginPage() {
  const { authKind, getToken, isLoaded, isSignedIn, signOut } = useAppAuth();
  const api = useApi();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [completeSucceeded, setCompleteSucceeded] = useState(false);
  const completedCodeRef = useRef<string | null>(null);
  const startedCodeRef = useRef<string | null>(null);
  const callbackStartedRef = useRef(false);
  const isMountedRef = useRef(true);
  const getTokenRef = useRef(getToken);
  getTokenRef.current = getToken;

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);
  const searchStr = useRouterState({
    select: (routerState) => routerState.location.searchStr
  });
  const params = useMemo(() => new URLSearchParams(searchStr), [searchStr]);
  const code = params.get("code") ?? "";
  const callbackUrl = params.get("callback_url");
  const safeCallbackUrl = safeCliCallbackUrl(callbackUrl);
  const invalidCallbackUrl = Boolean(!code && callbackUrl && !safeCallbackUrl);
  const state = params.get("state") ?? "";
  const isHumanSession =
    isLoaded && isSignedIn && (authKind === "clerk" || authKind === "oidc");

  const { mutate: completeCliLogin } = useMutation({
    mutationFn: (requestedCode: string) =>
      api.completeCliLogin({ code: requestedCode }),
    onMutate: () => {
      if (!completedCodeRef.current) {
        setError(null);
      }
    },
    onError: (caught) => {
      if (!completedCodeRef.current) {
        setError(caught instanceof Error ? caught.message : String(caught));
      }
    },
    onSuccess: (_response, requestedCode) => {
      completedCodeRef.current = requestedCode;
      setCompleteSucceeded(true);
      setError(null);
    }
  });

  useEffect(() => {
    if (!isHumanSession || !code) {
      return;
    }

    if (startedCodeRef.current === code) {
      return;
    }

    startedCodeRef.current = code;
    completeCliLogin(code);
  }, [code, completeCliLogin, isHumanSession]);

  useEffect(() => {
    if (!isHumanSession || code || !safeCallbackUrl) {
      return;
    }

    if (callbackStartedRef.current) {
      return;
    }

    callbackStartedRef.current = true;

    async function authorizeCli() {
      try {
        const token = await getTokenRef.current();
        if (!token) {
          throw new Error("Clerk did not return a session token.");
        }
        if (!isMountedRef.current) {
          return;
        }
        const redirectUrl = buildCliCallbackRedirectUrl(safeCallbackUrl ?? "", state, token);
        if (!redirectUrl) {
          throw new Error("Invalid CLI callback URL.");
        }
        window.location.replace(redirectUrl);
      } catch (caught) {
        if (isMountedRef.current) {
          setError(caught instanceof Error ? caught.message : String(caught));
        }
      }
    }

    void authorizeCli();
  }, [code, isHumanSession, safeCallbackUrl, state]);

  useEffect(() => {
    if (!isLoaded || isSignedIn || invalidCallbackUrl) {
      return;
    }
    sessionStorage.setItem(CLI_LOGIN_SEARCH_STORAGE_KEY, window.location.search);
    void navigate({ replace: true, to: "/login" });
  }, [invalidCallbackUrl, isLoaded, isSignedIn, navigate]);

  if (!isLoaded) {
    return (
      <AuthFrame title="Authorizing CLI">
        <p className="text-sm text-slate-600 dark:text-zinc-400">Loading session...</p>
      </AuthFrame>
    );
  }

  if (isSignedIn && authKind === "agent") {
    return (
      <AuthFrame title="Human account required">
        <div className="space-y-4">
          <p className="text-sm leading-6 text-slate-600 dark:text-zinc-400">
            This browser is currently signed in as an agent. Browser CLI login approves human
            sessions — sign out of the agent session to continue with your human account.
          </p>
          <Button
            className="w-full"
            onClick={() => {
              sessionStorage.setItem(CLI_LOGIN_SEARCH_STORAGE_KEY, window.location.search);
              void signOut().then(() => {
                window.location.replace("/login");
              });
            }}
            size="md"
            type="button"
            variant="primary"
          >
            Sign out of agent session
          </Button>
        </div>
      </AuthFrame>
    );
  }

  if (invalidCallbackUrl) {
    return (
      <AuthFrame title="Authorizing CLI">
        <p className="text-sm text-rose-700 dark:text-rose-300">
          Invalid callback URL: only local HTTP loopback callbacks (127.0.0.1, localhost, [::1]) are allowed.
        </p>
      </AuthFrame>
    );
  }

  if (!isSignedIn) {
    return (
      <AuthFrame title="Redirecting to sign in">
        <p className="text-sm text-slate-600 dark:text-zinc-400">Redirecting to sign in...</p>
      </AuthFrame>
    );
  }

  const title = completeSucceeded ? "You're signed in" : "Authorizing CLI";

  return (
    <AuthFrame title={title}>
      {completeSucceeded ? (
        <p className="text-sm text-slate-600 dark:text-zinc-400">
          Authorization complete — return to your terminal.
        </p>
      ) : error ? (
        <p className="text-sm text-rose-700 dark:text-rose-300">{error}</p>
      ) : !code && !callbackUrl ? (
        <p className="text-sm text-rose-700 dark:text-rose-300">Missing code query parameter.</p>
      ) : (
        <p className="text-sm text-slate-600 dark:text-zinc-400">Authorizing CLI...</p>
      )}
    </AuthFrame>
  );
}
