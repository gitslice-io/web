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
  const claim = cleanHint(params.get("claim"));
  const agent = cleanHint(params.get("agent"));
  return {
    ...(agent ? { agent } : {}),
    ...(claim ? { claim } : {})
  };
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
  }
  if (ctx.agent) {
    params.set("agent", ctx.agent);
  }
  const qs = params.toString();
  return qs ? `/claims?${qs}` : "/claims";
}

export function claimHintLabel(ctx: ClaimsSearchContext | undefined): string | undefined {
  if (!ctx) {
    return undefined;
  }
  return ctx.agent || ctx.claim || undefined;
}

export function claimMatchesPending(
  ctx: ClaimsSearchContext | undefined,
  claims: readonly PendingClaim[] | undefined
): boolean {
  if (!ctx || (!ctx.claim && !ctx.agent) || !claims || claims.length === 0) {
    return false;
  }
  const claimId = ctx.claim?.trim();
  const agentHandle = ctx.agent?.trim().toLowerCase();
  return claims.some((item) => {
    if (claimId && item.agentSubjectId?.trim() === claimId) {
      return true;
    }
    if (agentHandle && item.account?.trim().toLowerCase() === agentHandle) {
      return true;
    }
    return false;
  });
}

export function findOwnedMatchingClaim(
  ctx: ClaimsSearchContext | undefined,
  agents: readonly OwnedAgent[] | undefined
): OwnedAgent | undefined {
  if (!ctx || (!ctx.claim && !ctx.agent) || !agents || agents.length === 0) {
    return undefined;
  }
  const claimId = ctx.claim?.trim();
  const agentHandle = ctx.agent?.trim().toLowerCase();
  return agents.find((item) => {
    if (claimId && item.agentSubjectId?.trim() === claimId) {
      return true;
    }
    if (agentHandle && item.account?.trim().toLowerCase() === agentHandle) {
      return true;
    }
    return false;
  });
}
