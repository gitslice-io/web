import { Link } from "@tanstack/react-router";

import type { AccountProfile } from "../../api/types";
import { AccountAvatar } from "../../components/AccountAvatar";
import { Button } from "../../components/ui/Button";
import { kindLabel, type Membership } from "../../lib/accounts";

function article(role: string) {
  return /^[aeiou]/.test(role) ? "an" : "a";
}

export function AccountProfileHeader({
  account,
  activeAccount,
  canEditProfile,
  displayKind,
  editing,
  membership,
  onEdit,
  onSwitchAccount,
  profile
}: {
  account: string;
  activeAccount: string | null | undefined;
  canEditProfile: boolean;
  displayKind: string;
  editing: boolean;
  membership: Membership | undefined;
  onEdit(): void;
  onSwitchAccount(account: string): void;
  profile: AccountProfile | undefined;
}) {
  const showSwitch = Boolean(membership && membership.account !== activeAccount);
  const showControlCenter = Boolean(membership && !editing);
  const showEdit = Boolean(canEditProfile && !editing);

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5">
      <div className="flex min-w-0 flex-1 items-center gap-3.5 sm:gap-4">
        <AccountAvatar
          account={account}
          kind={displayKind}
          size="xl"
          version={profile ? (profile.avatarVersion ?? "") : undefined}
        />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
            {profile?.displayName || account}
          </h1>
          <p className="truncate text-sm text-slate-600 dark:text-zinc-400">
            {profile?.displayName ? `@${account} · ` : ""}
            {displayKind ? kindLabel(displayKind) : "Account"}
            {membership?.role ? ` · you are ${article(membership.role)} ${membership.role}` : ""}
          </p>
        </div>
      </div>

      {showControlCenter || showSwitch || showEdit ? (
        <div className="flex shrink-0 items-center gap-2">
          {showControlCenter ? (
            <Link
              className="rounded-md px-2 py-1 text-xs font-medium text-slate-600 transition hover:bg-slate-100 hover:text-zinc-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-50"
              params={{ account }}
              to="/accounts/$account/factory"
            >
              Control center
            </Link>
          ) : null}
          {showSwitch && membership ? (
            <Button onClick={() => onSwitchAccount(membership.account)} size="sm" variant="secondary">
              Switch to {account}
            </Button>
          ) : null}
          {showEdit ? (
            <Button
              aria-label="Edit profile"
              className="gap-1.5 px-2 py-1.5 sm:px-2.5 sm:py-1"
              onClick={onEdit}
              size="sm"
              title="Edit profile"
              variant="secondary"
            >
              <svg
                aria-hidden="true"
                className="size-3.5 shrink-0"
                fill="none"
                stroke="currentColor"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="1.75"
                viewBox="0 0 24 24"
              >
                <path d="M12 20h9" />
                <path d="M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4Z" />
              </svg>
              <span className="hidden sm:inline">Edit profile</span>
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
