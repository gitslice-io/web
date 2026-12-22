import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";

import { useApi } from "../../api/useApi";
import { canAdmin, type Membership } from "../../lib/accounts";
import { AccountAvatar, AccountLink } from "../AccountAvatar";
import { ConfirmDialog } from "../ConfirmDialog";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { Select } from "../ui/Select";
import { MemberRoleMenu } from "./MemberRoleMenu";
import { SliceLoadingBlock, SliceNotice, getErrorMessage } from "./SlicePageParts";
import { accountInvitationsKey, accountMembersKey } from "../../queries/accounts";
import { authStatusKey } from "../../queries/auth";

const ROLES = ["owner", "admin", "writer", "member", "contributor", "reader"] as const;
const INVITE_ROLES = ["owner", "admin", "writer", "contributor", "reader"] as const;

const ROLE_HELP: Record<string, string> = {
  admin: "manages members, slices, runners and secrets",
  contributor: "can propose changesets",
  member: "can submit, review and use secrets in CI",
  owner: "full control",
  reader: "can read private slices",
  writer: "can submit, review and use secrets in CI"
};

// An organization's people, for its members. Owners and admins invite people
// (who join when they accept), change roles and remove people; the server
// enforces who may do what (admins cannot make or remove owners, and the last
// owner stays).
export function AccountPeople({
  account,
  className = "mt-10",
  membership
}: {
  account: string;
  className?: string;
  membership: Membership;
}) {
  const api = useApi();
  const queryClient = useQueryClient();
  const manage = canAdmin(membership);
  const [username, setUsername] = useState("");
  const [role, setRole] = useState<string>("reader");
  const [error, setError] = useState("");
  const [pendingRemove, setPendingRemove] = useState<string | null>(null);

  useEffect(() => {
    setUsername("");
    setRole("reader");
    setError("");
    setPendingRemove(null);
  }, [account]);

  const membersQuery = useQuery({
    queryKey: accountMembersKey(account),
    queryFn: () => api.listAccountMembers({ account })
  });
  const invitationsQuery = useQuery({
    enabled: manage,
    queryKey: accountInvitationsKey(account),
    queryFn: async () => (await api.listAccountInvitations({ account })).invitations ?? []
  });

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: accountMembersKey(account) }),
      queryClient.invalidateQueries({ queryKey: accountInvitationsKey(account) }),
      // Your own role may have changed.
      queryClient.invalidateQueries({ queryKey: authStatusKey })
    ]);
  };

  const invite = useMutation({
    mutationFn: (input: { username: string; role: string }) => api.inviteAccountMember({ account, ...input }),
    onError: (err) => setError(getErrorMessage(err)),
    onMutate: () => setError(""),
    onSuccess: refresh
  });
  const cancelInvite = useMutation({
    mutationFn: (name: string) => api.cancelAccountInvitation({ account, username: name }),
    onError: (err) => setError(getErrorMessage(err)),
    onMutate: () => setError(""),
    onSuccess: refresh
  });

  const setMember = useMutation({
    mutationFn: (input: { username: string; role: string }) => api.setAccountMember({ account, ...input }),
    onError: (err) => setError(getErrorMessage(err)),
    onMutate: () => setError(""),
    onSuccess: refresh
  });
  const removeMember = useMutation({
    mutationFn: (name: string) => api.removeAccountMember({ account, username: name }),
    onError: (err) => {
      setPendingRemove(null);
      setError(getErrorMessage(err));
    },
    onMutate: () => setError(""),
    onSuccess: async () => {
      setPendingRemove(null);
      await refresh();
    }
  });

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = username.trim().replace(/^@/, "");
    if (!name) {
      return;
    }
    invite.mutate({ role, username: name }, {
      onSuccess: () => {
        setUsername("");
        setRole("reader");
      }
    });
  }

  const members = membersQuery.data?.members ?? [];
  const busy = setMember.isPending || removeMember.isPending || invite.isPending || cancelInvite.isPending;
  const invitations = invitationsQuery.data ?? [];

  return (
    <section aria-label="People" className={className || undefined}>
      <div className="mb-3 flex items-center gap-1.5">
        <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">People</h2>
        {!membersQuery.isPending && members.length > 0 ? (
          <span className="rounded-full bg-slate-100 px-1.5 py-px text-[11px] font-medium tabular-nums text-slate-600 dark:bg-zinc-800 dark:text-zinc-400">
            {members.length}
          </span>
        ) : null}
      </div>
      {error ? (
        <div className="mb-4">
          <SliceNotice title="Could not update people" tone="error">
            {error}
          </SliceNotice>
        </div>
      ) : null}
      {membersQuery.isPending ? (
        <SliceLoadingBlock />
      ) : membersQuery.isError ? (
        <SliceNotice title="Could not load people" tone="error">
          {getErrorMessage(membersQuery.error)}
        </SliceNotice>
      ) : members.length === 0 ? (
        <SliceNotice title="No members yet">
          {manage ? `Invite people below to join ${account}.` : `${account} has no members yet.`}
        </SliceNotice>
      ) : (
        <ul className="divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200 bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900">
          {members.map((member) => {
            const name = member.username || member.subjectId || "unknown";
            const currentRole = member.role ?? "";
            const viewerIsOwner = membership.role === "owner";
            const ownerCount = members.filter((m) => m.role === "owner").length;
            const isOwner = currentRole === "owner";
            const isLastOwner = isOwner && ownerCount <= 1;
            const canEditMember = manage && Boolean(member.username) && (viewerIsOwner || !isOwner);
            const roleOptions = ROLES.filter((option) => option !== "member" || currentRole === "member").map(
              (option) => {
                if (!viewerIsOwner && option === "owner") {
                  return {
                    role: option,
                    help: ROLE_HELP[option],
                    disabled: true,
                    disabledReason: "Only owners can assign owner"
                  };
                }
                if (isLastOwner && option !== "owner") {
                  return {
                    role: option,
                    help: ROLE_HELP[option],
                    disabled: true,
                    disabledReason: "Last owner"
                  };
                }
                return { role: option, help: ROLE_HELP[option] };
              }
            );
            return (
              <li
                className="flex items-center justify-between gap-2.5 px-3.5 py-2.5 sm:px-4 sm:py-3"
                key={member.subjectId || name}
              >
                <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3">
                  <AccountAvatar
                    account={name}
                    kind={member.kind === "agent" ? "agent" : "personal"}
                  />
                  <div className="flex min-w-0 flex-1 items-center gap-1.5">
                    <span
                      className="min-w-0 truncate text-sm font-medium text-zinc-950 dark:text-zinc-50"
                      title={member.displayName ? `${name} (${member.displayName})` : name}
                    >
                      <AccountLink account={name} />
                      {member.displayName ? (
                        <span className="ml-2 font-normal text-slate-500 dark:text-zinc-400">{member.displayName}</span>
                      ) : null}
                    </span>
                    {member.kind === "agent" ? (
                      <span className="shrink-0 rounded bg-sky-50 px-1.5 py-0.5 text-[11px] font-medium text-sky-800 dark:bg-sky-950/40 dark:text-sky-200">
                        agent
                      </span>
                    ) : null}
                  </div>
                </div>
                {canEditMember ? (
                  <MemberRoleMenu
                    ariaLabel={`Role and actions for ${name}`}
                    currentRole={currentRole}
                    disabled={busy}
                    onRemove={() => setPendingRemove(member.username ?? "")}
                    onSelectRole={(nextRole) =>
                      setMember.mutate({ role: nextRole, username: member.username ?? "" })
                    }
                    options={roleOptions}
                    removeDisabled={isLastOwner}
                    removeDisabledReason={isLastOwner ? "Last owner" : undefined}
                  />
                ) : (
                  <span
                    className="shrink-0 text-xs text-slate-500 dark:text-zinc-400"
                    title={
                      manage && !viewerIsOwner && isOwner
                        ? "Only owners can change or remove an owner"
                        : ROLE_HELP[currentRole]
                    }
                  >
                    {currentRole}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {manage && invitations.length > 0 ? (
        <div className="mt-6">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-zinc-400">Pending invitations</h3>
          <ul className="divide-y divide-slate-200 overflow-hidden rounded-lg border border-dashed border-slate-300 bg-white dark:divide-zinc-800 dark:border-zinc-700 dark:bg-zinc-900">
            {invitations.map((invitation) => (
              <li
                className="flex flex-col gap-2.5 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3"
                key={invitation.username}
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <AccountAvatar account={invitation.username ?? "?"} kind="personal" />
                  <span className="min-w-0 flex-1 truncate text-sm text-zinc-950 dark:text-zinc-50">
                    <AccountLink account={invitation.username ?? ""} />
                    <span className="ml-2 text-xs text-slate-500 dark:text-zinc-400">
                      invited as {invitation.role}
                      {invitation.invitedBy ? (
                        <>
                          {" by "}
                          <AccountLink account={invitation.invitedBy} />
                        </>
                      ) : null}
                    </span>
                  </span>
                </div>
                <div className="flex shrink-0 items-center pl-9 sm:pl-0">
                  <Button
                    disabled={busy}
                    onClick={() => cancelInvite.mutate(invitation.username ?? "")}
                  >
                    Cancel invitation
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {manage ? (
        <form className="mt-4 flex flex-wrap items-end gap-3" onSubmit={add}>
          <label className="grid w-full min-w-0 gap-1 text-xs font-medium text-slate-600 dark:text-zinc-400 sm:w-auto">
            Invite a person by username
            <Input
              className="w-full sm:w-56"
              disabled={busy}
              monospace
              onChange={(event) => setUsername(event.target.value)}
              placeholder="username"
              spellCheck={false}
              value={username}
            />
          </label>
          <label className="grid w-full min-w-0 gap-1 text-xs font-medium text-slate-600 dark:text-zinc-400 sm:w-auto">
            Role
            <Select
              className="w-full max-w-full sm:w-auto"
              disabled={busy}
              onChange={(event) => setRole(event.target.value)}
              value={role}
            >
              {INVITE_ROLES.map((option) => (
                <option key={option} value={option}>
                  {option} — {ROLE_HELP[option]}
                </option>
              ))}
            </Select>
          </label>
          <Button
            className="h-9"
            disabled={busy || username.trim() === ""}
            size="md"
            type="submit"
            variant="primary"
          >
            Invite
          </Button>
          <p className="w-full text-xs leading-5 text-slate-600 dark:text-zinc-400" aria-live="polite">
            This role applies across {account}. For access to selected folders, share a slice instead.
            {role === "writer" ? " Writers can run permitted manual automations and use secrets in eligible checks." : null}
          </p>
        </form>
      ) : null}
      <ConfirmDialog
        busy={removeMember.isPending}
        confirmLabel="Remove member"
        message={
          pendingRemove ? (
            <>
              Remove <span className="font-mono font-medium text-zinc-950 dark:text-zinc-50">@{pendingRemove}</span>{" "}
              from <span className="font-mono font-medium text-zinc-950 dark:text-zinc-50">{account}</span>?
              They will lose access to private slices owned by this organization.
            </>
          ) : null
        }
        onCancel={() => setPendingRemove(null)}
        onConfirm={() => {
          if (pendingRemove) {
            removeMember.mutate(pendingRemove);
          }
        }}
        open={pendingRemove !== null}
        title="Remove member"
        tone="danger"
      />
    </section>
  );
}
