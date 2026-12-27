import { Link } from "@tanstack/react-router";
import { useState } from "react";

import type { AutomationRun, CheckRun } from "../../api/types";
import type { useApi } from "../../api/useApi";
import { AutomationRunLog, AutomationStatusBadge, isFinalAutomationStatus } from "../../components/automations/AutomationRunLog";
import { Timestamp } from "../../components/Timestamp";
import { Button } from "../../components/ui/Button";
import {
  isTerminalCheckStatus,
  isUserUploadedProvenance,
  normalizeCheckStatus,
  safeDetailsUrl,
  shouldShowExitCode
} from "../../lib/checkStatus";
import { cn } from "../../lib/cn";
import { CheckRunItem, CheckStatusBadge, ProvenanceTag, queuedOfflineDaemonMessage } from "./CheckRunItem";
import { AutomationCheckDetails, CheckRunLogTail } from "./CheckRunLogTail";
import { getMergedRunTimingStats, getRunTimingStats } from "./runStats";
import { RunStatsBadges } from "./RunStatsBadges";

export interface AutomationGroupRowProps {
  api: ReturnType<typeof useApi>;
  automation: AutomationRun;
  cancelPending: boolean;
  checks: CheckRun[];
  onCancelAutomation: (runId: string) => void;
  onRerunAutomation: (runId: string) => void;
  onRerunCheck: (runId: string) => void;
  onToggleAutomationLog: (runId: string) => void;
  onToggleCheck: (runId: string) => void;
  openAutomationLogId: string;
  openCheckId: string;
  previousRuns?: AutomationRun[];
  rerunAutomationPending: boolean;
  rerunCheckPendingId: string;
}

function PreviousAttemptsSection({
  onToggleAutomationLog,
  openAutomationLogId,
  previousRuns
}: {
  onToggleAutomationLog: (runId: string) => void;
  openAutomationLogId: string;
  previousRuns?: AutomationRun[];
}) {
  const [open, setOpen] = useState(false);
  if (!previousRuns || previousRuns.length === 0) {
    return null;
  }

  return (
    <div className="border-t border-slate-100/80 bg-slate-50/40 px-3 py-1.5 dark:border-zinc-800/70 dark:bg-zinc-950/30 md:px-5">
      <button
        aria-expanded={open}
        className="text-xs font-medium text-slate-500 underline-offset-2 hover:text-zinc-900 hover:underline dark:text-zinc-400 dark:hover:text-zinc-100"
        onClick={() => setOpen((prev) => !prev)}
        type="button"
      >
        {open
          ? `Hide previous ${previousRuns.length === 1 ? "attempt" : "attempts"}`
          : `${previousRuns.length} previous ${previousRuns.length === 1 ? "attempt" : "attempts"}`}
      </button>
      {open ? (
        <ul className="mt-2 divide-y divide-slate-100 border-l-2 border-slate-200 pl-3 dark:divide-zinc-800/80 dark:border-zinc-800">
          {previousRuns.map((prev, idx) => {
            const prevId = prev.id ?? "";
            const logOpen = Boolean(prevId && openAutomationLogId === prevId);
            const prevStats = getRunTimingStats(prev);
            return (
              <li className="py-2 first:pt-0.5 last:pb-0.5" key={prevId || `prev-${idx}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 flex flex-wrap items-center gap-2 text-xs">
                    <AutomationStatusBadge status={prev.status} />
                    <RunStatsBadges compact stats={prevStats} />
                    {prev.createdAt ? (
                      <span className="text-slate-500 dark:text-zinc-400">
                        <Timestamp relative value={prev.createdAt} />
                      </span>
                    ) : null}
                  </div>
                  {prevId ? (
                    <div className="flex items-center gap-2.5">
                      <Link
                        className="text-xs font-medium text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
                        params={{ runId: prevId }}
                        to="/runs/$runId"
                      >
                        Open run ↗
                      </Link>
                      <button
                        aria-expanded={logOpen}
                        className="text-xs font-medium text-slate-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
                        onClick={() => onToggleAutomationLog(prevId)}
                        type="button"
                      >
                        {logOpen ? "Hide log" : "View log"}
                      </button>
                    </div>
                  ) : null}
                </div>
                {prev.error ? (
                  <p className="mt-1 line-clamp-2 text-xs text-slate-600 dark:text-zinc-400">
                    {prev.error}
                  </p>
                ) : null}
                {logOpen ? <AutomationRunLog run={prev} /> : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

/**
 * Reports whether an automation run and its single check represent the same
 * 1-to-1 unit and should render as a single merged row instead of a nested card.
 */
export function isMergedSingleCheck(automation: AutomationRun, checks: CheckRun[]): boolean {
  if (checks.length !== 1) {
    return false;
  }
  const checkName = (checks[0]?.checkName ?? "").trim();
  const autoId = (automation.automationId ?? "").trim();
  return Boolean(checkName && autoId && checkName === autoId);
}

function automationHasDistinctFailure(automation: AutomationRun, check: CheckRun): boolean {
  const autoStatus = (automation.status ?? "").trim().toLowerCase();
  const checkStatus = normalizeCheckStatus(check.status);
  if (autoStatus === "failed" || autoStatus === "errored" || autoStatus === "timed_out") {
    return checkStatus !== "failed" && checkStatus !== "errored";
  }
  if (autoStatus === "canceled") {
    return checkStatus !== "canceled";
  }
  return false;
}

export function AutomationGroupRow(props: AutomationGroupRowProps) {
  if (isMergedSingleCheck(props.automation, props.checks)) {
    return <MergedAutomationCheckRow {...props} check={props.checks[0]!} />;
  }
  return <NestedAutomationGroupRow {...props} />;
}

function MergedAutomationCheckRow({
  api,
  automation,
  cancelPending,
  check,
  onCancelAutomation,
  onRerunAutomation,
  onRerunCheck,
  onToggleAutomationLog,
  onToggleCheck,
  openAutomationLogId,
  openCheckId,
  previousRuns,
  rerunAutomationPending,
  rerunCheckPendingId
}: AutomationGroupRowProps & { check: CheckRun }) {
  const id = automation.id ?? "";
  const checkId = check.id ?? "";
  const final = isFinalAutomationStatus(automation.status);
  const isUserUploaded = isUserUploadedProvenance(check.provenance);
  const checkTerminal = isTerminalCheckStatus(check.status);
  const canRerunCheck = Boolean(checkId && checkTerminal);
  const detailsHref = safeDetailsUrl(check.detailsUrl);
  const offlineDaemonMessage = queuedOfflineDaemonMessage(check);

  const checkUsesAutomationLog = Boolean(
    check.automationRunId && (check.provenance === "automation" || check.provenance === "trigger")
  );
  const hasSeparateAutomationLog = Boolean(id && checkId && !checkUsesAutomationLog);
  const [logTab, setLogTab] = useState<"check" | "automation">("check");

  const expanded = Boolean(
    (checkId && openCheckId === checkId) || (id && openAutomationLogId === id)
  );
  const activeTab: "check" | "automation" =
    hasSeparateAutomationLog && logTab === "automation"
      ? "automation"
      : checkId
        ? "check"
        : "automation";

  const toggleLogs = () => {
    if (checkId) {
      if (expanded && openAutomationLogId === id && openCheckId !== checkId) {
        onToggleAutomationLog(id);
        return;
      }
      setLogTab("check");
      onToggleCheck(checkId);
      return;
    }
    if (id) {
      onToggleAutomationLog(id);
    }
  };

  const showDistinctAutoError = Boolean(
    automation.error && automation.error.trim() !== (check.summary ?? "").trim()
  );
  const showDistinctAutoStatus = automationHasDistinctFailure(automation, check);
  const mergedStats = getMergedRunTimingStats(automation, check);

  const rerunning = canRerunCheck ? rerunCheckPendingId === checkId : rerunAutomationPending;

  return (
    <li className={cn(expanded && "bg-slate-50/70 dark:bg-zinc-950/60")}>
      <div className="grid grid-cols-1 gap-2 px-3 py-3 md:grid-cols-[minmax(0,1fr)_auto] md:px-5">
        <button
          aria-expanded={expanded}
          className="min-w-0 text-left transition hover:text-zinc-950 dark:hover:text-zinc-50"
          disabled={!checkId && !id}
          onClick={toggleLogs}
          type="button"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate font-mono text-sm font-semibold text-zinc-950 dark:text-zinc-50">
              {automation.automationId || check.checkName}
            </span>
            <CheckStatusBadge status={check.status} />
            <RunStatsBadges stats={mergedStats} />
            {showDistinctAutoStatus ? <AutomationStatusBadge status={automation.status} /> : null}
            {isUserUploaded ? <ProvenanceTag provenance={check.provenance} /> : null}
            {shouldShowExitCode(check) ? (
              <span className="rounded bg-rose-50 dark:bg-rose-950/50 px-1.5 py-0.5 font-mono text-xs text-rose-700 dark:text-rose-300">
                exit {check.exitCode}
              </span>
            ) : null}
          </div>

          <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-slate-500 dark:text-zinc-400">
            {automation.eventKind ? <span>{automation.eventKind}</span> : null}
            {automation.eventKind && automation.action ? <span aria-hidden>·</span> : null}
            {automation.action ? <span>{automation.action}</span> : null}
            {check.daemonName ? (
              <>
                <span aria-hidden>·</span>
                <span title={`ran on ${check.daemonName}`}>on {check.daemonName}</span>
              </>
            ) : null}
            {automation.createdAt ? (
              <>
                <span aria-hidden>·</span>
                <Timestamp relative value={automation.createdAt} />
              </>
            ) : null}
          </div>

          {check.summary ? (
            <p className="mt-1.5 line-clamp-2 text-sm leading-5 text-slate-600 dark:text-zinc-400">
              {check.summary}
            </p>
          ) : null}
          {showDistinctAutoError ? (
            <p
              className={cn(
                "mt-1 line-clamp-2 text-sm",
                (automation.status ?? "").toLowerCase() === "canceled"
                  ? "text-slate-600 dark:text-zinc-400"
                  : "text-rose-700 dark:text-rose-300"
              )}
            >
              {automation.error}
            </p>
          ) : null}
          {(automation.status ?? "").toLowerCase() === "queued" && automation.queueReason ? (
            <p className="mt-1 text-xs text-amber-800 dark:text-amber-300">
              {automation.queueReason}
            </p>
          ) : offlineDaemonMessage ? (
            <p className="mt-1 text-xs text-slate-500 dark:text-zinc-400">
              {offlineDaemonMessage}
            </p>
          ) : null}
        </button>

        <div className="flex items-center gap-2.5 md:justify-end">
          {detailsHref ? (
            <a
              className="text-xs font-semibold text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
              href={detailsHref}
              rel="noopener noreferrer"
              target="_blank"
            >
              Details
            </a>
          ) : null}
          {id || checkId ? (
            <Link
              className="text-xs font-medium text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
              params={{ runId: id || checkId }}
              to="/runs/$runId"
            >
              Open run ↗
            </Link>
          ) : null}
          <button
            className="text-xs font-medium text-slate-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
            disabled={!checkId && !id}
            onClick={toggleLogs}
            type="button"
          >
            {expanded ? "Hide logs" : "View logs"}
          </button>
          {!final ? (
            <Button
              disabled={cancelPending}
              onClick={() => onCancelAutomation(id)}
              size="xs"
            >
              Cancel
            </Button>
          ) : canRerunCheck ? (
            <Button
              disabled={rerunning}
              onClick={() => onRerunCheck(checkId)}
              size="xs"
            >
              {rerunning
                ? isUserUploaded
                  ? "Queuing"
                  : "Rerunning"
                : isUserUploaded
                  ? "Run on Hosted CI"
                  : "Rerun"}
            </Button>
          ) : final && automation.action ? (
            <Button
              disabled={rerunAutomationPending}
              onClick={() => onRerunAutomation(id)}
              size="xs"
            >
              Rerun
            </Button>
          ) : null}
        </div>
      </div>

      {expanded ? (
        <div>
          {hasSeparateAutomationLog ? (
            <div
              aria-label="Log source"
              className="flex items-center gap-1 border-t border-slate-100 bg-slate-50/80 px-3 py-1.5 text-xs dark:border-zinc-800 dark:bg-zinc-900/70 md:px-5"
              role="tablist"
            >
              <button
                aria-selected={activeTab === "check"}
                className={cn(
                  "rounded px-2 py-0.5 font-medium transition",
                  activeTab === "check"
                    ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950"
                    : "text-slate-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-100"
                )}
                onClick={() => setLogTab("check")}
                role="tab"
                type="button"
              >
                Check log
              </button>
              <button
                aria-selected={activeTab === "automation"}
                className={cn(
                  "rounded px-2 py-0.5 font-medium transition",
                  activeTab === "automation"
                    ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950"
                    : "text-slate-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-100"
                )}
                onClick={() => setLogTab("automation")}
                role="tab"
                type="button"
              >
                Automation log
              </button>
            </div>
          ) : null}

          {activeTab === "automation" ? (
            <AutomationRunLog run={automation} />
          ) : checkUsesAutomationLog ? (
            <AutomationCheckDetails run={check} />
          ) : (
            <CheckRunLogTail api={api} run={check} />
          )}
        </div>
      ) : null}

      <PreviousAttemptsSection
        onToggleAutomationLog={onToggleAutomationLog}
        openAutomationLogId={openAutomationLogId}
        previousRuns={previousRuns}
      />
    </li>
  );
}

function NestedAutomationGroupRow({
  api,
  automation,
  cancelPending,
  checks,
  onCancelAutomation,
  onRerunAutomation,
  onRerunCheck,
  onToggleAutomationLog,
  onToggleCheck,
  openAutomationLogId,
  openCheckId,
  previousRuns,
  rerunAutomationPending,
  rerunCheckPendingId
}: AutomationGroupRowProps) {
  const id = automation.id ?? "";
  const logOpen = openAutomationLogId === id;
  const final = isFinalAutomationStatus(automation.status);
  const autoStats = getRunTimingStats(automation);

  return (
    <li className={cn(logOpen && "bg-slate-50/70 dark:bg-zinc-950/60")}>
      <div className="grid grid-cols-1 gap-2 px-3 py-3 md:grid-cols-[minmax(0,1fr)_auto] md:px-5">
        <button
          aria-expanded={logOpen}
          className="min-w-0 text-left"
          onClick={() => onToggleAutomationLog(id)}
          type="button"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate font-mono text-sm font-semibold text-zinc-950 dark:text-zinc-50">
              {automation.automationId}
            </span>
            <AutomationStatusBadge status={automation.status} />
            <RunStatsBadges stats={autoStats} />
            <span className="text-xs text-slate-500 dark:text-zinc-400">
              {automation.eventKind} · {automation.action} · <Timestamp relative value={automation.createdAt} />
            </span>
          </div>
          {(automation.status ?? "").toLowerCase() === "queued" && automation.queueReason ? (
            <p className="mt-1 text-xs text-amber-800 dark:text-amber-300">
              {automation.queueReason}
            </p>
          ) : null}
          {automation.error ? (
            <p
              className={cn(
                "mt-1 line-clamp-2 text-sm",
                (automation.status ?? "").toLowerCase() === "canceled"
                  ? "text-slate-600 dark:text-zinc-400"
                  : "text-rose-700 dark:text-rose-300"
              )}
            >
              {automation.error}
            </p>
          ) : null}
        </button>

        <div className="flex items-center gap-2 md:justify-end">
          {id ? (
            <Link
              className="text-xs font-medium text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
              params={{ runId: id }}
              to="/runs/$runId"
            >
              Open run ↗
            </Link>
          ) : null}
          <button
            className="text-xs font-medium text-slate-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
            onClick={() => onToggleAutomationLog(id)}
            type="button"
          >
            {logOpen ? "Hide log" : checks.length > 0 ? "Automation log" : "View log"}
          </button>
          {final && automation.action ? (
            <Button
              disabled={rerunAutomationPending}
              onClick={() => onRerunAutomation(id)}
              size="xs"
            >
              Rerun
            </Button>
          ) : null}
          {!final ? (
            <Button
              disabled={cancelPending}
              onClick={() => onCancelAutomation(id)}
              size="xs"
            >
              Cancel
            </Button>
          ) : null}
        </div>
      </div>

      {logOpen ? <AutomationRunLog run={automation} /> : null}

      {checks.length > 0 ? (
        <div className="px-3 pb-3 md:px-5">
          <div className="divide-y divide-slate-100 border-l-2 border-slate-200 pl-3 dark:divide-zinc-800/80 dark:border-zinc-800">
            {checks.map((check) => {
              const checkId = check.id ?? "";
              return (
                <CheckRunItem
                  api={api}
                  insideAutomation
                  key={checkId || check.checkName || check.status}
                  nested
                  onRerun={onRerunCheck}
                  onToggle={onToggleCheck}
                  rerunning={rerunCheckPendingId === checkId}
                  run={check}
                  selected={openCheckId === checkId}
                />
              );
            })}
          </div>
        </div>
      ) : null}

      <PreviousAttemptsSection
        onToggleAutomationLog={onToggleAutomationLog}
        openAutomationLogId={openAutomationLogId}
        previousRuns={previousRuns}
      />
    </li>
  );
}
