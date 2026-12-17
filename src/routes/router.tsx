import {
  createRoute,
  createRouter,
  isNotFound,
  lazyRouteComponent
} from "@tanstack/react-router";
import { dehydrate, type DehydratedState } from "@tanstack/react-query";

import type { ApiClient } from "../api/useApi";
import { setPendingNavigationHref } from "../lib/chunkRecovery";
import {
  accountHead,
  blogListHead,
  blogPostHead,
  changesetHead,
  homeHead,
  readerHead,
  sliceHead,
  staticPageHead
} from "../lib/socialMeta";
import { blogPostIndex, getPostMeta } from "./blog/postIndex";
import { docPath, getDocSectionMeta, normalizeSection } from "./doc/docData";
import { preloadDocSection } from "./doc/sectionLoaders";
import { accountProfileQuery } from "../queries/accounts";
import { authStatusQuery } from "../queries/auth";
import { changesetsListQuery } from "../queries/changesets";
import { globalRefQuery, sliceRefQuery } from "../queries/slices";
import { parseStatusTab } from "../lib/changesetFilters";
import { appRoute, lookupOrNotFound, publicAppRoute } from "./layouts";
import { loadChangesetDetail } from "./loaders/changesetDetailLoader";
import { loadReaderPage } from "./loaders/readerLoader";
import { loadSliceDetail } from "./loaders/sliceDetailLoader";
import { AccountNotFound, ChangesetNotFound, PageNotFound, SliceNotFound } from "./NotFoundPage";
import { createQueryClient, rootRoute, stripUndefined } from "./root";
import { RouteErrorPage } from "./RouteErrorPage";
import {
  validateAccountSearch,
  validateChangesetDetailSearch,
  validateChangesetsSearch,
  validateReaderSearch,
  validateRunnerStatsSearch,
  validateSearchPageSearch,
  validateSliceCreateSearch,
  validateSliceDetailSearch,
  validateSliceIssuesSearch,
  validateSliceReleasesSearch
} from "./searchSchemas";
import { parseSliceSearch } from "./stackPageUtils";

// Each page's code is fetched when its route is opened, not with every page:
// a visitor reading a slice does not download the docs, the blog, the diff
// viewer or the settings forms.
const lazyPages = {
  AboutPage: lazyRouteComponent(() => import("./AboutPage"), "AboutPage"),
  AccountPage: lazyRouteComponent(() => import("./AccountPage"), "AccountPage"),
  AccountSecretsPage: lazyRouteComponent(() => import("./AccountSecretsPage"), "AccountSecretsPage"),
  AgentLoginPage: lazyRouteComponent(() => import("./AgentLoginPage"), "AgentLoginPage"),
  BlogListPage: lazyRouteComponent(() => import("./BlogListPage"), "BlogListPage"),
  BlogPostPage: lazyRouteComponent(() => import("./BlogPostPage"), "BlogPostPage"),
  ChangelogPage: lazyRouteComponent(() => import("./ChangelogPage"), "ChangelogPage"),
  ChangesetDetailPage: lazyRouteComponent(() => import("./ChangesetDetailPage"), "ChangesetDetailPage"),
  ChangesetsPage: lazyRouteComponent(() => import("./ChangesetsPage"), "ChangesetsPage"),
  ClaimsPage: lazyRouteComponent(() => import("./ClaimsPage"), "ClaimsPage"),
  CliLoginPage: lazyRouteComponent(() => import("./CliLoginPage"), "CliLoginPage"),
  DocPage: lazyRouteComponent(() => import("./DocPage"), "DocPage"),
  HomePage: lazyRouteComponent(() => import("./HomePage"), "HomePage"),
  IndexPage: lazyRouteComponent(() => import("./IndexPage"), "IndexPage"),
  InvitationsPage: lazyRouteComponent(() => import("./InvitationsPage"), "InvitationsPage"),
  LoginPage: lazyRouteComponent(() => import("./LoginPage"), "LoginPage"),
  NewOrganizationPage: lazyRouteComponent(() => import("./NewOrganizationPage"), "NewOrganizationPage"),
  NotificationsPage: lazyRouteComponent(() => import("./NotificationsPage"), "NotificationsPage"),
  PricingPage: lazyRouteComponent(() => import("./PricingPage"), "PricingPage"),
  PrivacyPage: lazyRouteComponent(() => import("./PrivacyPage"), "PrivacyPage"),
  ReaderPage: lazyRouteComponent(() => import("./ReaderPage"), "ReaderPage"),
  RunnerStatsPage: lazyRouteComponent(() => import("./RunnerStatsPage"), "RunnerStatsPage"),
  SearchPage: lazyRouteComponent(() => import("./SearchPage"), "SearchPage"),
  SecurityPage: lazyRouteComponent(() => import("./SecurityPage"), "SecurityPage"),
  SignupPage: lazyRouteComponent(() => import("./SignupPage"), "SignupPage"),
  SliceCreatePage: lazyRouteComponent(() => import("./SliceCreatePage"), "SliceCreatePage"),
  SliceDetailPage: lazyRouteComponent(() => import("./SliceDetailPage"), "SliceDetailPage"),
  SliceIssueDetailPage: lazyRouteComponent(() => import("./SliceIssueDetailPage"), "SliceIssueDetailPage"),
  SliceIssuesPage: lazyRouteComponent(() => import("./SliceIssuesPage"), "SliceIssuesPage"),
  SliceReleasesPage: lazyRouteComponent(() => import("./SliceReleasesPage"), "SliceReleasesPage"),
  SliceSettingsPage: lazyRouteComponent(() => import("./SliceSettingsPage"), "SliceSettingsPage"),
  StatusPage: lazyRouteComponent(() => import("./StatusPage"), "StatusPage"),
  TermsPage: lazyRouteComponent(() => import("./TermsPage"), "TermsPage")
};

const noIndexHead = (title: string) => ({
  meta: [{ title: `${title} · Gitslice` }, { name: "robots", content: "noindex, nofollow" }]
});

const loginRoute = createRoute({ getParentRoute: () => rootRoute, path: "/login", head: () => noIndexHead("Sign in"), component: lazyPages.LoginPage });
const loginFlowRoute = createRoute({ getParentRoute: () => rootRoute, path: "/login/$", head: () => noIndexHead("Sign in"), component: lazyPages.LoginPage });
const agentLoginRoute = createRoute({ getParentRoute: () => rootRoute, path: "/agent-login", head: () => noIndexHead("Agent sign in"), component: lazyPages.AgentLoginPage });
const signupRoute = createRoute({ getParentRoute: () => rootRoute, path: "/signup", head: () => noIndexHead("Sign up"), component: lazyPages.SignupPage });
const signupFlowRoute = createRoute({ getParentRoute: () => rootRoute, path: "/signup/$", head: () => noIndexHead("Sign up"), component: lazyPages.SignupPage });
const cliLoginRoute = createRoute({ getParentRoute: () => rootRoute, path: "/cli-login", head: () => noIndexHead("CLI sign in"), component: lazyPages.CliLoginPage });

const readSliceRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/read/$account/$slice",
  validateSearch: validateReaderSearch,
  loaderDeps: ({ search }) => ({ at: search.at ?? "" }),
  loader: loadReaderPage,
  notFoundComponent: SliceNotFound,
  head: ({ loaderData, params }) =>
    loaderData?.social ? readerHead(loaderData.social) : { meta: [{ title: `${params.account}/${params.slice} · Gitslice` }] },
  component: lazyPages.ReaderPage
});

const readSlicePathRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/read/$account/$slice/$",
  validateSearch: validateReaderSearch,
  loaderDeps: ({ search }) => ({ at: search.at ?? "" }),
  loader: loadReaderPage,
  notFoundComponent: SliceNotFound,
  head: ({ loaderData, params }) =>
    loaderData?.social ? readerHead(loaderData.social) : { meta: [{ title: `${params.account}/${params.slice} · Gitslice` }] },
  component: lazyPages.ReaderPage
});

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  head: () => homeHead(),
  loader: async ({ context }) => {
    if (!import.meta.env.SSR) return;
    try {
      const { createServerApiClient, isServerSignedIn } = await import("../api/serverApi");
      if (!(await isServerSignedIn())) return;
      await context.queryClient.ensureQueryData(authStatusQuery(await createServerApiClient()));
    } catch {
      // The component keeps the existing client-side load/error behavior.
    }
  },
  component: lazyPages.IndexPage
});

const claimsRoute = createRoute({ getParentRoute: () => appRoute, path: "claims", head: () => noIndexHead("Claims"), component: lazyPages.ClaimsPage });
const invitationsRoute = createRoute({ getParentRoute: () => appRoute, path: "invitations", head: () => noIndexHead("Invitations"), component: lazyPages.InvitationsPage });
const notificationsRoute = createRoute({ getParentRoute: () => appRoute, path: "notifications", head: () => noIndexHead("Notifications"), component: lazyPages.NotificationsPage });

// Keep DocPage mounted across /doc and /doc/$section so the search input,
// mobile pill bar scroll position, and sidebar never remount, and preload the
// target section chunk in the child loader before committing navigation.
const docRoute = createRoute({
  getParentRoute: () => publicAppRoute,
  path: "doc",
  component: lazyPages.DocPage
});
const docIndexRoute = createRoute({
  getParentRoute: () => docRoute,
  path: "/",
  loader: async () => {
    await preloadDocSection("start");
  },
  head: () => {
    const meta = getDocSectionMeta("start");
    return staticPageHead(`${meta.seoTitle ?? meta.title} · Docs`, meta.description, docPath(meta.id));
  },
  component: () => null
});
const docSectionRoute = createRoute({
  getParentRoute: () => docRoute,
  path: "$section",
  loader: async ({ params }) => {
    await preloadDocSection(normalizeSection(params.section));
  },
  head: ({ params }) => {
    const section = normalizeSection(params.section);
    const meta = getDocSectionMeta(section);
    const structuredData = meta.faq?.length
      ? {
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: meta.faq.map((item) => ({
            "@type": "Question",
            name: item.question,
            acceptedAnswer: {
              "@type": "Answer",
              text: item.answer
            }
          }))
        }
      : undefined;
    return staticPageHead(
      `${meta.seoTitle ?? meta.title} · Docs`,
      meta.description,
      docPath(section),
      undefined,
      structuredData ? { structuredData } : undefined
    );
  },
  component: () => null
});
const blogsRoute = createRoute({
  getParentRoute: () => publicAppRoute,
  path: "blogs",
  head: () => blogListHead(blogPostIndex),
  component: lazyPages.BlogListPage
});
const securityRoute = createRoute({
  getParentRoute: () => publicAppRoute,
  path: "security",
  head: () => staticPageHead("Security", "How Gitslice protects source code, encrypted folder secrets, CI runners, and agent workflows.", "/security"),
  component: lazyPages.SecurityPage
});
const pricingRoute = createRoute({
  getParentRoute: () => publicAppRoute,
  path: "pricing",
  head: () => staticPageHead("Pricing", "Transparent plans for individuals, teams, open source, and self-hosted deployments.", "/pricing"),
  component: lazyPages.PricingPage
});
const changelogRoute = createRoute({
  getParentRoute: () => publicAppRoute,
  path: "changelog",
  head: () => staticPageHead("Changelog", "Recent releases, performance improvements, and platform updates shipped on Gitslice.", "/changelog"),
  component: lazyPages.ChangelogPage
});
const statusRoute = createRoute({
  getParentRoute: () => publicAppRoute,
  path: "status",
  head: () => staticPageHead("Status", "Live health check and service status for Gitslice.", "/status"),
  component: lazyPages.StatusPage
});
const aboutRoute = createRoute({
  getParentRoute: () => publicAppRoute,
  path: "about",
  head: () => staticPageHead("About", "About Gitslice — Git-compatible source infrastructure built for parallel teams and agents.", "/about"),
  component: lazyPages.AboutPage
});
const privacyRoute = createRoute({
  getParentRoute: () => publicAppRoute,
  path: "privacy",
  head: () => staticPageHead("Privacy Policy", "Gitslice Privacy Policy.", "/privacy"),
  component: lazyPages.PrivacyPage
});
const termsRoute = createRoute({
  getParentRoute: () => publicAppRoute,
  path: "terms",
  head: () => staticPageHead("Terms of Service", "Gitslice Terms of Service.", "/terms"),
  component: lazyPages.TermsPage
});
const blogPostRoute = createRoute({
  getParentRoute: () => publicAppRoute,
  path: "blogs/$slug",
  // The post's Markdown is loaded before render, so the server sends the
  // whole article (each body is its own code-split chunk).
  loader: async ({ params }) => {
    const { loadPostMarkdown } = await import("./blog/postIndex");
    return { markdown: (await loadPostMarkdown(params.slug)) ?? null };
  },
  head: ({ params }) => blogPostHead(getPostMeta(params.slug)),
  component: lazyPages.BlogPostPage
});
const slicesRoute = createRoute({ getParentRoute: () => appRoute, path: "slices", head: () => noIndexHead("Slices"), component: lazyPages.HomePage });
const organizationCreateRoute = createRoute({ getParentRoute: () => appRoute, path: "organizations/new", head: () => noIndexHead("New organization"), component: lazyPages.NewOrganizationPage });
const sliceCreateRoute = createRoute({ getParentRoute: () => appRoute, path: "slices/new", validateSearch: validateSliceCreateSearch, head: () => noIndexHead("New slice"), component: lazyPages.SliceCreatePage });
const accountSecretsRoute = createRoute({ getParentRoute: () => appRoute, path: "accounts/$account/secrets", head: () => noIndexHead("Secrets"), component: lazyPages.AccountSecretsPage });
const runnerStatsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "runners/$daemonId",
  validateSearch: validateRunnerStatsSearch,
  head: () => noIndexHead("Runner stats"),
  component: lazyPages.RunnerStatsPage
});

const accountRoute = createRoute({
  getParentRoute: () => publicAppRoute,
  path: "accounts/$account",
  validateSearch: validateAccountSearch,
  loader: async ({ context, params }) => {
    if (!import.meta.env.SSR) return;
    try {
      const { createServerApiClient } = await import("../api/serverApi");
      const api = await createServerApiClient();
      await lookupOrNotFound(() => context.queryClient.ensureQueryData(accountProfileQuery(api, params.account)));
    } catch (error) {
      if (isNotFound(error)) throw error;
    }
  },
  notFoundComponent: AccountNotFound,
  head: ({ params }) => accountHead(params.account),
  component: lazyPages.AccountPage
});

function SliceRoutePending() {
  return (
    <section aria-label="Loading slice" className="mx-auto w-full max-w-[100rem]">
      <div className="space-y-4">
        <div className="h-8 w-56 animate-pulse rounded-md bg-slate-200 dark:bg-zinc-700" />
        <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
          <div className="h-4 w-3/4 animate-pulse rounded bg-slate-200 dark:bg-zinc-700" />
          <div className="mt-4 h-4 w-1/2 animate-pulse rounded bg-slate-200 dark:bg-zinc-700" />
          <div className="mt-4 h-4 w-2/3 animate-pulse rounded bg-slate-200 dark:bg-zinc-700" />
        </div>
      </div>
    </section>
  );
}

const sliceDetailRoute = createRoute({
  getParentRoute: () => publicAppRoute,
  path: "slices/$account/$slice",
  validateSearch: validateSliceDetailSearch,
  loaderDeps: ({ search }) => ({ path: search.path ?? "", at: search.at ?? "" }),
  loader: loadSliceDetail,
  pendingMs: 150,
  pendingComponent: SliceRoutePending,
  notFoundComponent: SliceNotFound,
  head: ({ loaderData, params }) =>
    loaderData?.social ? sliceHead(loaderData.social) : { meta: [{ title: `${params.account}/${params.slice} · Gitslice` }] },
  component: lazyPages.SliceDetailPage
});

const sliceIssuesRoute = createRoute({
  getParentRoute: () => publicAppRoute,
  path: "slices/$account/$slice/issues",
  validateSearch: validateSliceIssuesSearch,
  head: ({ params }) =>
    staticPageHead(
      `Issues · ${params.account}/${params.slice}`,
      `Browse open and closed issues for ${params.account}/${params.slice} on Gitslice.`,
      `/slices/${encodeURIComponent(params.account)}/${encodeURIComponent(params.slice)}/issues`
    ),
  component: lazyPages.SliceIssuesPage
});

const sliceIssueDetailRoute = createRoute({
  getParentRoute: () => publicAppRoute,
  path: "slices/$account/$slice/issues/$number",
  head: ({ params }) =>
    staticPageHead(
      `Issue #${params.number} · ${params.account}/${params.slice}`,
      `View issue #${params.number} in ${params.account}/${params.slice} on Gitslice.`,
      `/slices/${encodeURIComponent(params.account)}/${encodeURIComponent(params.slice)}/issues/${encodeURIComponent(params.number)}`
    ),
  component: lazyPages.SliceIssueDetailPage
});

const sliceReleasesRoute = createRoute({
  getParentRoute: () => publicAppRoute,
  path: "slices/$account/$slice/releases",
  validateSearch: validateSliceReleasesSearch,
  head: ({ params }) =>
    staticPageHead(
      `Releases · ${params.account}/${params.slice}`,
      `Download releases and view release notes for ${params.account}/${params.slice} on Gitslice.`,
      `/slices/${encodeURIComponent(params.account)}/${encodeURIComponent(params.slice)}/releases`
    ),
  component: lazyPages.SliceReleasesPage
});

const sliceSettingsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "slices/$account/$slice/settings",
  head: () => noIndexHead("Slice settings"),
  loader: async ({ context, params }) => {
    if (!import.meta.env.SSR || !params.account || !params.slice) return;
    try {
      const { createServerApiClient } = await import("../api/serverApi");
      const api = await createServerApiClient();
      await Promise.all([
        context.queryClient.ensureQueryData(sliceRefQuery(api, params.account, params.slice)),
        context.queryClient.ensureQueryData(globalRefQuery(api))
      ]);
    } catch {
      // The component keeps the existing client-side load/error behavior.
    }
  },
  component: lazyPages.SliceSettingsPage
});

const changesetsRoute = createRoute({
  getParentRoute: () => publicAppRoute,
  path: "changesets",
  validateSearch: validateChangesetsSearch,
  head: () =>
    staticPageHead(
      "Changesets",
      "Browse open and submitted changesets on Gitslice.",
      "/changesets",
      undefined,
      { robots: "noindex, follow" }
    ),
  loaderDeps: ({ search }) => ({ slice: search.slice, status: search.status, q: search.q }),
  loader: async ({ context, deps }) => {
    if (!import.meta.env.SSR) return;
    const sliceRef = parseSliceSearch(deps.slice);
    if (!sliceRef) return;
    try {
      const { createServerApiClient } = await import("../api/serverApi");
      await context.queryClient.prefetchInfiniteQuery(changesetsListQuery(await createServerApiClient(), sliceRef, parseStatusTab(deps.status), deps.q ?? ""));
    } catch {
      // The component keeps the existing client-side load/error behavior.
    }
  },
  component: lazyPages.ChangesetsPage
});

const changesetShortRoute = createRoute({
  getParentRoute: () => publicAppRoute,
  path: "cs/$id",
  validateSearch: validateChangesetDetailSearch,
  // Client-side patchset / diff search changes (?from=&to=&diff=&view=) are
  // handled reactively via TanStack Query inside ChangesetDetailPage; keep the
  // route loader SSR-only (and per-$id) so switching patchsets never triggers
  // a route reload or full-page refresh.
  shouldReload: false,
  loader: loadChangesetDetail,
  notFoundComponent: ChangesetNotFound,
  head: ({ loaderData, params }) =>
    loaderData?.social ? changesetHead(loaderData.social) : { meta: [{ title: `Changeset ${params.id} · Gitslice` }] },
  component: lazyPages.ChangesetDetailPage
});

const searchRoute = createRoute({
  getParentRoute: () => publicAppRoute,
  path: "search",
  validateSearch: validateSearchPageSearch,
  head: () =>
    staticPageHead(
      "Search",
      "Search source code across slices and accounts on Gitslice.",
      "/search",
      undefined,
      { robots: "noindex, nofollow" }
    ),
  component: lazyPages.SearchPage
});

const routeTree = rootRoute.addChildren([
  indexRoute, loginRoute, loginFlowRoute, agentLoginRoute, signupRoute, signupFlowRoute, cliLoginRoute,
  readSliceRoute, readSlicePathRoute,
  appRoute.addChildren([claimsRoute, invitationsRoute, notificationsRoute, slicesRoute, sliceCreateRoute, organizationCreateRoute, sliceSettingsRoute, accountSecretsRoute, runnerStatsRoute]),
  publicAppRoute.addChildren([
    docRoute.addChildren([docIndexRoute, docSectionRoute]), blogsRoute, blogPostRoute,
    securityRoute, pricingRoute, changelogRoute, statusRoute, aboutRoute, privacyRoute, termsRoute,
    accountRoute, sliceDetailRoute, sliceIssuesRoute, sliceIssueDetailRoute, sliceReleasesRoute, changesetsRoute, changesetShortRoute, searchRoute
  ])
]);

export function getRouter() {
  const queryClient = createQueryClient();
  let dehydratedQueryState: DehydratedState | undefined;
  let clientApi: ApiClient | undefined;
  const router = createRouter({
    routeTree,
    context: {
      getClientApi: () => clientApi,
      getDehydratedQueryState: () => dehydratedQueryState,
      queryClient,
      setClientApi: (next) => {
        clientApi = next;
      }
    },
    defaultErrorComponent: RouteErrorPage,
    defaultNotFoundComponent: PageNotFound,
    defaultPreload: "intent",
    defaultPreloadDelay: 0,
    defaultPreloadStaleTime: 0,
    scrollRestoration: true,
    dehydrate: () => {
      dehydratedQueryState = dehydrate(queryClient, { shouldDehydrateMutation: () => false });
      return { queryClient: stripUndefined(dehydratedQueryState) as never };
    },
    hydrate: (dehydrated) => {
      dehydratedQueryState = dehydrated?.queryClient as DehydratedState | undefined;
    }
  });
  if (typeof window !== "undefined") {
    router.subscribe("onBeforeNavigate", ({ toLocation }) => {
      setPendingNavigationHref(toLocation.href);
    });
    router.subscribe("onResolved", () => {
      setPendingNavigationHref(null);
    });
  }
  return router;
}

declare module "@tanstack/react-router" {
  interface Register { router: ReturnType<typeof getRouter>; }
}

declare module "@tanstack/react-start" {
  interface Register { ssr: true; router: ReturnType<typeof getRouter>; }
}
