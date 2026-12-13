import type { SliceGitMirror, SliceRef } from "../../../api/types";

export type MirrorPRIdentity = "author" | "controller" | "mirror";

export type MirrorDraft = {
  url: string;
  branch: string;
  username: string;
  tokenSecret: string;
  mode: "push" | "follow";
  webhookSecret: string;
  pollIntervalSeconds: string;
  mirrorChangesets: boolean;
  changesetRefPrefix: string;
  openPullRequests: boolean;
  prIdentity: MirrorPRIdentity;
  requireUserIdentity: boolean;
};

export function normalizePRIdentity(value?: string): MirrorPRIdentity {
  if (value === "controller" || value === "mirror") {
    return value;
  }
  return "author";
}

export function draftOf(mirror: SliceGitMirror | null): MirrorDraft {
  return {
    url: mirror?.url ?? "",
    branch: mirror?.branch ?? "",
    username: mirror?.username ?? "",
    tokenSecret: mirror?.tokenSecret ?? "",
    mode: mirror?.mode === "follow" ? "follow" : "push",
    webhookSecret: mirror?.webhookSecret ?? "",
    pollIntervalSeconds: mirror?.pollIntervalSeconds ? String(mirror.pollIntervalSeconds) : "",
    mirrorChangesets: Boolean(mirror?.mirrorChangesets || mirror?.openPullRequests),
    changesetRefPrefix: mirror?.changesetRefPrefix ?? "",
    openPullRequests: Boolean(mirror?.openPullRequests),
    prIdentity: normalizePRIdentity(mirror?.prIdentity),
    requireUserIdentity: Boolean(mirror?.requireUserIdentity)
  };
}

export function buildSetMirrorInput(slice: SliceRef, draft: MirrorDraft) {
  const parsedPoll = draft.pollIntervalSeconds.trim()
    ? Number.parseInt(draft.pollIntervalSeconds.trim(), 10)
    : 0;
  const openPRs = draft.mirrorChangesets && draft.openPullRequests;
  return {
    slice,
    url: draft.url.trim(),
    branch: draft.branch.trim(),
    username: draft.username.trim(),
    tokenSecret: draft.tokenSecret,
    mode: draft.mode,
    webhookSecret: draft.mode === "follow" ? draft.webhookSecret : "",
    pollIntervalSeconds:
      draft.mode === "follow" && Number.isFinite(parsedPoll) && parsedPoll > 0 ? parsedPoll : 0,
    mirrorChangesets: draft.mirrorChangesets || openPRs,
    changesetRefPrefix: draft.mirrorChangesets ? draft.changesetRefPrefix.trim() : "",
    openPullRequests: openPRs,
    prIdentity: openPRs ? draft.prIdentity : ("author" as const),
    requireUserIdentity: openPRs && draft.prIdentity !== "mirror" ? draft.requireUserIdentity : false
  };
}

export function collectMirrorSecretNames(
  secrets: ReadonlyArray<{ name?: string }> | undefined,
  draft: MirrorDraft
): string[] {
  const secretNames = Array.from(
    new Set((secrets ?? []).map((s) => s.name ?? "").filter(Boolean))
  ).sort();
  if (draft.tokenSecret && !secretNames.includes(draft.tokenSecret)) {
    secretNames.unshift(draft.tokenSecret);
  }
  if (draft.webhookSecret && !secretNames.includes(draft.webhookSecret)) {
    secretNames.unshift(draft.webhookSecret);
  }
  return secretNames;
}
