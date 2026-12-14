import { describe, expect, it } from "vitest";

import { malformedUriResponse } from "./requestGuard";

describe("malformedUriResponse", () => {
  it("rejects bare and truncated percent-encoding with 400 noindex", async () => {
    for (const url of [
      "https://gitslice.io/%",
      "https://gitslice.io/a/%d",
      "https://gitslice.io/slices/gitslice/%E0%A4%A"
    ]) {
      const res = malformedUriResponse(new Request(url));
      expect(res?.status).toBe(400);
      expect(res?.headers.get("X-Robots-Tag")).toBe("noindex");
      expect(await res?.text()).toBe("Bad Request\n");
    }
  });

  it("returns empty body for HEAD on malformed URIs", async () => {
    const res = malformedUriResponse(new Request("https://gitslice.io/%", { method: "HEAD" }));
    expect(res?.status).toBe(400);
    expect(await res?.text()).toBe("");
  });

  it("allows valid URLs including properly percent-encoded segments", () => {
    for (const url of [
      "https://gitslice.io/",
      "https://gitslice.io/blogs/ast-merge-for-coding-agents",
      "https://gitslice.io/slices/gitslice/gitslice?path=/gitslice/src/README.md",
      "https://gitslice.io/slices/acme/my%20slice",
      "https://gitslice.io/slices/acme/a%2Fb"
    ]) {
      expect(malformedUriResponse(new Request(url))).toBeNull();
    }
  });
});
