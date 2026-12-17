import { useCallback, useEffect, useMemo } from "react";

import { afterPageLoad } from "../analytics/idle";
import { useAppAuth } from "../auth/AppAuthProvider";
import { getPublicRuntimeConfig } from "../lib/runtimeConfig";
import { isStaticPublicPath } from "../lib/staticPaths";
import type { GeneratedApi } from "./generated";
import { createLazyApiClient, loadApiClientModule } from "./lazyClient";

// Every unary and server-streaming RPC of the browser-facing gRPC services,
// with requests and responses typed directly from the generated protobufs.
export type ApiClient = GeneratedApi;

export function useApi(baseUrl?: string): ApiClient {
  const resolvedBaseUrl = baseUrl ?? getPublicRuntimeConfig().apiBaseUrl;
  const { getToken, initialSignedIn, isLoaded, isSignedIn } = useAppAuth();

  const getApiToken = useCallback(
    async () => (isLoaded && isSignedIn ? await getToken() : null),
    [getToken, isLoaded, isSignedIn]
  );

  // The client's code is not in the page's first script (./lazyClient). Warm it
  // after load on signed-in or API-backed routes; anonymous visits to static
  // marketing/docs/blog pages skip the 214 KB download unless an RPC is called.
  useEffect(() => {
    const pathname = typeof window !== "undefined" ? window.location.pathname : "";
    if (!isSignedIn && !initialSignedIn && pathname && isStaticPublicPath(pathname)) {
      return;
    }
    void afterPageLoad()
      .then(loadApiClientModule)
      .catch(() => undefined);
  }, [initialSignedIn, isSignedIn]);

  return useMemo(
    () => createLazyApiClient({ getToken: getApiToken, baseUrl: resolvedBaseUrl }),
    [resolvedBaseUrl, getApiToken]
  );
}
