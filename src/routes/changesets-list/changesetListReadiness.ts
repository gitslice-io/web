import type { Changeset } from "../../api/types";
import { summarizeApprovals } from "../../lib/approvalSummary";
import { isMergeableStatus, isTerminalStatus } from "../../lib/changesetStatus";
import { displaySubmitBlockedReason } from "../stackPageUtils";

export type ListCheckTone = "passed" | "failed" | "running" | "pending";

export interface ListChecksPill {
  blocksMerge: boolean;
  hasSelfReported: boolean;
  isLive: boolean;
  label: string;
  title: string;
  tone: ListCheckTone;
}

export type ListApprovalTone = "met" | "needed" | "approved" | "changes_requested";

export interface ListApprovalPill {
  blocksMerge: boolean;
  label: string;
  title: string;
  tone: ListApprovalTone;
}

export interface ListTriageInfo {
  approval: ListApprovalPill | null;
  areaLabel: string;
  blockedReason: string;
  checks: ListChecksPill | null;
  hasFailedCI: boolean;
  isNeedsReview: boolean;
  isReadyToMerge: boolean;
  timestamp: string;
}

export type OpenTriageFilter = "all" | "ready" | "failing" | "needs_review" | "mine";

export function summarizeListChecks(changeset: Changeset): ListChecksPill | null {
  const terminal = isTerminalStatus(changeset.status);
  const ciApproval = changeset.ciApprovalStatus;
  const ciApprovalApplies = Boolean(
    ciApproval?.required &&
      (!ciApproval.patchsetId || ciApproval.patchsetId === changeset.currentPatchsetId)
  );
  if (!terminal && ciApprovalApplies && !ciApproval?.approved) {
    return {
      blocksMerge: true,
      hasSelfReported: false,
      isLive: false,
      label: "CI approval needed",
      title: ciApproval?.touchesSensitiveConfig && ciApproval.sensitivePath
        ? `External contributor touched ${ciApproval.sensitivePath}; account admin CI approval required.`
        : "Maintainer CI approval required before checks run.",
      tone: "pending"
    };
  }

  const summary = changeset.checkSummary;
  const requiredNames = changeset.submitRequirements?.requiredChecks ?? [];
  const total = summary?.total ?? 0;
  const passed = summary?.passed ?? 0;
  const failed = summary?.failed ?? 0;
  const running = summary?.running ?? 0;
  const queued = summary?.queued ?? 0;
  const skipped = summary?.skipped ?? 0;
  const requiredTotal = summary?.requiredTotal ?? requiredNames.length;
  const requiredPassed = summary?.requiredPassed ?? 0;
  const requiredFailed = summary?.requiredFailed ?? 0;
  const hasSelfReported = Boolean(summary?.hasSelfReported);
  const active = running + queued;

  if (total === 0 && requiredTotal === 0) {
    return null;
  }

  const detailParts: string[] = [];
  if (passed > 0) detailParts.push(`${passed} passed`);
  if (failed > 0) detailParts.push(`${failed} failed`);
  if (running > 0) detailParts.push(`${running} running`);
  if (queued > 0) detailParts.push(`${queued} queued`);
  if (skipped > 0) detailParts.push(`${skipped} skipped`);
  if (requiredTotal > 0) {
    detailParts.push(`${requiredPassed}/${requiredTotal} required passed`);
  }
  if (hasSelfReported) {
    detailParts.push("includes local uploaded check");
  }
  const title = detailParts.join(" · ") || requiredNames.join(", ");

  if (failed > 0) {
    return {
      blocksMerge: requiredTotal === 0 ? true : requiredFailed > 0 || requiredPassed < requiredTotal,
      hasSelfReported,
      isLive: active > 0,
      label: total > 0 ? `${failed}/${total} CI failed` : `${failed} CI failed`,
      title,
      tone: "failed"
    };
  }

  if (active > 0) {
    return {
      blocksMerge: requiredTotal === 0 || requiredPassed < requiredTotal,
      hasSelfReported,
      isLive: true,
      label: running > 0 ? `CI ${passed}/${total}` : `${queued}/${total} queued`,
      title,
      tone: "running"
    };
  }

  if (total > 0) {
    if (requiredTotal > 0 && requiredPassed < requiredTotal) {
      return {
        blocksMerge: true,
        hasSelfReported,
        isLive: false,
        label: `${requiredPassed}/${requiredTotal} required CI`,
        title,
        tone: "pending"
      };
    }
    return {
      blocksMerge: false,
      hasSelfReported,
      isLive: false,
      label: `${passed}/${total} CI`,
      title,
      tone: "passed"
    };
  }

  return {
    blocksMerge: !terminal,
    hasSelfReported: false,
    isLive: false,
    label: `${requiredTotal} required CI`,
    title: requiredNames.length > 0 ? `Required checks: ${requiredNames.join(", ")}` : `${requiredTotal} required checks`,
    tone: "pending"
  };
}

export function summarizeListApproval(
  changeset: Changeset,
  viewer?: { account?: string; subjectId?: string }
): ListApprovalPill | null {
  if (isTerminalStatus(changeset.status)) {
    return null;
  }
  const changesRequested = changeset.changesRequestedCount ?? 0;
  if (changesRequested > 0) {
    return {
      blocksMerge: true,
      label: changesRequested === 1 ? "Changes requested" : `${changesRequested} requested changes`,
      title: "A reviewer requested changes on the current patchset",
      tone: "changes_requested"
    };
  }
  const summary = summarizeApprovals(changeset, viewer);
  if (!summary.hasRequirements && summary.currentApprovals.length === 0) {
    return null;
  }
  if (summary.hasRequirements) {
    const title = summary.requirements
      .map((item) => `${item.label || item.kind}: ${item.current ?? 0}/${item.required ?? 0}`)
      .join(" · ");
    if (summary.satisfied) {
      return {
        blocksMerge: false,
        label: summary.badgeLabel,
        title: title || summary.badgeLabel,
        tone: "met"
      };
    }
    const label =
      summary.requirements.length === 1 && (summary.requirements[0].required ?? 0) === 1 && (summary.requirements[0].current ?? 0) === 0
        ? "Needs approval"
        : summary.badgeLabel;
    return {
      blocksMerge: true,
      label,
      title: title || label,
      tone: "needed"
    };
  }
  return {
    blocksMerge: false,
    label: summary.badgeLabel,
    title: summary.badgeLabel,
    tone: "approved"
  };
}

export function summarizeTouchedArea(changeset: Changeset): string {
  const paths = (changeset.affectedPaths ?? [])
    .map((p) => p.replace(/^\/+/, "").trim())
    .filter(Boolean);
  if (paths.length === 0) {
    return "";
  }

  const account = (changeset.authoringSlice?.account ?? "").trim().toLowerCase();
  const slice = (changeset.authoringSlice?.slice ?? "").trim().toLowerCase();

  const stripLeadingMount = (rawPath: string): string[] => {
    const parts = rawPath.split("/").filter(Boolean);
    if (parts.length > 2 && account && parts[0].toLowerCase() === account) {
      if (slice && parts[1].toLowerCase() === slice) {
        return parts.slice(2);
      }
      if (parts[1].toLowerCase() === "src" || parts[1].toLowerCase() === "web") {
        return parts.slice(2);
      }
      return parts.slice(1);
    }
    if (parts.length > 1 && account && parts[0].toLowerCase() === account) {
      return parts.slice(1);
    }
    return parts;
  };

  const splitPaths = paths.map(stripLeadingMount);

  if (splitPaths.length === 1) {
    const segs = splitPaths[0];
    if (segs.length <= 2) {
      return segs.join("/");
    }
    return `${segs.slice(-2).join("/")}`;
  }

  // Find longest common directory prefix across all touched files.
  const dirs = splitPaths.map((segs) => segs.slice(0, -1));
  const common: string[] = [];
  const firstDir = dirs[0] ?? [];
  for (let i = 0; i < firstDir.length; i++) {
    const seg = firstDir[i];
    if (dirs.every((d) => d[i] === seg)) {
      common.push(seg);
    } else {
      break;
    }
  }

  const countLabel = `${paths.length} files`;
  if (common.length === 0) {
    return countLabel;
  }
  const area = common.length > 2 ? common.slice(-2).join("/") : common.join("/");
  return `${area} · ${countLabel}`;
}

export function evaluateListTriage(
  changeset: Changeset,
  viewer?: { account?: string; subjectId?: string }
): ListTriageInfo {
  const checks = summarizeListChecks(changeset);
  const approval = summarizeListApproval(changeset, viewer);
  const mergeable = isMergeableStatus(changeset.status);

  let blockedReason = "";
  if (changeset.submitBlockedReason) {
    blockedReason = displaySubmitBlockedReason(changeset.submitBlockedReason);
  } else if (mergeable) {
    if (checks?.tone === "failed" && checks.blocksMerge) {
      blockedReason = checks.label;
    } else if (checks?.tone === "pending" && checks.blocksMerge) {
      blockedReason = checks.label;
    } else if (checks?.tone === "running" && checks.blocksMerge) {
      blockedReason = "Checks running";
    } else if (approval?.blocksMerge) {
      blockedReason = approval.label;
    }
  }

  const isReadyToMerge = mergeable && !blockedReason;
  const hasFailedCI = checks?.tone === "failed";
  const isNeedsReview = Boolean(mergeable && approval?.blocksMerge);

  return {
    approval,
    areaLabel: summarizeTouchedArea(changeset),
    blockedReason,
    checks,
    hasFailedCI,
    isNeedsReview,
    isReadyToMerge,
    timestamp: changeset.updatedAt || changeset.createdAt || ""
  };
}

export function matchesOpenTriageFilter(
  changeset: Changeset,
  triage: ListTriageInfo,
  filter: OpenTriageFilter,
  viewerAccounts: readonly string[]
): boolean {
  switch (filter) {
    case "all":
      return true;
    case "ready":
      return triage.isReadyToMerge;
    case "failing":
      return triage.hasFailedCI;
    case "needs_review":
      return triage.isNeedsReview;
    case "mine": {
      const author = (changeset.author ?? "").trim().toLowerCase();
      if (!author) return false;
      return viewerAccounts.some((acc) => acc.trim().toLowerCase() === author);
    }
  }
}
