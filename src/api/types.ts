import type * as RunnerProto from "../gen/proto/core/v1/runner_pb";
import type * as RunnerTypesProto from "../gen/proto/core/v1/runner_types_pb";
import type * as AuthProto from "../gen/proto/core/v1/auth_pb";
import type * as BlobProto from "../gen/proto/core/v1/blob_pb";
import type * as ChangesetProto from "../gen/proto/core/v1/changeset_pb";
import type * as CheckProto from "../gen/proto/core/v1/check_pb";
import type * as CodeIntelProto from "../gen/proto/core/v1/codeintel_pb";
import type * as CommonProto from "../gen/proto/core/v1/common_pb";
import type * as IssueProto from "../gen/proto/core/v1/issue_pb";
import type * as NotificationProto from "../gen/proto/core/v1/notification_pb";
import type * as ReleaseProto from "../gen/proto/core/v1/release_pb";
import type * as RepositoryProto from "../gen/proto/core/v1/repository_pb";
import type * as SecretProto from "../gen/proto/core/v1/secret_pb";
import type * as SliceProto from "../gen/proto/core/v1/slice_pb";
import type * as WorkflowProto from "../gen/proto/core/v1/workflow_pb";
import type { NormalizedMessage, NormalizedRequest } from "./generated";

// Proto-derived API types for the web app (type-only imports keep the protobuf
// descriptors out of page chunks until ./lazyClient loads ./client).

export type Empty = NormalizedMessage<CommonProto.Empty>;
export type SliceRef = NormalizedMessage<CommonProto.SliceRef>;
export type TreeEntry = NormalizedMessage<CommonProto.TreeEntry>;
export type ActorAttribution = NormalizedMessage<CommonProto.ActorAttribution>;
export type RunMetrics = NormalizedMessage<CommonProto.RunMetrics>;
export type EntryKind =
  | "ENTRY_KIND_UNSPECIFIED"
  | "ENTRY_KIND_FILE"
  | "ENTRY_KIND_DIRECTORY"
  | "ENTRY_KIND_SYMLINK";

// Auth & accounts
export type AccountMembership = NormalizedMessage<AuthProto.AccountMembership>;
export type AccountMember = NormalizedMessage<AuthProto.AccountMember>;
export type AccountGroup = NormalizedMessage<AuthProto.AccountGroup>;
export type AccountGroupMember = NormalizedMessage<AuthProto.AccountGroupMember>;
export type AccountInvitation = NormalizedMessage<AuthProto.AccountInvitation>;
export type AccountProfile = NormalizedMessage<AuthProto.AccountProfile>;
export type PendingClaim = NormalizedMessage<AuthProto.PendingClaim>;
export type OwnedAgent = NormalizedMessage<AuthProto.OwnedAgent>;
export type AgentInvite = NormalizedMessage<AuthProto.AgentInvite>;
export type GetAuthStatusRequest = NormalizedRequest<AuthProto.GetAuthStatusRequest>;
export type GetAuthStatusResponse = NormalizedMessage<AuthProto.GetAuthStatusResponse>;
export type CheckUsernameAvailableRequest = NormalizedRequest<AuthProto.CheckUsernameAvailableRequest>;
export type CheckUsernameAvailableResponse = NormalizedMessage<AuthProto.CheckUsernameAvailableResponse>;
export type ChooseUsernameRequest = NormalizedRequest<AuthProto.ChooseUsernameRequest>;
export type ChooseUsernameResponse = NormalizedMessage<AuthProto.ChooseUsernameResponse>;
export type GetAccountProfileRequest = NormalizedRequest<AuthProto.GetAccountProfileRequest>;
export type UpdateAccountProfileRequest = NormalizedRequest<AuthProto.UpdateAccountProfileRequest>;
export type SetAccountAvatarRequest = NormalizedRequest<AuthProto.SetAccountAvatarRequest>;
export type ListAccountMembersRequest = NormalizedRequest<AuthProto.ListAccountMembersRequest>;
export type ListAccountMembersResponse = NormalizedMessage<AuthProto.ListAccountMembersResponse>;
export type ListGroupsRequest = NormalizedRequest<AuthProto.ListGroupsRequest>;
export type ListGroupsResponse = NormalizedMessage<AuthProto.ListGroupsResponse>;
export type ListPendingClaimsResponse = NormalizedMessage<AuthProto.ListPendingClaimsResponse>;
export type ListOwnedAgentsResponse = NormalizedMessage<AuthProto.ListOwnedAgentsResponse>;
export type CreateAgentInviteRequest = NormalizedRequest<AuthProto.CreateAgentInviteRequest>;
export type CreateAgentInviteResponse = NormalizedMessage<AuthProto.CreateAgentInviteResponse>;
export type ListAgentInvitesResponse = NormalizedMessage<AuthProto.ListAgentInvitesResponse>;
export type RevokeAgentInviteRequest = NormalizedRequest<AuthProto.RevokeAgentInviteRequest>;
export type JoinAgentInviteRequest = NormalizedRequest<AuthProto.JoinAgentInviteRequest>;
export type JoinAgentInviteResponse = NormalizedMessage<AuthProto.JoinAgentInviteResponse>;
export type GitHubIdentity = NormalizedMessage<AuthProto.GitHubIdentity>;
export type SetGitHubIdentityRequest = NormalizedRequest<AuthProto.SetGitHubIdentityRequest>;
export type GetGitHubIdentityRequest = NormalizedRequest<AuthProto.GetGitHubIdentityRequest>;
export type DeleteGitHubIdentityRequest = NormalizedRequest<AuthProto.DeleteGitHubIdentityRequest>;

// Repository & blobs
export type Ref = NormalizedMessage<RepositoryProto.Ref>;
export type Commit = NormalizedMessage<RepositoryProto.Commit>;
export type BlameRange = NormalizedMessage<RepositoryProto.BlameRange>;
export type BlobRecord = NormalizedMessage<BlobProto.BlobRecord>;
export type ResolvePathRequest = NormalizedRequest<RepositoryProto.ResolvePathRequest>;
export type ResolvePathResponse = NormalizedMessage<RepositoryProto.ResolvePathResponse>;
export type ListDirectoryRequest = NormalizedRequest<RepositoryProto.ListDirectoryRequest>;
export type ListDirectoryResponse = NormalizedMessage<RepositoryProto.ListDirectoryResponse>;
export type ReadFileRequest = NormalizedRequest<RepositoryProto.ReadFileRequest>;
export type ReadFileResponse = NormalizedMessage<RepositoryProto.ReadFileResponse>;
export type RenderFileRequest = NormalizedRequest<RepositoryProto.RenderFileRequest>;
export type RenderFileResponse = NormalizedMessage<RepositoryProto.RenderFileResponse>;
export type BlameFileRequest = NormalizedRequest<RepositoryProto.BlameFileRequest>;
export type BlameFileResponse = NormalizedMessage<RepositoryProto.BlameFileResponse>;
export type ListCommitsRequest = NormalizedRequest<RepositoryProto.ListCommitsRequest>;
export type ListCommitsResponse = NormalizedMessage<RepositoryProto.ListCommitsResponse>;
export type SearchCodeRequest = NormalizedRequest<RepositoryProto.SearchCodeRequest>;
export type SearchCodeMatch = NormalizedMessage<RepositoryProto.SearchCodeMatch>;
export type SearchCodeResponse = NormalizedMessage<RepositoryProto.SearchCodeResponse>;

// Slices
export type Slice = NormalizedMessage<SliceProto.Slice>;
export type SliceDefinition = NormalizedMessage<SliceProto.SliceDefinition>;
export type SliceGitMirror = NormalizedMessage<SliceProto.SliceGitMirror>;
export type ReconcileSliceGitMirrorResponse = NormalizedMessage<SliceProto.ReconcileSliceGitMirrorResponse>;
export type SliceMember = NormalizedMessage<SliceProto.SliceMember>;
export type SliceGroupMember = NormalizedMessage<SliceProto.SliceGroupMember>;
export type SharedSlice = NormalizedMessage<SliceProto.SharedSlice>;
export type SliceSecret = NormalizedMessage<SliceProto.SliceSecret>;
export type Tag = NormalizedMessage<SliceProto.Tag>;
export type ResolveSliceRequest = NormalizedRequest<SliceProto.ResolveSliceRequest>;
export type GetSliceRequest = NormalizedRequest<SliceProto.GetSliceRequest>;
export type ListSlicesRequest = NormalizedRequest<SliceProto.ListSlicesRequest>;
export type ListSlicesResponse = NormalizedMessage<SliceProto.ListSlicesResponse>;
export type CreateSliceRequest = NormalizedRequest<SliceProto.CreateSliceRequest>;
export type UpdateSliceDefinitionRequest = NormalizedRequest<SliceProto.UpdateSliceDefinitionRequest>;
export type SetSliceDescriptionRequest = NormalizedRequest<SliceProto.SetSliceDescriptionRequest>;
export type SetSliceMergeOnSubmitRequest = NormalizedRequest<SliceProto.SetSliceMergeOnSubmitRequest>;
export type SetSliceGitMirrorRequest = NormalizedRequest<SliceProto.SetSliceGitMirrorRequest>;
export type ReconcileSliceGitMirrorRequest = NormalizedRequest<SliceProto.ReconcileSliceGitMirrorRequest>;
export type SetSliceGitMirrorPausedRequest = NormalizedRequest<SliceProto.SetSliceGitMirrorPausedRequest>;
export type DismissSliceGitMirrorAlertRequest = NormalizedRequest<SliceProto.DismissSliceGitMirrorAlertRequest>;
export type ListSliceMembersResponse = NormalizedMessage<SliceProto.ListSliceMembersResponse>;
export type ListSharedSlicesResponse = NormalizedMessage<SliceProto.ListSharedSlicesResponse>;
export type ListSliceSecretsRequest = NormalizedRequest<SliceProto.ListSliceSecretsRequest>;
export type ListSliceSecretsResponse = NormalizedMessage<SliceProto.ListSliceSecretsResponse>;

// Changesets & stacks
export type SubmitRequirements = NormalizedMessage<ChangesetProto.SubmitRequirements>;
export type FileEdit = NormalizedMessage<ChangesetProto.FileEdit>;
export type PathCoverage = NormalizedMessage<ChangesetProto.PathCoverage>;
export type PathBase = NormalizedMessage<ChangesetProto.PathBase>;
export type PathSetEntry = NormalizedMessage<ChangesetProto.PathSetEntry>;
export type ConflictHunk = NormalizedMessage<ChangesetProto.ConflictHunk>;
export type PatchsetConflict = NormalizedMessage<ChangesetProto.PatchsetConflict>;
export type PatchsetConversationSummary = NormalizedMessage<ChangesetProto.PatchsetConversationSummary>;
export type ConversationToolCall = NormalizedMessage<ChangesetProto.ConversationToolCall>;
export type ConversationTurn = NormalizedMessage<ChangesetProto.ConversationTurn>;
export type PatchsetConversation = NormalizedMessage<ChangesetProto.PatchsetConversation>;
export type AttachPatchsetConversationRequest = NormalizedRequest<ChangesetProto.AttachPatchsetConversationRequest>;
export type GetPatchsetConversationRequest = NormalizedRequest<ChangesetProto.GetPatchsetConversationRequest>;
export type GetPatchsetConversationResponse = NormalizedMessage<ChangesetProto.GetPatchsetConversationResponse>;
export type Patchset = NormalizedMessage<ChangesetProto.Patchset>;
export type ChangesetApproval = NormalizedMessage<ChangesetProto.ChangesetApproval>;
export type ApprovalRequirement = NormalizedMessage<ChangesetProto.ApprovalRequirement>;
export type ApprovalStatus = NormalizedMessage<ChangesetProto.ApprovalStatus>;
export type PatchsetCIApprovalStatus = NormalizedMessage<ChangesetProto.PatchsetCIApprovalStatus>;
export type ChangesetCheckSummary = NormalizedMessage<ChangesetProto.ChangesetCheckSummary>;
export type ChangesetLinkedIssue = NormalizedMessage<ChangesetProto.ChangesetLinkedIssue>;
export type ReviewComment = NormalizedMessage<ChangesetProto.ReviewComment>;
export type ReviewThread = NormalizedMessage<ChangesetProto.ReviewThread>;
export type ChangesetReview = NormalizedMessage<ChangesetProto.ChangesetReview>;
export type ListReviewThreadsRequest = NormalizedRequest<ChangesetProto.ListReviewThreadsRequest>;
export type ListReviewThreadsResponse = NormalizedMessage<ChangesetProto.ListReviewThreadsResponse>;
export type CreateReviewThreadRequest = NormalizedRequest<ChangesetProto.CreateReviewThreadRequest>;
export type ReplyReviewThreadRequest = NormalizedRequest<ChangesetProto.ReplyReviewThreadRequest>;
export type SetReviewThreadStatusRequest = NormalizedRequest<ChangesetProto.SetReviewThreadStatusRequest>;
export type SubmitChangesetReviewRequest = NormalizedRequest<ChangesetProto.SubmitChangesetReviewRequest>;
export type ListChangesetReviewsRequest = NormalizedRequest<ChangesetProto.ListChangesetReviewsRequest>;
export type ListChangesetReviewsResponse = NormalizedMessage<ChangesetProto.ListChangesetReviewsResponse>;
export type Changeset = NormalizedMessage<ChangesetProto.Changeset>;
export type ChangesetStack = NormalizedMessage<ChangesetProto.ChangesetStack>;
export type ChangesetStackEntry = NormalizedMessage<ChangesetProto.ChangesetStackEntry>;
export type SubmitStackEntryResult = NormalizedMessage<ChangesetProto.SubmitStackEntryResult>;
export type LandQueueEntry = NormalizedMessage<ChangesetProto.LandQueueEntry>;
export type EnqueueLandRequest = NormalizedRequest<ChangesetProto.EnqueueLandRequest>;
export type CreateChangesetRequest = NormalizedRequest<ChangesetProto.CreateChangesetRequest>;
export type GetChangesetRequest = NormalizedRequest<ChangesetProto.GetChangesetRequest>;
export type ListChangesetsRequest = NormalizedRequest<ChangesetProto.ListChangesetsRequest>;
export type ListChangesetsResponse = NormalizedMessage<ChangesetProto.ListChangesetsResponse>;
export type DiffChangesetRequest = NormalizedRequest<ChangesetProto.DiffChangesetRequest>;
export type DiffChangesetResponse = NormalizedMessage<ChangesetProto.DiffChangesetResponse>;
export type UpdateChangesetRequest = NormalizedRequest<ChangesetProto.UpdateChangesetRequest>;
export type UpdateChangesetInfoRequest = NormalizedRequest<ChangesetProto.UpdateChangesetInfoRequest>;
export type ApproveChangesetRequest = NormalizedRequest<ChangesetProto.ApproveChangesetRequest>;
export type ApproveChangesetResponse = NormalizedMessage<ChangesetProto.ApproveChangesetResponse>;
export type SubmitChangesetRequest = NormalizedRequest<ChangesetProto.SubmitChangesetRequest>;
export type SubmitChangesetResponse = NormalizedMessage<ChangesetProto.SubmitChangesetResponse>;
export type AbandonChangesetRequest = NormalizedRequest<ChangesetProto.AbandonChangesetRequest>;
export type CopyPathRequest = NormalizedRequest<ChangesetProto.CopyPathRequest>;
export type MovePathRequest = NormalizedRequest<ChangesetProto.MovePathRequest>;
export type PathOperationResponse = NormalizedMessage<ChangesetProto.PathOperationResponse>;
export type ListStacksRequest = NormalizedRequest<ChangesetProto.ListStacksRequest>;
export type ListStacksResponse = NormalizedMessage<ChangesetProto.ListStacksResponse>;

// Checks
export type CheckAnnotation = NormalizedMessage<CheckProto.CheckAnnotation>;
export type CheckEvidence = NormalizedMessage<CheckProto.CheckEvidence>;
export type CheckVerdict = NormalizedMessage<CheckProto.CheckVerdict>;
export type ListChecksRequest = NormalizedRequest<CheckProto.ListChecksRequest>;
export type ListChecksResponse = NormalizedMessage<CheckProto.ListChecksResponse>;
export type GetCheckEvidenceLogRequest = NormalizedRequest<CheckProto.GetCheckEvidenceLogRequest>;
export type GetCheckEvidenceLogResponse = NormalizedMessage<CheckProto.GetCheckEvidenceLogResponse>;
export type ReportExternalCheckRequest = NormalizedRequest<CheckProto.ReportExternalCheckRequest>;
export type ApproveLocalAttestationRequest = NormalizedRequest<CheckProto.ApproveLocalAttestationRequest>;
export type AllowPatchsetSecretsRequest = NormalizedRequest<CheckProto.AllowPatchsetSecretsRequest>;
export type AllowPatchsetSecretsResponse = NormalizedMessage<CheckProto.AllowPatchsetSecretsResponse>;
export type ApprovePatchsetCIRequest = NormalizedRequest<CheckProto.ApprovePatchsetCIRequest>;
export type ApprovePatchsetCIResponse = NormalizedMessage<CheckProto.ApprovePatchsetCIResponse>;

// Notifications & live events
export type MirrorAlert = NormalizedMessage<NotificationProto.MirrorAlert>;
export type Notification = NormalizedMessage<NotificationProto.Notification>;
export type ListNotificationsRequest = NormalizedRequest<NotificationProto.ListNotificationsRequest>;
export type ListNotificationsResponse = NormalizedMessage<NotificationProto.ListNotificationsResponse>;
export type MarkNotificationReadRequest = NormalizedRequest<NotificationProto.MarkNotificationReadRequest>;
export type MarkAllNotificationsReadResponse = NormalizedMessage<NotificationProto.MarkAllNotificationsReadResponse>;
export type WatchEventsRequest = NormalizedRequest<NotificationProto.WatchEventsRequest>;
export type WatchEvent = NormalizedMessage<NotificationProto.WatchEvent>;

// Issues
export type IssueLinkedChangeset = NormalizedMessage<IssueProto.IssueLinkedChangeset>;
export type Issue = NormalizedMessage<IssueProto.Issue>;
export type IssueComment = NormalizedMessage<IssueProto.IssueComment>;
export type CreateIssueRequest = NormalizedRequest<IssueProto.CreateIssueRequest>;
export type GetIssueRequest = NormalizedRequest<IssueProto.GetIssueRequest>;
export type ListIssuesRequest = NormalizedRequest<IssueProto.ListIssuesRequest>;
export type ListIssuesResponse = NormalizedMessage<IssueProto.ListIssuesResponse>;
export type UpdateIssueRequest = NormalizedRequest<IssueProto.UpdateIssueRequest>;
export type CreateIssueCommentRequest = NormalizedRequest<IssueProto.CreateIssueCommentRequest>;
export type ListIssueCommentsRequest = NormalizedRequest<IssueProto.ListIssueCommentsRequest>;
export type ListIssueCommentsResponse = NormalizedMessage<IssueProto.ListIssueCommentsResponse>;

// Releases
export type ReleaseAsset = NormalizedMessage<ReleaseProto.ReleaseAsset>;
export type Release = NormalizedMessage<ReleaseProto.Release>;
export type CreateReleaseRequest = NormalizedRequest<ReleaseProto.CreateReleaseRequest>;
export type GetReleaseRequest = NormalizedRequest<ReleaseProto.GetReleaseRequest>;
export type ListReleasesRequest = NormalizedRequest<ReleaseProto.ListReleasesRequest>;
export type ListReleasesResponse = NormalizedMessage<ReleaseProto.ListReleasesResponse>;
export type UpdateReleaseRequest = NormalizedRequest<ReleaseProto.UpdateReleaseRequest>;
export type DeleteReleaseRequest = NormalizedRequest<ReleaseProto.DeleteReleaseRequest>;
export type UploadReleaseAssetRequest = NormalizedRequest<ReleaseProto.UploadReleaseAssetRequest>;
export type DeleteReleaseAssetRequest = NormalizedRequest<ReleaseProto.DeleteReleaseAssetRequest>;

// Runners
export type Runner = NormalizedMessage<RunnerTypesProto.Runner>;
export type RunnerMetadata = NormalizedMessage<RunnerTypesProto.RunnerMetadata>;
export type RunnerStatsSummary = NormalizedMessage<RunnerTypesProto.RunnerStatsSummary>;
export type RunnerWorkflowStat = NormalizedMessage<RunnerProto.RunnerWorkflowStat>;
export type RunnerStatsBucket = NormalizedMessage<RunnerProto.RunnerStatsBucket>;
export type RunnerRecentRun = NormalizedMessage<RunnerProto.RunnerRecentRun>;
export type ListRunnersRequest = NormalizedRequest<RunnerProto.ListRunnersRequest>;
export type ListRunnersResponse = NormalizedMessage<RunnerProto.ListRunnersResponse>;
export type GetRunnerStatsRequest = NormalizedRequest<RunnerProto.GetRunnerStatsRequest>;
export type GetRunnerStatsResponse = NormalizedMessage<RunnerProto.GetRunnerStatsResponse>;
export type RenameRunnerRequest = NormalizedRequest<RunnerProto.RenameRunnerRequest>;
export type ExposeRunnerRequest = NormalizedRequest<RunnerProto.ExposeRunnerRequest>;
export type UnexposeRunnerRequest = NormalizedRequest<RunnerProto.UnexposeRunnerRequest>;
export type SetRunnerLabelsRequest = NormalizedRequest<RunnerProto.SetRunnerLabelsRequest>;
export type GetAccountRunnerPoolRequest = NormalizedRequest<RunnerProto.GetAccountRunnerPoolRequest>;
export type SetAccountRunnerPoolRequest = NormalizedRequest<RunnerProto.SetAccountRunnerPoolRequest>;
export type SetSliceRunnerPoolRequest = NormalizedRequest<RunnerProto.SetSliceRunnerPoolRequest>;
export type RunnerPoolResponse = NormalizedMessage<RunnerProto.RunnerPoolResponse>;

// Secrets
export type SecretScope = NormalizedMessage<SecretProto.SecretScope>;
export type Secret = NormalizedMessage<SecretProto.Secret>;
export type ListSecretsRequest = NormalizedRequest<SecretProto.ListSecretsRequest>;
export type ListSecretsResponse = NormalizedMessage<SecretProto.ListSecretsResponse>;
export type CreateSecretRequest = NormalizedRequest<SecretProto.CreateSecretRequest>;
export type UpdateSecretRequest = NormalizedRequest<SecretProto.UpdateSecretRequest>;

// Workflows & folder policy
export type AllowedActions = NormalizedMessage<WorkflowProto.AllowedActions>;
export type WorkflowInputSpec = NormalizedMessage<WorkflowProto.WorkflowInputSpec>;
export type WorkflowManualPolicy = NormalizedMessage<WorkflowProto.WorkflowManualPolicy>;
export type WorkflowBashAction = NormalizedMessage<WorkflowProto.WorkflowBashAction>;
export type WorkflowEventFilter = NormalizedMessage<WorkflowProto.WorkflowEventFilter>;
export type WorkflowScheduleInfo = NormalizedMessage<WorkflowProto.WorkflowScheduleInfo>;
export type WorkflowUsesAction = NormalizedMessage<WorkflowProto.WorkflowUsesAction>;
export type WorkflowAgentAction = NormalizedMessage<WorkflowProto.WorkflowAgentAction>;
export type WorkflowCheckDeclaration = NormalizedMessage<WorkflowProto.WorkflowCheckDeclaration>;
export type WorkflowStepDefinition = NormalizedMessage<WorkflowProto.WorkflowStepDefinition>;
export type WorkflowPipelineStep = NormalizedMessage<WorkflowProto.WorkflowPipelineStep>;
export type WorkflowRunSummary = NormalizedMessage<WorkflowProto.WorkflowRunSummary>;
export type WorkflowDefinition = NormalizedMessage<WorkflowProto.WorkflowDefinition>;
export type WorkflowDefinitionProblem = NormalizedMessage<WorkflowProto.WorkflowDefinitionProblem>;
export type WorkflowRun = NormalizedMessage<WorkflowProto.WorkflowRun>;
export type WorkflowRunLog = NormalizedMessage<WorkflowProto.WorkflowRunLog>;
export type WorkflowRunArtifact = NormalizedMessage<WorkflowProto.WorkflowRunArtifact>;
export type FolderOwnerRule = NormalizedMessage<WorkflowProto.FolderOwnerRule>;
export type FolderCheckDefinition = NormalizedMessage<WorkflowProto.FolderCheckDefinition>;
export type FolderMergeRule = NormalizedMessage<WorkflowProto.FolderMergeRule>;
export type FolderSchemaRule = NormalizedMessage<WorkflowProto.FolderSchemaRule>;
export type FolderSecretEntry = NormalizedMessage<WorkflowProto.FolderSecretEntry>;
export type FolderPolicyProblem = NormalizedMessage<WorkflowProto.FolderPolicyProblem>;
export type GetFolderPolicyRequest = NormalizedRequest<WorkflowProto.GetFolderPolicyRequest>;
export type FolderPolicyResponse = NormalizedMessage<WorkflowProto.FolderPolicyResponse>;
export type ListWorkflowsRequest = NormalizedRequest<WorkflowProto.ListWorkflowsRequest>;
export type ListWorkflowsResponse = NormalizedMessage<WorkflowProto.ListWorkflowsResponse>;
export type GetWorkflowRequest = NormalizedRequest<WorkflowProto.GetWorkflowRequest>;
export type ListRunsRequest = NormalizedRequest<WorkflowProto.ListRunsRequest>;
export type ListRunsResponse = NormalizedMessage<WorkflowProto.ListRunsResponse>;
export type GetRunRequest = NormalizedRequest<WorkflowProto.GetRunRequest>;
export type ListRunLogsRequest = NormalizedRequest<WorkflowProto.ListRunLogsRequest>;
export type ListRunLogsResponse = NormalizedMessage<WorkflowProto.ListRunLogsResponse>;
export type ListRunArtifactsRequest = NormalizedRequest<WorkflowProto.ListRunArtifactsRequest>;
export type ListRunArtifactsResponse = NormalizedMessage<WorkflowProto.ListRunArtifactsResponse>;
export type TriggerWorkflowRequest = NormalizedRequest<WorkflowProto.TriggerWorkflowRequest>;
export type TriggerWorkflowResponse = NormalizedMessage<WorkflowProto.TriggerWorkflowResponse>;
export type RerunRunRequest = NormalizedRequest<WorkflowProto.RerunRunRequest>;
export type RerunRunResponse = NormalizedMessage<WorkflowProto.RerunRunResponse>;
export type CancelRunRequest = NormalizedRequest<WorkflowProto.CancelRunRequest>;
export type CancelRunResponse = NormalizedMessage<WorkflowProto.CancelRunResponse>;
export type InspectTemplateRequest = NormalizedRequest<WorkflowProto.InspectTemplateRequest>;
export type TransitiveTemplatePin = NormalizedMessage<WorkflowProto.TransitiveTemplatePin>;
export type InspectTemplateResponse = NormalizedMessage<WorkflowProto.InspectTemplateResponse>;
export type WorkflowSliceGrant = NormalizedMessage<WorkflowProto.WorkflowSliceGrant>;
export type ApproveSliceBindingRequest = NormalizedRequest<WorkflowProto.ApproveSliceBindingRequest>;
export type RevokeSliceBindingRequest = NormalizedRequest<WorkflowProto.RevokeSliceBindingRequest>;
export type RevokeSliceBindingResponse = NormalizedMessage<WorkflowProto.RevokeSliceBindingResponse>;
export type ListSliceBindingsRequest = NormalizedRequest<WorkflowProto.ListSliceBindingsRequest>;
export type ListSliceBindingsResponse = NormalizedMessage<WorkflowProto.ListSliceBindingsResponse>;

// Code intelligence
export type CodeIntelPrecision = "precise" | "precise_mapped" | "heuristic";
export type CodeIntelIndex = NormalizedMessage<CodeIntelProto.CodeIntelIndex>;
export type UploadCodeIntelIndexRequest = NormalizedRequest<CodeIntelProto.UploadCodeIntelIndexRequest>;
export type ListCodeIntelIndexesRequest = NormalizedRequest<CodeIntelProto.ListCodeIntelIndexesRequest>;
export type ListCodeIntelIndexesResponse = NormalizedMessage<CodeIntelProto.ListCodeIntelIndexesResponse>;
export type DeleteCodeIntelIndexRequest = NormalizedRequest<CodeIntelProto.DeleteCodeIntelIndexRequest>;
export type CodeIntelOccurrence = NormalizedMessage<CodeIntelProto.CodeIntelOccurrence>;
export type GetFileCodeIntelRequest = NormalizedRequest<CodeIntelProto.GetFileCodeIntelRequest>;
export type GetFileCodeIntelResponse = NormalizedMessage<CodeIntelProto.GetFileCodeIntelResponse>;
export type CodeIntelLocation = NormalizedMessage<CodeIntelProto.CodeIntelLocation>;
export type ResolveSymbolRequest = NormalizedRequest<CodeIntelProto.ResolveSymbolRequest>;
export type ResolveSymbolResponse = NormalizedMessage<CodeIntelProto.ResolveSymbolResponse>;
export type AnalyzeChangesetImpactRequest = NormalizedRequest<CodeIntelProto.AnalyzeChangesetImpactRequest>;
export type AnalyzeChangesetImpactResponse = NormalizedMessage<CodeIntelProto.AnalyzeChangesetImpactResponse>;
export type ImpactReference = NormalizedMessage<CodeIntelProto.ImpactReference>;
export type ImpactChangedSymbol = NormalizedMessage<CodeIntelProto.ImpactChangedSymbol>;
export type ImpactFileSummary = NormalizedMessage<CodeIntelProto.ImpactFileSummary>;
export type ImpactDirectorySummary = NormalizedMessage<CodeIntelProto.ImpactDirectorySummary>;
export type ImpactSemanticConflict = NormalizedMessage<CodeIntelProto.ImpactSemanticConflict>;
export type ImpactCoverage = NormalizedMessage<CodeIntelProto.ImpactCoverage>;
export type GetCodeMapRequest = NormalizedRequest<CodeIntelProto.GetCodeMapRequest>;
export type GetCodeMapResponse = NormalizedMessage<CodeIntelProto.GetCodeMapResponse>;
export type CodeMapFile = NormalizedMessage<CodeIntelProto.CodeMapFile>;
export type CodeMapSymbol = NormalizedMessage<CodeIntelProto.CodeMapSymbol>;

