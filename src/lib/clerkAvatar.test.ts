import { describe, expect, it } from "vitest";

import {
  CLERK_AVATAR_COOKIE,
  normalizeClerkAvatarUrl,
  readClerkAvatarCookie
} from "./clerkAvatar";

describe("clerkAvatar", () => {
  it("normalizes allowlisted Clerk image URLs and adds 80px resize params for img.clerk.com", () => {
    expect(normalizeClerkAvatarUrl("https://img.clerk.com/eyJ0eXBlIjoicHJveHkifQ")).toBe(
      "https://img.clerk.com/eyJ0eXBlIjoicHJveHkifQ?width=80&height=80&fit=crop&quality=80"
    );
    expect(normalizeClerkAvatarUrl("https://images.clerk.dev/oauth_google/img_123")).toBe(
      "https://images.clerk.dev/oauth_google/img_123"
    );
  });

  it("rejects non-HTTPS or non-Clerk hosts", () => {
    expect(normalizeClerkAvatarUrl("http://img.clerk.com/abc")).toBeNull();
    expect(normalizeClerkAvatarUrl("https://evil.example.com/avatar.png")).toBeNull();
    expect(normalizeClerkAvatarUrl("javascript:alert(1)")).toBeNull();
    expect(normalizeClerkAvatarUrl("https://user:pass@img.clerk.com/abc")).toBeNull();
  });

  it("reads the avatar URL only when the cookie userId matches the authenticated session", () => {
    const url = "https://img.clerk.com/eyJ0eXBlIjoicHJveHkifQ?width=80&height=80&fit=crop&quality=80";
    const header = `theme=light; ${CLERK_AVATAR_COOKIE}=${encodeURIComponent("user_123")}|${encodeURIComponent(url)}`;

    expect(readClerkAvatarCookie(header, "user_123")).toBe(url);
    expect(readClerkAvatarCookie(header, "user_other")).toBeNull();
    expect(readClerkAvatarCookie(header, "")).toBeNull();
  });

  it("ignores malformed or untrusted cookie values", () => {
    const bad = `${CLERK_AVATAR_COOKIE}=user_123|${encodeURIComponent("https://evil.example.com/x.png")}`;
    expect(readClerkAvatarCookie(bad, "user_123")).toBeNull();
    expect(readClerkAvatarCookie(`${CLERK_AVATAR_COOKIE}=%ZZ|bad`, "user_123")).toBeNull();
  });
});
