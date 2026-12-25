export interface ClaimsSearchContext {
  agent?: string;
  email?: string;
}

const CONTROL_CHARS_RE = /[\x00-\x1f\x7f]/;
const AGENT_HANDLE_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/;

function cleanEmailHint(raw: string | null | undefined): string | undefined {
  if (!raw) {
    return undefined;
  }
  const trimmed = raw.trim();
  if (
    trimmed.length === 0 ||
    trimmed.length > 254 ||
    CONTROL_CHARS_RE.test(trimmed) ||
    /\s/.test(trimmed)
  ) {
    return undefined;
  }
  const at = trimmed.indexOf("@");
  if (at <= 0 || at !== trimmed.lastIndexOf("@") || at === trimmed.length - 1) {
    return undefined;
  }
  return trimmed;
}

function cleanAgentHint(raw: string | null | undefined): string | undefined {
  if (!raw) {
    return undefined;
  }
  const trimmed = raw.trim();
  if (!AGENT_HANDLE_RE.test(trimmed)) {
    return undefined;
  }
  return trimmed;
}

export function parseClaimsSearch(search: string): ClaimsSearchContext {
  if (!search) {
    return {};
  }
  const params = new URLSearchParams(search);
  const email = cleanEmailHint(params.get("email"));
  const agent = cleanAgentHint(params.get("agent"));
  return {
    ...(agent ? { agent } : {}),
    ...(email ? { email } : {})
  };
}

export function buildClaimsPath(ctx: ClaimsSearchContext): string {
  const params = new URLSearchParams();
  if (ctx.agent) {
    params.set("agent", ctx.agent);
  }
  if (ctx.email) {
    params.set("email", ctx.email);
  }
  const qs = params.toString();
  return qs ? `/claims?${qs}` : "/claims";
}

export function emailMatchesVerified(
  expectedEmail: string | undefined,
  verifiedEmails: readonly string[] | undefined
): boolean {
  if (!expectedEmail || !verifiedEmails || verifiedEmails.length === 0) {
    return false;
  }
  const needle = expectedEmail.trim().toLowerCase();
  return verifiedEmails.some((email) => email.trim().toLowerCase() === needle);
}
