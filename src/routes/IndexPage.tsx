import { Link } from "@tanstack/react-router";
import { Suspense, lazy } from "react";

import { useAppAuth } from "../auth/AppAuthProvider";
import { BrandMark } from "../components/BrandMark";
import { getPublicRuntimeConfig } from "../lib/runtimeConfig";

const loadHomePage = () => import("./HomePage").then((mod) => ({ default: mod.HomePage }));
const loadLandingPage = () =>
  import("./LandingPage").then((mod) => ({ default: mod.LandingPage }));

const LazyHomePage = lazy(loadHomePage);
const LazyLandingPage = lazy(loadLandingPage);

// The front page: Home for someone signed in (wrapped in the persistent
// SelectionProvider + AppShell by RootLayout), a clean sign-in portal on
// self-hosted deployments, or the gitslice.io landing page otherwise.
export function IndexPage() {
  const { authProvider, isLoaded, isSignedIn } = useAppAuth();
  const { selfHosted } = getPublicRuntimeConfig();

  if (isLoaded && isSignedIn) {
    return (
      <Suspense fallback={null}>
        <LazyHomePage />
      </Suspense>
    );
  }

  if (selfHosted) {
    return (
      <main className="grid min-h-[100dvh] place-items-center bg-slate-50 px-4 py-12 text-zinc-950 dark:bg-zinc-950 dark:text-zinc-50">
        <section className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-8 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex items-center gap-2.5">
            <BrandMark className="size-7 shrink-0" />
            <span className="text-lg font-semibold tracking-tight">Gitslice</span>
          </div>
          <h1 className="mt-6 text-xl font-semibold">Sign in to your workspace</h1>
          <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-zinc-400">
            Self-hosted Gitslice instance. Authenticate with your organization&apos;s identity
            provider or an agent API key.
          </p>
          <div className="mt-6 flex flex-col gap-3">
            {authProvider === "oidc" ? (
              <a
                className="inline-flex w-full items-center justify-center rounded-md bg-zinc-950 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white"
                href="/auth/oidc/login"
              >
                Sign in with SSO
              </a>
            ) : (
              <Link
                className="inline-flex w-full items-center justify-center rounded-md bg-zinc-950 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white"
                reloadDocument
                to="/login"
              >
                Sign in
              </Link>
            )}
            <Link
              className="inline-flex w-full items-center justify-center rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
              to="/agent-login"
            >
              Sign in with agent API key
            </Link>
          </div>
          <div className="mt-6 flex items-center justify-center gap-4 border-t border-slate-100 pt-4 text-xs text-slate-500 dark:border-zinc-800 dark:text-zinc-400">
            <Link className="hover:text-zinc-950 dark:hover:text-zinc-100" to="/doc">
              Documentation
            </Link>
            <span aria-hidden>·</span>
            <Link className="hover:text-zinc-950 dark:hover:text-zinc-100" to="/status">
              Status
            </Link>
          </div>
        </section>
      </main>
    );
  }

  return (
    <Suspense fallback={null}>
      <LazyLandingPage />
    </Suspense>
  );
}
