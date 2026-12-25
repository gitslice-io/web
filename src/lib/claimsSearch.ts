import type { OwnedAgent, PendingClaim } from "../api/types";

export interface ClaimsSearchContext {
  agent?: string;
  claim?: string;
}

const CLAIM_HINT_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/;

function cleanHint(raw: string | null | undefined): string | undefined {
  if (!raw) {
    return undefined;
  }
  const trimmed = raw.trim();
  if (!CLAIM_HINT_RE.test(trimmed)) {
    return undefined;
  }
  return trimmed;
}

export function parseClaimsSearch(search: string): ClaimsSearchContext {
  if (!search) {
    return {};
  }
  const params = new URLSearchParams(search);
  // A handle is only a fallback for old links that predate claim IDs.
  if (params.has("claim")) {
    const claim = cleanHint(params.get("claim"));
    return claim ? { claim } : {};
  }
  const agent = cleanHint(params.get("agent"));
  return agent ? { agent } : {};
}

export function hasLegacyEmailParam(search: string): boolean {
  if (!search) {
    return false;
  }
  const params = new URLSearchParams(search);
  for (const key of params.keys()) {
    if (key.trim().toLowerCase() === "email") {
      return true;
    }
  }
  return false;
}

export function buildClaimsPath(ctx: ClaimsSearchContext): string {
  const params = new URLSearchParams();
  if (ctx.claim) {
    params.set("claim", ctx.claim);
  } else if (ctx.agent) {
    params.set("agent", ctx.agent);
  }
  const qs = params.toString();
  return qs ? `/claims?${qs}` : "/claims";
}

export function claimHintLabel(ctx: ClaimsSearchContext | undefined): string | undefined {
  return ctx?.claim || ctx?.agent || undefined;
}

function matchesClaim(ctx: ClaimsSearchContext, item: PendingClaim | OwnedAgent): boolean {
  if (ctx.claim) {
    return item.agentSubjectId?.trim() === ctx.claim.trim();
  }
  const handle = ctx.agent?.trim().toLowerCase();
  return Boolean(handle && item.account?.trim().toLowerCase() === handle);
}

export function claimMatchesPending(
  ctx: ClaimsSearchContext | undefined,
  claims: readonly PendingClaim[] | undefined
): boolean {
  return Boolean(ctx && claims?.some((item) => matchesClaim(ctx, item)));
}

export function findOwnedMatchingClaim(
  ctx: ClaimsSearchContext | undefined,
  agents: readonly OwnedAgent[] | undefined
): OwnedAgent | undefined {
  return ctx && agents?.find((item) => matchesClaim(ctx, item));
}
