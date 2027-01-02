import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import type { NotificationSettings } from "../../api/types";
import { useApi } from "../../api/useApi";
import { cn } from "../../lib/cn";
import {
  DEFAULT_NOTIFICATION_SETTINGS,
  notificationSettingsKey,
  notificationSettingsQuery
} from "../../queries/notifications";
import { getErrorMessage } from "../slices/SlicePageParts";
import { Button } from "../ui/Button";
import { Drawer } from "../ui/Drawer";

interface NotificationSettingsDrawerProps {
  onClose(): void;
  open: boolean;
}

interface ModeOption {
  value: string;
  label: string;
}

const AGENT_COMMENT_MODES: readonly ModeOption[] = [
  { value: "escalations_only", label: "Escalations only" },
  { value: "mentions_only", label: "Mentions" },
  { value: "all", label: "All" },
  { value: "muted", label: "Muted" }
];

const AGENT_REVIEW_MODES: readonly ModeOption[] = [
  { value: "escalations_only", label: "Escalations only" },
  { value: "all", label: "All" },
  { value: "muted", label: "Muted" }
];

const HUMAN_COMMENT_MODES: readonly ModeOption[] = [
  { value: "all", label: "All" },
  { value: "mentions_only", label: "Mentions" },
  { value: "muted", label: "Muted" }
];

const BINARY_MODES: readonly ModeOption[] = [
  { value: "all", label: "All" },
  { value: "muted", label: "Muted" }
];

export function formatAgentNotificationSummary(settings?: NotificationSettings): string {
  const comments = settings?.agentComments || DEFAULT_NOTIFICATION_SETTINGS.agentComments;
  const reviews = settings?.agentReviews || DEFAULT_NOTIFICATION_SETTINGS.agentReviews;
  if (comments === "escalations_only" && reviews === "escalations_only") {
    return "Agent activity: Escalations only";
  }
  if (comments === "muted" && reviews === "muted") {
    return "Agent activity: Muted";
  }
  if (comments === "all" && reviews === "all") {
    return "Agent activity: All";
  }
  return "Agent activity: Custom";
}

function ModeSelector({
  description,
  label,
  onChange,
  options,
  value
}: {
  description: string;
  label: string;
  onChange(next: string): void;
  options: readonly ModeOption[];
  value: string;
}) {
  return (
    <div className="space-y-2 py-3">
      <div>
        <p className="text-sm font-medium text-zinc-950 dark:text-zinc-50">{label}</p>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400">{description}</p>
      </div>
      <div
        className="inline-flex flex-wrap gap-1 rounded-md border border-slate-200 bg-slate-50 p-1 dark:border-zinc-800 dark:bg-zinc-950"
        role="group"
        aria-label={label}
      >
        {options.map((opt) => {
          const active = value === opt.value;
          return (
            <button
              aria-pressed={active}
              className={cn(
                "rounded px-2.5 py-1 text-xs font-medium transition",
                active
                  ? "bg-zinc-950 text-white shadow-xs dark:bg-zinc-100 dark:text-zinc-950"
                  : "text-slate-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-100"
              )}
              key={opt.value}
              onClick={() => onChange(opt.value)}
              type="button"
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function ToggleRow({
  checked,
  description,
  label,
  onChange
}: {
  checked: boolean;
  description: string;
  label: string;
  onChange(next: boolean): void;
}) {
  return (
    <div className="flex items-start justify-between gap-4 py-3">
      <div>
        <p className="text-sm font-medium text-zinc-950 dark:text-zinc-50">{label}</p>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400">{description}</p>
      </div>
      <button
        aria-checked={checked}
        aria-label={label}
        className={cn(
          "relative mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500",
          checked ? "bg-zinc-950 dark:bg-zinc-100" : "bg-slate-200 dark:bg-zinc-700"
        )}
        onClick={() => onChange(!checked)}
        role="switch"
        type="button"
      >
        <span
          className={cn(
            "inline-block size-3.5 transform rounded-full bg-white transition-transform dark:bg-zinc-950",
            checked ? "translate-x-4.5" : "translate-x-1"
          )}
        />
      </button>
    </div>
  );
}

export function NotificationSettingsDrawer({ onClose, open }: NotificationSettingsDrawerProps) {
  const api = useApi();
  const queryClient = useQueryClient();

  const settingsQuery = useQuery({
    ...notificationSettingsQuery(api),
    enabled: open
  });

  const [draft, setDraft] = useState<NotificationSettings>(DEFAULT_NOTIFICATION_SETTINGS);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    if (settingsQuery.data) {
      setDraft({
        ...DEFAULT_NOTIFICATION_SETTINGS,
        ...settingsQuery.data
      });
    }
  }, [settingsQuery.data]);

  const saveMutation = useMutation({
    mutationFn: (next: NotificationSettings) =>
      api.updateNotificationSettings({ settings: next }),
    onSuccess: (updated) => {
      queryClient.setQueryData(notificationSettingsKey, updated);
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 2000);
    }
  });

  const handleSave = () => {
    saveMutation.mutate(draft);
  };

  const handleResetDefaults = () => {
    setDraft(DEFAULT_NOTIFICATION_SETTINGS);
    saveMutation.mutate(DEFAULT_NOTIFICATION_SETTINGS);
  };

  return (
    <Drawer
      onClose={onClose}
      open={open}
      subtitle="Control which agent and human events reach your inbox."
      title="Notification settings"
    >
      <div className="flex flex-1 flex-col overflow-y-auto px-4 py-3">
        <div className="rounded-md border border-violet-200/80 bg-violet-50/60 px-3 py-2.5 text-xs text-violet-950 dark:border-violet-900/60 dark:bg-violet-950/30 dark:text-violet-200">
          By default, routine back-and-forth agent comments and reviews stay quiet in your inbox.
          You are notified on <strong>escalations</strong> (review loop converged, round cap
          reached, disagreement, or direct <code>@mentions</code>).
        </div>

        {saveMutation.isError ? (
          <div
            className="mt-3 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200"
            role="alert"
          >
            {getErrorMessage(saveMutation.error)}
          </div>
        ) : null}

        <div className="mt-2 divide-y divide-slate-100 dark:divide-zinc-800">
          <ToggleRow
            checked={draft.escalations ?? true}
            description="Notify when an autonomous review loop converges for sign-off, hits its round cap, or flags an agent disagreement."
            label="Escalations"
            onChange={(escalations) => setDraft((prev) => ({ ...prev, escalations }))}
          />
          <ModeSelector
            description="Inline and discussion comments authored by AI agents. Direct @mentions still alert you unless muted."
            label="Agent comments"
            onChange={(agentComments) => setDraft((prev) => ({ ...prev, agentComments }))}
            options={AGENT_COMMENT_MODES}
            value={draft.agentComments || "escalations_only"}
          />
          <ModeSelector
            description="Approve and request-changes verdicts submitted by AI agents."
            label="Agent reviews & approvals"
            onChange={(agentReviews) => setDraft((prev) => ({ ...prev, agentReviews }))}
            options={AGENT_REVIEW_MODES}
            value={draft.agentReviews || "escalations_only"}
          />
          <ModeSelector
            description="Inline and discussion comments authored by human teammates."
            label="Human comments"
            onChange={(humanComments) => setDraft((prev) => ({ ...prev, humanComments }))}
            options={HUMAN_COMMENT_MODES}
            value={draft.humanComments || "all"}
          />
          <ModeSelector
            description="Approve and request-changes verdicts submitted by human teammates."
            label="Human reviews & approvals"
            onChange={(humanReviews) => setDraft((prev) => ({ ...prev, humanReviews }))}
            options={BINARY_MODES}
            value={draft.humanReviews || "all"}
          />
          <ModeSelector
            description="Failed CI checks and automation workflow runs."
            label="Workflow failures"
            onChange={(workflowFailures) => setDraft((prev) => ({ ...prev, workflowFailures }))}
            options={BINARY_MODES}
            value={draft.workflowFailures || "all"}
          />
          <ToggleRow
            checked={draft.changesetSubmitted ?? true}
            description="Notify when a changeset you authored or control lands."
            label="Changeset submitted"
            onChange={(changesetSubmitted) => setDraft((prev) => ({ ...prev, changesetSubmitted }))}
          />
        </div>
      </div>

      <div className="flex shrink-0 items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/80 px-4 py-3 dark:border-zinc-800 dark:bg-zinc-950/70">
        <button
          className="text-xs font-medium text-slate-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-100"
          disabled={saveMutation.isPending}
          onClick={handleResetDefaults}
          type="button"
        >
          Reset to defaults
        </button>
        <div className="flex items-center gap-2">
          {savedNotice ? (
            <span className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
              Saved
            </span>
          ) : null}
          <Button onClick={onClose} size="sm" variant="secondary">
            Close
          </Button>
          <Button
            disabled={saveMutation.isPending}
            onClick={handleSave}
            size="sm"
            variant="primary"
          >
            {saveMutation.isPending ? "Saving..." : "Save"}
          </Button>
        </div>
      </div>
    </Drawer>
  );
}
