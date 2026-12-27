import {
  createRoute,
  createRouter,
  isNotFound,
  isRedirect,
  lazyRouteComponent,
  redirect
} from "@tanstack/react-router";
import { dehydrate, type DehydratedState } from "@tanstack/react-query";

import type { GetAuthStatusResponse } from "../api/types";
import type { ApiClient } from "../api/useApi";
import {
  ACTIVE_ACCOUNT_KEY,
  accountHomeIsProfile,
  membershipFor,
  normalizeMemberships,
  readActiveAccountCookie
} from "../lib/accounts";
import { setPendingNavigationHref } from "../lib/chunkRecovery";
import { getPublicRuntimeConfig } from "../lib/runtimeConfig";
import { loadSliceSort, readSliceSortCookie, type SliceSort } from "../lib/sliceOrder";
import { parseSliceRef } from "../lib/sliceRoutes";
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
import { preloadDocSection } from "./doc/sectionLoaders";
import {
  ACCOUNT_SLICES_PAGE_SIZE,
  accountProfileQuery,
  accountSlicesKey,
  accountSlicesQuery
} from "../queries/accounts";
import { authStatusKey, authStatusQuery } from "../queries/auth";
import {
  accountWorkflowsCatalogQuery,
  automationRunQuery,
  folderDefinedAutomationsQuery
} from "../queries/automations";
import { changesetsListQuery } from "../queries/changesets";
import { checkRunQuery } from "../queries/checks";
import { issueCommentsQuery, issueDetailQuery, issuesListQuery } from "../queries/issues";
import { releasesListQuery } from "../queries/releases";
import { runnerStatsQuery, type RunnerStatsWindow } from "../queries/runners";
import { codeSearchQuery } from "../queries/search";
import { sliceGitMirrorQuery, sliceRefQuery } from "../queries/slices";
import { parseStatusTab } from "../lib/changesetFilters";
import { classifyRunId } from "../lib/checkStatus";
import { normalizeWorkflowId, workflowDefiningFolder } from "../lib/workflows";
import { appRoute, lookupOrNotFound, publicAppRoute } from "./layouts";
import { loadChangesetDetail } from "./loaders/changesetDetailLoader";
import { loadReaderPage } from "./loaders/readerLoader";
import { loadSliceDetail } from "./loaders/sliceDetailLoader";
import {
  raceWithBudget,
  SSR_AUTH_BUDGET_MS,
  SSR_INITIAL_BUDGET_MS
} from "./loaders/ssrBudget";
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
  ConnectGitHubPage: lazyRouteComponent(() => import("./ConnectGitHubPage"), "ConnectGitHubPage"),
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
  RunDetailPage: lazyRouteComponent(() => import("./RunDetailPage"), "RunDetailPage"),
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
  TermsPage: lazyRouteComponent(() => import("./TermsPage"), "TermsPage"),
  WorkflowDetailPage: lazyRouteComponent(() => import("./WorkflowDetailPage"), "WorkflowDetailPage")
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
    const { selfHosted } = getPublicRuntimeConfig();
    if (!import.meta.env.SSR) {
      const signedIn =
        typeof document !== "undefined" &&
        document.documentElement.getAttribute("data-signed-in") === "1";
      if (signedIn) {
        let activePref = "";
        try {
          activePref = window.localStorage.getItem(ACTIVE_ACCOUNT_KEY) ?? "";
        } catch {
          // Ignore storage errors.
        }
        if (!activePref && typeof document !== "undefined") {
          activePref = readActiveAccountCookie(document.cookie);
        }
        const authData = context.queryClient.getQueryData<GetAuthStatusResponse>(authStatusKey);
        if (authData) {
          const memberships = normalizeMemberships(authData.accounts ?? [], authData.memberships);
          const active = membershipFor(memberships, activePref) ?? memberships[0];
          if (active && accountHomeIsProfile(active.kind)) {
            void import("./AccountPage");
            throw redirect({
              to: "/accounts/$account",
              params: { account: active.account },
              replace: true
            });
          }
        }
        void import("./HomePage");
      } else if (!selfHosted) {
        void import("./LandingPage");
      }
      return;
    }
    try {
      const { createServerApiClient, isServerSignedIn } = await import("../api/serverApi");
      if (!(await isServerSignedIn())) {
        if (!selfHosted) {
          await import("./LandingPage");
        }
        return;
      }
      const { getRequestHeader } = await import("@tanstack/react-start/server");
      const activeCookie = readActiveAccountCookie(getRequestHeader("cookie") ?? "");
      const api = await createServerApiClient();
      const authWork = context.queryClient
        .ensureQueryData(authStatusQuery(api))
        .catch(() => undefined);
      const [authStatus] =
        (await raceWithBudget(
          Promise.all([authWork, activeCookie ? import("./AccountPage") : import("./HomePage")]),
          SSR_AUTH_BUDGET_MS
        )) ?? [];
      if (authStatus) {
        const memberships = normalizeMemberships(authStatus.accounts ?? [], authStatus.memberships);
        const active = membershipFor(memberships, activeCookie) ?? memberships[0];
        if (active && accountHomeIsProfile(active.kind)) {
          throw redirect({
            to: "/accounts/$account",
            params: { account: active.account },
            replace: true
          });
        }
      }
    } catch (error) {
      if (isRedirect(error)) throw error;
      // The component keeps the existing client-side load/error behavior.
    }
  },
  component: lazyPages.IndexPage
});

const claimsRoute = createRoute({ getParentRoute: () => publicAppRoute, path: "claims", head: () => noIndexHead("Agent claims"), component: lazyPages.ClaimsPage });
const invitationsRoute = createRoute({ getParentRoute: () => appRoute, path: "invitations", head: () => noIndexHead("Invitations"), component: lazyPages.InvitationsPage });
const notificationsRoute = createRoute({ getParentRoute: () => appRoute, path: "notifications", head: () => noIndexHead("Notifications"), component: lazyPages.NotificationsPage });

// Keep DocPage mounted across /doc and /doc/$section so the search input,
// mobile pill bar scroll position, and sidebar never remount, and preload the
// target section chunk (and doc metadata) in the child loader before commit.
const docRoute = createRoute({
  getParentRoute: () => publicAppRoute,
  path: "doc",
  component: lazyPages.DocPage
});
const docIndexRoute = createRoute({
  getParentRoute: () => docRoute,
  path: "/",
  loader: async () => {
    const [{ docPath, getDocSectionMeta }] = await Promise.all([
      import("./doc/docData"),
      preloadDocSection("start")
    ]);
    const meta = getDocSectionMeta("start");
    return {
      title: `${meta.seoTitle ?? meta.title} · Docs`,
      description: meta.description,
      path: docPath(meta.id)
    };
  },
  head: ({ loaderData }) =>
    loaderData
      ? staticPageHead(loaderData.title, loaderData.description, loaderData.path)
      : staticPageHead("Start Here · Docs", "Install gs, sign in, open your home slice, and land a first changeset.", "/doc"),
  component: () => null
});
const docSectionRoute = createRoute({
  getParentRoute: () => docRoute,
  path: "$section",
  loader: async ({ params }) => {
    const { docPath, getDocSectionMeta, normalizeSection } = await import("./doc/docData");
    const section = normalizeSection(params.section);
    await preloadDocSection(section);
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
    return {
      title: `${meta.seoTitle ?? meta.title} · Docs`,
      description: meta.description,
      path: docPath(section),
      structuredData
    };
  },
  head: ({ loaderData, params }) =>
    loaderData
      ? staticPageHead(
          loaderData.title,
          loaderData.description,
          loaderData.path,
          undefined,
          loaderData.structuredData ? { structuredData: loaderData.structuredData } : undefined
        )
      : staticPageHead("Docs", "Gitslice documentation.", `/doc/${params.section}`),
  component: () => null
});
const blogsRoute = createRoute({
  getParentRoute: () => publicAppRoute,
  path: "blogs",
  loader: async () => {
    const { blogPostIndex } = await import("./blog/postIndex");
    return { posts: blogPostIndex };
  },
  head: ({ loaderData }) => blogListHead(loaderData?.posts ?? []),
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
  // The post's pre-rendered HTML and raw Markdown live in its own lazy chunk so
  // the server sends the full article without bundling blog content globally.
  loader: async ({ params }) => {
    const { getPostMeta, loadPostBody } = await import("./blog/postIndex");
    const [post, body] = [getPostMeta(params.slug) ?? null, (await loadPostBody(params.slug)) ?? null];
    return {
      post,
      markdown: body?.markdown ?? null,
      html: body?.html ?? null
    };
  },
  head: ({ loaderData }) => blogPostHead(loaderData?.post ?? undefined),
  component: lazyPages.BlogPostPage
});
const slicesRoute = createRoute({ getParentRoute: () => appRoute, path: "slices", head: () => noIndexHead("Slices"), component: lazyPages.HomePage });
const organizationCreateRoute = createRoute({ getParentRoute: () => appRoute, path: "organizations/new", head: () => noIndexHead("New organization"), component: lazyPages.NewOrganizationPage });
const sliceCreateRoute = createRoute({ getParentRoute: () => appRoute, path: "slices/new", validateSearch: validateSliceCreateSearch, head: () => noIndexHead("New slice"), component: lazyPages.SliceCreatePage });
const accountSecretsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "accounts/$account/secrets",
  beforeLoad: ({ params }) => {
    if (params.account) {
      throw redirect({
        to: "/accounts/$account",
        params: { account: params.account },
        search: { tab: "secrets" },
        replace: true
      });
    }
  },
  head: () => noIndexHead("Secrets"),
  component: lazyPages.AccountSecretsPage
});
const runnerStatsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "runners/$daemonId",
  validateSearch: validateRunnerStatsSearch,
  loaderDeps: ({ search }) => ({ window: search.window }),
  loader: ({ context, deps, params }) => {
    if (import.meta.env.SSR || !params.daemonId) return;
    const clientApi = context.getClientApi?.();
    if (!clientApi) return;
    const window: RunnerStatsWindow =
      deps.window === "7d" || deps.window === "30d" ? deps.window : "24h";
    void context.queryClient.prefetchQuery(runnerStatsQuery(clientApi, params.daemonId, window));
  },
  head: () => noIndexHead("Runner stats"),
  component: lazyPages.RunnerStatsPage
});

const runDetailRoute = createRoute({
  getParentRoute: () => publicAppRoute,
  path: "runs/$runId",
  loader: async ({ context, params }) => {
    const runId = (params.runId ?? "").trim();
    if (!runId) return;
    const kind = classifyRunId(runId);
    if (!import.meta.env.SSR) {
      const clientApi = context.getClientApi?.();
      if (!clientApi) return;
      if (kind === "check") {
        void context.queryClient.prefetchQuery(checkRunQuery(clientApi, runId));
      } else {
        void context.queryClient.prefetchQuery(automationRunQuery(clientApi, runId));
      }
      return;
    }
    try {
      const { createServerApiClient } = await import("../api/serverApi");
      const api = await createServerApiClient();
      const work =
        kind === "check"
          ? context.queryClient.prefetchQuery(checkRunQuery(api, runId))
          : context.queryClient.prefetchQuery(automationRunQuery(api, runId));
      await raceWithBudget(work.catch(() => undefined), SSR_INITIAL_BUDGET_MS);
    } catch {
      // The component keeps client-side load/error handling.
    }
  },
  head: ({ params }) => noIndexHead(`Run ${params.runId}`),
  component: lazyPages.RunDetailPage
});

const accountRoute = createRoute({
  getParentRoute: () => publicAppRoute,
  path: "accounts/$account",
  validateSearch: validateAccountSearch,
  loader: async ({ context, params }) => {
    if (!import.meta.env.SSR) {
      const initialSort: SliceSort = loadSliceSort();
      const clientApi = context.getClientApi?.();
      if (clientApi && params.account) {
        const authData = context.queryClient.getQueryData<GetAuthStatusResponse>(authStatusKey);
        const cachedMemberships = authData
          ? normalizeMemberships(authData.accounts ?? [], authData.memberships)
          : [];
        const cachedRole = membershipFor(cachedMemberships, params.account)?.role ?? "";
        void context.queryClient.prefetchQuery(accountProfileQuery(clientApi, params.account));
        void context.queryClient.prefetchInfiniteQuery(
          accountSlicesQuery(clientApi, params.account, cachedRole, initialSort)
        );
      }
      return { initialSort };
    }
    let initialSort: SliceSort = "name";
    try {
      const { getRequestHeader } = await import("@tanstack/react-start/server");
      initialSort = readSliceSortCookie(getRequestHeader("cookie") ?? "");
      const { createServerApiClient, isServerSignedIn } = await import("../api/serverApi");
      const [api, signedIn] = await Promise.all([createServerApiClient(), isServerSignedIn()]);
      const profileWork = lookupOrNotFound(() =>
        context.queryClient.ensureQueryData(accountProfileQuery(api, params.account))
      );
      const authWork = signedIn
        ? context.queryClient.ensureQueryData(authStatusQuery(api)).catch(() => undefined)
        : Promise.resolve(undefined);
      const slicesWork = api
        .listSlices({
          account: params.account,
          cursor: "",
          pageSize: ACCOUNT_SLICES_PAGE_SIZE,
          sort: initialSort
        })
        .catch(() => undefined);
      const resolved = await raceWithBudget(
        Promise.all([profileWork, authWork, slicesWork]),
        SSR_INITIAL_BUDGET_MS
      );
      if (resolved === undefined) {
        void profileWork.catch(() => undefined);
      } else {
        const [, authStatus, firstPage] = resolved;
        if (firstPage) {
          const memberships = authStatus
            ? normalizeMemberships(authStatus.accounts ?? [], authStatus.memberships)
            : [];
          const resolvedRole = membershipFor(memberships, params.account)?.role ?? "";
          context.queryClient.setQueryData(
            accountSlicesKey(params.account, resolvedRole, initialSort),
            { pages: [firstPage], pageParams: [""] }
          );
        }
      }
    } catch (error) {
      if (isNotFound(error)) throw error;
    }
    return { initialSort };
  },
  notFoundComponent: AccountNotFound,
  head: ({ params }) => accountHead(params.account),
  component: lazyPages.AccountPage
});

const workflowDetailRoute = createRoute({
  getParentRoute: () => publicAppRoute,
  path: "accounts/$account/workflows/$",
  loader: async ({ context, params }) => {
    const account = (params.account ?? "").trim();
    const workflowId = normalizeWorkflowId(params._splat ?? "");
    if (!account || !workflowId) return;
    const definingFolder = workflowDefiningFolder(account, workflowId);
    if (!import.meta.env.SSR) {
      const clientApi = context.getClientApi?.();
      if (!clientApi) return;
      if (definingFolder) {
        void context.queryClient.prefetchQuery(
          folderDefinedAutomationsQuery(clientApi, definingFolder, true)
        );
      }
      void context.queryClient.prefetchQuery(accountWorkflowsCatalogQuery(clientApi, account, true));
      return;
    }
    try {
      const { createServerApiClient } = await import("../api/serverApi");
      const api = await createServerApiClient();
      const tasks: Promise<unknown>[] = [
        context.queryClient.prefetchQuery(accountWorkflowsCatalogQuery(api, account, true))
      ];
      if (definingFolder) {
        tasks.push(
          context.queryClient.prefetchQuery(folderDefinedAutomationsQuery(api, definingFolder, true))
        );
      }
      await raceWithBudget(Promise.all(tasks).catch(() => undefined), SSR_INITIAL_BUDGET_MS);
    } catch {
      // The component keeps client-side load/error handling.
    }
  },
  head: ({ params }) => {
    const wf = normalizeWorkflowId(params._splat ?? "");
    return noIndexHead(wf ? `${wf} · @${params.account}` : `Workflow · @${params.account}`);
  },
  component: lazyPages.WorkflowDetailPage
});

function RoutePending() {
  return (
    <section aria-label="Loading page" className="mx-auto w-full max-w-[100rem]">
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
  notFoundComponent: SliceNotFound,
  head: ({ loaderData, params }) =>
    loaderData?.social ? sliceHead(loaderData.social) : { meta: [{ title: `${params.account}/${params.slice} · Gitslice` }] },
  component: lazyPages.SliceDetailPage
});

const sliceIssuesRoute = createRoute({
  getParentRoute: () => publicAppRoute,
  path: "slices/$account/$slice/issues",
  validateSearch: validateSliceIssuesSearch,
  loaderDeps: ({ search }) => ({
    exact: search.exact,
    status: search.status,
    label: search.label,
    q: search.q
  }),
  loader: async ({ context, deps, params }) => {
    if (!params.account || !params.slice) return;
    const issuesTarget =
      params.slice === "home" && !deps.exact
        ? { account: params.account }
        : { account: params.account, slice: params.slice };
    const filters = { status: deps.status, label: deps.label, query: deps.q };
    if (!import.meta.env.SSR) {
      const clientApi = context.getClientApi?.();
      if (clientApi) {
        void context.queryClient.prefetchQuery(sliceRefQuery(clientApi, params.account, params.slice));
        void context.queryClient.prefetchQuery(issuesListQuery(clientApi, issuesTarget, filters));
      }
      return;
    }
    try {
      const { createServerApiClient } = await import("../api/serverApi");
      const api = await createServerApiClient();
      const work = Promise.all([
        context.queryClient.prefetchQuery(sliceRefQuery(api, params.account, params.slice)),
        context.queryClient.prefetchQuery(issuesListQuery(api, issuesTarget, filters))
      ]).catch(() => undefined);
      await raceWithBudget(work, SSR_INITIAL_BUDGET_MS);
    } catch {
      // The component keeps the existing client-side load/error behavior.
    }
  },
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
  loader: async ({ context, params }) => {
    if (!params.account || !params.slice) return;
    const issueNumber = /^\d+$/.test(params.number) ? Number(params.number) : Number.NaN;
    const validIssueNumber = Number.isSafeInteger(issueNumber) && issueNumber > 0;
    if (!import.meta.env.SSR) {
      const clientApi = context.getClientApi?.();
      if (clientApi) {
        void context.queryClient.prefetchQuery(sliceRefQuery(clientApi, params.account, params.slice));
        if (validIssueNumber) {
          void context.queryClient.prefetchQuery(
            issueDetailQuery(clientApi, params.account, params.slice, issueNumber)
          );
          void context.queryClient.prefetchQuery(
            issueCommentsQuery(clientApi, params.account, params.slice, issueNumber)
          );
        }
      }
      return;
    }
    try {
      const { createServerApiClient } = await import("../api/serverApi");
      const api = await createServerApiClient();
      const tasks: Promise<unknown>[] = [
        context.queryClient.prefetchQuery(sliceRefQuery(api, params.account, params.slice))
      ];
      if (validIssueNumber) {
        tasks.push(
          context.queryClient.prefetchQuery(
            issueDetailQuery(api, params.account, params.slice, issueNumber)
          ),
          context.queryClient.prefetchQuery(
            issueCommentsQuery(api, params.account, params.slice, issueNumber)
          )
        );
      }
      await raceWithBudget(Promise.all(tasks).catch(() => undefined), SSR_INITIAL_BUDGET_MS);
    } catch {
      // The component keeps the existing client-side load/error behavior.
    }
  },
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
  loaderDeps: ({ search }) => ({ view: search.view }),
  loader: async ({ context, deps, params }) => {
    if (!params.account || !params.slice) return;
    const sliceRef = { account: params.account, slice: params.slice };
    if (!import.meta.env.SSR) {
      const clientApi = context.getClientApi?.();
      if (clientApi) {
        void context.queryClient.prefetchQuery(sliceRefQuery(clientApi, params.account, params.slice));
        const signedIn =
          typeof document !== "undefined" &&
          document.documentElement.getAttribute("data-signed-in") === "1";
        if (!signedIn && deps.view !== "tags") {
          void context.queryClient.prefetchQuery(releasesListQuery(clientApi, sliceRef, false));
        }
      }
      return;
    }
    try {
      const { createServerApiClient, isServerSignedIn } = await import("../api/serverApi");
      const [api, signedIn] = await Promise.all([createServerApiClient(), isServerSignedIn()]);
      const tasks: Promise<unknown>[] = [
        context.queryClient.prefetchQuery(sliceRefQuery(api, params.account, params.slice))
      ];
      // Signed-in writers fetch with includeDrafts: true once slice permissions
      // resolve; anonymous visitors always fetch published releases only.
      if (!signedIn && deps.view !== "tags") {
        tasks.push(context.queryClient.prefetchQuery(releasesListQuery(api, sliceRef, false)));
      }
      await raceWithBudget(Promise.all(tasks).catch(() => undefined), SSR_INITIAL_BUDGET_MS);
    } catch {
      // The component keeps the existing client-side load/error behavior.
    }
  },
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
    if (!params.account || !params.slice) return;
    const sliceRef = { account: params.account, slice: params.slice };
    if (!import.meta.env.SSR) {
      const clientApi = context.getClientApi?.();
      if (clientApi) {
        void context.queryClient.prefetchQuery(sliceRefQuery(clientApi, params.account, params.slice));
        void context.queryClient.prefetchQuery(sliceGitMirrorQuery(clientApi, sliceRef));
      }
      return;
    }
    try {
      const { createServerApiClient, isServerSignedIn } = await import("../api/serverApi");
      if (!(await isServerSignedIn())) return;
      const api = await createServerApiClient();
      const work = Promise.all([
        context.queryClient.ensureQueryData(sliceRefQuery(api, params.account, params.slice)),
        context.queryClient.prefetchQuery(sliceGitMirrorQuery(api, sliceRef))
      ]).catch(() => undefined);
      await raceWithBudget(work, SSR_INITIAL_BUDGET_MS);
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
  loaderDeps: ({ search }) => ({
    slice: search.slice,
    account: search.account,
    exact: search.exact,
    status: search.status,
    q: search.q,
    author: search.author
  }),
  loader: async ({ context, deps }) => {
    const sliceRef = parseSliceSearch(deps.slice);
    const statusTab = parseStatusTab(deps.status);
    const typed = deps.q ?? "";
    const author = deps.author ?? "";
    const accountFilter = !sliceRef ? (deps.account ?? "").trim() : "";
    const target = sliceRef
      ? sliceRef.slice === "home" && !deps.exact
        ? { account: sliceRef.account }
        : sliceRef
      : accountFilter
        ? { account: accountFilter }
        : { allAccessible: true as const };
    if (!import.meta.env.SSR) {
      const clientApi = context.getClientApi?.();
      if (!clientApi) return;
      if (!sliceRef) {
        const signedIn =
          typeof document !== "undefined" &&
          document.documentElement.getAttribute("data-signed-in") === "1";
        if (!signedIn) return;
      }
      void context.queryClient.prefetchInfiniteQuery(
        changesetsListQuery(clientApi, target, statusTab, typed, author)
      );
      return;
    }
    try {
      const { createServerApiClient, isServerSignedIn } = await import("../api/serverApi");
      if (!sliceRef && !(await isServerSignedIn())) {
        return;
      }
      const work = context.queryClient
        .prefetchInfiniteQuery(
          changesetsListQuery(await createServerApiClient(), target, statusTab, typed, author)
        )
        .catch(() => undefined);
      await raceWithBudget(work, SSR_INITIAL_BUDGET_MS);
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
  loaderDeps: ({ search }) => ({
    q: search.q,
    slice: search.slice,
    account: search.account,
    path: search.path,
    glob: search.glob,
    regex: search.regex,
    case: search.case,
    ignored: search.ignored
  }),
  loader: async ({ context, deps }) => {
    if (!import.meta.env.SSR) return;
    const activeQuery = (deps.q ?? "").trim();
    if (!activeQuery) return;
    const parsedSlice = parseSliceRef(deps.slice);
    const activeAccount = parsedSlice ? "" : (deps.account ?? "").trim();
    try {
      const { createServerApiClient, isServerSignedIn } = await import("../api/serverApi");
      const signedIn = await isServerSignedIn();
      if (!parsedSlice && !activeAccount && !signedIn) return;
      const activePath = (deps.path ?? "").trim();
      const wirePathPrefix = activePath.startsWith("//") ? activePath.slice(1) : activePath;
      const activeGlob = (deps.glob ?? "").trim();
      const api = await createServerApiClient();
      const work = context.queryClient
        .prefetchQuery(
          codeSearchQuery(api, {
            query: activeQuery,
            ...(parsedSlice ? { slice: parsedSlice } : {}),
            ...(!parsedSlice && activeAccount ? { account: activeAccount } : {}),
            ...(wirePathPrefix ? { pathPrefix: wirePathPrefix } : {}),
            ...(activeGlob ? { glob: activeGlob } : {}),
            regex: Boolean(deps.regex),
            caseSensitive: Boolean(deps.case),
            includeIgnored: Boolean(deps.ignored),
            signedIn,
            maxResults: 100
          })
        )
        .catch(() => undefined);
      await raceWithBudget(work, SSR_INITIAL_BUDGET_MS);
    } catch {
      // The component keeps the existing client-side load/error behavior.
    }
  },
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

const connectGitHubRoute = createRoute({
  getParentRoute: () => publicAppRoute,
  path: "connect/github",
  head: () =>
    staticPageHead(
      "Connect GitHub · Gitslice",
      "Adopt Gitslice progressively with your existing GitHub repository: explore read-only, open GitHub pull requests from scoped slices, or sync natively.",
      "/connect/github"
    ),
  component: lazyPages.ConnectGitHubPage
});

const routeTree = rootRoute.addChildren([
  indexRoute, loginRoute, loginFlowRoute, agentLoginRoute, signupRoute, signupFlowRoute, cliLoginRoute,
  readSliceRoute, readSlicePathRoute,
  appRoute.addChildren([invitationsRoute, notificationsRoute, slicesRoute, sliceCreateRoute, organizationCreateRoute, sliceSettingsRoute, accountSecretsRoute, runnerStatsRoute]),
  publicAppRoute.addChildren([
    claimsRoute, docRoute.addChildren([docIndexRoute, docSectionRoute]), blogsRoute, blogPostRoute,
    securityRoute, pricingRoute, changelogRoute, statusRoute, aboutRoute, privacyRoute, termsRoute,
    connectGitHubRoute,
    accountRoute, workflowDetailRoute, sliceDetailRoute, sliceIssuesRoute, sliceIssueDetailRoute, sliceReleasesRoute, changesetsRoute, changesetShortRoute, runDetailRoute, searchRoute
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
    defaultPendingComponent: RoutePending,
    defaultPendingMs: 150,
    defaultPendingMinMs: 150,
    defaultPreload: "intent",
    defaultPreloadDelay: 50,
    defaultPreloadStaleTime: 30_000,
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
