import type { Changeset, ChangesetStack, Patchset } from "../../api/types";
import { resolveEffectiveFromStepId, type PatchsetTimelineModel } from "../../lib/patchsets";
import type { ChangesetPermissions } from "../../lib/permissions";
import { summarizeApprovals, type ApprovalSummary } from "./approvalSummary";
import { isTerminalStatus } from "./status";

export interface ChangesetViewModelInput {
  canonicalChangesetId: string;
  changeset: Changeset;
  changesetPermissions: ChangesetPermissions;
  conversationSearch: string;
  fromIsBase: boolean;
  fromPatchset: string;
  patchsets: Patchset[];
  selectedFromPatchset?: Patchset;
  selectedToPatchset: string;
  selectedToPatchsetMetadata?: Patchset;
  stack?: ChangesetStack;
  timeline: PatchsetTimelineModel;
  toIsBase: boolean;
  viewerAccount?: string;
  viewerAccounts?: string[];
  viewerSubjectId?: string;
}

export interface ChangesetViewModel {
  approvableStackIds: string[];
  approvalSummary: ApprovalSummary;
  canApprove: boolean;
  canRequestChanges: boolean;
  changedLabel: string;
  changedTreeId?: string;
  codeIntelCommitId: string;
  codeIntelPatchsetId?: string;
  originalLabel: string;
  originalTreeId?: string;
  pathPrefix?: string;
  preferredConversationPatchset?: Patchset;
  readinessPatchsetId: string;
  selectedConversationPatchsetId: string;
  showApproveStack: boolean;
  stackEntries: NonNullable<ChangesetStack["entries"]>;
  terminal: boolean;
  viewerIdentity: {
    account?: string;
    subjectId?: string;
  };
}

export function deriveChangesetViewModel({
  canonicalChangesetId,
  changeset,
  changesetPermissions,
  conversationSearch,
  fromIsBase,
  fromPatchset,
  patchsets,
  selectedFromPatchset,
  selectedToPatchset,
  selectedToPatchsetMetadata,
  stack,
  timeline,
  toIsBase,
  viewerAccount,
  viewerAccounts,
  viewerSubjectId
}: ChangesetViewModelInput): ChangesetViewModel {
  const authoringSlice = changeset.authoringSlice;
  const terminal = isTerminalStatus(changeset.status);
  const pathPrefix =
    authoringSlice?.account && authoringSlice?.slice
      ? `/${authoringSlice.account}/${authoringSlice.slice}/`
      : undefined;
  const viewerIdentity = {
    account: viewerAccount ?? viewerAccounts?.[0],
    subjectId: viewerSubjectId
  };
  const approvalSummary = summarizeApprovals(changeset, viewerIdentity);
  const canApprove =
    !terminal &&
    changesetPermissions.canReview &&
    !changesetPermissions.isAuthor &&
    !approvalSummary.viewerHasApproved;
  const canRequestChanges =
    !terminal && changesetPermissions.canReview && !changesetPermissions.isAuthor;

  const stackEntries = stack?.entries ?? [];
  const approvableStackIds =
    !terminal && changesetPermissions.canReview && stackEntries.length > 1
      ? stackEntries
          .map((entry) => entry.changeset)
          .filter((entryCs): entryCs is NonNullable<typeof entryCs> => {
            if (!entryCs?.id || entryCs.status !== "draft" || !entryCs.currentPatchsetId) {
              return false;
            }
            const entrySummary = summarizeApprovals(entryCs, viewerIdentity);
            return !entrySummary.viewerHasApproved;
          })
          .map((entryCs) => entryCs.id as string)
      : [];
  const showApproveStack =
    approvableStackIds.length > 1 ||
    (approvableStackIds.length === 1 && approvableStackIds[0] !== canonicalChangesetId);

  const readinessPatchsetId =
    (!toIsBase ? selectedToPatchsetMetadata?.id : undefined) ||
    changeset.currentPatchsetId ||
    selectedToPatchsetMetadata?.id ||
    "";

  const effectiveFromStepId = resolveEffectiveFromStepId(
    timeline,
    fromPatchset,
    selectedToPatchset
  );
  const fromStep = timeline.steps.find((step) => step.id === effectiveFromStepId);
  const toStep = timeline.steps.find((step) => step.id === selectedToPatchset);

  const originalTreeId = fromPatchset
    ? fromIsBase
      ? selectedFromPatchset?.baseTreeId
      : selectedFromPatchset?.resultTreeId
    : toIsBase
      ? patchsets[0]?.baseTreeId
      : selectedToPatchsetMetadata?.baseTreeId;
  const changedTreeId = toIsBase
    ? selectedToPatchsetMetadata?.baseTreeId
    : selectedToPatchsetMetadata?.resultTreeId;

  const originalLabel = fromPatchset
    ? fromStep?.optionLabel ||
      (fromIsBase ? "Base" : `Patchset ${selectedFromPatchset?.number ?? ""}`)
    : toIsBase
      ? fromStep?.optionLabel || "Base"
      : "Original";
  const changedLabel =
    fromPatchset || toIsBase
      ? toStep?.optionLabel ||
        (toIsBase ? "Base" : `Patchset ${selectedToPatchsetMetadata?.number ?? ""}`)
      : "Changed";

  const preferredConversationPatchset =
    (selectedToPatchsetMetadata?.conversationSummary?.turnCount ?? 0) > 0
      ? selectedToPatchsetMetadata
      : [...patchsets]
          .reverse()
          .find((ps) => (ps.conversationSummary?.turnCount ?? 0) > 0);
  const selectedConversationPatchsetId =
    conversationSearch && conversationSearch !== "1" && conversationSearch !== "true"
      ? conversationSearch
      : preferredConversationPatchset?.id ||
        selectedToPatchsetMetadata?.id ||
        changeset.currentPatchsetId ||
        "";

  const codeIntelCommitId =
    selectedToPatchsetMetadata?.baseCommitId || changeset.baseCommitId || "";
  const codeIntelPatchsetId =
    (!toIsBase ? selectedToPatchsetMetadata?.id : undefined) ||
    changeset.currentPatchsetId ||
    undefined;

  return {
    approvableStackIds,
    approvalSummary,
    canApprove,
    canRequestChanges,
    changedLabel,
    changedTreeId,
    codeIntelCommitId,
    codeIntelPatchsetId,
    originalLabel,
    originalTreeId,
    pathPrefix,
    preferredConversationPatchset,
    readinessPatchsetId,
    selectedConversationPatchsetId,
    showApproveStack,
    stackEntries,
    terminal,
    viewerIdentity
  };
}
