import type { ReactNode } from "react";

import type { Slice } from "../../api/types";
import { getErrorMessage } from "../../lib/errors";
import { formatDepotPath } from "../../lib/repoPaths";
import { formatSliceRef } from "../../lib/sliceRoutes";
import { Alert, type AlertTone } from "../ui/Alert";
import { Badge } from "../ui/Badge";
import { Card } from "../ui/Card";

export { getErrorMessage };

interface PageHeaderProps {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
}

export function SlicePageHeader({
  eyebrow = "Gitslice Web",
  title,
  description,
  actions
}: PageHeaderProps) {
  return (
    <div className="border-b border-slate-200 dark:border-zinc-800 pb-5">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <p className="text-2xs font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
            {eyebrow}
          </p>
          <h1 className="mt-1.5 break-words text-xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-50 sm:text-2xl">
            {title}
          </h1>
          {description ? (
            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600 dark:text-zinc-400">
              {description}
            </p>
          ) : null}
        </div>
        {actions ? <div className="min-w-0 lg:shrink-0">{actions}</div> : null}
      </div>
    </div>
  );
}

interface PanelProps {
  children: ReactNode;
  className?: string;
}

export function SlicePanel({ children, className }: PanelProps) {
  return (
    <Card className={className} padding="spacious">
      {children}
    </Card>
  );
}

interface NoticeProps {
  title: string;
  children?: ReactNode;
  tone?: AlertTone;
}

export function SliceNotice({
  title,
  children,
  tone = "neutral"
}: NoticeProps) {
  return (
    <Alert title={title} tone={tone}>
      {children}
    </Alert>
  );
}

export function SliceLoadingBlock() {
  return (
    <div className="space-y-4">
      <div className="h-8 w-56 animate-pulse rounded-md bg-slate-200 dark:bg-zinc-700" />
      <div className="rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5">
        <div className="h-4 w-3/4 animate-pulse rounded bg-slate-200 dark:bg-zinc-700" />
        <div className="mt-4 h-4 w-1/2 animate-pulse rounded bg-slate-200 dark:bg-zinc-700" />
        <div className="mt-4 h-4 w-2/3 animate-pulse rounded bg-slate-200 dark:bg-zinc-700" />
      </div>
    </div>
  );
}

interface MetadataGridProps {
  rows: Array<{
    label: string;
    value: ReactNode;
  }>;
}

export function SliceMetadataGrid({ rows }: MetadataGridProps) {
  return (
    <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {rows.map((row) => (
        <div key={row.label}>
          <dt className="text-2xs font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
            {row.label}
          </dt>
          <dd className="mt-1 min-w-0 break-all text-sm font-medium text-zinc-950 dark:text-zinc-50">
            {row.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function VisibilityBadge({ visibility }: { visibility?: string }) {
  const isPublic = visibility === "public";

  return (
    <Badge className="capitalize" dot tone={isPublic ? "success" : "neutral"}>
      {visibility || "unspecified"}
    </Badge>
  );
}

export function sliceDisplayName(slice?: Slice) {
  if (!slice) {
    return "Unknown slice";
  }

  return formatSliceRef(slice.ref) || slice.ref?.slice || slice.id || "Unknown slice";
}

export function formatPathPreview(paths: string[], max = 2) {
  if (!paths.length) {
    return "No paths";
  }

  const visiblePaths = paths.slice(0, max).map(formatDepotPath).join(", ");
  const remaining = paths.length - max;

  return remaining > 0 ? `${visiblePaths} and ${remaining} more` : visiblePaths;
}
