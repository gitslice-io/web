export const CLI_LOGIN_SEARCH_STORAGE_KEY = "gitslice.cliLogin.search";

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

/**
 * Accepts only plain HTTP loopback URLs used by local CLI callback listeners.
 * Any external, credentialed, or non-HTTP URL is rejected so /cli-login cannot
 * be abused to exfiltrate session tokens or act as an open redirect.
 */
export function safeCliCallbackUrl(raw: string | null | undefined): string | null {
  if (!raw) {
    return null;
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:") {
    return null;
  }
  if (parsed.username !== "" || parsed.password !== "") {
    return null;
  }
  if (!LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) {
    return null;
  }
  if (parsed.search !== "" || parsed.hash !== "") {
    return null;
  }
  return parsed.toString();
}

export function buildCliCallbackRedirectUrl(
  callbackUrl: string,
  state: string,
  token: string
): string | null {
  const safeCallback = safeCliCallbackUrl(callbackUrl);
  if (!safeCallback) {
    return null;
  }
  const redirectUrl = new URL(safeCallback);
  redirectUrl.searchParams.set("state", state);
  redirectUrl.searchParams.set("token", token);
  return redirectUrl.toString();
}
