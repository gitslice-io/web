import { describe, expect, it } from "vitest";

import type { Changeset } from "../../api/types";
import {
  evaluateListTriage,
  matchesOpenTriageFilter,
  summarizeListChecks,
  summarizeTouchedArea
} from "./changesetListReadiness";

describe("changesetListReadiness", () => {
  it("summarizes passing, failing, running, and CI-approval-gated checks", () => {
    expect(
      summarizeListChecks({
        status: "draft",
        checkSummary: { total: 4, passed: 4, requiredTotal: 4, requiredPassed: 4, hasSelfReported: true }
      })
    ).toMatchObject({
      tone: "passed",
      label: "4/4 CI",
      blocksMerge: false,
      hasSelfReported: true
    });

    expect(
      summarizeListChecks({
        status: "draft",
        checkSummary: { total: 4, passed: 2, failed: 1, running: 1, requiredTotal: 4, requiredPassed: 2, requiredFailed: 1 }
      })
    ).toMatchObject({
      tone: "failed",
      label: "1/4 CI failed",
      blocksMerge: true,
      isLive: true
    });

    expect(
      summarizeListChecks({
        status: "draft",
        checkSummary: { total: 3, passed: 1, running: 2, requiredTotal: 3, requiredPassed: 1 }
      })
    ).toMatchObject({
      tone: "running",
      label: "CI 1/3",
      blocksMerge: true,
      isLive: true
    });

    expect(
      summarizeListChecks({
        status: "draft",
        currentPatchsetId: "ps_1",
        ciApprovalStatus: { required: true, approved: false, patchsetId: "ps_1" }
      })
    ).toMatchObject({
      tone: "pending",
      label: "CI approval needed",
      blocksMerge: true
    });
  });

  it("summarizes touched area cleanly from affectedPaths", () => {
    expect(
      summarizeTouchedArea({
        authoringSlice: { account: "gitslice", slice: "gitslice" },
        affectedPaths: [
          "/gitslice/src/core/treestore/rename.go",
          "/gitslice/src/core/treestore/rename_test.go"
        ]
      })
    ).toBe("core/treestore · 2 files");

    expect(
      summarizeTouchedArea({
        authoringSlice: { account: "gitslice", slice: "web" },
        affectedPaths: ["/gitslice/web/src/routes/ChangesetsPage.tsx"]
      })
    ).toBe("routes/ChangesetsPage.tsx");

    expect(
      summarizeTouchedArea({
        authoringSlice: { account: "gitslice", slice: "gitslice" },
        affectedPaths: ["/gitslice/src/server/a.go", "/gitslice/src/cli/b.go"]
      })
    ).toBe("2 files");
  });

  it("evaluates merge readiness truthfully across CI, approvals, and blocked reasons", () => {
    const readyCs: Changeset = {
      id: "cs_ready",
      status: "draft",
      author: "alice",
      updatedAt: "2026-12-07T17:00:00Z",
      approvalStatus: {
        satisfied: true,
        requirements: [{ kind: "slice_approvals", satisfied: true, required: 1, current: 1 }]
      },
      checkSummary: { total: 2, passed: 2, requiredTotal: 2, requiredPassed: 2 }
    };
    const ready = evaluateListTriage(readyCs);
    expect(ready.isReadyToMerge).toBe(true);
    expect(ready.blockedReason).toBe("");
    expect(matchesOpenTriageFilter(readyCs, ready, "ready", ["alice"])).toBe(true);
    expect(matchesOpenTriageFilter(readyCs, ready, "mine", ["alice"])).toBe(true);

    const needsReviewCs: Changeset = {
      id: "cs_review",
      status: "draft",
      author: "bob",
      approvalStatus: {
        satisfied: false,
        requirements: [{ kind: "slice_approvals", satisfied: false, required: 1, current: 0 }]
      },
      checkSummary: { total: 2, passed: 2, requiredTotal: 2, requiredPassed: 2 }
    };
    const needsReview = evaluateListTriage(needsReviewCs);
    expect(needsReview.isReadyToMerge).toBe(false);
    expect(needsReview.isNeedsReview).toBe(true);
    expect(needsReview.approval?.label).toBe("Needs approval");
    expect(matchesOpenTriageFilter(needsReviewCs, needsReview, "needs_review", ["alice"])).toBe(true);
    expect(matchesOpenTriageFilter(needsReviewCs, needsReview, "mine", ["alice"])).toBe(false);

    const failingCs: Changeset = {
      id: "cs_fail",
      status: "draft",
      author: "bob",
      checkSummary: { total: 2, failed: 1, passed: 1, requiredTotal: 2, requiredPassed: 1, requiredFailed: 1 }
    };
    const failing = evaluateListTriage(failingCs);
    expect(failing.isReadyToMerge).toBe(false);
    expect(failing.hasFailedCI).toBe(true);
    expect(matchesOpenTriageFilter(failingCs, failing, "failing", [])).toBe(true);
  });
});
