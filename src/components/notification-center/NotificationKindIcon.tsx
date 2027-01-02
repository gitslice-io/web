import type { NotificationKindIconName } from "./notificationMeta";

export function NotificationKindIcon({
  icon,
  className = "size-3 shrink-0"
}: {
  icon: NotificationKindIconName;
  className?: string;
}) {
  switch (icon) {
    case "run-failed":
      return (
        <svg
          aria-hidden="true"
          className={className}
          data-notification-icon="run-failed"
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
          viewBox="0 0 16 16"
        >
          <circle cx="8" cy="8" r="6.25" />
          <path d="M5.75 5.75l4.5 4.5M10.25 5.75l-4.5 4.5" />
        </svg>
      );
    case "run-succeeded":
      return (
        <svg
          aria-hidden="true"
          className={className}
          data-notification-icon="run-succeeded"
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
          viewBox="0 0 16 16"
        >
          <circle cx="8" cy="8" r="6.25" />
          <path d="M5.25 8.25l1.9 1.9 3.6-4.1" />
        </svg>
      );
    case "run-recovered":
      return (
        <svg
          aria-hidden="true"
          className={className}
          data-notification-icon="run-recovered"
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
          viewBox="0 0 16 16"
        >
          <path d="M13.25 8a5.25 5.25 0 1 1-1.54-3.71" />
          <path d="M13.25 3.25v2.75h-2.75" />
          <path d="M6.25 8.25l1.35 1.35 2.65-2.85" />
        </svg>
      );
    case "escalation":
      return (
        <svg
          aria-hidden="true"
          className={className}
          data-notification-icon="escalation"
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
          viewBox="0 0 16 16"
        >
          <path d="M8 2.25 14 13H2L8 2.25Z" />
          <path d="M8 6.25v3" />
          <circle cx="8" cy="11.25" fill="currentColor" r="0.6" stroke="none" />
        </svg>
      );
    default:
      return null;
  }
}
