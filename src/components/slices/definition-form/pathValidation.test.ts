import { describe, expect, it } from "vitest";

import { isCheckableNewDirPath, validateIncludedPaths } from "./pathValidation";

describe("isCheckableNewDirPath", () => {
  it("accepts canonical //account/path and legacy /account/path inputs", () => {
    expect(isCheckableNewDirPath("//acme/app")).toBe(true);
    expect(isCheckableNewDirPath("/acme/app")).toBe(true);
    expect(isCheckableNewDirPath("//acme/services/billing")).toBe(true);
    expect(isCheckableNewDirPath("  //acme/app  ")).toBe(true);
  });

  it("rejects empty segments, triple slashes, trailing slashes, roots, and dot segments", () => {
    expect(isCheckableNewDirPath("")).toBe(false);
    expect(isCheckableNewDirPath("/")).toBe(false);
    expect(isCheckableNewDirPath("//")).toBe(false);
    expect(isCheckableNewDirPath("//acme")).toBe(false);
    expect(isCheckableNewDirPath("/acme")).toBe(false);
    expect(isCheckableNewDirPath("//acme/app/")).toBe(false);
    expect(isCheckableNewDirPath("//acme//app")).toBe(false);
    expect(isCheckableNewDirPath("/acme//app")).toBe(false);
    expect(isCheckableNewDirPath("///acme/app")).toBe(false);
    expect(isCheckableNewDirPath("acme/app")).toBe(false);
    expect(isCheckableNewDirPath("//acme/./app")).toBe(false);
    expect(isCheckableNewDirPath("//acme/../app")).toBe(false);
    expect(isCheckableNewDirPath("//acme/app\0")).toBe(false);
  });
});

describe("validateIncludedPaths", () => {
  it("accepts both //account/path and legacy /account/path and returns wire single-slash paths", () => {
    expect(validateIncludedPaths(["//acme/app", "/acme/lib"])).toEqual({
      errors: [],
      paths: ["/acme/app", "/acme/lib"]
    });
  });

  it("detects duplicates across //account/path and /account/path spellings", () => {
    const result = validateIncludedPaths(["//acme/app", "/acme/app"]);
    expect(result.errors).toContain("/acme/app is duplicated.");
  });

  it("rejects internal empty segments and triple leading slashes", () => {
    expect(validateIncludedPaths(["//acme//app"]).errors).toContain(
      "//acme//app must not contain empty path segments."
    );
    expect(validateIncludedPaths(["/acme//app"]).errors).toContain(
      "/acme//app must not contain empty path segments."
    );
    expect(validateIncludedPaths(["///acme/app"]).errors).toContain(
      "///acme/app must not contain empty path segments."
    );
  });

  it("uses // notation in validation error messages", () => {
    expect(validateIncludedPaths(["acme/app"]).errors).toContain("acme/app must start with //.");
    expect(validateIncludedPaths(["//acme"]).errors).toContain(
      "//acme must include a folder under //acme (the account root is reserved for the home slice)."
    );
    expect(validateIncludedPaths(["/acme"]).errors).toContain(
      "/acme must include a folder under //acme (the account root is reserved for the home slice)."
    );
    expect(validateIncludedPaths(["//"]).errors).toContain("// must include an account segment.");
    expect(validateIncludedPaths(["//acme/.gitslice"]).errors).toContain(
      "//acme/.gitslice cannot target account-root .gitslice configuration."
    );
  });
});
