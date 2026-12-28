import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";

import type { MirrorAlert, SliceRef } from "../../api/types";
import { useApi } from "../../api/useApi";
import { notificationsQuery } from "../../queries/notifications";
import { MirrorReconciliation } from "../slices/MirrorReconciliation";

function summary(reason?: string) {
  switch (reason) {
    case "diverged":
      return "The remote branch has diverged. New changes aren’t syncing.";
    case "authentication":
      return "The Git host denied access. Check the mirror credentials and permissions.";
    default:
      return "Repeated pushes to the Git mirror failed. Check the latest sync error.";
  }
}

function ReviewMirror({ slice, onClose }: { slice: SliceRef; onClose?: () => void }) {
  return (
    <Link
      className="shrink-0 text-xs font-semibold underline underline-offset-2"
      hash="git-mirror"
      onClick={onClose}
      params={{ account: slice.account!, slice: slice.slice! }}
      to="/slices/$account/$slice/settings"
    >
      Review mirror →
    </Link>
  );
}

export function MirrorAlerts({
  alerts,
  onClose
}: {
  alerts: readonly MirrorAlert[];
  onClose?: () => void;
}) {
  if (!alerts.length) return null;
  return (
    <ul aria-label="Git mirrors needing attention" className="space-y-2">
      {alerts.map(({ slice, reason, canCompare }) => {
        if (!slice?.account || !slice.slice) return null;
        const name = `${slice.account}/${slice.slice}`;
        return (
          <li key={name} className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <strong className="break-all">{name}</strong>
              <ReviewMirror slice={slice} onClose={onClose} />
            </div>
            <p className="mt-1 font-medium">Git mirror needs attention</p>
            {reason === "diverged" && canCompare ? (
              <MirrorReconciliation slice={slice} />
            ) : (
              <p className="mt-1 text-xs">{summary(reason)}</p>
            )}
          </li>
        );
      })}
    </ul>
  );
}

// Reuse the bell query. Opening a slice never needs a separate mirror RPC.
export function MirrorBanner({ slice }: { slice: SliceRef }) {
  const api = useApi();
  const { data } = useQuery(notificationsQuery(api));
  const alert = data?.mirrorAlerts?.find((item) =>
    item.slice?.account === slice.account && item.slice?.slice === slice.slice
  );
  if (!slice.account || !slice.slice || !alert) return null;
  return (
    <div role="status" className="my-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
      <span><strong>Git mirror needs attention.</strong> {summary(alert.reason)}</span>
      <ReviewMirror slice={slice} />
    </div>
  );
}
