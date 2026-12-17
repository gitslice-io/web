import { describe, expect, it } from "vitest";

import { formatSliceRef, parseSliceRef, sliceBreadcrumbItems } from "./sliceRoutes";

describe("formatSliceRef and parseSliceRef", () => {
  it("formats slice refs with slash separator", () => {
    expect(formatSliceRef({ account: "gitslice", slice: "gitslice" })).toBe("gitslice/gitslice");
    expect(formatSliceRef({ account: "acme", slice: "payment" })).toBe("acme/payment");
    expect(formatSliceRef({ account: "acme" })).toBe("");
    expect(formatSliceRef(undefined)).toBe("");
  });

  it("parses both canonical slash and legacy colon slice refs", () => {
    expect(parseSliceRef("gitslice/gitslice")).toEqual({ account: "gitslice", slice: "gitslice" });
    expect(parseSliceRef("gitslice:gitslice")).toEqual({ account: "gitslice", slice: "gitslice" });
    expect(parseSliceRef("  acme / payment  ")).toEqual({ account: "acme", slice: "payment" });
    expect(parseSliceRef("acme")).toBeNull();
    expect(parseSliceRef("")).toBeNull();
  });
});

describe("sliceBreadcrumbItems", () => {
  it("names the viewer's own account too, as theirs", () => {
    const items = sliceBreadcrumbItems({ account: "nic", slice: "notes" }, ["nic", "acme"]);

    expect(items.map((item) => item.label)).toEqual(["@nic", "notes"]);
    expect(items[0].title).toBe("Your account");
    expect(items[0].to).toBe("/accounts/$account");
    expect(items[1].title).toBe("nic/notes");
  });

  it("ignores case when comparing accounts", () => {
    expect(sliceBreadcrumbItems({ account: "Nic", slice: "notes" }, ["nic"])[0].title).toBe("Your account");
  });

  it("says when the owner is an organization the viewer belongs to", () => {
    const items = sliceBreadcrumbItems({ account: "acme", slice: "payment" }, ["nic", "acme"]);

    expect(items.map((item) => item.label)).toEqual(["@acme", "payment"]);
    expect(items[0].title).toBe("acme, an account you belong to");
    expect(items[1].title).toBe("acme/payment");
  });

  it("names the owner for someone else's slice", () => {
    const items = sliceBreadcrumbItems({ account: "gitslice", slice: "gitslice" }, ["nic"]);

    expect(items.map((item) => item.label)).toEqual(["@gitslice", "gitslice"]);
    expect(items[0].title).toBe("Owned by gitslice");
    expect(items[0].to).toBe("/accounts/$account");
    expect(items[0].params).toEqual({ account: "gitslice" });
    expect(items[1].to).toBe("/slices/$account/$slice");
    expect(items[1].title).toBe("gitslice/gitslice");
  });

  it("names the owner for a visitor who is not signed in", () => {
    expect(sliceBreadcrumbItems({ account: "gitslice", slice: "gitslice" }, []).map((item) => item.label)).toEqual([
      "@gitslice",
      "gitslice"
    ]);
  });

  it("has nothing for an incomplete reference", () => {
    expect(sliceBreadcrumbItems({ account: "gitslice" }, ["nic"])).toEqual([]);
    expect(sliceBreadcrumbItems(undefined, ["nic"])).toEqual([]);
  });
});
