import { create, fromBinary, toBinary, type DescMethod, type DescService } from "@bufbuild/protobuf";
import http from "node:http";
import type { AddressInfo } from "node:net";

import { decodeMessage, encodeMessage } from "../src/api/codec";
import { AuthService } from "../src/gen/proto/core/v1/auth_pb";
import { BlobService } from "../src/gen/proto/core/v1/blob_pb";
import { ChangesetService, ChangesetStackService } from "../src/gen/proto/core/v1/changeset_pb";
import { CheckService } from "../src/gen/proto/core/v1/check_pb";
import { CodeIntelService } from "../src/gen/proto/core/v1/codeintel_pb";
import { IssueService } from "../src/gen/proto/core/v1/issue_pb";
import { NotificationService } from "../src/gen/proto/core/v1/notification_pb";
import { ReleaseService } from "../src/gen/proto/core/v1/release_pb";
import { RepositoryService } from "../src/gen/proto/core/v1/repository_pb";
import { RunnerService } from "../src/gen/proto/core/v1/runner_pb";
import { SecretService } from "../src/gen/proto/core/v1/secret_pb";
import { SliceService } from "../src/gen/proto/core/v1/slice_pb";
import { WorkflowService } from "../src/gen/proto/core/v1/workflow_pb";

const API_SERVICES: readonly DescService[] = [
  AuthService,
  RunnerService,
  BlobService,
  CheckService,
  ChangesetService,
  ChangesetStackService,
  CodeIntelService,
  IssueService,
  NotificationService,
  ReleaseService,
  RepositoryService,
  SecretService,
  SliceService,
  WorkflowService
];
import type {
  Changeset,
  Notification,
  Patchset,
  ReviewThread,
  Slice,
  WorkflowDefinition,
  WorkflowRun,
  WorkflowRunLog
} from "../src/api/types";

interface FaultConfig {
  code: string;
  message: string;
  method: string;
  remaining: number;
}

interface WatchStreamClient {
  isJson: boolean;
  logRunIds: Set<string>;
  res: http.ServerResponse;
}

interface MockFileEntry {
  content: string;
  hash: string;
}

interface MockState {
  blobs: Map<string, { content: string; hash: string }>;
  changesets: Map<string, Changeset>;
  commitSeq: number;
  commitId: string;
  diffs: Map<string, { changedPaths: string[]; diff: string }>;
  faults: Map<string, FaultConfig>;
  files: Map<string, MockFileEntry>;
  mirrorAlertCleared: boolean;
  notifications: Notification[];
  reviewThreads: Map<string, ReviewThread[]>;
  runLogs: Map<string, WorkflowRunLog[]>;
  runs: Map<string, WorkflowRun>;
  slice: Slice;
  workflows: Map<string, WorkflowDefinition>;
}

const DEFAULT_ACCOUNT = "acme";
const DEFAULT_SLICE = "app";
const INITIAL_COMMIT = "c000000000000000000000000000000000000001";
const SEED_CS_ID = "cs_review01";
const SEED_RUN_ID = "wrun_live01";
const SEED_PREV_RUN_ID = "wrun_prev01";

function hashText(text: string): string {
  let acc = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    acc ^= text.charCodeAt(i);
    acc = Math.imul(acc, 16777619);
  }
  return (acc >>> 0).toString(16).padStart(8, "0").repeat(5);
}

function buildUnifiedDiff(filePath: string, oldText: string | undefined, newText: string): string {
  const rel = filePath.replace(/^\/+/, "");
  const newLines = newText.replace(/\n$/, "").split("\n");
  if (oldText === undefined) {
    return [
      `diff --git a/${rel} b/${rel}`,
      "new file mode 100644",
      "--- /dev/null",
      `+++ b/${rel}`,
      `@@ -0,0 +1,${newLines.length} @@`,
      ...newLines.map((line) => `+${line}`),
      ""
    ].join("\n");
  }
  const oldLines = oldText.replace(/\n$/, "").split("\n");
  return [
    `diff --git a/${rel} b/${rel}`,
    `--- a/${rel}`,
    `+++ b/${rel}`,
    `@@ -1,${oldLines.length} +1,${newLines.length} @@`,
    ...oldLines.map((line) => `-${line}`),
    ...newLines.map((line) => `+${line}`),
    ""
  ].join("\n");
}

function createInitialState(): MockState {
  const now = "2026-12-29T18:00:00Z";
  const readmeContent = "# Acme App\n\nWelcome to Acme.\n";
  const mainOldContent = 'export function greet(name: string) {\n  return `Hello ${name}`;\n}\n';
  const mainNewContent =
    'export function greet(name: string) {\n  const clean = name.trim() || "world";\n  return `Hello, ${clean}!`;\n}\n';

  const files = new Map<string, MockFileEntry>([
    ["/acme/app/README.md", { content: readmeContent, hash: hashText(readmeContent) }],
    ["/acme/app/src/main.ts", { content: mainOldContent, hash: hashText(mainOldContent) }]
  ]);

  const slice: Slice = {
    id: "sl_acme_app",
    ref: { account: DEFAULT_ACCOUNT, slice: DEFAULT_SLICE },
    definition: {
      sliceId: "sl_acme_app",
      version: "1",
      includedPaths: ["/acme/app"],
      visibility: "private"
    },
    description: "Acme main web service",
    viewerRole: "owner"
  };

  const reviewPatchset: Patchset = {
    id: "ps_review01_1",
    number: "1",
    baseCommitId: INITIAL_COMMIT,
    changedPaths: ["/acme/app/src/main.ts"],
    createdAt: now
  };

  const reviewChangeset: Changeset = {
    id: SEED_CS_ID,
    title: "Trim empty greet input",
    description: "Normalize whitespace before greeting.",
    author: "bob",
    authoringSlice: { account: DEFAULT_ACCOUNT, slice: DEFAULT_SLICE },
    baseCommitId: INITIAL_COMMIT,
    status: "draft",
    currentPatchsetId: reviewPatchset.id,
    currentPatchsetNumber: "1",
    affectedPaths: ["/acme/app/src/main.ts"],
    patchsets: [reviewPatchset],
    approvals: [],
    createdAt: now,
    updatedAt: now
  };

  const liveRun: WorkflowRun = {
    id: SEED_RUN_ID,
    account: DEFAULT_ACCOUNT,
    workflowId: "deploy-web",
    folder: "/acme/app",
    action: "bash",
    executionTarget: "hosted",
    eventKind: "manual",
    triggeredBy: "alice",
    phase: "running",
    createdAt: now,
    startedAt: now,
    executionEpoch: 1,
    allowedActions: {
      cancel: true,
      rerun: true,
      readLogs: true,
      readArtifacts: true
    }
  };

  const prevRun: WorkflowRun = {
    id: SEED_PREV_RUN_ID,
    account: DEFAULT_ACCOUNT,
    workflowId: "deploy-web",
    folder: "/acme/app",
    action: "bash",
    executionTarget: "hosted",
    eventKind: "push",
    triggeredBy: "alice",
    phase: "completed",
    conclusion: "succeeded",
    createdAt: "2026-12-29T17:00:00Z",
    startedAt: "2026-12-29T17:00:02Z",
    finishedAt: "2026-12-29T17:00:45Z",
    executionEpoch: 1,
    allowedActions: {
      cancel: false,
      rerun: true,
      readLogs: true,
      readArtifacts: true
    }
  };

  const workflows = new Map<string, WorkflowDefinition>([
    [
      "deploy-web",
      {
        id: "deploy-web",
        name: "deploy-web",
        displayName: "Deploy Web",
        description: "Build and deploy the web application.",
        folder: "/acme/app",
        configFile: "/acme/app/.gitslice/workflows/deploy-web.yaml",
        action: "bash",
        executionTarget: "hosted",
        enabled: true,
        on: ["manual", "push"],
        manual: { roles: ["admin", "writer"] },
        lastRun: liveRun,
        allowedActions: { trigger: true, manageGrants: true }
      }
    ],
    [
      "nightly-backup",
      {
        id: "nightly-backup",
        name: "nightly-backup",
        displayName: "Nightly Backup",
        description: "Snapshot repository metadata nightly.",
        folder: "/acme/app",
        configFile: "/acme/app/.gitslice/workflows/nightly-backup.yaml",
        action: "bash",
        executionTarget: "hosted",
        enabled: true,
        on: ["schedule"],
        schedule: {
          cron: "0 3 * * *",
          timezone: "UTC",
          nextFireAt: "2026-12-30T03:00:00Z"
        },
        allowedActions: { trigger: false, manageGrants: true }
      }
    ],
    [
      "ci-build",
      {
        id: "ci-build",
        name: "ci-build",
        displayName: "CI Build",
        description: "Run type-check, build, and browser tests.",
        folder: "/acme/app",
        configFile: "/acme/app/.gitslice/config.yaml",
        action: "bash",
        executionTarget: "hosted",
        enabled: true,
        on: ["changeset"],
        required: true,
        checks: [{ checkKey: "build", name: "build", required: true }],
        allowedActions: { trigger: false, manageGrants: true }
      }
    ]
  ]);

  const notifications: Notification[] = [
    {
      id: "notif_1",
      kind: "changeset.commented",
      title: "Review requested on Trim empty greet input",
      body: "bob requested review on cs_review01",
      href: `/cs/${SEED_CS_ID}`,
      read: false,
      createdAt: now
    }
  ];

  const runLogs = new Map<string, WorkflowRunLog[]>([
    [
      SEED_RUN_ID,
      [
        {
          seq: "1",
          executionEpoch: 1,
          stream: "stdout",
          chunk: "Installing dependencies...\n",
          createdAt: now
        },
        {
          seq: "2",
          executionEpoch: 1,
          stream: "stdout",
          chunk: "Building production bundle...\n",
          createdAt: now
        }
      ]
    ],
    [
      SEED_PREV_RUN_ID,
      [
        {
          seq: "1",
          executionEpoch: 1,
          stream: "stdout",
          chunk: "Deploy succeeded cleanly.\n",
          createdAt: "2026-12-29T17:00:40Z"
        }
      ]
    ]
  ]);

  return {
    blobs: new Map(),
    changesets: new Map([[SEED_CS_ID, reviewChangeset]]),
    commitSeq: 1,
    commitId: INITIAL_COMMIT,
    diffs: new Map([
      [
        SEED_CS_ID,
        {
          changedPaths: ["/acme/app/src/main.ts"],
          diff: buildUnifiedDiff("/acme/app/src/main.ts", mainOldContent, mainNewContent)
        }
      ]
    ]),
    faults: new Map(),
    files,
    mirrorAlertCleared: false,
    notifications,
    reviewThreads: new Map(),
    runLogs,
    runs: new Map([
      [SEED_RUN_ID, liveRun],
      [SEED_PREV_RUN_ID, prevRun]
    ]),
    slice,
    workflows
  };
}

function buildMethodTable(): Map<string, DescMethod> {
  const table = new Map<string, DescMethod>();
  for (const service of API_SERVICES) {
    for (const method of service.methods) {
      table.set(`/${service.typeName}/${method.name}`, method);
    }
  }
  return table;
}

function encodeConnectFrame(flags: number, payload: Uint8Array): Buffer {
  const frame = Buffer.allocUnsafe(5 + payload.length);
  frame.writeUInt8(flags, 0);
  frame.writeUInt32BE(payload.length, 1);
  Buffer.from(payload).copy(frame, 5);
  return frame;
}

function readBody(req: http.IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function setCorsHeaders(req: http.IncomingMessage, res: http.ServerResponse) {
  const origin = req.headers.origin;
  if (origin) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Credentials", "true");
  } else {
    res.setHeader("Access-Control-Allow-Origin", "*");
  }
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  const requestedHeaders = req.headers["access-control-request-headers"];
  res.setHeader(
    "Access-Control-Allow-Headers",
    typeof requestedHeaders === "string" && requestedHeaders.trim()
      ? requestedHeaders
      : "Authorization, Content-Type, Connect-Protocol-Version, Connect-Timeout-Ms, Connect-Accept-Encoding, Connect-Content-Encoding, X-User-Agent, X-Gitslice-OIDC-Auth, X-Gitslice-Agent-Auth"
  );
  res.setHeader(
    "Access-Control-Expose-Headers",
    "Content-Type, Connect-Protocol-Version, Connect-Content-Encoding"
  );
}

function listDirectoryEntries(files: Map<string, MockFileEntry>, dirPath: string) {
  const prefix = dirPath === "/" ? "/" : `${dirPath.replace(/\/+$/, "")}/`;
  const dirs = new Set<string>();
  const directFiles: Array<{ contentHash: string; name: string; path: string; size: string }> = [];

  for (const [fullPath, entry] of files.entries()) {
    if (!fullPath.startsWith(prefix)) {
      continue;
    }
    const rest = fullPath.slice(prefix.length);
    if (!rest) {
      continue;
    }
    const slash = rest.indexOf("/");
    if (slash >= 0) {
      dirs.add(rest.slice(0, slash));
    } else {
      directFiles.push({
        path: fullPath,
        name: rest,
        contentHash: entry.hash,
        size: String(Buffer.byteLength(entry.content, "utf8"))
      });
    }
  }

  return [
    ...Array.from(dirs)
      .sort()
      .map((name) => ({
        path: `${prefix}${name}`,
        name,
        kind: "ENTRY_KIND_DIRECTORY",
        size: "0",
        mode: 0o040755
      })),
    ...directFiles
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((file) => ({
        path: file.path,
        name: file.name,
        kind: "ENTRY_KIND_FILE",
        size: file.size,
        contentHash: file.contentHash,
        mode: 0o100644
      }))
  ];
}

export interface StartedMockApiServer {
  close(): Promise<void>;
  port: number;
  url: string;
}

export async function startMockApiServer(options?: {
  port?: number;
}): Promise<StartedMockApiServer> {
  const methods = buildMethodTable();
  let state = createInitialState();
  let csCounter = 1;
  let blobCounter = 1;
  let threadCounter = 1;
  let runCounter = 1;
  const watchClients = new Set<WatchStreamClient>();
  const watchMethod = methods.get("/gitslice.core.v1.NotificationService/WatchEvents");

  function resolveChangesetId(raw: unknown): string {
    const id = String(raw || "");
    if (!id) return id;
    if (state.changesets.has(id)) return id;
    if (!id.startsWith("cs_") && state.changesets.has(`cs_${id}`)) {
      return `cs_${id}`;
    }
    return id;
  }

  function encodeWatchEventFrame(isJson: boolean, eventObj: Record<string, unknown>): Buffer {
    if (isJson) {
      return encodeConnectFrame(0x00, Buffer.from(JSON.stringify(eventObj), "utf8"));
    }
    const msg = create(watchMethod!.output, encodeMessage(watchMethod!.output, eventObj) as never);
    return encodeConnectFrame(0x00, toBinary(watchMethod!.output, msg));
  }

  function pushWatchEvent(eventObj: Record<string, unknown>, targetRunId?: string) {
    if (!watchMethod) return;
    for (const client of watchClients) {
      if (targetRunId && !client.logRunIds.has(targetRunId)) {
        continue;
      }
      if (!client.res.writableEnded) {
        client.res.write(encodeWatchEventFrame(client.isJson, eventObj));
      }
    }
  }

  function dispatchUnary(methodName: string, req: Record<string, unknown>): Record<string, unknown> {
    const now = "2026-12-29T18:05:00Z";

    switch (methodName) {
      case "GetAuthStatus":
        return {
          subjectId: "sub_alice",
          accounts: ["alice", DEFAULT_ACCOUNT],
          needsUsername: false,
          memberships: [
            { account: "alice", kind: "personal", role: "owner" },
            { account: DEFAULT_ACCOUNT, kind: "organization", role: "owner" }
          ]
        };

      case "GetAccountProfile": {
        const account = String(req.account || DEFAULT_ACCOUNT);
        return {
          account,
          kind: account === "alice" ? "personal" : "organization",
          displayName: account === "alice" ? "Alice Dev" : "Acme Corp",
          bio: "Deterministic E2E account"
        };
      }

      case "ListMyInvitations":
        return { invitations: [] };

      case "ListOwnedAgents":
        return { agents: [] };

      case "ListSlices":
        return {
          slices: [state.slice],
          accountKind: "organization",
          nextCursor: ""
        };

      case "ResolveSlice":
      case "GetSlice":
        return state.slice as unknown as Record<string, unknown>;

      case "GetRef":
      case "GetLatestState":
        return {
          refName: "refs/accounts/acme/main",
          commitId: state.commitId
        };

      case "ResolvePath": {
        const target = String(req.path || "/acme/app").replace(/\/+$/, "") || "/";
        const file = state.files.get(target);
        if (file) {
          return {
            entry: {
              path: target,
              name: target.split("/").pop() || target,
              kind: "ENTRY_KIND_FILE",
              size: String(Buffer.byteLength(file.content, "utf8")),
              contentHash: file.hash,
              mode: 0o100644
            }
          };
        }
        return {
          entry: {
            path: target,
            name: target.split("/").pop() || target,
            kind: "ENTRY_KIND_DIRECTORY",
            size: "0",
            mode: 0o040755
          }
        };
      }

      case "ListDirectory": {
        const dirPath = String(req.path || "/acme/app");
        return {
          entries: listDirectoryEntries(state.files, dirPath)
        };
      }

      case "ReadFile": {
        const target = String(req.path || "");
        const file = state.files.get(target);
        if (!file) {
          throw Object.assign(new Error(`File not found: ${target}`), {
            connectCode: "not_found",
            httpStatus: 404
          });
        }
        return {
          data: Buffer.from(file.content, "utf8").toString("base64"),
          offset: "0",
          contentHash: file.hash
        };
      }

      case "RenderFile": {
        const target = String(req.path || "");
        const file = state.files.get(target);
        return {
          html: file ? `<p>${file.content.replace(/</g, "&lt;")}</p>` : "",
          contentHash: file?.hash ?? ""
        };
      }

      case "ListCodeIntelIndexes":
        return { indexes: [] };

      case "UploadBlob": {
        const rawBase64 = String(req.data || "");
        const content = Buffer.from(rawBase64, "base64").toString("utf8");
        const blobId = `blob_e2e_${blobCounter++}`;
        const hash = hashText(content);
        state.blobs.set(blobId, { content, hash });
        return {
          blobId,
          contentHash: hash,
          size: String(Buffer.byteLength(content, "utf8"))
        };
      }

      case "ListChangesets": {
        const statusFilter = String(req.status || "");
        const items = Array.from(state.changesets.values()).filter(
          (cs) => !statusFilter || cs.status === statusFilter
        );
        return { changesets: items, nextCursor: "" };
      }

      case "CreateChangeset": {
        const id = `cs_web0${csCounter++}`;
        const cs: Changeset = {
          id,
          title: String(req.title || "Web edits to acme/app"),
          description: String(req.description || ""),
          author: "alice",
          authoringSlice: { account: DEFAULT_ACCOUNT, slice: DEFAULT_SLICE },
          baseCommitId: String(req.baseCommitId || state.commitId),
          status: "draft",
          currentPatchsetId: "",
          currentPatchsetNumber: "0",
          affectedPaths: [],
          patchsets: [],
          approvals: [],
          createdAt: now,
          updatedAt: now
        };
        state.changesets.set(id, cs);
        return cs as unknown as Record<string, unknown>;
      }

      case "UpdateChangeset": {
        const csId = resolveChangesetId(req.changesetId);
        const cs = state.changesets.get(csId);
        if (!cs) {
          throw Object.assign(new Error(`Changeset not found: ${csId}`), {
            connectCode: "not_found",
            httpStatus: 404
          });
        }
        const edits = Array.isArray(req.fileEdits)
          ? (req.fileEdits as Array<{
              blobId?: string;
              contentHash?: string;
              op?: string;
              path?: string;
            }>)
          : [];
        const changedPaths: string[] = [];
        const diffChunks: string[] = [];
        for (const edit of edits) {
          const p = String(edit.path || "");
          if (!p) continue;
          changedPaths.push(p);
          const blob = edit.blobId ? state.blobs.get(edit.blobId) : undefined;
          const prev = state.files.get(p)?.content;
          if (blob) {
            diffChunks.push(buildUnifiedDiff(p, prev, blob.content));
          }
        }
        const nextNum = (cs.patchsets?.length ?? 0) + 1;
        const patchset: Patchset = {
          id: `ps_${csId}_${nextNum}`,
          number: String(nextNum),
          baseCommitId: String(req.baseCommitId || state.commitId),
          changedPaths,
          fileEdits: edits,
          createdAt: now
        };
        cs.patchsets = [...(cs.patchsets ?? []), patchset];
        cs.currentPatchsetId = patchset.id;
        cs.currentPatchsetNumber = patchset.number;
        cs.affectedPaths = changedPaths;
        cs.updatedAt = now;
        state.diffs.set(csId, {
          changedPaths,
          diff: diffChunks.join("\n")
        });
        return patchset as unknown as Record<string, unknown>;
      }

      case "GetChangeset": {
        const id = resolveChangesetId(req.changesetId);
        const cs = state.changesets.get(id);
        if (!cs) {
          throw Object.assign(new Error(`Changeset not found: ${id}`), {
            connectCode: "not_found",
            httpStatus: 404
          });
        }
        return cs as unknown as Record<string, unknown>;
      }

      case "DiffChangeset": {
        const id = resolveChangesetId(req.changesetId);
        const entry = state.diffs.get(id) ?? { changedPaths: [], diff: "" };
        return {
          changesetId: id,
          diff: entry.diff,
          changedPaths: entry.changedPaths
        };
      }

      case "ApproveChangeset": {
        const id = resolveChangesetId(req.changesetId);
        const cs = state.changesets.get(id);
        if (!cs) {
          throw Object.assign(new Error(`Changeset not found: ${id}`), {
            connectCode: "not_found",
            httpStatus: 404
          });
        }
        cs.approvals = [
          ...(cs.approvals ?? []),
          {
            patchsetId: cs.currentPatchsetId || "",
            subjectId: "sub_alice",
            username: "alice",
            createdAt: now
          }
        ];
        cs.updatedAt = now;
        return {
          changesetId: id,
          patchsetId: cs.currentPatchsetId || "",
          subjectId: "sub_alice"
        };
      }

      case "SubmitChangeset": {
        const id = resolveChangesetId(req.changesetId);
        const cs = state.changesets.get(id);
        if (!cs) {
          throw Object.assign(new Error(`Changeset not found: ${id}`), {
            connectCode: "not_found",
            httpStatus: 404
          });
        }
        // Apply uploaded writes into the mock repository state.
        const currentPs = (cs.patchsets ?? []).find((p) => p.id === cs.currentPatchsetId);
        for (const edit of currentPs?.fileEdits ?? []) {
          const p = edit.path ?? "";
          if (!p) continue;
          if (edit.op === "delete") {
            state.files.delete(p);
          } else if (edit.blobId && state.blobs.has(edit.blobId)) {
            const blob = state.blobs.get(edit.blobId)!;
            state.files.set(p, { content: blob.content, hash: blob.hash });
          }
        }
        state.commitSeq += 1;
        state.commitId = `c00000000000000000000000000000000000000${state.commitSeq}`;
        cs.status = "submitted";
        cs.updatedAt = now;
        return {
          commitId: state.commitId,
          targetRef: "refs/accounts/acme/main",
          newRefCommitId: state.commitId,
          status: "submitted"
        };
      }

      case "AbandonChangeset": {
        const id = resolveChangesetId(req.changesetId);
        const cs = state.changesets.get(id);
        if (cs) {
          cs.status = "abandoned";
          cs.updatedAt = now;
        }
        return (cs ?? {}) as unknown as Record<string, unknown>;
      }

      case "UpdateChangesetInfo": {
        const id = resolveChangesetId(req.changesetId);
        const cs = state.changesets.get(id);
        if (cs) {
          if (typeof req.title === "string") cs.title = req.title;
          if (typeof req.description === "string") cs.description = req.description;
          cs.updatedAt = now;
        }
        return (cs ?? {}) as unknown as Record<string, unknown>;
      }

      case "ListReviewThreads": {
        const id = resolveChangesetId(req.changesetId);
        return { threads: state.reviewThreads.get(id) ?? [] };
      }

      case "CreateReviewThread": {
        const id = resolveChangesetId(req.changesetId);
        const thread: ReviewThread = {
          id: `th_e2e_${threadCounter++}`,
          changesetId: id,
          patchsetId: String(req.patchsetId || ""),
          path: String(req.path || ""),
          side: String(req.side || "new"),
          startLine: Number(req.startLine || 1),
          endLine: Number(req.endLine || req.startLine || 1),
          status: "open",
          comments: [
            {
              id: `c_e2e_${threadCounter++}`,
              authorUsername: "alice",
              authorSubjectId: "sub_alice",
              body: String(req.body || ""),
              suggestion: typeof req.suggestion === "string" ? req.suggestion : "",
              createdAt: now
            }
          ],
          createdAt: now,
          updatedAt: now
        };
        const existing = state.reviewThreads.get(id) ?? [];
        state.reviewThreads.set(id, [...existing, thread]);
        return thread as unknown as Record<string, unknown>;
      }

      case "ReplyReviewThread": {
        const id = resolveChangesetId(req.changesetId);
        const threadId = String(req.threadId || "");
        const list = state.reviewThreads.get(id) ?? [];
        const thread = list.find((t) => t.id === threadId);
        const reply = {
          id: `c_e2e_${threadCounter++}`,
          authorUsername: "alice",
          authorSubjectId: "sub_alice",
          body: String(req.body || ""),
          createdAt: now
        };
        if (thread) {
          thread.comments = [...(thread.comments ?? []), reply];
        }
        return reply as unknown as Record<string, unknown>;
      }

      case "SetReviewThreadStatus": {
        const id = resolveChangesetId(req.changesetId);
        const threadId = String(req.threadId || "");
        const list = state.reviewThreads.get(id) ?? [];
        const thread = list.find((t) => t.id === threadId);
        if (thread) {
          thread.status = String(req.status || "resolved");
          thread.resolvedByUsername = "alice";
        }
        return (thread ?? {}) as unknown as Record<string, unknown>;
      }

      case "ListChangesetReviews":
        return { reviews: [] };

      case "SubmitChangesetReview":
        return {
          review: {
            id: "rev_e2e_1",
            authorUsername: "alice",
            verdict: String(req.verdict || "commented"),
            body: String(req.body || ""),
            createdAt: now
          }
        };

      case "ListChecks":
        return {
          checks: [
            {
              checkKey: "build",
              producerWorkflowId: "ci-build",
              required: true,
              status: "succeeded",
              activeEvidence: {
                evidenceKind: "workflow_run",
                summary: "All tests passed"
              }
            }
          ]
        };

      case "ListChangesetChecks":
        return { checks: [] };

      case "ListChangesetRuns":
        return { runs: [] };

      case "ListNotifications": {
        const mirrorAlerts = state.mirrorAlertCleared
          ? []
          : [
              {
                slice: { account: DEFAULT_ACCOUNT, slice: DEFAULT_SLICE },
                reason: "diverged",
                canCompare: true
              }
            ];
        const unreadCount = state.notifications.filter((n) => !n.read).length;
        return {
          notifications: state.notifications,
          pendingClaims: [],
          pendingInvitations: [],
          mirrorAlerts,
          unreadCount,
          actionableCount: unreadCount + mirrorAlerts.length
        };
      }

      case "MarkNotificationRead": {
        const id = String(req.id || "");
        state.notifications = state.notifications.map((n) =>
          n.id === id ? { ...n, read: true } : n
        );
        return {};
      }

      case "MarkAllNotificationsRead":
        state.notifications = state.notifications.map((n) => ({ ...n, read: true }));
        return {};

      case "GetSliceGitMirror":
        return {
          configured: true,
          url: "https://github.com/acme/app.git",
          branch: "main",
          paused: false,
          lastError: state.mirrorAlertCleared ? "" : "remote branch diverged"
        };

      case "ReconcileSliceGitMirror": {
        const apply = Boolean(req.apply);
        if (apply) {
          state.mirrorAlertCleared = true;
          return {
            url: "https://github.com/acme/app.git",
            branch: "main",
            state: "diverged",
            remoteCommits: 2,
            remoteHead: "aaaa111122223333444455556666777788889999",
            nativeCommit: state.commitId,
            treesMatch: true,
            markerCommit: "dddd999988887777666655554444333322221111"
          };
        }
        return {
          url: "https://github.com/acme/app.git",
          branch: "main",
          state: "diverged",
          remoteCommits: 2,
          remoteHead: "aaaa111122223333444455556666777788889999",
          nativeCommit: state.commitId,
          treesMatch: true,
          previewId: "prev_mirror_01"
        };
      }

      case "DismissSliceGitMirrorAlert":
        state.mirrorAlertCleared = true;
        return {};

      case "SetSliceGitMirrorPaused":
        return {};

      case "ListWorkflows":
        return {
          workflows: Array.from(state.workflows.values()),
          problems: [],
          projectionStatus: "ready"
        };

      case "GetWorkflow": {
        const wfId = String(req.workflowId || "");
        const wf = state.workflows.get(wfId);
        if (!wf) {
          throw Object.assign(new Error(`Workflow not found: ${wfId}`), {
            connectCode: "not_found",
            httpStatus: 404
          });
        }
        return wf as unknown as Record<string, unknown>;
      }

      case "ListRuns": {
        const wfId = String(req.workflowId || "");
        const runs = Array.from(state.runs.values()).filter(
          (r) => !wfId || r.workflowId === wfId
        );
        return { runs, nextCursor: "" };
      }

      case "GetRun": {
        const runId = String(req.runId || "");
        const run = state.runs.get(runId);
        if (!run) {
          throw Object.assign(new Error(`Run not found: ${runId}`), {
            connectCode: "not_found",
            httpStatus: 404
          });
        }
        return run as unknown as Record<string, unknown>;
      }

      case "ListRunLogs": {
        const runId = String(req.runId || "");
        const logs = state.runLogs.get(runId) ?? [];
        const lastSeq = logs.length > 0 ? logs[logs.length - 1].seq : "0";
        return {
          logs,
          hasMore: false,
          nextAfterSeq: lastSeq
        };
      }

      case "ListRunArtifacts":
        return { artifacts: [] };

      case "CancelRun": {
        const runId = String(req.runId || "");
        const run = state.runs.get(runId);
        if (run) {
          run.phase = "completed";
          run.conclusion = "canceled";
          run.finishedAt = now;
          run.allowedActions = {
            cancel: false,
            rerun: true,
            readLogs: true,
            readArtifacts: true
          };
        }
        return { run };
      }

      case "RerunRun": {
        const sourceId = String(req.runId || "");
        const source = state.runs.get(sourceId);
        const newId = `wrun_rerun0${runCounter++}`;
        const nextRun: WorkflowRun = {
          id: newId,
          account: source?.account || DEFAULT_ACCOUNT,
          workflowId: source?.workflowId || "deploy-web",
          folder: source?.folder || "/acme/app",
          action: source?.action || "bash",
          executionTarget: "hosted",
          eventKind: "manual",
          triggeredBy: "alice",
          rerunOf: sourceId,
          phase: "running",
          createdAt: now,
          startedAt: now,
          executionEpoch: 1,
          allowedActions: {
            cancel: true,
            rerun: true,
            readLogs: true,
            readArtifacts: true
          }
        };
        state.runs.set(newId, nextRun);
        state.runLogs.set(newId, [
          {
            seq: "1",
            executionEpoch: 1,
            stream: "stdout",
            chunk: `Rerun ${newId} started...\n`,
            createdAt: now
          }
        ]);
        return { run: nextRun };
      }

      case "TriggerWorkflow": {
        const wfId = String(req.workflowId || "deploy-web");
        const newId = `wrun_manual0${runCounter++}`;
        const nextRun: WorkflowRun = {
          id: newId,
          account: DEFAULT_ACCOUNT,
          workflowId: wfId,
          folder: "/acme/app",
          action: "bash",
          executionTarget: "hosted",
          eventKind: "manual",
          triggeredBy: "alice",
          phase: "running",
          createdAt: now,
          startedAt: now,
          executionEpoch: 1,
          allowedActions: {
            cancel: true,
            rerun: true,
            readLogs: true,
            readArtifacts: true
          }
        };
        state.runs.set(newId, nextRun);
        state.runLogs.set(newId, [
          {
            seq: "1",
            executionEpoch: 1,
            stream: "stdout",
            chunk: `Triggered ${wfId} (${newId})\n`,
            createdAt: now
          }
        ]);
        return { run: nextRun };
      }

      default:
        return {};
    }
  }

  const server = http.createServer(async (req, res) => {
    setCorsHeaders(req, res);
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    const url = new URL(req.url || "/", "http://127.0.0.1");

    if (url.pathname === "/healthz") {
      res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("ok\n");
      return;
    }

    if (
      url.pathname.startsWith("/avatars/") ||
      url.pathname.startsWith("/og/") ||
      url.pathname.startsWith("/repo-images/")
    ) {
      // 1x1 transparent PNG so avatar/social image requests never 404 during browser E2E.
      const tinyPng = Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
        "base64"
      );
      res.writeHead(200, {
        "Content-Type": "image/png",
        "Cache-Control": "public, max-age=60"
      });
      res.end(req.method === "HEAD" ? undefined : tinyPng);
      return;
    }

    if (url.pathname === "/__e2e/reset" && req.method === "POST") {
      state = createInitialState();
      csCounter = 1;
      blobCounter = 1;
      threadCounter = 1;
      runCounter = 1;
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    if (url.pathname === "/__e2e/fault" && req.method === "POST") {
      const body = JSON.parse((await readBody(req)).toString("utf8")) as Partial<FaultConfig>;
      if (body.method) {
        state.faults.set(body.method, {
          method: body.method,
          code: body.code || "failed_precondition",
          message: body.message || "Injected E2E error",
          remaining: body.remaining ?? 1
        });
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    if (url.pathname === "/__e2e/push-log" && req.method === "POST") {
      const body = JSON.parse((await readBody(req)).toString("utf8")) as {
        chunk?: string;
        runId?: string;
        stream?: string;
      };
      const runId = body.runId || SEED_RUN_ID;
      const existing = state.runLogs.get(runId) ?? [];
      const nextSeq = String(existing.length + 1);
      const entry: WorkflowRunLog = {
        seq: nextSeq,
        executionEpoch: 1,
        stream: body.stream || "stdout",
        chunk: body.chunk || "Live log chunk\n",
        createdAt: new Date().toISOString()
      };
      state.runLogs.set(runId, [...existing, entry]);
      pushWatchEvent(
        {
          kind: "run.log",
          timestamp: entry.createdAt,
          runId,
          logChunk: entry.chunk,
          logSeq: nextSeq,
          logStream: entry.stream,
          logExecutionEpoch: 1
        },
        runId
      );
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, seq: nextSeq }));
      return;
    }

    if (url.pathname === "/auth/oidc/token" && req.method === "POST") {
      const cookie = req.headers.cookie || "";
      if (!cookie.includes("gs_oidc_session=")) {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Not signed in" }));
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          token: "e2e-oidc-token",
          session: {
            subjectId: "sub_alice",
            email: "alice@acme.test",
            name: "Alice Dev",
            expiresAt: new Date(Date.now() + 3_600_000).toISOString()
          }
        })
      );
      return;
    }

    if (url.pathname === "/auth/oidc/logout" && req.method === "POST") {
      res.writeHead(200, {
        "Content-Type": "application/json",
        "Set-Cookie": "gs_oidc_session=; Path=/; Max-Age=0"
      });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    const method = methods.get(url.pathname);
    if (!method) {
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ code: "unimplemented", message: `Unknown RPC ${url.pathname}` }));
      return;
    }

    const contentType = (req.headers["content-type"] || "").toLowerCase();
    const rawBody = await readBody(req);

    if (method.methodKind === "server_streaming") {
      // Connect server-streaming request frame: 1-byte flags + 4-byte length + payload.
      let decodedReq: Record<string, unknown> = {};
      try {
        if (rawBody.length >= 5) {
          const msgLen = rawBody.readUInt32BE(1);
          const payload = rawBody.subarray(5, 5 + msgLen);
          if (contentType.includes("json")) {
            decodedReq = JSON.parse(payload.toString("utf8")) as Record<string, unknown>;
          } else {
            decodedReq = decodeMessage<Record<string, unknown>>(
              method.input,
              fromBinary(method.input, payload)
            );
          }
        }
      } catch {
        decodedReq = {};
      }

      const logRunIds = new Set<string>();
      const rawLogRunIds = decodedReq.logRunIds;
      if (Array.isArray(rawLogRunIds)) {
        for (const id of rawLogRunIds) {
          if (typeof id === "string" && id) {
            logRunIds.add(id);
          }
        }
      }
      const rawLogCursors = decodedReq.logCursors;
      if (Array.isArray(rawLogCursors)) {
        for (const item of rawLogCursors) {
          if (item && typeof item === "object" && typeof (item as { runId?: unknown }).runId === "string") {
            logRunIds.add((item as { runId: string }).runId);
          }
        }
      }

      const isJsonStream = contentType.includes("json");
      res.writeHead(200, {
        "Content-Type": isJsonStream ? "application/connect+json" : "application/connect+proto",
        "Cache-Control": "no-store"
      });
      res.flushHeaders();
      // Immediately send a heartbeat frame so LiveEventsManager transitions to connected/live.
      res.write(
        encodeWatchEventFrame(isJsonStream, {
          kind: "heartbeat",
          timestamp: new Date().toISOString()
        })
      );

      const client: WatchStreamClient = { isJson: isJsonStream, logRunIds, res };
      watchClients.add(client);
      req.on("close", () => {
        watchClients.delete(client);
      });
      return;
    }

    // Check one-shot injected fault for this RPC method.
    const fault = state.faults.get(method.name);
    if (fault && fault.remaining > 0) {
      fault.remaining -= 1;
      if (fault.remaining <= 0) {
        state.faults.delete(method.name);
      }
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ code: fault.code, message: fault.message }));
      return;
    }

    try {
      let decodedReq: Record<string, unknown> = {};
      if (rawBody.length > 0) {
        if (contentType.includes("json")) {
          decodedReq = JSON.parse(rawBody.toString("utf8")) as Record<string, unknown>;
        } else {
          decodedReq = decodeMessage<Record<string, unknown>>(
            method.input,
            fromBinary(method.input, rawBody)
          );
        }
      }

      const responseObj = dispatchUnary(method.name, decodedReq);
      if (contentType.includes("json")) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(responseObj));
      } else {
        const msg = create(
          method.output,
          encodeMessage(method.output, responseObj) as never
        );
        const bytes = toBinary(method.output, msg);
        res.writeHead(200, { "Content-Type": "application/proto" });
        res.end(Buffer.from(bytes));
      }
    } catch (err) {
      const connectErr = err as { connectCode?: string; httpStatus?: number; message?: string };
      res.writeHead(connectErr.httpStatus ?? 500, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          code: connectErr.connectCode ?? "internal",
          message: connectErr.message ?? String(err)
        })
      );
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options?.port ?? 0, "127.0.0.1", () => resolve());
  });

  const addr = server.address() as AddressInfo;
  return {
    port: addr.port,
    url: `http://127.0.0.1:${addr.port}`,
    close: () =>
      new Promise<void>((resolve) => {
        for (const client of watchClients) {
          try {
            client.res.end();
          } catch {
            // Ignore close errors.
          }
        }
        watchClients.clear();
        server.close(() => resolve());
      })
  };
}
