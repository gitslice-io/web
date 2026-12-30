import { Link } from "@tanstack/react-router";
import { AlertTriangle, ChevronDown, ChevronRight, FolderGit2, Layers } from "lucide-react";
import { useState } from "react";

import type { AnalyzeChangesetImpactResponse, ImpactChangedSymbol } from "../../api/types";
import { Icon } from "../../components/ui/Icon";
import { cn } from "../../lib/cn";
import { shortChangesetId } from "../../lib/objectId";

interface ImpactCardProps {
  impact: AnalyzeChangesetImpactResponse;
  onJumpToFile?: (path: string) => void;
  pathPrefix?: string;
}

function stripPrefix(filePath: string, prefix?: string): string {
  if (!prefix) {
    return filePath;
  }
  const normPrefix = prefix.endsWith("/") ? prefix : `${prefix}/`;
  return filePath.startsWith(normPrefix) ? filePath.slice(normPrefix.length) : filePath;
}

function changeBadge(kind: string): { className: string; label: string } {
  switch (kind) {
    case "deleted":
      return {
        className:
          "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-200",
        label: "Deleted"
      };
    case "signature_changed":
      return {
        className:
          "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-200",
        label: "Signature"
      };
    case "added":
      return {
        className:
          "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-200",
        label: "Added"
      };
    default:
      return {
        className:
          "border-slate-200 bg-slate-50 text-slate-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
        label: "Body"
      };
  }
}

function precisionBadge(precision: string, indexedFiles: number, analyzedCodeFiles: number): {
  className: string;
  label: string;
} {
  if (analyzedCodeFiles > 0 && indexedFiles > 0) {
    const pct = Math.round((indexedFiles / analyzedCodeFiles) * 100);
    return {
      className:
        "border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-900/60 dark:bg-sky-950/50 dark:text-sky-200",
      label: `SCIP ${pct}%`
    };
  }
  if (precision === "precise" || precision === "precise_mapped") {
    return {
      className:
        "border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-900/60 dark:bg-sky-950/50 dark:text-sky-200",
      label: precision === "precise" ? "SCIP" : "SCIP mapped"
    };
  }
  return {
    className:
      "border-slate-200 bg-slate-50 text-slate-600 dark:border-zinc-700 dark:bg-zinc-800/80 dark:text-zinc-300",
    label: "Syntax"
  };
}

function symbolLine(sym: ImpactChangedSymbol): number {
  const nl = sym.newLine ?? 0;
  return nl > 0 ? nl : (sym.oldLine ?? 0);
}

export function ImpactCard({ impact, onJumpToFile, pathPrefix }: ImpactCardProps) {
  const coverage = impact.coverage;
  const conflicts = impact.semanticConflicts ?? [];
  const changedSymbols = impact.changedSymbols ?? [];
  const downstreamDirs = impact.downstreamDirectories ?? [];
  const limitations = coverage?.limitations ?? [];

  const [expanded, setExpanded] = useState(conflicts.length > 0);

  if (!coverage || coverage.totalChangedFiles === 0) {
    return null;
  }

  const indexedFiles = (coverage.exactIndexedFiles ?? 0) + (coverage.mappedIndexedFiles ?? 0);
  const analyzedCodeFiles = coverage.analyzedCodeFiles ?? 0;
  const incompleteFiles =
    (coverage.unknownFiles ?? 0) + (coverage.skippedFiles ?? 0) + (coverage.configFiles ?? 0);
  const isCleanImplementationOnly =
    coverage.analysisState === "complete" &&
    (impact.publicApiChangedFiles ?? 0) === 0 &&
    (impact.publicApiChangeCount ?? 0) === 0 &&
    incompleteFiles === 0 &&
    conflicts.length === 0 &&
    analyzedCodeFiles > 0;

  const badge = precisionBadge(coverage.precision ?? "", indexedFiles, analyzedCodeFiles);
  const hasDetails =
    conflicts.length > 0 || changedSymbols.length > 0 || downstreamDirs.length > 0 || limitations.length > 0;

  return (
    <section
      aria-label="Semantic impact summary"
      className="mt-3 min-w-0 max-w-full overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-zinc-800 dark:bg-zinc-900"
    >
      <div className="flex min-w-0 max-w-full flex-wrap items-center justify-between gap-2 px-3 py-2">
        <div className="flex min-w-0 max-w-full flex-1 flex-wrap items-center gap-2">
          <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold text-zinc-950 dark:text-zinc-50">
            <Icon className="text-slate-500 dark:text-zinc-400" icon={Layers} size="xs" />
            <span>Impact</span>
          </span>
          <span
            className={cn(
              "inline-flex shrink-0 items-center rounded border px-1.5 py-0.5 text-[11px] font-medium leading-none",
              badge.className
            )}
          >
            {badge.label}
          </span>

          {isCleanImplementationOnly ? (
            <span className="min-w-0 max-w-full break-words text-xs text-slate-600 dark:text-zinc-400">
              Implementation-only across {analyzedCodeFiles} analyzed file{analyzedCodeFiles === 1 ? "" : "s"} — no public API changes detected
            </span>
          ) : (
            <div className="flex min-w-0 max-w-full flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-zinc-400">
              {(impact.publicApiChangeCount ?? 0) > 0 ? (
                <span className="font-medium text-zinc-900 dark:text-zinc-100">
                  {impact.publicApiChangeCount} public API change{impact.publicApiChangeCount === 1 ? "" : "s"}
                </span>
              ) : (
                <span className="min-w-0 max-w-full break-words">
                  No public API changes detected in {analyzedCodeFiles} analyzed file{analyzedCodeFiles === 1 ? "" : "s"}
                  {incompleteFiles > 0 ? ` (${incompleteFiles} config/skipped)` : ""}
                </span>
              )}
              {(impact.observedExternalReferences ?? 0) > 0 ? (
                <span>
                  {impact.observedExternalReferences} external ref{impact.observedExternalReferences === 1 ? "" : "s"}
                </span>
              ) : null}
              {(impact.downstreamDirectoryCount ?? 0) > 0 ? (
                <span>
                  {impact.downstreamDirectoryCount} downstream dir{impact.downstreamDirectoryCount === 1 ? "" : "s"}
                </span>
              ) : null}
            </div>
          )}

          {conflicts.length > 0 ? (
            <span className="inline-flex max-w-full items-center gap-1 rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[11px] font-semibold text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200">
              <Icon className="shrink-0" icon={AlertTriangle} size="xs" />
              <span className="min-w-0 break-words">
                {conflicts.length} open changeset overlap{conflicts.length === 1 ? "" : "s"}
              </span>
            </span>
          ) : null}
        </div>

        {hasDetails ? (
          <button
            aria-expanded={expanded}
            className="inline-flex shrink-0 items-center gap-1 rounded px-2 py-1 text-xs font-medium text-slate-600 transition hover:bg-slate-100 hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
            onClick={() => setExpanded((prev) => !prev)}
            type="button"
          >
            <Icon icon={expanded ? ChevronDown : ChevronRight} size="xs" />
            <span>{expanded ? "Hide" : "Details"}</span>
          </button>
        ) : null}
      </div>

      {expanded && hasDetails ? (
        <div className="min-w-0 max-w-full space-y-3 border-t border-slate-200 px-3 py-2.5 dark:border-zinc-800">
          {conflicts.length > 0 ? (
            <div className="min-w-0 max-w-full overflow-hidden rounded-md border border-amber-200 bg-amber-50/70 p-2.5 dark:border-amber-900/60 dark:bg-amber-950/30">
              <div className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-amber-900 dark:text-amber-200">
                <Icon className="shrink-0" icon={AlertTriangle} size="xs" />
                <span className="min-w-0 break-words">Potential semantic overlaps with open changesets</span>
              </div>
              <ul className="mt-1.5 min-w-0 max-w-full space-y-1.5">
                {conflicts.map((conflict, idx) => {
                  const shortId = shortChangesetId(conflict.peerChangesetId ?? "");
                  return (
                    <li
                      className="flex min-w-0 max-w-full flex-wrap items-baseline justify-between gap-2 text-xs text-amber-950 dark:text-amber-100"
                      key={`${conflict.peerChangesetId ?? ""}-${conflict.symbolName ?? ""}-${conflict.referencePath ?? ""}-${idx}`}
                    >
                      <div className="min-w-0 max-w-full [overflow-wrap:anywhere]">
                        <Link
                          className="font-mono font-semibold text-sky-700 [overflow-wrap:anywhere] hover:underline dark:text-sky-300"
                          params={{ id: shortId }}
                          to="/cs/$id"
                        >
                          {conflict.peerChangesetHandle || shortId}
                        </Link>
                        {conflict.peerAuthor ? (
                          <span className="ml-1.5 text-slate-600 [overflow-wrap:anywhere] dark:text-zinc-400">
                            @{conflict.peerAuthor}
                          </span>
                        ) : null}
                        <span className="ml-2">
                          touches{" "}
                          <span className="font-mono text-[11px] [overflow-wrap:anywhere]">
                            {stripPrefix(conflict.referencePath ?? "", pathPrefix)}:{conflict.referenceLine ?? 0}
                          </span>{" "}
                          referencing{" "}
                          <code className="font-mono font-semibold [overflow-wrap:anywhere]">
                            {conflict.symbolName}
                          </code>
                        </span>
                      </div>
                      <span className="max-w-full shrink-0 rounded border border-amber-300/80 px-1.5 py-0.5 font-mono text-[10px] uppercase text-amber-800 [overflow-wrap:anywhere] dark:border-amber-800 dark:text-amber-300">
                        {conflict.severity} · {conflict.precision || "heuristic"}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}

          {changedSymbols.length > 0 ? (
            <div className="min-w-0 max-w-full">
              <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-zinc-400">
                Changed symbols ({impact.totalChangedSymbols ?? changedSymbols.length}
                {impact.symbolsTruncated ? "+" : ""})
              </div>
              <ul className="min-w-0 max-w-full divide-y divide-slate-100 overflow-hidden rounded-md border border-slate-200 dark:divide-zinc-800 dark:border-zinc-800">
                {changedSymbols.slice(0, 15).map((sym, idx) => {
                  const cb = changeBadge(sym.changeKind ?? "");
                  const line = symbolLine(sym);
                  const symPath = sym.path ?? "";
                  const relPath = stripPrefix(symPath, pathPrefix);
                  return (
                    <li
                      className="flex min-w-0 max-w-full flex-col gap-1 px-2.5 py-1.5 text-xs"
                      key={`${symPath}-${sym.name ?? ""}-${sym.changeKind ?? ""}-${idx}`}
                    >
                      <div className="flex min-w-0 max-w-full flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-x-1.5 gap-y-1">
                          <span
                            className={cn(
                              "inline-flex shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-semibold leading-none",
                              cb.className
                            )}
                          >
                            {cb.label}
                          </span>
                          <span className="min-w-0 max-w-full font-mono text-[11px] text-slate-500 [overflow-wrap:anywhere] dark:text-zinc-400">
                            {sym.visibility || "unknown"} {sym.kind}
                          </span>
                          <span className="min-w-0 max-w-full font-mono font-semibold text-zinc-950 [overflow-wrap:anywhere] dark:text-zinc-50">
                            {sym.receiver ? `${sym.receiver}.` : ""}
                            {sym.name}
                          </span>
                          {onJumpToFile && symPath ? (
                            <button
                              className="min-w-0 max-w-full text-left font-mono text-[11px] text-sky-700 [overflow-wrap:anywhere] hover:underline dark:text-sky-300"
                              onClick={() => onJumpToFile(symPath)}
                              type="button"
                            >
                              {relPath}:{line}
                            </button>
                          ) : (
                            <span className="min-w-0 max-w-full font-mono text-[11px] text-slate-500 [overflow-wrap:anywhere] dark:text-zinc-400">
                              {relPath}:{line}
                            </span>
                          )}
                        </div>
                        {(sym.observedReferenceCount ?? 0) > 0 ? (
                          <span className="min-w-0 max-w-full shrink-0 break-words font-mono text-[11px] text-slate-600 dark:text-zinc-400">
                            {sym.externalReferenceCount} external
                            {(sym.inChangedFileReferenceCount ?? 0) > 0
                              ? ` · ${sym.inChangedFileReferenceCount} in diff`
                              : ""}
                            {sym.referencesTruncated ? "+" : ""}
                          </span>
                        ) : null}
                      </div>
                      {sym.changeKind === "signature_changed" && (sym.oldSignature || sym.newSignature) ? (
                        <div className="w-full min-w-0 max-w-full space-y-0.5 pl-1 font-mono text-[11px]">
                          {sym.oldSignature ? (
                            <div className="min-w-0 max-w-full text-rose-700 [overflow-wrap:anywhere] dark:text-rose-300">
                              - {sym.oldSignature}
                            </div>
                          ) : null}
                          {sym.newSignature ? (
                            <div className="min-w-0 max-w-full text-emerald-700 [overflow-wrap:anywhere] dark:text-emerald-300">
                              + {sym.newSignature}
                            </div>
                          ) : null}
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}

          {downstreamDirs.length > 0 ? (
            <div className="min-w-0 max-w-full">
              <div className="mb-1.5 flex min-w-0 items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-zinc-400">
                <Icon className="shrink-0" icon={FolderGit2} size="xs" />
                <span className="min-w-0 break-words">Downstream directories</span>
              </div>
              <div className="flex min-w-0 max-w-full flex-wrap gap-1.5">
                {downstreamDirs.slice(0, 10).map((dir) => (
                  <span
                    className="inline-flex min-w-0 max-w-full flex-wrap items-center gap-x-1.5 gap-y-0.5 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] text-slate-700 dark:border-zinc-700 dark:bg-zinc-800/80 dark:text-zinc-300"
                    key={dir.path}
                  >
                    <span className="min-w-0 max-w-full [overflow-wrap:anywhere]">
                      {stripPrefix(dir.path ?? "", pathPrefix)}
                    </span>
                    <span className="shrink-0 text-slate-500 dark:text-zinc-400">
                      {dir.externalReferenceCount} ref{dir.externalReferenceCount === 1 ? "" : "s"}
                    </span>
                  </span>
                ))}
              </div>
            </div>
          ) : null}

          {limitations.length > 0 ? (
            <div className="min-w-0 max-w-full text-[11px] text-slate-500 [overflow-wrap:anywhere] dark:text-zinc-400">
              Notes: {limitations.join(" · ")}
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
