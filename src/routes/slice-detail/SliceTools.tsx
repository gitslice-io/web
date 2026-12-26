import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "@tanstack/react-router";
import { useState } from "react";
import type { AutomationDefinition } from "../../api/types";
import { useApi } from "../../api/useApi";
import { useAppAuth } from "../../auth/AppAuthProvider";
import { SliceTabHeader } from "../../components/slices/SliceTabHeader";
import { SliceAccessNotice } from "../../components/slices/SliceAccessNotice";
import { SliceLoadingBlock, SliceNotice } from "../../components/slices/SlicePageParts";
import { Input } from "../../components/ui/Input";
import { Select } from "../../components/ui/Select";
import { useSharedSlices, useSlicePermissions, type SlicePermissions } from "../../lib/permissions";
import { formatDepotPath, normalizeRepositoryPath } from "../../lib/repoPaths";
import { folderPolicyQuery } from "../../queries/automations";
import { sliceRefQuery } from "../../queries/slices";
import { useSelection } from "../../state/selection";
import { AutomationCard } from "./folder-policy/PolicyAutomationsTab";
import { CheckCard, ProblemNotices } from "./folder-policy/PolicyShared";

const panel = "min-w-0 rounded-lg border border-slate-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900";
const muted = "text-sm leading-6 text-slate-600 dark:text-zinc-400";

export default function SliceTools({ view, folder }: { view: "access" | "automations"; folder?: string }) {
  const { account, slice } = useParams({ from: "/publicApp/slices/$account/$slice" });
  const api = useApi();
  const { isLoaded, isSignedIn } = useAppAuth();
  const routeSliceRef = account && slice ? { account, slice } : undefined;
  const query = useQuery({ ...sliceRefQuery(api, account, slice), enabled: isLoaded });
  const permissions = useSlicePermissions(query.data ?? routeSliceRef);

  const header = (
    <SliceTabHeader
      account={account}
      active={view}
      showSettings={permissions.canAdmin}
      slice={slice}
      sliceRef={query.data?.ref ?? routeSliceRef}
    />
  );

  if (query.isPending) {
    return (
      <section className="mx-auto w-full max-w-[100rem] pb-12">
        {header}
        <SliceLoadingBlock />
      </section>
    );
  }
  if (query.isError || !query.data) {
    return (
      <section className="mx-auto w-full max-w-[100rem] pb-12">
        {header}
        <div className="mt-6">
          <SliceAccessNotice error={query.error} isSignedIn={Boolean(isSignedIn)} sliceKey={account + "/" + slice} />
        </div>
      </section>
    );
  }
  const roots = (query.data.definition?.includedPaths ?? []).map(normalizeRepositoryPath);
  const selected = folder && normalizeRepositoryPath(folder);
  const scoped = selected && roots.some((root) => selected === root || selected.startsWith(root + "/")) ? selected : "";
  return (
    <section className="mx-auto w-full max-w-[100rem] pb-12">
      {header}
      <h1 className="mb-2 mt-4 text-2xl font-semibold tracking-tight">{view === "access" ? "Your access" : "Automations"}</h1>
      {view === "access" ? (
        <AccessSummary permissions={permissions} roots={roots} signedIn={Boolean(isSignedIn)} />
      ) : roots.length ? (
        <Workflows key={JSON.stringify([account, slice, scoped, roots])} account={account} slice={slice} folders={Array.from(new Set(scoped ? [scoped, ...roots] : roots))}
          permissions={permissions} signedIn={Boolean(isSignedIn)} />
      ) : <SliceNotice title="No folders configured">Add a folder to this slice to see its automations.</SliceNotice>}
    </section>
  );
}

function AccessSummary({ permissions: p, signedIn, roots }: {
  permissions: SlicePermissions; signedIn: boolean; roots: string[];
}) {
  const shared = useSharedSlices(signedIn);
  const selection = useSelection();
  if (signedIn && (selection.isLoading || shared.isPending)) return <SliceLoadingBlock />;
  if (signedIn && (selection.error || shared.isError)) {
    return <SliceNotice title="Access details unavailable" tone="error">Reload to check your current memberships.</SliceNotice>;
  }
  const rights: [string, boolean][] = [
    ["Propose changes", p.canPropose],
    ["Review changes", p.canReview],
    ["Submit changes", p.canSubmit],
    ["Manage slice members", p.canManageMembers],
    ["Manage account secrets and runners", p.isAccountAdmin]
  ];
  return (
    <>
      <p className={muted}>The highest account or slice role applies. Folder rules, approvals and scoped credentials can further limit actions.</p>
      {p.archived && <p className="my-3 font-medium">Archived slice · Read only</p>}
      <div className="mt-5 grid gap-4 md:grid-cols-2">
        <section className={panel}>
          <h2 className="mb-2 font-semibold">Effective role · {p.role || (signedIn ? "Public access" : "Signed out")}</h2>
          {signedIn ? (
            <dl className={muted}>
              <div className="flex justify-between"><dt>Account membership</dt><dd>{p.accountRole || "No listed role"}</dd></div>
              <div className="flex justify-between"><dt>Slice or group sharing</dt><dd>{p.sliceRole || "No listed role"}</dd></div>
            </dl>
          ) : <p className={muted}>Sign in to see your account and slice permissions.</p>}
          {p.sliceRole === "admin" && !p.isAccountAdmin && (
            <p className="mt-3 text-sm">Slice admins manage members. Only account admins and owners manage account secrets and runner assignments.</p>
          )}
          <h3 className="mb-2 mt-6 text-sm font-medium">Included folders</h3>
          {roots.map((path) => <p className="break-all font-mono text-xs" key={path}>{formatDepotPath(path)}</p>)}
        </section>
        <section className={panel}>
          <h2 className="mb-2 font-semibold">What you can do</h2>
          {rights.map(([label, allowed]) => (
            <div className="flex justify-between gap-4 border-b border-slate-100 py-3 text-sm last:border-0 dark:border-zinc-800" key={label}>
              <span>{label}</span>
              <span className={allowed ? "text-emerald-700 dark:text-emerald-300" : "text-slate-500 dark:text-zinc-400"}>
                {allowed ? "Allowed" : signedIn ? "Restricted" : "Sign in"}
              </span>
            </div>
          ))}
        </section>
      </div>
      <Link className="mt-4 inline-block text-sm underline" to="/doc/$section" params={{ section: "concepts" }} hash="slice-roles">How roles and approvals work</Link>
    </>
  );
}

function Workflows({ account, slice, folders, signedIn, permissions }: {
  account: string; slice: string; folders: string[]; signedIn: boolean; permissions: SlicePermissions;
}) {
  const api = useApi();
  const [folder, setFolder] = useState(folders[0]);
  const [filter, setFilter] = useState("");
  const [event, setEvent] = useState("");
  const [chosen, setChosen] = useState("");
  const policy = useQuery(folderPolicyQuery(api, folder));
  const all = policy.data?.automations ?? [];
  const triggers = Array.from(new Set(all.flatMap((item) => item.on ?? []))).sort();
  const matches = (item: AutomationDefinition) =>
    (!event || item.on?.includes(event)) &&
    [item.id, item.description, item.action, item.folder].join(" ").toLowerCase().includes(filter.trim().toLowerCase());
  const shown = all.filter(matches);
  const current = shown.find((item) => item.id === chosen) ?? shown[0];
  const blocked = !signedIn ? "Sign in to run" : permissions.archived ? "Archived slice" :
    current?.manual?.roles?.length && !current.manual.roles.includes("writer") && !permissions.isAccountAdmin
      ? "Requires account administration" : undefined;
  return (
    <>
      <p className={muted}>Workflows defined here and inherited from parent folders on main. To inspect a subfolder, open its Policy and choose Browse automations.</p>
      <div className="my-4 flex flex-wrap items-center gap-3">
        {folders.length > 1 ? (
          <Select aria-label="Folder" value={folder} onChange={(e) => { setFolder(e.target.value); setEvent(""); setChosen(""); setFilter(""); }}>
            {folders.map((path) => <option value={path} key={path}>{formatDepotPath(path)}</option>)}
          </Select>
        ) : <code className="break-all text-sm">{formatDepotPath(folder)}</code>}
        <Input className="min-w-0 flex-auto" aria-label="Find a workflow" placeholder="Find a workflow" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <Select aria-label="Trigger" value={event} onChange={(e) => setEvent(e.target.value)}>
          <option value="">All triggers</option>
          {triggers.map((name) => <option value={name} key={name}>{name}</option>)}
        </Select>
        <Link className="text-sm underline" to="/doc/$section" params={{ section: "automations" }}>Setup guide</Link>
      </div>
      {policy.isPending ? <SliceLoadingBlock /> : policy.isError ? (
        <SliceNotice title="Could not load folder policy" tone="error">Check your folder access or try again.</SliceNotice>
      ) : (
        <>
          <ProblemNotices problems={policy.data.problems ?? []} />
          {current ? (
            <div className="grid min-w-0 gap-4 md:grid-cols-[minmax(15rem,1fr)_2fr]">
              <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-200 md:max-h-[55vh] dark:border-zinc-800">
                {shown.map((job) => (
                  <button key={job.id} type="button" aria-pressed={job.id === current.id} onClick={() => setChosen(job.id ?? "")}
                    className="block w-full border-b border-slate-200 px-4 py-3 text-left text-sm last:border-0 hover:bg-slate-100 aria-pressed:bg-sky-50 aria-pressed:text-sky-900 dark:border-zinc-800 dark:hover:bg-zinc-900 dark:aria-pressed:bg-sky-950 dark:aria-pressed:text-sky-100">
                    <strong className="block break-all">{job.id}</strong>
                    <span className="mt-1 block break-words text-xs">{job.on?.join(", ")}</span>
                  </button>
                ))}
              </div>
              <div className="min-w-0">
                <h2 className="mb-2 text-sm font-semibold">{signedIn ? "Workflow and recent runs" : "Workflow details"}</h2>
                {!signedIn ? <p className="mb-2 text-xs text-slate-500 dark:text-zinc-400">Sign in to see recent runs.</p> : null}
                <AutomationCard key={current.id} api={api} account={account} sliceRef={account && slice ? { account, slice } : undefined} automation={current} commitId={policy.data.commitId} resolvedRef={policy.data.ref} folder={folder} readOnlyReason={blocked} />
              </div>
            </div>
          ) : <SliceNotice title={all.length ? "No matching workflows" : "No workflows configured"}>{all.length ? "Change the search or trigger filter." : "Use the setup guide to add your first workflow."}</SliceNotice>}
          <details className="mt-5">
            <summary className="cursor-pointer font-semibold">Checks ({policy.data.checks?.length ?? 0})</summary>
            <div className="mt-3 grid gap-2">{policy.data.checks?.map((check) => <CheckCard check={check} folder={folder} key={check.id} />)}</div>
          </details>
        </>
      )}
    </>
  );
}
