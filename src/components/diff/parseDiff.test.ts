import { describe, expect, it } from "vitest";

import { parseDiff } from "./parseDiff";

describe("parseDiff", () => {
  it("keeps added ++... and deleted --... lines inside active hunks as add/del instead of splitting files", () => {
    const diff = [
      "diff --git a/counter.ts b/counter.ts",
      "--- a/counter.ts",
      "+++ b/counter.ts",
      "@@ -1,4 +1,4 @@",
      " let i = 0;",
      "---i;",
      "+++i;",
      " console.log(i);"
    ].join("\n");

    const files = parseDiff(diff, ["counter.ts"]);
    expect(files).toHaveLength(1);
    expect(files[0]?.path).toBe("counter.ts");
    expect(files[0]?.deletions).toBe(1);
    expect(files[0]?.additions).toBe(1);
    expect(files[0]?.lines.find((l) => l.kind === "del")?.content).toBe("--i;");
    expect(files[0]?.lines.find((l) => l.kind === "add")?.content).toBe("++i;");
  });

  it("does not split a file when diff-like lines appear inside an active hunk body", () => {
    const diff = [
      "diff --git a/fixture.md b/fixture.md",
      "--- a/fixture.md",
      "+++ b/fixture.md",
      "@@ -1,2 +1,6 @@",
      " Example patch:",
      "+diff --git a/fake.ts b/fake.ts",
      "+--- a/fake.ts",
      "++++ b/fake.ts",
      "+@@ -1 +1 @@",
      " End."
    ].join("\n");

    const files = parseDiff(diff, ["fixture.md"]);
    expect(files).toHaveLength(1);
    expect(files[0]?.path).toBe("fixture.md");
    expect(files[0]?.additions).toBe(4);
    expect(files[0]?.deletions).toBe(0);
  });

  it("splits multiple files cleanly once hunk line counts are exhausted", () => {
    const diff = [
      "diff --git a/a.ts b/a.ts",
      "--- a/a.ts",
      "+++ b/a.ts",
      "@@ -1,1 +1,1 @@",
      "-oldA",
      "+newA",
      "diff --git a/b.ts b/b.ts",
      "--- a/b.ts",
      "+++ b/b.ts",
      "@@ -1 +1 @@",
      "-oldB",
      "+newB"
    ].join("\n");

    const files = parseDiff(diff, ["a.ts", "b.ts"]);
    expect(files.map((f) => f.path)).toEqual(["a.ts", "b.ts"]);
    expect(files[0]?.additions).toBe(1);
    expect(files[1]?.additions).toBe(1);
  });
});
