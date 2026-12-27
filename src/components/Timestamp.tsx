import { formatDate, formatDateTime, formatFullTime, formatRelativeTime, formatUTCDate, parseTime } from "../lib/time";
import { useInBrowser } from "../lib/useInBrowser";

/**
 * A time in the viewer's time zone: "Oct 10, 10:13 AM", "Oct 10" with
 * dateOnly, or "3h ago" with relative. Hovering shows the full local time with
 * its zone.
 */
export function Timestamp({
  className,
  dateOnly = false,
  relative = false,
  value
}: {
  className?: string;
  dateOnly?: boolean;
  relative?: boolean;
  value?: string | null;
}) {
  const inBrowser = useInBrowser();
  const date = parseTime(value);
  if (!date) {
    return null;
  }
  const text = !inBrowser
    ? formatUTCDate(date)
    : relative
      ? formatRelativeTime(date)
      : dateOnly
        ? formatDate(date)
        : formatDateTime(date);
  return (
    <time className={className} dateTime={date.toISOString()} title={inBrowser ? formatFullTime(date) : undefined}>
      {text}
    </time>
  );
}
