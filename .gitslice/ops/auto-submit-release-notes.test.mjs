import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  RELEASE_NOTES_PATH,
  isEligibleReleaseNotesChangeset,
  runAutoSubmitReleaseNotes,
} from "./auto-submit-release-notes.js";

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function mcpSuccess(id, structuredContent) {
  return jsonResponse({
    jsonrpc: "2.0",
    id,
    result: {
      isError: false,
      structuredContent,
      content: [{ type: "text", text: JSON.stringify(structuredContent) }],
    },
  });
}

function fakeGs() {
  const outputs = {};
  return {
    outputs,
    secret(name) {
      if (name !== "GS_RELEASE_BOT_TOKEN") {
        throw new Error(`unexpected secret ${name}`);
      }
      return "gs-secret:placeholder";
    },
    async setOutput(key, value) {
      outputs[key] = value;
    },
  };
}

describe("web/auto-submit-release-notes worker", () => {
  it("enforces strict single-file, title, draft, and conflict-free invariants", () => {
    assert.equal(RELEASE_NOTES_PATH, "/gitslice/web/src/routes/cliReleases.json");

    assert.deepEqual(
      isEligibleReleaseNotesChangeset({
        status: "draft",
        title: "release: publish CLI v0.4.42 notes",
        changed_paths: [RELEASE_NOTES_PATH],
      }),
      { ok: true, reason: "eligible" }
    );

    assert.deepEqual(
      isEligibleReleaseNotesChangeset({
        status: "submitted",
        title: "release: publish CLI v0.4.42 notes",
        changed_paths: [RELEASE_NOTES_PATH],
      }),
      { ok: false, reason: "status_submitted" }
    );

    assert.deepEqual(
      isEligibleReleaseNotesChangeset({
        status: "draft",
        title: "feat: edit changelog manually",
        changed_paths: [RELEASE_NOTES_PATH],
      }),
      { ok: false, reason: "title_mismatch" }
    );

    assert.deepEqual(
      isEligibleReleaseNotesChangeset({
        status: "draft",
        title: "release: publish CLI v0.4.42 notes",
        changed_paths: [RELEASE_NOTES_PATH, "/gitslice/web/package.json"],
      }),
      { ok: false, reason: "unexpected_changed_paths" }
    );

    assert.deepEqual(
      isEligibleReleaseNotesChangeset({
        status: "draft",
        title: "release: publish CLI v0.4.42 notes",
        changed_paths: [RELEASE_NOTES_PATH],
        conflicts: [RELEASE_NOTES_PATH],
      }),
      { ok: false, reason: "has_conflicts" }
    );
  });

  it("skips non-passing check runs without calling MCP", async () => {
    let called = false;
    const res = await runAutoSubmitReleaseNotes(
      {
        event: "check_run.completed",
        check_run: { name: "web/build", status: "failed" },
        changeset: { id: "cs_1", title: "release: publish CLI v0.4.42 notes" },
      },
      fakeGs(),
      {
        fetch: async () => {
          called = true;
          throw new Error("should not call fetch");
        },
      }
    );
    assert.deepEqual(res, { action: "skipped", reason: "check_not_passing" });
    assert.equal(called, false);
  });

  it("treats blocked submit_changeset as clean waiting state when another required check is still running", async () => {
    const fetchMock = async (_url, init) => {
      const req = JSON.parse(String(init?.body));
      if (req.params.name === "get_changeset") {
        return mcpSuccess(req.id, {
          changeset: "abcd123456",
          changeset_id: "cs_abcd123456",
          status: "draft",
          title: "release: publish CLI v0.4.42 notes",
          changed_paths: [RELEASE_NOTES_PATH],
        });
      }
      if (req.params.name === "submit_changeset") {
        return mcpSuccess(req.id, {
          status: "blocked",
          blocked_reason: 'required check "web/build" has no result',
          waiting_for_check: "web/build",
        });
      }
      throw new Error(`unexpected tool ${req.params.name}`);
    };

    const res = await runAutoSubmitReleaseNotes(
      {
        event: "check_run.completed",
        check_run: { name: "web/build", status: "passed" },
        changeset: { id: "cs_abcd123456", title: "release: publish CLI v0.4.42 notes" },
      },
      fakeGs(),
      { fetch: fetchMock }
    );
    assert.deepEqual(res, {
      action: "waiting",
      reason: 'required check "web/build" has no result',
      waitingForCheck: "web/build",
    });
  });

  it("submits eligible release-notes changeset once all checks pass", async () => {
    const gs = fakeGs();
    const fetchMock = async (_url, init) => {
      const req = JSON.parse(String(init?.body));
      if (req.params.name === "get_changeset") {
        return mcpSuccess(req.id, {
          changeset: "abcd123456",
          changeset_id: "cs_abcd123456",
          status: "draft",
          title: "release: publish CLI v0.4.42 notes",
          changed_paths: [RELEASE_NOTES_PATH],
        });
      }
      if (req.params.name === "submit_changeset") {
        assert.deepEqual(req.params.arguments, { changeset: "cs_abcd123456" });
        return mcpSuccess(req.id, {
          status: "submitted",
          commit_id: "deadbeef123456",
        });
      }
      throw new Error(`unexpected tool ${req.params.name}`);
    };

    const res = await runAutoSubmitReleaseNotes(
      {
        event: "check_run.completed",
        check_run: { name: "web/build", status: "pass" },
        changeset: { id: "cs_abcd123456", title: "release: publish CLI v0.4.42 notes" },
      },
      gs,
      { fetch: fetchMock }
    );
    assert.deepEqual(res, {
      action: "submitted",
      status: "submitted",
      commitId: "deadbeef123456",
    });
    assert.deepEqual(gs.outputs, { submitted: "true", commit: "deadbeef123456" });
  });
});
