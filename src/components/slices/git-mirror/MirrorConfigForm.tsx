import type { FormEvent } from "react";

import type { SliceGitMirror, SliceRef } from "../../../api/types";
import { cn } from "../../../lib/cn";
import { Button } from "../../ui/Button";
import { Input } from "../../ui/Input";
import { Select } from "../../ui/Select";
import { normalizePRIdentity, type MirrorDraft } from "./mirrorDraft";

const labelClass = "grid gap-1 text-xs font-medium text-slate-600 dark:text-zinc-400";

interface MirrorConfigFormProps {
  busy: boolean;
  changed: boolean;
  draft: MirrorDraft;
  isPausePending?: boolean;
  isPushPending: boolean;
  isSavePending: boolean;
  mirror: SliceGitMirror | null;
  onChangeDraft(next: MirrorDraft): void;
  onPush(): void;
  onRequestRemove(): void;
  onTogglePaused?: () => void;
  onSubmit(event: FormEvent): void;
  secretNames: readonly string[];
  slice: SliceRef;
}

export function MirrorConfigForm({
  busy,
  changed,
  draft,
  isPausePending = false,
  isPushPending,
  isSavePending,
  mirror,
  onChangeDraft,
  onPush,
  onRequestRemove,
  onTogglePaused,
  onSubmit,
  secretNames,
  slice
}: MirrorConfigFormProps) {
  const isFollow = draft.mode === "follow";

  return (
    <form className="mt-4 grid gap-3" onSubmit={onSubmit}>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className={labelClass}>
          Sync direction
          <Select
            disabled={busy}
            onChange={(event) =>
              onChangeDraft({ ...draft, mode: event.target.value === "follow" ? "follow" : "push" })
            }
            value={draft.mode}
          >
            <option value="push">Push (Gitslice → Git)</option>
            <option value="follow">Follow (Git → Gitslice)</option>
          </Select>
        </label>
        <label className={cn(labelClass, "sm:col-span-2")}>
          Repository URL
          <Input
            autoComplete="off"
            disabled={busy}
            monospace
            onChange={(event) => onChangeDraft({ ...draft, url: event.target.value })}
            placeholder="https://github.com/owner/repo.git"
            required
            spellCheck={false}
            type="url"
            value={draft.url}
          />
        </label>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className={labelClass}>
          Token secret
          <Select
            disabled={busy}
            onChange={(event) => onChangeDraft({ ...draft, tokenSecret: event.target.value })}
            value={draft.tokenSecret}
          >
            <option value="">{isFollow ? "None (public repo)" : "None (public push)"}</option>
            {secretNames.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </Select>
        </label>
        <label className={labelClass}>
          Branch
          <Input
            autoComplete="off"
            disabled={busy}
            monospace
            onChange={(event) => onChangeDraft({ ...draft, branch: event.target.value })}
            placeholder="main"
            spellCheck={false}
            value={draft.branch}
          />
        </label>
        <label className={labelClass}>
          User name
          <Input
            autoComplete="off"
            disabled={busy}
            monospace
            onChange={(event) => onChangeDraft({ ...draft, username: event.target.value })}
            placeholder="x-access-token"
            spellCheck={false}
            value={draft.username}
          />
        </label>
      </div>
      {isFollow ? (
        <div className="grid gap-3 rounded-md border border-slate-200 px-3 py-2.5 sm:grid-cols-2 dark:border-zinc-800">
          <label className={labelClass}>
            GitHub webhook secret (optional)
            <Select
              disabled={busy}
              onChange={(event) => onChangeDraft({ ...draft, webhookSecret: event.target.value })}
              value={draft.webhookSecret}
            >
              <option value="">None (polling only)</option>
              {secretNames.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </Select>
          </label>
          <label className={labelClass}>
            Poll interval (seconds)
            <Input
              autoComplete="off"
              disabled={busy}
              min={10}
              max={86400}
              monospace
              onChange={(event) => onChangeDraft({ ...draft, pollIntervalSeconds: event.target.value })}
              placeholder="60"
              type="number"
              value={draft.pollIntervalSeconds}
            />
          </label>
          <p className="text-xs text-slate-500 sm:col-span-2 dark:text-zinc-400">
            Direct <code className="font-mono">gs submit</code> to <code className="font-mono">main</code> is
            blocked while following. Configure a GitHub webhook for <code className="font-mono">push</code> (and{" "}
            <code className="font-mono">pull_request</code> when auto-opening PRs) pointing to{" "}
            <code className="font-mono">
              {mirror?.webhookPath || `/git/webhooks/github/${slice.account}/${slice.slice}`}
            </code>{" "}
            for instant ingestion and automatic changeset completion on merge.
          </p>
        </div>
      ) : null}
      <div className="grid gap-3 rounded-md border border-slate-200 px-3 py-2.5 dark:border-zinc-800">
        <label className="flex items-start gap-2.5 text-sm text-zinc-800 dark:text-zinc-200">
          <input
            checked={draft.mirrorChangesets}
            className="mt-1 size-4 rounded border-slate-300 accent-zinc-900 dark:border-zinc-700 dark:accent-zinc-100"
            disabled={busy}
            onChange={(event) =>
              onChangeDraft({
                ...draft,
                mirrorChangesets: event.target.checked,
                openPullRequests: event.target.checked ? draft.openPullRequests : false
              })
            }
            type="checkbox"
          />
          <span>
            <span className="font-medium">Mirror draft changesets</span>
            <span className="mt-0.5 block text-xs text-slate-500 dark:text-zinc-400">
              Push each draft changeset to{" "}
              <code className="font-mono">
                refs/heads/{draft.changesetRefPrefix.trim() || "gitslice/cs-"}&lt;id&gt;
              </code>{" "}
              (deleted on submit or abandon) and emit{" "}
              <code className="font-mono">changeset.mirrored</code> for external CI such as
              GitHub Actions.
            </span>
          </span>
        </label>
        {draft.mirrorChangesets ? (
          <>
            <label className="flex items-start gap-2.5 pl-6 text-sm text-zinc-800 dark:text-zinc-200">
              <input
                checked={draft.openPullRequests}
                className="mt-1 size-4 rounded border-slate-300 accent-zinc-900 dark:border-zinc-700 dark:accent-zinc-100"
                disabled={busy}
                onChange={(event) => onChangeDraft({ ...draft, openPullRequests: event.target.checked })}
                type="checkbox"
              />
              <span>
                <span className="font-medium">Auto-open GitHub Pull Requests (Land through GitHub)</span>
                <span className="mt-0.5 block text-xs text-slate-500 dark:text-zinc-400">
                  Automatically open and update a GitHub PR for each draft changeset, close it on abandon,
                  and mark the Gitslice changeset submitted once the PR merges into{" "}
                  <code className="font-mono">{draft.branch.trim() || "main"}</code>. Requires a token with{" "}
                  <span className="font-medium">Pull requests: Read and write</span>.
                </span>
              </span>
            </label>
            {draft.openPullRequests ? (
              <div className="grid gap-3 pl-6">
                <label className={labelClass}>
                  PR author identity
                  <Select
                    disabled={busy}
                    onChange={(event) => {
                      const next = normalizePRIdentity(event.target.value);
                      onChangeDraft({
                        ...draft,
                        prIdentity: next,
                        requireUserIdentity: next === "mirror" ? false : draft.requireUserIdentity
                      });
                    }}
                    value={draft.prIdentity}
                  >
                    <option value="author">
                      Author (recommended: humans use own GitHub token; agents use mirror token &amp; request controller review)
                    </option>
                    <option value="controller">
                      Controller (claimed agents also open PRs with their controller&apos;s GitHub token)
                    </option>
                    <option value="mirror">Mirror token (always open PRs with the shared slice token)</option>
                  </Select>
                </label>
                {draft.prIdentity !== "mirror" ? (
                  <label className="flex items-start gap-2.5 text-sm text-zinc-800 dark:text-zinc-200">
                    <input
                      checked={draft.requireUserIdentity}
                      className="mt-1 size-4 rounded border-slate-300 accent-zinc-900 dark:border-zinc-700 dark:accent-zinc-100"
                      disabled={busy}
                      onChange={(event) =>
                        onChangeDraft({ ...draft, requireUserIdentity: event.target.checked })
                      }
                      type="checkbox"
                    />
                    <span>
                      <span className="font-medium">Require linked GitHub identity</span>
                      <span className="mt-0.5 block text-xs text-slate-500 dark:text-zinc-400">
                        Refuse to fall back to the shared slice mirror token when a human author has not linked GitHub via{" "}
                        <code className="font-mono">gs auth github</code> or Account Settings.
                      </span>
                    </span>
                  </label>
                ) : null}
              </div>
            ) : null}
            <label className={labelClass}>
              Changeset branch prefix
              <Input
                autoComplete="off"
                disabled={busy}
                monospace
                onChange={(event) => onChangeDraft({ ...draft, changesetRefPrefix: event.target.value })}
                placeholder="gitslice/cs-"
                spellCheck={false}
                value={draft.changesetRefPrefix}
              />
            </label>
          </>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          disabled={busy || !draft.url.trim() || (mirror !== null && !changed)}
          size="md"
          type="submit"
          variant="primary"
        >
          {isSavePending ? "Saving..." : mirror ? "Save changes" : isFollow ? "Start following" : "Start mirroring"}
        </Button>
        {mirror ? (
          <>
            {mirror.paused ? (
              onTogglePaused ? (
                <Button disabled={busy} onClick={onTogglePaused} variant="secondary">
                  {isPausePending ? "Resuming..." : "Resume mirror"}
                </Button>
              ) : null
            ) : (
              <>
                <Button disabled={busy} onClick={onPush}>
                  {isPushPending ? "Queuing..." : mirror.mode === "follow" ? "Sync now" : "Push now"}
                </Button>
                {onTogglePaused ? (
                  <Button disabled={busy} onClick={onTogglePaused} variant="ghost">
                    {isPausePending ? "Pausing..." : "Pause"}
                  </Button>
                ) : null}
              </>
            )}
            <Button disabled={busy} onClick={onRequestRemove} variant="danger">
              Stop mirroring
            </Button>
          </>
        ) : null}
      </div>
    </form>
  );
}
