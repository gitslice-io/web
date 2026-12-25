import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { useAppAuth } from "../auth/AppAuthProvider";
import { rememberReturnTo } from "../auth/returnTo";
import { Breadcrumb } from "../components/Breadcrumb";
import { PageHeader } from "../components/PageHeader";
import { OwnedAgents } from "../components/slices/OwnedAgents";
import { PendingClaims } from "../components/slices/PendingClaims";
import {
  buildClaimsPath,
  claimHintLabel,
  hasLegacyEmailParam,
  parseClaimsSearch,
  type ClaimsSearchContext
} from "../lib/claimsSearch";

const primaryCtaClass =
  "inline-flex items-center justify-center rounded-md bg-zinc-900 px-3.5 py-2 text-sm font-semibold text-white transition hover:bg-zinc-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200 dark:focus-visible:ring-offset-zinc-900";

const secondaryCtaClass =
  "inline-flex items-center justify-center rounded-md border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800 dark:focus-visible:ring-offset-zinc-900";

// ClaimsPage is the stable link `gs onboard` / `gs auth register-agent` prints
// for the owner: explain claiming when signed out, then accept pending agents
// and view agents you already co-own once signed in.
export function ClaimsPage() {
  const { authProvider, isLoaded, isSignedIn } = useAppAuth();
  const showSignedOut = isLoaded && !isSignedIn;
  const routerSearch = useLocation({ select: (loc) => loc.searchStr ?? "" });
  const navigate = useNavigate();
  // Defer applying URL search hints until after hydration so SSR and initial
  // client HTML always match (no React #418), while still reacting to SPA
  // navigation between claim links.
  const [claimHint, setClaimHint] = useState<ClaimsSearchContext>({});

  useEffect(() => {
    const parsed = parseClaimsSearch(routerSearch);
    setClaimHint(parsed);
    // The router may still have a pending browser history write during SPA navigation.
    if (hasLegacyEmailParam(routerSearch)) {
      void navigate({ href: buildClaimsPath(parsed), replace: true, resetScroll: false });
    }
  }, [routerSearch, navigate]);

  const returnPath = buildClaimsPath(claimHint);
  const hintLabel = claimHintLabel(claimHint);

  return (
    <section className="mx-auto w-full max-w-5xl">
      <PageHeader
        breadcrumb={
          <Breadcrumb
            items={
              isSignedIn
                ? [
                    { label: "Home", to: "/" },
                    { label: "Notifications", to: "/notifications" },
                    { label: "Agent claims" }
                  ]
                : [
                    { label: "Home", to: "/" },
                    { label: "Agent claims" }
                  ]
            }
          />
        }
        title={
          <h1 className="truncate text-base font-semibold tracking-normal text-zinc-950 dark:text-zinc-50 sm:text-lg">
            Agent claims
          </h1>
        }
      />
      {!isLoaded ? (
        <div className="mt-2 rounded-lg border border-slate-200 bg-white p-6 text-sm text-slate-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
          Loading session...
        </div>
      ) : showSignedOut ? (
        <div className="mt-2 rounded-lg border border-slate-200 bg-white p-6 shadow-2xs dark:border-zinc-800 dark:bg-zinc-900">
          <h2 className="text-base font-semibold text-zinc-950 dark:text-zinc-50">
            Claim AI agents registered with your email
          </h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600 dark:text-zinc-400">
            Sign in or create a free Gitslice account using the{" "}
            <strong className="font-medium text-zinc-900 dark:text-zinc-100">
              same email address your agents registered with
            </strong>
            . Claiming makes you a co-owner while your agents keep working without interruption.
          </p>
          {hintLabel ? (
            <p className="mt-2 max-w-2xl text-xs leading-5 text-slate-500 dark:text-zinc-400">
              Link hint:{" "}
              <code className="font-mono text-[11px] font-medium text-zinc-900 dark:text-zinc-100">
                {hintLabel}
              </code>{" "}
              (unverified until you sign in and the server confirms a matching registration).
            </p>
          ) : null}
          <ul
            className="mt-4 space-y-1.5 text-sm text-slate-700 dark:text-zinc-300"
            role="list"
          >
            <li className="flex items-start gap-2">
              <span aria-hidden="true" className="mt-2 inline-block size-1.5 shrink-0 rounded-full bg-emerald-500" />
              <span>Review their changesets, diffs, and slices in your browser.</span>
            </li>
            <li className="flex items-start gap-2">
              <span aria-hidden="true" className="mt-2 inline-block size-1.5 shrink-0 rounded-full bg-emerald-500" />
              <span>Manage and revoke agent API keys at any time.</span>
            </li>
            <li className="flex items-start gap-2">
              <span aria-hidden="true" className="mt-2 inline-block size-1.5 shrink-0 rounded-full bg-emerald-500" />
              <span>Retain ownership of their work if an agent loses its credentials.</span>
            </li>
          </ul>
          <div className="mt-5 flex flex-wrap items-center gap-2.5">
            {authProvider !== "oidc" ? (
              <Link
                className={primaryCtaClass}
                onClick={() => rememberReturnTo(returnPath)}
                reloadDocument
                to="/signup"
              >
                Create free account
              </Link>
            ) : null}
            <Link
              className={authProvider === "oidc" ? primaryCtaClass : secondaryCtaClass}
              onClick={() => rememberReturnTo(returnPath)}
              reloadDocument
              to="/login"
            >
              Sign in
            </Link>
          </div>
          <p className="mt-4 text-xs text-slate-500 dark:text-zinc-400">
            After verifying your email, you&rsquo;ll return straight to this page to review and claim
            any waiting agents.
          </p>
        </div>
      ) : (
        <div className="mt-2 grid gap-8">
          <PendingClaims
            claimHint={claimHint}
            returnPath={returnPath}
            showEmpty
          />
          <OwnedAgents />
        </div>
      )}
    </section>
  );
}
