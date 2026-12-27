export type NotificationKindIconName =
  | "run-failed"
  | "run-succeeded"
  | "run-recovered"
  | "approved"
  | "ci-approved"
  | "submitted"
  | "ci-review"
  | "comment"
  | "changes-requested"
  | "default";

export interface NotificationKindMeta {
  label: string;
  icon: NotificationKindIconName;
  dotClass: string;
  badgeClass: string;
  unreadRowClass: string;
}

export function notificationKindMeta(kind?: string): NotificationKindMeta {
  switch (kind) {
    case "automation.run.failed":
      return {
        label: "Run failed",
        icon: "run-failed",
        dotClass: "bg-rose-500",
        badgeClass:
          "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300",
        unreadRowClass: "border-l-rose-500 bg-rose-50/45 dark:bg-rose-950/20"
      };
    case "automation.run.succeeded":
      return {
        label: "Run succeeded",
        icon: "run-succeeded",
        dotClass: "bg-emerald-500",
        badgeClass:
          "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300",
        unreadRowClass: "border-l-emerald-500 bg-emerald-50/40 dark:bg-emerald-950/20"
      };
    case "automation.run.recovered":
      return {
        label: "Run recovered",
        icon: "run-recovered",
        dotClass: "bg-teal-500",
        badgeClass:
          "border-teal-200 bg-teal-50 text-teal-800 dark:border-teal-900/60 dark:bg-teal-950/40 dark:text-teal-300",
        unreadRowClass: "border-l-teal-500 bg-teal-50/40 dark:bg-teal-950/20"
      };
    case "changeset.approved":
      return {
        label: "Approved",
        icon: "approved",
        dotClass: "bg-emerald-500",
        badgeClass:
          "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300",
        unreadRowClass: "border-l-sky-500 bg-sky-50/45 dark:bg-sky-950/25"
      };
    case "changeset.ci_approved":
      return {
        label: "CI approved",
        icon: "ci-approved",
        dotClass: "bg-sky-500",
        badgeClass:
          "border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-900/60 dark:bg-sky-950/40 dark:text-sky-300",
        unreadRowClass: "border-l-sky-500 bg-sky-50/45 dark:bg-sky-950/25"
      };
    case "changeset.submitted":
      return {
        label: "Submitted",
        icon: "submitted",
        dotClass: "bg-indigo-500",
        badgeClass:
          "border-indigo-200 bg-indigo-50 text-indigo-800 dark:border-indigo-900/60 dark:bg-indigo-950/40 dark:text-indigo-300",
        unreadRowClass: "border-l-sky-500 bg-sky-50/45 dark:bg-sky-950/25"
      };
    case "changeset.ci_approval_needed":
      return {
        label: "CI review",
        icon: "ci-review",
        dotClass: "bg-amber-500",
        badgeClass:
          "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200",
        unreadRowClass: "border-l-amber-500 bg-amber-50/40 dark:bg-amber-950/20"
      };
    case "changeset.commented":
      return {
        label: "Comment",
        icon: "comment",
        dotClass: "bg-sky-500",
        badgeClass:
          "border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-900/60 dark:bg-sky-950/40 dark:text-sky-300",
        unreadRowClass: "border-l-sky-500 bg-sky-50/45 dark:bg-sky-950/25"
      };
    case "changeset.changes_requested":
      return {
        label: "Changes requested",
        icon: "changes-requested",
        dotClass: "bg-amber-500",
        badgeClass:
          "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200",
        unreadRowClass: "border-l-amber-500 bg-amber-50/40 dark:bg-amber-950/20"
      };
    default:
      return {
        label: "Update",
        icon: "default",
        dotClass: "bg-slate-400 dark:bg-zinc-500",
        badgeClass:
          "border-slate-200 bg-slate-50 text-slate-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
        unreadRowClass: "border-l-sky-500 bg-sky-50/45 dark:bg-sky-950/25"
      };
  }
}

export function isAutomationRunNotification(kind?: string): boolean {
  return (
    kind === "automation.run.failed" ||
    kind === "automation.run.succeeded" ||
    kind === "automation.run.recovered"
  );
}

export function extractRunIdFromHref(href?: string): string {
  const safe = safeInternalHref(href);
  const match = /^\/runs\/([^/?#]+)/.exec(safe);
  return match?.[1] ? decodeURIComponent(match[1]) : "";
}

export function safeInternalHref(href?: string): string {
  if (href && href.startsWith("/") && !href.startsWith("//")) {
    return href;
  }
  return "/notifications";
}

const PANEL_WIDTH = 384;
const PANEL_MARGIN = 8;

export interface NotificationPanelPlace {
  left: number;
  maxHeight: number;
  top: number;
  width: number;
}

// Clamps the popover inside the viewport: right-aligned to the bell button on
// desktop, and inset cleanly within 8px gutters on narrow mobile screens so it
// never overflows off the left edge.
export function notificationPanelPlace(
  button: { bottom: number; right: number },
  viewportWidth: number,
  viewportHeight: number
): NotificationPanelPlace {
  const availableWidth = Math.max(0, viewportWidth - 2 * PANEL_MARGIN);
  const width = Math.min(PANEL_WIDTH, availableWidth);
  const maxLeft = Math.max(PANEL_MARGIN, viewportWidth - width - PANEL_MARGIN);
  const left = Math.min(Math.max(PANEL_MARGIN, button.right - width), maxLeft);
  const top = Math.round(button.bottom + 8);
  const maxHeight = Math.max(200, Math.min(512, viewportHeight - top - PANEL_MARGIN));
  return { left: Math.round(left), maxHeight: Math.round(maxHeight), top, width: Math.round(width) };
}
