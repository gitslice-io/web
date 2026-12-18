import type { AccountMembership } from "../api/types";

// The viewer's place in an account, as the auth status reports it.
export interface Membership {
  account: string;
  // personal (the viewer's own), organization, or agent (an agent they claimed).
  kind: string;
  // owner, admin, writer, member, contributor or reader; "" when the server did not say.
  role: string;
}

export function normalizeMemberships(accounts: string[], memberships: AccountMembership[] | undefined): Membership[] {
  if (memberships && memberships.length > 0) {
    return memberships
      .filter((m) => m.account)
      .map((m) => ({ account: m.account ?? "", kind: m.kind ?? "", role: (m.role ?? "").toLowerCase() }));
  }
  // An older server lists only the names; the first is the personal account.
  return accounts.map((account, index) => ({ account, kind: index === 0 ? "personal" : "", role: "" }));
}

export function membershipFor(memberships: readonly Membership[] | undefined, account: string | undefined) {
  if (!memberships || memberships.length === 0) {
    return undefined;
  }
  const wanted = (account ?? "").trim().toLowerCase();
  if (!wanted) {
    return undefined;
  }
  return memberships.find((m) => m.account.toLowerCase() === wanted);
}

// Role hierarchy aligned with internal/authz/authz.go (design/36 §1).
export function roleTier(role: string | undefined): number {
  switch ((role ?? "").trim().toLowerCase()) {
    case "owner":
      return 5;
    case "admin":
      return 4;
    case "writer":
    case "member":
      return 3;
    case "contributor":
      return 2;
    case "reader":
      return 1;
    default:
      return 0;
  }
}

function accountRoleRank(role: string): number {
  switch (role) {
    case "owner":
      return 0;
    case "admin":
      return 1;
    case "writer":
      return 2;
    case "member":
      return 3;
    case "contributor":
      return 4;
    case "reader":
      return 5;
    default:
      return 6;
  }
}

export function higherRole(a: string | undefined, b: string | undefined): string {
  const normA = (a ?? "").trim().toLowerCase();
  const normB = (b ?? "").trim().toLowerCase();
  const tierA = roleTier(normA);
  const tierB = roleTier(normB);
  if (tierA === 0 && tierB === 0) {
    return "";
  }
  if (tierA !== tierB) {
    return tierA > tierB ? normA : normB;
  }
  return accountRoleRank(normB) < accountRoleRank(normA) ? normB : normA;
}

export function roleAllowsPropose(role: string | undefined): boolean {
  return roleTier(role) >= 2;
}

export function roleAllowsSubmit(role: string | undefined): boolean {
  return roleTier(role) >= 3;
}

export function roleAllowsReview(role: string | undefined): boolean {
  return roleTier(role) >= 3;
}

export function roleAllowsAdmin(role: string | undefined): boolean {
  return roleTier(role) >= 4;
}

// The same rules as the server (internal/authz): who may propose changesets,
// who may submit/review changesets, and who may administer slices/settings.
// A membership whose role an older server did not report is given the benefit
// of the doubt; the server still decides.
export function canPropose(membership: Membership | undefined): boolean {
  return Boolean(membership && (membership.role === "" || roleAllowsPropose(membership.role)));
}

export function canSubmit(membership: Membership | undefined): boolean {
  return Boolean(membership && (membership.role === "" || roleAllowsSubmit(membership.role)));
}

export function canReview(membership: Membership | undefined): boolean {
  return Boolean(membership && (membership.role === "" || roleAllowsReview(membership.role)));
}

export function canWrite(membership: Membership | undefined): boolean {
  return canSubmit(membership);
}

export function canAdmin(membership: Membership | undefined): boolean {
  return Boolean(membership && (membership.role === "" || roleAllowsAdmin(membership.role)));
}

export function kindLabel(kind: string) {
  switch (kind) {
    case "personal":
      return "Personal";
    case "organization":
      return "Organization";
    case "agent":
      return "Agent";
    default:
      return "Account";
  }
}

export const ACTIVE_ACCOUNT_KEY = "gitslice.activeAccount";
export const ACTIVE_ACCOUNT_COOKIE = "gs_active_account";

const SAFE_ACCOUNT_COOKIE_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;

export function readActiveAccountCookie(cookieHeader?: string | null): string {
  if (!cookieHeader) {
    return "";
  }
  for (const part of cookieHeader.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) {
      continue;
    }
    if (part.slice(0, eq).trim() !== ACTIVE_ACCOUNT_COOKIE) {
      continue;
    }
    const raw = part.slice(eq + 1).trim();
    return SAFE_ACCOUNT_COOKIE_RE.test(raw) ? raw : "";
  }
  return "";
}

export function writeActiveAccountCookie(account: string) {
  try {
    if (typeof document === "undefined") {
      return;
    }
    const trimmed = account.trim();
    if (!SAFE_ACCOUNT_COOKIE_RE.test(trimmed)) {
      clearActiveAccountCookie();
      return;
    }
    document.cookie = `${ACTIVE_ACCOUNT_COOKIE}=${trimmed}; Path=/; Max-Age=31536000; SameSite=Lax`;
  } catch {
    // Ignore cookie write errors in restricted contexts.
  }
}

export function clearActiveAccountCookie() {
  try {
    if (typeof document !== "undefined") {
      document.cookie = `${ACTIVE_ACCOUNT_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`;
    }
  } catch {
    // Ignore cookie write errors in restricted contexts.
  }
}

// accountHomeIsProfile says whether an account's Home is its profile page:
// non-personal accounts (organizations and agents) route directly to their
// profile page.
export function accountHomeIsProfile(kind: string) {
  return kind !== "personal";
}
