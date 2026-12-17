import { describe, expect, it } from "vitest";

import {
  formatDepotPath,
  normalizeDepotPathInput,
  normalizeRelativePath,
  normalizeRepositoryPath
} from "./repoPaths";

describe("repoPaths", () => {
  it("formats depot paths with a leading // prefix", () => {
    expect(formatDepotPath("")).toBe("");
    expect(formatDepotPath("   ")).toBe("");
    expect(formatDepotPath("/")).toBe("//");
    expect(formatDepotPath("//")).toBe("//");
    expect(formatDepotPath("/acme/app")).toBe("//acme/app");
    expect(formatDepotPath("//acme/app")).toBe("//acme/app");
    expect(formatDepotPath("/acme/app/")).toBe("//acme/app");
    expect(formatDepotPath("acme/app")).toBe("//acme/app");
    expect(formatDepotPath("//acme/services/billing/")).toBe("//acme/services/billing");
  });

  it("normalizes depot path inputs to internal single-slash wire paths", () => {
    expect(normalizeDepotPathInput("")).toBe("");
    expect(normalizeDepotPathInput("   ")).toBe("");
    expect(normalizeDepotPathInput("/")).toBe("/");
    expect(normalizeDepotPathInput("//")).toBe("/");
    expect(normalizeDepotPathInput("//acme/app")).toBe("/acme/app");
    expect(normalizeDepotPathInput("/acme/app")).toBe("/acme/app");
    expect(normalizeDepotPathInput("//acme/app/")).toBe("/acme/app");
    expect(normalizeDepotPathInput("acme/app")).toBe("/acme/app");
  });

  it("keeps relative and repository path normalization consistent", () => {
    expect(normalizeRelativePath("//acme/app/src")).toBe("acme/app/src");
    expect(normalizeRepositoryPath("//acme/app/src/")).toBe("/acme/app/src");
  });
});
