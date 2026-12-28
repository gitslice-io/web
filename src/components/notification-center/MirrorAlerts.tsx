import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Pause, X } from "lucide-react";

import type { MirrorAlert, SliceRef } from "../../api/types";
import { useApi } from "../../api/useApi";
import { notificationsKeyPrefix, notificationsQuery } from "../../queries/notifications";
import { sliceGitMirrorKey } from "../../queries/slices";
import { MirrorReconciliation } from "../slices/MirrorReconciliation";
import { getErrorMessage } from "../slices/SlicePageParts";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { toast } from "../ui/toast";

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

function MirrorAlertCard({
  alert,
  compact,
  onClose
}: {
  alert: MirrorAlert;
  compact: boolean;
  onClose?: () => void;
}) {
  const api = useApi();
  const queryClient = useQueryClient();
  const slice = alert.slice!;
  const name = `${slice.account}/${slice.slice}`;

  const dismiss = useMutation({
    mutationFn: () => api.dismissSliceGitMirrorAlert({ slice }),
    onSuccess: async () => {
      toast.success(`Dismissed mirror alert for ${name}.`);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: notificationsKeyPrefix }),
        queryClient.invalidateQueries({ queryKey: sliceGitMirrorKey(slice) })
      ]);
    },
    onError: (err) => {
      toast.error(getErrorMessage(err));
    }
  });

  const pause = useMutation({
    mutationFn: () => api.setSliceGitMirrorPaused({ slice, paused: true }),
    onSuccess: async () => {
      toast.success(`Paused Git mirror for ${name}.`);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: notificationsKeyPrefix }),
        queryClient.invalidateQueries({ queryKey: sliceGitMirrorKey(slice) })
      ]);
    },
    onError: (err) => {
      toast.error(getErrorMessage(err));
    }
  });

  const busy = dismiss.isPending || pause.isPending;

  return (
    <li className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <strong className="break-all">{name}</strong>
        <ReviewMirror slice={slice} onClose={onClose} />
      </div>
      {!compact ? <p className="mt-1 font-medium">Git mirror needs attention</p> : null}
      {alert.reason === "diverged" && alert.canCompare ? (
        <MirrorReconciliation compact={compact} onClose={onClose} slice={slice} />
      ) : (
        <p className="mt-1 text-xs leading-5">{summary(alert.reason)}</p>
      )}
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-amber-200/70 pt-2 dark:border-amber-900/60">
        <Button
          aria-label={`Dismiss alert for ${name}`}
          disabled={busy}
          onClick={() => dismiss.mutate()}
          size="xs"
          variant="ghost"
        >
          <Icon icon={X} size="xs" />
          {dismiss.isPending ? "Dismissing…" : "Dismiss"}
        </Button>
        <Button
          aria-label={`Pause mirror for ${name}`}
          disabled={busy}
          onClick={() => pause.mutate()}
          size="xs"
          variant="ghost"
        >
          <Icon icon={Pause} size="xs" />
          {pause.isPending ? "Pausing…" : "Pause mirror"}
        </Button>
      </div>
    </li>
  );
}

export function MirrorAlerts({
  alerts,
  compact = false,
  onClose
}: {
  alerts: readonly MirrorAlert[];
  compact?: boolean;
  onClose?: () => void;
}) {
  if (!alerts.length) return null;
  return (
    <ul aria-label="Git mirrors needing attention" className="space-y-2">
      {alerts.map((alert) => {
        if (!alert.slice?.account || !alert.slice.slice) return null;
        const name = `${alert.slice.account}/${alert.slice.slice}`;
        return (
          <MirrorAlertCard
            alert={alert}
            compact={compact}
            key={name}
            onClose={onClose}
          />
        );
      })}
    </ul>
  );
}

// Reuse the bell query. Opening a slice never needs a separate mirror RPC.
export function MirrorBanner({ slice }: { slice: SliceRef }) {
  const api = useApi();
  const { data } = useQuery(notificationsQuery(api));
  const alert = data?.mirrorAlerts?.find(
    (item) => item.slice?.account === slice.account && item.slice?.slice === slice.slice
  );
  if (!slice.account || !slice.slice || !alert) return null;
  return (
    <div
      role="status"
      className="my-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100"
    >
      <span>
        <strong>Git mirror needs attention.</strong> {summary(alert.reason)}
      </span>
      <ReviewMirror slice={slice} />
    </div>
  );
}
