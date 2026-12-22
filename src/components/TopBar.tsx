import { Link, useRouterState } from "@tanstack/react-router";
import { UserButton } from "@clerk/tanstack-react-start";
import { Suspense, lazy, useEffect, useState } from "react";

import { useAppAuth } from "../auth/AppAuthProvider";
import { cn } from "../lib/cn";
import { clerkUiInDocument, reloadForClerkUi } from "../lib/clerkUi";
import { getPublicRuntimeConfig } from "../lib/runtimeConfig";
import { useHomeTarget } from "../state/homeTarget";
import { useSelection } from "../state/selection";
import { AccountSwitcher } from "./AccountSwitcher";
import { NotificationCenter } from "./NotificationCenter";
import { BrandMark } from "./BrandMark";
import { ThemeToggle } from "./ThemeToggle";
import { TopBarSearch } from "./TopBarSearch";

const AgentAccountMenu = lazy(() =>
  import("./AgentAccountMenu").then((mod) => ({ default: mod.AgentAccountMenu }))
);
const OidcAccountMenu = lazy(() =>
  import("./OidcAccountMenu").then((mod) => ({ default: mod.OidcAccountMenu }))
);

const navItems = [
  { label: "Home", to: "/", section: "slices", signedInOnly: false, mdOnly: false },
  { label: "Changesets", to: "/changesets", section: "changesets", signedInOnly: true, mdOnly: false },
  { label: "Connect GitHub", to: "/connect/github", section: "github", signedInOnly: true, mdOnly: true },
  { label: "Docs", to: "/doc", section: "doc", signedInOnly: false, mdOnly: false },
  { label: "Blog", to: "/blogs", section: "blog", signedInOnly: false, mdOnly: false }
] as const;

type NavSection = (typeof navItems)[number]["section"];

function NavIcon({ section }: { section: NavSection }) {
  const common = {
    "aria-hidden": true,
    className: "size-4 shrink-0",
    fill: "none",
    stroke: "currentColor",
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    strokeWidth: 1.8,
    viewBox: "0 0 24 24"
  };

  if (section === "changesets") {
    return (
      <svg {...common}>
        <circle cx="6" cy="6" r="2.5" />
        <circle cx="18" cy="18" r="2.5" />
        <path d="M6 8.5v7a2 2 0 0 0 2 2h4.5" />
        <path d="M18 15.5v-7a2 2 0 0 0-2-2h-4.5" />
        <polyline points="14 4 11.5 6.5 14 9" />
      </svg>
    );
  }

  if (section === "github") {
    return (
      <svg {...common}>
        <path d="M9 19c-4.3 1.4-4.3-2.5-6-3m12 5v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 0 0-1.3-3.2 4.2 4.2 0 0 0-.1-3.2s-1.1-.3-3.5 1.3a12.3 12.3 0 0 0-6.2 0C6.5 2.8 5.4 3.1 5.4 3.1a4.2 4.2 0 0 0-.1 3.2A4.6 4.6 0 0 0 4 9.5c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2V21" />
      </svg>
    );
  }

  if (section === "doc") {
    return (
      <svg {...common}>
        <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
        <path d="M14 3v5h5" />
        <path d="M9 13h6" />
        <path d="M9 17h6" />
      </svg>
    );
  }

  if (section === "blog") {
    return (
      <svg {...common}>
        <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H12v18H6.5A2.5 2.5 0 0 1 4 18.5z" />
        <path d="M20 5.5A2.5 2.5 0 0 0 17.5 3H12v18h5.5a2.5 2.5 0 0 0 2.5-2.5z" />
      </svg>
    );
  }

  // Home
  return (
    <svg {...common}>
      <path d="M3 10.5 12 3l9 7.5" />
      <path d="M5 9.5V20a1 1 0 0 0 1 1h3v-6h6v6h3a1 1 0 0 0 1-1V9.5" />
    </svg>
  );
}

function UserAvatarFallback({
  account,
  avatarUrl
}: {
  account: string;
  avatarUrl?: string | null;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const src = avatarUrl && failedSrc !== avatarUrl ? avatarUrl : null;
  if (src) {
    return (
      <img
        alt=""
        aria-hidden="true"
        className="size-8 shrink-0 rounded-full bg-slate-100 object-cover dark:bg-zinc-800"
        data-testid="user-avatar-fallback-img"
        decoding="async"
        draggable={false}
        onError={() => setFailedSrc(src)}
        src={src}
      />
    );
  }
  const initial = account.trim().slice(0, 1).toUpperCase();
  return (
    <span
      aria-hidden="true"
      className="grid size-8 shrink-0 place-items-center rounded-full bg-slate-200 text-xs font-semibold text-slate-600 dark:bg-zinc-800 dark:text-zinc-300"
      data-testid="user-avatar-fallback"
    >
      {initial ? (
        initial
      ) : (
        <svg
          className="size-4 text-slate-400 dark:text-zinc-500"
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={1.8}
          viewBox="0 0 24 24"
        >
          <circle cx="12" cy="8" r="4" />
          <path d="M5 20a7 7 0 0 1 14 0" />
        </svg>
      )}
    </span>
  );
}

export function TopBar() {
  const { account } = useSelection();
  const home = useHomeTarget();
  const { authKind, authProvider, clerkAvatarUrl, initialSignedIn, isLoaded, isSignedIn } = useAppAuth();
  const { selfHosted } = getPublicRuntimeConfig();
  // Use the server's session decision before client auth finishes loading so
  // visitor links, NotificationCenter, AccountSwitcher, and Sign in/up do not
  // pop in or vanish on hydration.
  const showSignedInChrome = isLoaded ? isSignedIn : Boolean(initialSignedIn);
  const showSignedOutChrome = isLoaded ? !isSignedIn : initialSignedIn === false;
  // A document served to a visitor with no Clerk session has no Clerk UI
  // (lib/clerkUi). If a Clerk session then appears in it (signed in from
  // another tab), the account button cannot draw: load the page again, signed
  // in. OIDC and agent sessions never need Clerk's UI script.
  const [hasClerkUi] = useState(clerkUiInDocument);
  const needsClerkUi = authProvider === "clerk" && authKind === "clerk" && !hasClerkUi;
  useEffect(() => {
    if (isLoaded && needsClerkUi) {
      reloadForClerkUi();
    }
  }, [isLoaded, needsClerkUi]);
  const pathname = useRouterState({
    select: (state) => state.location.pathname
  });
  const isSlicesActive =
    pathname === "/" ||
    pathname === "/slices" ||
    Boolean(home.params?.account && pathname === `/accounts/${home.params.account}`);
  const isChangesetsActive = pathname === "/changesets" || pathname.startsWith("/cs/");
  const isGitHubActive = pathname.startsWith("/connect/github");
  const isDocActive = pathname.startsWith("/doc");
  const isBlogActive = pathname.startsWith("/blogs");
  const isPricingActive = pathname === "/pricing";
  const isSecurityActive = pathname === "/security";

  const isActive = (section: NavSection) =>
    (section === "slices" && isSlicesActive) ||
    (section === "changesets" && isChangesetsActive) ||
    (section === "github" && isGitHubActive) ||
    (section === "doc" && isDocActive) ||
    (section === "blog" && isBlogActive);

  const userAvatarFallback = (
    <UserAvatarFallback account={account} avatarUrl={clerkAvatarUrl} />
  );

  return (
    <header className="relative z-[35] border-b border-slate-200/80 bg-white/95 px-2 backdrop-blur transition-colors duration-200 dark:border-zinc-800/90 dark:bg-zinc-950/90 sm:px-4 lg:px-6">
      <div className="mx-auto flex min-h-14 w-full max-w-[100rem] flex-nowrap items-center justify-between gap-1.5 py-1.5 sm:gap-3 sm:py-0">
        {/* Left-anchor brand + primary navigation so right-side controls
            (search, bell, account switcher, user button) can never shift
            navigation links horizontally during load or account switches. */}
        <div className="flex min-w-0 shrink-0 items-center gap-2 sm:gap-3.5">
          <Link
            className="-my-2 flex shrink-0 items-center gap-1.5 rounded-md py-2 text-sm font-semibold tracking-normal text-zinc-950 outline-none transition hover:text-zinc-700 focus-visible:ring-2 focus-visible:ring-sky-500 dark:text-zinc-50 dark:hover:text-zinc-200 sm:gap-2"
            params={home.params as never}
            to={home.to as never}
          >
            <BrandMark className="size-6 shrink-0" />
            <span className="sr-only min-[460px]:not-sr-only">Gitslice</span>
          </Link>
          <nav aria-label="Primary" className="flex shrink-0 items-center gap-0.5 sm:gap-1">
            {navItems
              .filter((item) => {
                if (item.signedInOnly && !showSignedInChrome) {
                  return false;
                }
                // The blog is for visitors on gitslice.io; signed-in people and
                // private self-hosted deployments work in the app.
                if ((showSignedInChrome || selfHosted) && item.section === "blog") {
                  return false;
                }
                return true;
              })
              .map((item) => (
                <Link
                  aria-current={isActive(item.section) ? "page" : undefined}
                  className={cn(
                    item.mdOnly
                      ? "hidden h-8 shrink-0 items-center justify-center gap-1.5 rounded-md px-2.5 text-sm font-medium text-slate-600 outline-none transition hover:bg-slate-100 hover:text-zinc-950 focus-visible:ring-2 focus-visible:ring-sky-500 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-50 md:inline-flex"
                      : "inline-flex size-8 shrink-0 items-center justify-center gap-1 rounded-md text-sm font-medium text-slate-600 outline-none transition hover:bg-slate-100 hover:text-zinc-950 focus-visible:ring-2 focus-visible:ring-sky-500 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-50 sm:h-8 sm:w-auto sm:gap-1.5 sm:px-2.5",
                    isActive(item.section) &&
                      "bg-zinc-950 text-white hover:bg-zinc-950 hover:text-white dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white dark:hover:text-zinc-950"
                  )}
                  key={item.label}
                  params={(item.to === "/" ? home.params : undefined) as never}
                  title={item.label}
                  to={(item.to === "/" ? home.to : item.to) as never}
                >
                  <NavIcon section={item.section} />
                  {/* Fixed icon-only width on phones so switching active pages
                      or resolving active org Home never shifts sibling nav items. */}
                  <span className={item.mdOnly ? "whitespace-nowrap" : "sr-only sm:not-sr-only"}>
                    {item.label}
                  </span>
                </Link>
              ))}
            {!showSignedInChrome && !selfHosted ? (
              <>
                <Link
                  aria-current={isPricingActive ? "page" : undefined}
                  className={cn(
                    "hidden h-8 shrink-0 items-center justify-center rounded-md px-2.5 text-sm font-medium text-slate-600 outline-none transition hover:bg-slate-100 hover:text-zinc-950 focus-visible:ring-2 focus-visible:ring-sky-500 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-50 lg:inline-flex xl:px-3",
                    isPricingActive &&
                      "bg-zinc-950 text-white hover:bg-zinc-950 hover:text-white dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white dark:hover:text-zinc-950"
                  )}
                  to="/pricing"
                >
                  Pricing
                </Link>
                <Link
                  aria-current={isSecurityActive ? "page" : undefined}
                  className={cn(
                    "hidden h-8 shrink-0 items-center justify-center rounded-md px-2.5 text-sm font-medium text-slate-600 outline-none transition hover:bg-slate-100 hover:text-zinc-950 focus-visible:ring-2 focus-visible:ring-sky-500 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-50 lg:inline-flex xl:px-3",
                    isSecurityActive &&
                      "bg-zinc-950 text-white hover:bg-zinc-950 hover:text-white dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white dark:hover:text-zinc-950"
                  )}
                  to="/security"
                >
                  Security
                </Link>
              </>
            ) : null}
          </nav>
        </div>
        <div className="flex min-w-0 shrink-0 items-center gap-1 sm:gap-2">
          <TopBarSearch pathname={pathname} />
          <NotificationCenter />
          <ThemeToggle className="size-8 sm:size-9" />
          {account ? (
            <AccountSwitcher />
          ) : showSignedInChrome ? (
            <div
              aria-hidden
              className="h-[34px] w-[50px] shrink-0 animate-pulse rounded-md border border-slate-200/80 bg-slate-100/80 dark:border-zinc-800 dark:bg-zinc-900 sm:h-[42px] sm:w-36 md:w-40"
              data-testid="account-switcher-placeholder"
            />
          ) : null}
          {showSignedOutChrome ? (
            <div className="flex shrink-0 items-center gap-1.5">
              <Link
                className="shrink-0 whitespace-nowrap rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 outline-none transition hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-sky-500 active:scale-[0.98] dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 sm:px-3 sm:py-2 sm:text-sm"
                reloadDocument
                to="/login"
              >
                Sign in
              </Link>
              <Link
                className="hidden shrink-0 whitespace-nowrap rounded-md bg-zinc-950 px-3 py-2 text-sm font-semibold text-white outline-none transition hover:bg-zinc-800 focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2 active:scale-[0.98] dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white dark:focus-visible:ring-offset-zinc-950 sm:inline-flex"
                reloadDocument
                to="/signup"
              >
                Sign up
              </Link>
            </div>
          ) : !isLoaded || needsClerkUi ? (
            <div className="flex size-8 shrink-0 items-center justify-center">
              {userAvatarFallback}
            </div>
          ) : authKind === "agent" ? (
            <Suspense
              fallback={
                <div className="flex size-8 shrink-0 items-center justify-center">
                  {userAvatarFallback}
                </div>
              }
            >
              <AgentAccountMenu />
            </Suspense>
          ) : authKind === "oidc" ? (
            <Suspense
              fallback={
                <div className="flex size-8 shrink-0 items-center justify-center">
                  {userAvatarFallback}
                </div>
              }
            >
              <OidcAccountMenu />
            </Suspense>
          ) : (
            // Pin the avatar to a 2rem box and keep the fallback underlay
            // behind UserButton (plus UserButton's own fallback prop while
            // Clerk mounts) so the profile picture slot is never blank white.
            <div className="relative flex size-8 shrink-0 items-center justify-center">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 flex items-center justify-center"
              >
                {userAvatarFallback}
              </div>
              <div className="relative z-10 flex size-8 items-center justify-center">
                <UserButton
                  appearance={{
                    elements: {
                      rootBox: "size-8",
                      userButtonBox: "size-8",
                      userButtonTrigger: "size-8 rounded-full p-0",
                      userButtonAvatarBox: "size-8 bg-slate-100 dark:bg-zinc-800"
                    }
                  }}
                  fallback={userAvatarFallback}
                />
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
