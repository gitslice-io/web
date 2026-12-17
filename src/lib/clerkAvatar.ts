// Remembers the signed-in Clerk user's avatar URL in a tiny SameSite=Lax cookie
// scoped to their Clerk userId so SSR and initial client hydration paint the
// user's real profile picture immediately instead of a blank circle while
// Clerk's UI bundle and UserButton mount.

export const CLERK_AVATAR_COOKIE = "gs_clerk_avatar";

const MAX_COOKIE_VALUE_LENGTH = 900;
const COOKIE_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;
const ALLOWED_HOSTS = new Set(["img.clerk.com", "images.clerk.dev"]);

export function normalizeClerkAvatarUrl(rawUrl: string | null | undefined): string | null {
  if (typeof rawUrl !== "string") {
    return null;
  }
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 768) {
    return null;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" || !ALLOWED_HOSTS.has(parsed.hostname)) {
    return null;
  }
  if (parsed.username || parsed.password) {
    return null;
  }
  if (parsed.hostname === "img.clerk.com" && !parsed.search) {
    parsed.searchParams.set("width", "80");
    parsed.searchParams.set("height", "80");
    parsed.searchParams.set("fit", "crop");
    parsed.searchParams.set("quality", "80");
  }
  const normalized = parsed.toString();
  return normalized.length <= 768 ? normalized : null;
}

export function readClerkAvatarCookie(cookieHeader: string, expectedUserId: string): string | null {
  const targetUser = expectedUserId.trim();
  if (!targetUser || !cookieHeader) {
    return null;
  }
  for (const part of cookieHeader.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0) {
      continue;
    }
    const name = part.slice(0, separator).trim();
    if (name !== CLERK_AVATAR_COOKIE) {
      continue;
    }
    const rawValue = part.slice(separator + 1).trim();
    if (!rawValue || rawValue.length > MAX_COOKIE_VALUE_LENGTH) {
      return null;
    }
    const pipe = rawValue.indexOf("|");
    if (pipe <= 0) {
      return null;
    }
    try {
      const cookieUserId = decodeURIComponent(rawValue.slice(0, pipe));
      if (cookieUserId !== targetUser) {
        return null;
      }
      const cookieUrl = decodeURIComponent(rawValue.slice(pipe + 1));
      return normalizeClerkAvatarUrl(cookieUrl);
    } catch {
      return null;
    }
  }
  return null;
}

export function rememberClerkAvatarCookie(userId: string, rawUrl: string | null | undefined): void {
  if (typeof document === "undefined") {
    return;
  }
  const uid = userId.trim();
  const normalized = normalizeClerkAvatarUrl(rawUrl);
  if (!uid || !normalized) {
    return;
  }
  const encoded = `${encodeURIComponent(uid)}|${encodeURIComponent(normalized)}`;
  if (encoded.length > MAX_COOKIE_VALUE_LENGTH) {
    return;
  }
  const secure = typeof window !== "undefined" && window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${CLERK_AVATAR_COOKIE}=${encoded}; Path=/; Max-Age=${COOKIE_MAX_AGE_SECONDS}; SameSite=Lax${secure}`;
}

export function clearClerkAvatarCookie(): void {
  if (typeof document === "undefined") {
    return;
  }
  const secure = typeof window !== "undefined" && window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${CLERK_AVATAR_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax${secure}`;
}
