import { describe, expect, it } from "vitest";

import { buildClaimsPath, emailMatchesVerified, parseClaimsSearch } from "./claimsSearch";

describe("claimsSearch", () => {
  it("parses valid email and agent hints and drops malformed values", () => {
    expect(
      parseClaimsSearch("?email=Emmy%2B1%40Example.com&agent=agent-devbox-c74a87")
    ).toEqual({
      agent: "agent-devbox-c74a87",
      email: "Emmy+1@Example.com"
    });

    expect(parseClaimsSearch("?email=not-an-email&agent=../bad")).toEqual({});
    expect(parseClaimsSearch("?email=a%20b@example.com&agent=bad/name")).toEqual({});
    expect(parseClaimsSearch("")).toEqual({});
  });

  it("builds stable /claims return paths", () => {
    expect(buildClaimsPath({})).toBe("/claims");
    expect(buildClaimsPath({ email: "ewong2823@gmail.com" })).toBe(
      "/claims?email=ewong2823%40gmail.com"
    );
    expect(
      buildClaimsPath({ agent: "agent-devbox-c74a87", email: "ewong2823@gmail.com" })
    ).toBe("/claims?agent=agent-devbox-c74a87&email=ewong2823%40gmail.com");
  });

  it("matches verified emails case-insensitively", () => {
    expect(emailMatchesVerified("Ewong2823@gmail.com", ["ewong2823@gmail.com"])).toBe(true);
    expect(emailMatchesVerified("ewong2823@gmail.com", ["other@example.com"])).toBe(false);
    expect(emailMatchesVerified("ewong2823@gmail.com", [])).toBe(false);
    expect(emailMatchesVerified(undefined, ["ewong2823@gmail.com"])).toBe(false);
  });
});
