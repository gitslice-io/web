export function notificationKindMeta(kind?: string): {
  label: string;
  dotClass: string;
  badgeClass: string;
} {
  switch (kind) {
    case "changeset.approved":
      return {
        label: "Approved",
        dotClass: "bg-emerald-500",
        badgeClass:
          "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
      };
    case "changeset.ci_approved":
      return {
        label: "CI approved",
        dotClass: "bg-sky-500",
        badgeClass:
          "border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-900/60 dark:bg-sky-950/40 dark:text-sky-300"
      };
    case "changeset.submitted":
      return {
        label: "Submitted",
        dotClass: "bg-indigo-500",
        badgeClass:
          "border-indigo-200 bg-indigo-50 text-indigo-800 dark:border-indigo-900/60 dark:bg-indigo-950/40 dark:text-indigo-300"
      };
    case "changeset.ci_approval_needed":
      return {
        label: "CI review",
        dotClass: "bg-amber-500",
        badgeClass:
          "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200"
      };
    case "decision.requested":
      return {
        label: "Decision",
        dotClass: "bg-amber-500",
        badgeClass:
          "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200"
      };
    case "decision.resolved":
      return {
        label: "Decision resolved",
        dotClass: "bg-emerald-500",
        badgeClass:
          "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
      };
    default:
      return {
        label: "Update",
        dotClass: "bg-slate-400 dark:bg-zinc-500",
        badgeClass:
          "border-slate-200 bg-slate-50 text-slate-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
      };
  }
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
