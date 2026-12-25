import { describe, expect, it } from "vitest";

import {
  buildClaimsPath,
  claimHintLabel,
  claimMatchesPending,
  findOwnedMatchingClaim,
  hasLegacyEmailParam,
  parseClaimsSearch
} from "./claimsSearch";

describe("claimsSearch", () => {
  it("parses opaque claim and legacy agent hints while ignoring email and malformed values", () => {
    expect(
      parseClaimsSearch("?claim=agent_282d818448a51588&email=ewong2823%40gmail.com")
    ).toEqual({
      claim: "agent_282d818448a51588"
    });

    expect(parseClaimsSearch("?agent=agent-devbox-c74a87")).toEqual({
      agent: "agent-devbox-c74a87"
    });

    expect(parseClaimsSearch("?claim=../bad&agent=bad/name")).toEqual({});
    expect(parseClaimsSearch("?claim=../bad&agent=old-bot")).toEqual({});
    expect(parseClaimsSearch("?agent=old-bot&claim=agent_2")).toEqual({ claim: "agent_2" });
    expect(parseClaimsSearch("")).toEqual({});
  });

  it("detects legacy email query parameters for address-bar stripping", () => {
    expect(hasLegacyEmailParam("?email=owner@example.com&claim=agent_1")).toBe(true);
    expect(hasLegacyEmailParam("?claim=agent_1")).toBe(false);
    expect(hasLegacyEmailParam("")).toBe(false);
  });

  it("builds stable /claims return paths without email", () => {
    expect(buildClaimsPath({})).toBe("/claims");
    expect(buildClaimsPath({ claim: "agent_123" })).toBe("/claims?claim=agent_123");
    expect(buildClaimsPath({ agent: "bot-1", claim: "agent_123" })).toBe(
      "/claims?claim=agent_123"
    );
    expect(claimHintLabel({ claim: "agent_123" })).toBe("agent_123");
    expect(claimHintLabel({ agent: "bot-1", claim: "agent_123" })).toBe("agent_123");
  });

  it("never substitutes a legacy handle for an explicit claim ID", () => {
    const hint = { claim: "agent_2", agent: "old-bot" };
    const stale = { agentSubjectId: "agent_1", account: "old-bot" };
    const target = { agentSubjectId: "agent_2", account: "new-bot" };
    expect(claimMatchesPending(hint, [stale])).toBe(false);
    expect(claimMatchesPending(hint, [target])).toBe(true);
    expect(findOwnedMatchingClaim(hint, [stale])).toBeUndefined();
    expect(findOwnedMatchingClaim(hint, [stale, target])).toBe(target);
  });

  it("matches hints against pending claims and already-owned agents", () => {
    const pending = [
      { agentSubjectId: "agent_1", account: "bot-one" },
      { agentSubjectId: "agent_2", account: "bot-two" }
    ];
    expect(claimMatchesPending({ claim: "agent_2" }, pending)).toBe(true);
    expect(claimMatchesPending({ agent: "BOT-ONE" }, pending)).toBe(true);
    expect(claimMatchesPending({ claim: "agent_other" }, pending)).toBe(false);

    const owned = [{ agentSubjectId: "agent_9", account: "owned-bot" }];
    expect(findOwnedMatchingClaim({ claim: "agent_9" }, owned)?.account).toBe("owned-bot");
    expect(findOwnedMatchingClaim({ agent: "owned-bot" }, owned)?.agentSubjectId).toBe("agent_9");
    expect(findOwnedMatchingClaim({ claim: "agent_missing" }, owned)).toBeUndefined();
  });
});
