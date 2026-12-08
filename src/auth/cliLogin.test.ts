import { describe, expect, it } from "vitest";

import { buildCliCallbackRedirectUrl, safeCliCallbackUrl } from "./cliLogin";

describe("safeCliCallbackUrl", () => {
  it("accepts plain HTTP loopback URLs", () => {
    expect(safeCliCallbackUrl("http://127.0.0.1:5051/callback")).toBe(
      "http://127.0.0.1:5051/callback"
    );
    expect(safeCliCallbackUrl("http://localhost:8080/callback")).toBe(
      "http://localhost:8080/callback"
    );
    expect(safeCliCallbackUrl("http://[::1]:5051/callback")).toBe(
      "http://[::1]:5051/callback"
    );
  });

  it("rejects remote origins, non-http schemes, userinfo, and query/hash payloads", () => {
    for (const bad of [
      "",
      "   ",
      null,
      undefined,
      "https://evil.example/steal",
      "http://evil.example/steal",
      "http://localhost.evil.example/callback",
      "http://127.0.0.1@evil.example/callback",
      "http://user:pass@127.0.0.1:5051/callback",
      "https://127.0.0.1:5051/callback",
      "javascript:alert(1)",
      "//evil.example/callback",
      "/relative/callback",
      "http://127.0.0.1:5051/callback?extra=1",
      "http://127.0.0.1:5051/callback#frag"
    ]) {
      expect(safeCliCallbackUrl(bad), `expected reject for ${String(bad)}`).toBeNull();
    }
  });

  it("builds callback redirects safely only for valid loopback callbacks", () => {
    expect(
      buildCliCallbackRedirectUrl("http://127.0.0.1:5051/callback", "st&1", "tok=abc")
    ).toBe("http://127.0.0.1:5051/callback?state=st%261&token=tok%3Dabc");
    expect(
      buildCliCallbackRedirectUrl("https://evil.example/steal", "st1", "tok")
    ).toBeNull();
  });
});
