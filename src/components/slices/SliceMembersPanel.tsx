import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";

import type { SliceRef } from "../../api/types";
import { useApi } from "../../api/useApi";
import { sharedSlicesKey } from "../../queries/auth";
import { AccountAvatar, AccountLink } from "../AccountAvatar";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";
import { Select } from "../ui/Select";
import { toast } from "../ui/toast";
import { MemberRoleMenu } from "./MemberRoleMenu";
import { SliceLoadingBlock, SliceNotice, getErrorMessage } from "./SlicePageParts";

export const SLICE_ROLES: { role: string; help: string }[] = [
  { role: "reader", help: "read and clone the slice" },
  { role: "contributor", help: "also create changesets and push patchsets" },
  { role: "writer", help: "also submit and review changes, run permitted automations and use secrets in eligible checks" },
  { role: "admin", help: "also manage slice members. Account admins manage runners and secrets" }
];

/**
 * Who the slice is shared with beyond its account (design/26 & design/36),
 * for the slice's and account's admins: add a person, agent, or @account/group
 * with a role, change it, or remove them. The server checks too.
 */
export function SliceMembersPanel({ slice }: { slice: SliceRef }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const queryKey = ["sliceMembers", slice.account, slice.slice];
  const [username, setUsername] = useState("");
  const [role, setRole] = useState("contributor");
  const [error, setError] = useState("");

  const membersQuery = useQuery({
    queryKey,
    queryFn: () => api.listSliceMembers({ slice })
  });
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey }),
      queryClient.invalidateQueries({ queryKey: sharedSlicesKey })
    ]);
  const onError = (err: unknown) => setError(getErrorMessage(err));

  const setMember = useMutation({
    mutationFn: (input: { username: string; role: string }) => api.setSliceMember({ slice, ...input }),
    onError,
    onSuccess: async (_data, vars) => {
      setError("");
      setUsername("");
      setRole("contributor");
      toast.success(`Updated ${vars.username} (${vars.role})`);
      await refresh();
    }
  });
  const removeMember = useMutation({
    mutationFn: (name: string) => api.removeSliceMember({ slice, username: name }),
    onError,
    onSuccess: async (_data, name) => {
      setError("");
      toast.info(`Removed ${name}`);
      await refresh();
    }
  });
  const busy = setMember.isPending || removeMember.isPending;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (username.trim()) {
      setMember.mutate({ role, username: username.trim() });
    }
  }

  const members = membersQuery.data?.members ?? [];
  const groupMembers = membersQuery.data?.groupMembers ?? [];
  const isEmpty = members.length === 0 && groupMembers.length === 0;
  return (
    <section aria-label="People">
      <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">People</h2>
      <p className="mt-1 text-sm leading-6 text-slate-600 dark:text-zinc-400">
        Grant slice-only access to a user, agent, or <code className="font-mono text-xs">@account/group</code> outside {slice.account}.
      </p>
      <form className="mt-4 flex flex-wrap items-center gap-2" onSubmit={submit}>
        <Input
          aria-label="Username"
          className="w-full sm:w-auto sm:flex-1"
          onChange={(event) => setUsername(event.target.value)}
          placeholder="username or @account/group"
          value={username}
        />
        <Select aria-label="Role" onChange={(event) => setRole(event.target.value)} value={role}>
          {SLICE_ROLES.map((item) => (
            <option key={item.role} title={item.help} value={item.role}>
              {item.role}
            </option>
          ))}
        </Select>
        <Button disabled={busy || !username.trim()} type="submit" variant="primary">
          Share
        </Button>
        <p className="w-full text-xs leading-5 text-slate-600 dark:text-zinc-400" aria-live="polite">
          With this role, recipients can {SLICE_ROLES.find((item) => item.role === role)?.help}.
          {" "}Higher access from account or group membership still applies.
        </p>
      </form>
      {error ? (
        <p className="mt-2 text-sm text-rose-700 dark:text-rose-300" role="alert">
          {error}
        </p>
      ) : null}
      <div className="mt-4">
        {membersQuery.isLoading ? (
          <SliceLoadingBlock />
        ) : membersQuery.isError ? (
          <SliceNotice title="Could not load people" tone="error">
            {getErrorMessage(membersQuery.error)}
          </SliceNotice>
        ) : isEmpty ? (
          <p className="rounded-lg border border-dashed border-slate-300 bg-white px-4 py-3 text-sm text-slate-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-400">
            Not shared with anyone outside {slice.account}.
          </p>
        ) : (
          <ul className="divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm shadow-slate-200/50 dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900 dark:shadow-black/50">
            {members.map((member) => {
              const name = member.username || member.subjectId || "unknown";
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
                          <span className="ml-2 font-normal text-slate-500 dark:text-zinc-400">
                            {member.displayName}
                          </span>
                        ) : null}
                      </span>
                      {member.kind === "agent" ? (
                        <span className="shrink-0 rounded bg-sky-50 px-1.5 py-0.5 text-[11px] font-medium text-sky-800 dark:bg-sky-950/40 dark:text-sky-200">
                          agent
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <MemberRoleMenu
                    ariaLabel={`Role and actions for ${name}`}
                    currentRole={member.role ?? ""}
                    disabled={busy || !member.username}
                    onRemove={() => removeMember.mutate(member.username ?? "")}
                    onSelectRole={(role) =>
                      setMember.mutate({ role, username: member.username ?? "" })
                    }
                    options={SLICE_ROLES}
                  />
                </li>
              );
            })}
            {groupMembers.map((group) => {
              const handle =
                group.handle ||
                (group.account && group.name ? `@${group.account}/${group.name}` : "");
              const label = handle || group.groupId || "unknown";
              return (
                <li
                  className="flex items-center justify-between gap-2.5 px-3.5 py-2.5 sm:px-4 sm:py-3"
                  key={group.groupId || label}
                >
                  <div className="flex min-w-0 flex-1 items-center gap-1.5">
                    <span
                      className="min-w-0 truncate font-mono text-sm font-medium text-zinc-950 dark:text-zinc-50"
                      title={label}
                    >
                      {label}
                    </span>
                    <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-sans text-[11px] font-medium text-slate-700 dark:bg-zinc-800 dark:text-zinc-300">
                      group
                    </span>
                  </div>
                  <MemberRoleMenu
                    ariaLabel={`Role and actions for ${label}`}
                    currentRole={group.role ?? ""}
                    disabled={busy || !handle}
                    onRemove={() => removeMember.mutate(handle)}
                    onSelectRole={(role) => setMember.mutate({ role, username: handle })}
                    options={SLICE_ROLES}
                  />
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
