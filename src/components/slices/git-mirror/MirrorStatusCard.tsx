import type { SliceGitMirror } from "../../../api/types";
import { safeDetailsUrl } from "../../../lib/checkStatus";
import { cn } from "../../../lib/cn";
import { Timestamp } from "../../Timestamp";

export function MirrorStatusCard({ mirror }: { mirror: SliceGitMirror }) {
  const paused = Boolean(mirror.paused);
  const failing = Boolean(mirror.lastError);
  const isFollow = mirror.mode === "follow";
  return (
    <div className="mt-4 grid gap-1 rounded-md border border-slate-200 px-3 py-2 text-sm dark:border-zinc-800">
      <p className="text-zinc-800 dark:text-zinc-200">
        <span
          className={cn(
            "mr-2 inline-block size-2 rounded-full align-middle",
            paused
              ? "bg-slate-400 dark:bg-zinc-500"
              : failing
                ? "bg-rose-500"
                : mirror.pending
                  ? "bg-amber-500"
                  : "bg-emerald-500"
          )}
        />
        <span className="font-medium">
          {paused
            ? "Paused"
            : failing
              ? isFollow
                ? "Sync failing"
                : "Push failing"
              : mirror.pending
                ? isFollow
                  ? "Sync pending"
                  : "Push pending"
                : "Up to date"}
        </span>
        {isFollow ? (
          <span className="ml-1.5 text-xs text-slate-500 dark:text-zinc-400">(following Git)</span>
        ) : null}
        {mirror.alertDismissed && !paused ? (
          <span className="ml-1.5 text-xs text-slate-500 dark:text-zinc-400">(alert dismissed)</span>
        ) : null}
        {mirror.lastPushedCommit ? (
          <>
            {isFollow ? " · last synced " : " · last pushed "}
            <code className="font-mono text-xs">{mirror.lastPushedCommit.slice(0, 12)}</code>{" "}
            <Timestamp relative value={mirror.lastPushedAt} />
          </>
        ) : null}
      </p>
      {mirror.root ? (
        <p className="text-xs text-slate-500 dark:text-zinc-400">
          {isFollow ? (
            <>
              Remote repository root syncs into <code className="font-mono">{mirror.root}</code>.
            </>
          ) : (
            <>
              <code className="font-mono">{mirror.root}</code> becomes the repository root.
            </>
          )}
        </p>
      ) : null}
      {isFollow && mirror.webhookPath ? (
        <p className="text-xs text-slate-500 dark:text-zinc-400">
          Webhook endpoint: <code className="font-mono">{mirror.webhookPath}</code>
          {mirror.webhookSecret ? ` (secret ${mirror.webhookSecret})` : " (polling only)"} · poll every{" "}
          {mirror.pollIntervalSeconds || 60}s.
        </p>
      ) : null}
      {mirror.mirrorChangesets ? (
        <p className="text-xs text-slate-500 dark:text-zinc-400">
          Draft changesets mirror to{" "}
          <code className="font-mono">
            refs/heads/{mirror.changesetRefPrefix || "gitslice/cs-"}&lt;id&gt;
          </code>
          {mirror.openPullRequests ? " and automatically open GitHub Pull Requests." : "."}
        </p>
      ) : null}
      {failing ? (
        <p className="whitespace-pre-wrap break-words font-mono text-xs text-rose-700 dark:text-rose-300">
          {mirror.lastError}
          {mirror.nextAttemptAt ? (
            <span className="font-sans">
              {" "}
              (next try <Timestamp relative value={mirror.nextAttemptAt} />)
            </span>
          ) : null}
        </p>
      ) : null}
      {mirror.changesetMirrors && mirror.changesetMirrors.length > 0 ? (
        <div className="mt-2 grid gap-1.5 border-t border-slate-200 pt-2 dark:border-zinc-800">
          <p className="text-xs font-medium text-slate-600 dark:text-zinc-400">
            Recent draft changeset mirrors
          </p>
          <ul className="grid gap-1 text-xs">
            {mirror.changesetMirrors.map((task) => {
              const taskFailing = Boolean(task.lastError);
              const shortId = (task.changesetId ?? "").replace(/^cs_/, "").slice(0, 10);
              return (
                <li className="grid gap-0.5" key={`${task.changesetId}-${task.ref}`}>
                  <div className="flex flex-wrap items-center gap-1.5 text-zinc-700 dark:text-zinc-300">
                    <span
                      className={cn(
                        "inline-block size-1.5 rounded-full",
                        taskFailing ? "bg-rose-500" : task.pending ? "bg-amber-500" : "bg-emerald-500"
                      )}
                    />
                    <a
                      className="font-mono underline-offset-2 hover:underline"
                      href={`/cs/${shortId}`}
                    >
                      {shortId || task.changesetId}
                    </a>
                    {task.ref ? (
                      <code className="font-mono text-slate-500 dark:text-zinc-400">{task.ref}</code>
                    ) : null}
                    <span className="text-slate-500 dark:text-zinc-400">
                      {taskFailing
                        ? `${task.action || "push"} failing`
                        : task.pending
                          ? `${task.action || "push"} pending`
                          : task.action === "delete"
                            ? "deleted"
                            : "mirrored"}
                    </span>
                    {task.lastGitSha ? (
                      <code className="font-mono text-slate-500 dark:text-zinc-400">
                        {task.lastGitSha.slice(0, 12)}
                      </code>
                    ) : null}
                    {task.prNumber ? (
                      safeDetailsUrl(task.prUrl) ? (
                        <a
                          className="font-mono text-sky-700 underline-offset-2 hover:underline dark:text-sky-400"
                          href={safeDetailsUrl(task.prUrl)}
                          rel="noopener noreferrer"
                          target="_blank"
                        >
                          PR #{task.prNumber} ({task.prState || "open"})
                        </a>
                      ) : (
                        <span className="font-mono text-slate-500 dark:text-zinc-400">
                          PR #{task.prNumber} ({task.prState || "open"})
                        </span>
                      )
                    ) : null}
                  </div>
                  {taskFailing ? (
                    <p className="whitespace-pre-wrap break-words pl-3 font-mono text-2xs text-rose-700 dark:text-rose-300">
                      {task.lastError}
                      {task.nextAttemptAt ? (
                        <span className="font-sans">
                          {" "}
                          (next try <Timestamp relative value={task.nextAttemptAt} />)
                        </span>
                      ) : null}
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
