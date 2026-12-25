import type { CaptureResult, PostHogConfig, Properties } from "posthog-js";

import { AnalyticsEvents, AnalyticsProps } from "./events";
import { afterPageLoad } from "./idle";

type PostHogModule = typeof import("posthog-js");
type PostHogClient = PostHogModule["default"];
type AnalyticsPropName =
  (typeof AnalyticsProps)[keyof typeof AnalyticsProps];

const SENSITIVE_ANALYTICS_QUERY_KEYS = new Set([
  "access_token",
  "api_key",
  "apikey",
  "claim",
  "code",
  "email",
  "id_token",
  "key",
  "refresh_token",
  "secret",
  "state",
  "token",
]);

const ANALYTICS_URL_PROPERTIES = [
  "$current_url",
  "$initial_current_url",
  "$initial_referrer",
  "$prev_pageview_last_url",
  "$referrer",
] as const;

export function sanitizeAnalyticsUrl(raw: string, baseOrigin?: string): string {
  if (!raw || raw === "$direct") {
    return raw;
  }
  try {
    const url = baseOrigin ? new URL(raw, baseOrigin) : new URL(raw);
    for (const key of Array.from(url.searchParams.keys())) {
      const lower = key.trim().toLowerCase();
      if (
        SENSITIVE_ANALYTICS_QUERY_KEYS.has(lower) ||
        lower.includes("email") ||
        lower.includes("token") ||
        lower.includes("secret") ||
        lower.endsWith("_key")
      ) {
        url.searchParams.delete(key);
      }
    }
    url.hash = "";
    return url.toString();
  } catch {
    return raw;
  }
}

function sanitizeUrlRecord(record: Record<string, unknown>, baseOrigin?: string): Record<string, unknown> {
  let changed = false;
  const next: Record<string, unknown> = { ...record };
  for (const prop of ANALYTICS_URL_PROPERTIES) {
    const value = next[prop];
    if (typeof value === "string" && value.length > 0) {
      const sanitized = sanitizeAnalyticsUrl(value, baseOrigin);
      if (sanitized !== value) {
        next[prop] = sanitized;
        changed = true;
      }
    }
  }
  return changed ? next : record;
}

// The SDK puts person updates on the event for identify and inside properties
// for other captures. Avoid modifying records that the SDK may reuse.
function sanitizePersonUrls<T extends CaptureResult | Properties>(
  record: T,
  baseOrigin?: string,
): T {
  let next = record;
  for (const key of ["$set", "$set_once"] as const) {
    const nested = record[key];
    if (nested && typeof nested === "object" && !Array.isArray(nested)) {
      const sanitized = sanitizeUrlRecord(nested, baseOrigin);
      if (sanitized !== nested) {
        next = { ...next, [key]: sanitized };
      }
    }
  }
  return next;
}

export function sanitizeAnalyticsEvent(
  event: CaptureResult | null,
  baseOrigin?: string,
): CaptureResult | null {
  if (!event) {
    return null;
  }
  const next = sanitizePersonUrls(event, baseOrigin);
  if (!event.properties || typeof event.properties !== "object") {
    return next;
  }
  const properties = sanitizePersonUrls(sanitizeUrlRecord(event.properties, baseOrigin), baseOrigin);
  return properties === event.properties ? next : { ...next, properties };
}

export type WebAnalyticsEventName =
  | typeof AnalyticsEvents.sliceViewed
  | typeof AnalyticsEvents.installCmdCopied
  | typeof AnalyticsEvents.docCtaClicked
  | typeof AnalyticsEvents.mobileCtaClicked;
export type AnalyticsCaptureProperties = Partial<
  Record<AnalyticsPropName, string | number | boolean | null | undefined>
>;
export type AnalyticsUserProperties = Record<
  string,
  string | number | boolean | null | undefined
>;

const env = import.meta.env as Record<string, string | undefined>;
const posthogKey = env.VITE_POSTHOG_KEY;
const posthogHost = env.VITE_POSTHOG_HOST;
// Deployment environment, set per build by deploy.sh (staging|production);
// defaults to "development" for local builds.
const posthogEnvironment = env.VITE_POSTHOG_ENV || "development";

let posthogModulePromise: Promise<PostHogModule> | undefined;
let pageLoaded: Promise<void> | undefined;
let initialized = false;
let originalDistinctIdForAlias: string | undefined;
let lastAliasKey: string | undefined;

function isPostHogEnabled() {
  return (
    !import.meta.env.SSR && typeof window !== "undefined" && Boolean(posthogKey)
  );
}

async function loadPostHog(): Promise<PostHogClient | undefined> {
  if (!isPostHogEnabled()) {
    return undefined;
  }

  const key = posthogKey;
  if (!key) {
    return undefined;
  }

  try {
    // Not before the page itself has loaded (see afterPageLoad).
    await (pageLoaded ??= afterPageLoad());
    posthogModulePromise ??= import("posthog-js");
    const { default: posthog } = await posthogModulePromise;

    if (!initialized) {
      const config: Partial<PostHogConfig> = {
        // We drive $pageview manually from the router (capture_pageview off),
        // but $pageleave defaults to "if_capture_pageview" and would be
        // disabled too — keep it on so bounce rate / session duration stay
        // accurate. PostHog captures $pageleave itself on unload/visibility.
        before_send: (event) =>
          sanitizeAnalyticsEvent(
            event,
            typeof window !== "undefined" ? window.location.origin : undefined,
          ),
        capture_pageview: false,
        capture_pageleave: true,
        capture_exceptions: true,
        person_profiles: "identified_only",
      };

      if (posthogHost) {
        config.api_host = posthogHost;
      }

      posthog.init(key, config);
      // Attach the environment to every event (including $pageview) so one
      // PostHog project can serve staging and production.
      posthog.register({ [AnalyticsProps.environment]: posthogEnvironment });
      initialized = true;
    }

    return posthog;
  } catch {
    return undefined;
  }
}

function withPostHog(callback: (posthog: PostHogClient) => void) {
  if (!isPostHogEnabled()) {
    return;
  }

  void loadPostHog()
    .then((posthog) => {
      if (!posthog) {
        return;
      }

      try {
        callback(posthog);
      } catch {
        // Analytics must never break rendering or navigation.
      }
    })
    .catch(() => undefined);
}

export function initPostHog() {
  void loadPostHog();
}

export function capture(
  event: WebAnalyticsEventName,
  props?: AnalyticsCaptureProperties,
) {
  withPostHog((posthog) => {
    posthog.capture(event, props as Properties | undefined);
  });
}

export function capturePageview(path: string) {
  withPostHog((posthog) => {
    const rawPath = path || window.location.pathname;
    const sanitizedUrl = sanitizeAnalyticsUrl(rawPath, window.location.origin);
    const parsed = new URL(sanitizedUrl, window.location.origin);

    posthog.capture("$pageview", {
      $current_url: sanitizedUrl,
      $pathname: parsed.pathname,
    });
  });
}

export function identifyUser(id: string, props?: AnalyticsUserProperties) {
  if (!id) {
    return;
  }

  withPostHog((posthog) => {
    const currentDistinctId = posthog.get_distinct_id();
    if (currentDistinctId && currentDistinctId !== id) {
      originalDistinctIdForAlias = currentDistinctId;
    }

    posthog.identify(id, props as Properties | undefined);
  });
}

export function aliasUser(id: string) {
  if (!id) {
    return;
  }

  withPostHog((posthog) => {
    const originalDistinctId = originalDistinctIdForAlias;
    const aliasKey = `${originalDistinctId ?? "current"}->${id}`;
    if (lastAliasKey === aliasKey) {
      return;
    }

    if (originalDistinctId && originalDistinctId !== id) {
      posthog.alias(id, originalDistinctId);
      originalDistinctIdForAlias = undefined;
    } else {
      posthog.alias(id);
    }

    lastAliasKey = aliasKey;
  });
}

export function resetUser() {
  withPostHog((posthog) => {
    posthog.reset();
    originalDistinctIdForAlias = undefined;
    lastAliasKey = undefined;
  });
}
