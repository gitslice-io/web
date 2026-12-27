import { describe, expect, it } from "vitest";

import {
  validateAccountSearch,
  validateChangesetDetailSearch,
  validateChangesetsSearch,
  validateSearchPageSearch,
  validateSliceCreateSearch,
  validateSliceDetailSearch,
  validateSliceIssuesSearch
} from "./searchSchemas";

describe("validateSliceDetailSearch", () => {
  it("accepts only known slice views and ignores stray folder parameters", () => {
    expect(validateSliceDetailSearch({ sliceView: "automations", folder: "/a/jobs" })).toEqual({
      sliceView: "automations", folder: "/a/jobs"
    });
    expect(validateSliceDetailSearch({ sliceView: "access" })).toEqual({ sliceView: "access" });
    expect(validateSliceDetailSearch({ sliceView: "other", folder: "/a/jobs" })).toEqual({});
  });

  it("keeps a normalized path and the on/off views, however the address spelled them", () => {
    expect(validateSliceDetailSearch({ path: "/nic/app/", history: 1, policy: "1", triggers: "1", blame: true, blameAt: "abc123" })).toEqual({
      path: "/nic/app",
      history: true,
      policy: true,
      triggers: true,
      blame: true,
      blameAt: "abc123"
    });
    expect(validateSliceDetailSearch({ history: "true", policy: "true" })).toEqual({ history: true, policy: true });
    expect(validateSliceDetailSearch({ tags: "" })).toEqual({});
    expect(validateSliceDetailSearch({ tags: "1" })).toEqual({ tags: true });
    expect(validateSliceDetailSearch({ at: "sha256:abc" })).toEqual({ at: "sha256:abc" });
    expect(validateSliceDetailSearch({ at: " " })).toEqual({});
  });

  it("drops what is blank, off or of the wrong type", () => {
    expect(validateSliceDetailSearch({ path: "  ", history: 0, policy: "false", triggers: "false", blame: "", blameAt: 7 })).toEqual({});
    expect(validateSliceDetailSearch({ path: 42, unknown: "x" })).toEqual({});
  });
});

describe("validateChangesetDetailSearch", () => {
  it("keeps the compare handles, file, view and the known modes", () => {
    expect(
      validateChangesetDetailSearch({
        from: "ps_1",
        to: "ps_2",
        file: "/a/b.go",
        view: "/a/b.go",
        side: "original",
        diff: "split"
      })
    ).toEqual({ from: "ps_1", to: "ps_2", file: "/a/b.go", view: "/a/b.go", side: "original", diff: "split" });
  });

  it("ignores unknown sides and diff modes", () => {
    expect(validateChangesetDetailSearch({ side: "both", diff: "unified", from: "", to: 3 })).toEqual({});
  });
});

describe("validateChangesetsSearch", () => {
  it("keeps the slice, a known status and the text as typed", () => {
    expect(validateChangesetsSearch({ slice: " acme/payment ", status: "landed", q: "fix bug " })).toEqual({
      slice: "acme/payment",
      status: "landed",
      q: "fix bug "
    });
  });

  it("reads a numeric search as text and drops unknown statuses and blanks", () => {
    expect(validateChangesetsSearch({ q: 2024 })).toEqual({ q: "2024" });
    expect(validateChangesetsSearch({ status: "bogus", q: "  ", slice: 5 })).toEqual({ status: "open" });
    expect(validateChangesetsSearch({})).toEqual({});
  });
});

describe("validateSliceCreateSearch", () => {
  it("keeps the account asked for", () => {
    expect(validateSliceCreateSearch({ account: " acme " })).toEqual({ account: "acme" });
    expect(validateSliceCreateSearch({ account: 1 })).toEqual({});
  });
});

describe("validateAccountSearch", () => {
  it("keeps known non-default tabs and drops overview or unknown values", () => {
    expect(validateAccountSearch({ tab: "workflows" })).toEqual({ tab: "workflows" });
    expect(validateAccountSearch({ tab: "workflows", view: "scheduled" })).toEqual({
      tab: "workflows",
      view: "scheduled"
    });
    expect(validateAccountSearch({ tab: "workflows", view: "runs" })).toEqual({
      tab: "workflows",
      view: "runs"
    });
    expect(validateAccountSearch({ tab: "workflows", view: "bogus" })).toEqual({
      tab: "workflows"
    });
    expect(validateAccountSearch({ tab: "agents", view: "scheduled" })).toEqual({ tab: "agents" });
    expect(validateAccountSearch({ tab: "agents" })).toEqual({ tab: "agents" });
    expect(validateAccountSearch({ tab: "runners" })).toEqual({ tab: "runners" });
    expect(validateAccountSearch({ tab: "groups" })).toEqual({ tab: "groups" });
    expect(validateAccountSearch({ tab: "people" })).toEqual({ tab: "people" });
    expect(validateAccountSearch({ tab: "secrets" })).toEqual({ tab: "secrets" });
    expect(validateAccountSearch({ tab: "overview" })).toEqual({});
    expect(validateAccountSearch({ tab: "unknown" })).toEqual({});
    expect(validateAccountSearch({ tab: 1 })).toEqual({});
  });
});

describe("validateSearchPageSearch", () => {
  it("parses query, scopes, filters, and boolean flags cleanly", () => {
    expect(
      validateSearchPageSearch({
        q: "BuildShardedIndex",
        slice: " gitslice/gitslice ",
        account: " gitslice ",
        path: " internal/searchshard ",
        glob: " *.go ",
        regex: "1",
        case: true,
        ignored: 1
      })
    ).toEqual({
      q: "BuildShardedIndex",
      slice: "gitslice/gitslice",
      account: "gitslice",
      path: "internal/searchshard",
      glob: "*.go",
      regex: true,
      case: true,
      ignored: true
    });
  });

  it("drops blanks, false flags, and invalid types", () => {
    expect(validateSearchPageSearch({ q: "   ", regex: "false", case: 0, ignored: "", slice: 42 })).toEqual({});
    expect(validateSearchPageSearch({ q: 404 })).toEqual({ q: "404" });
  });
});

describe("validateSliceIssuesSearch", () => {
  it("keeps non-default status, label, exact flag, and typed search text", () => {
    expect(validateSliceIssuesSearch({ status: "closed", label: " feedback ", q: "crash ", exact: 1 })).toEqual({
      status: "closed",
      label: "feedback",
      q: "crash ",
      exact: true
    });
    expect(validateSliceIssuesSearch({ status: "ALL", q: 42, exact: "true" })).toEqual({
      status: "all",
      q: "42",
      exact: true
    });
  });

  it("drops default open status, unknown statuses, false exact flags, blanks, and invalid types", () => {
    expect(validateSliceIssuesSearch({ status: "open", label: "  ", q: "   ", exact: "false" })).toEqual({});
    expect(validateSliceIssuesSearch({ status: "bogus", label: 123, q: true, exact: 0 })).toEqual({});
    expect(validateSliceIssuesSearch({})).toEqual({});
  });
});
