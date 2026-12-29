import { useState } from "react";
import { useQuery } from "@tanstack/react-query";

import type { WorkflowRunArtifact } from "../../api/types";
import { useApi } from "../../api/useApi";
import { useAppAuth } from "../../auth/AppAuthProvider";
import { downloadApiFile, formatFileSize } from "../../lib/downloads";
import { workflowRunArtifactsQuery } from "../../queries/workflows";

function RunArtifactsList({
  artifacts,
  variant
}: {
  artifacts: WorkflowRunArtifact[];
  variant: "light" | "dark";
}) {
  const { getToken, isLoaded, isSignedIn } = useAppAuth();
  const [downloadError, setDownloadError] = useState("");
  const isDark = variant === "dark";

  return (
    <div
      className={
        isDark
          ? "mb-2 rounded-md border border-zinc-800 bg-zinc-900/70 px-3 py-2"
          : "border-b border-slate-100 bg-slate-50/70 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-950/50 md:px-5"
      }
    >
      <div
        className={
          isDark
            ? "mb-1.5 flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400"
            : "mb-1.5 flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-zinc-400"
        }
      >
        <span>Artifacts ({artifacts.length})</span>
        {downloadError ? (
          <span
            className={
              isDark
                ? "normal-case font-normal text-rose-300"
                : "normal-case font-normal text-rose-700 dark:text-rose-300"
            }
          >
            {downloadError}
          </span>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {artifacts.map((art) => (
          <button
            className={
              isDark
                ? "inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-950 px-2.5 py-1 text-xs font-medium text-slate-200 transition hover:border-zinc-600 hover:bg-zinc-900"
                : "inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-800 shadow-2xs transition hover:border-slate-300 hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:border-zinc-600 dark:hover:bg-zinc-800"
            }
            key={art.id || `${art.name}-${art.attempt ?? 0}`}
            onClick={() => {
              if (!art.downloadUrl || !art.name) return;
              setDownloadError("");
              void downloadApiFile(
                art.downloadUrl,
                art.name,
                isLoaded && isSignedIn ? getToken : undefined
              ).catch((err) =>
                setDownloadError(err instanceof Error ? err.message : "Download failed")
              );
            }}
            title={art.sha256 ? `SHA-256: ${art.sha256}` : art.name}
            type="button"
          >
            <span className="font-mono">{art.name}</span>
            {art.confidential ? (
              <span className="rounded bg-amber-500/20 px-1 py-px text-[10px] font-medium text-amber-300">
                confidential
              </span>
            ) : null}
            <span
              className={
                isDark
                  ? "text-[11px] text-slate-400"
                  : "text-[11px] text-slate-400 dark:text-zinc-500"
              }
            >
              {formatFileSize(art.sizeBytes)}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function RunArtifactsStrip({
  runId,
  variant = "light",
  enabled = true
}: {
  runId: string;
  variant?: "light" | "dark";
  enabled?: boolean;
}) {
  const api = useApi();
  const artifactsQuery = useQuery({
    ...workflowRunArtifactsQuery(api, runId),
    enabled: Boolean(enabled && runId && typeof api.listRunArtifacts === "function")
  });

  const artifacts = artifactsQuery.data ?? [];
  if (artifacts.length === 0) {
    return null;
  }

  return <RunArtifactsList artifacts={artifacts} variant={variant} />;
}
