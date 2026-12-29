import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "@tanstack/react-router";
import { useState } from "react";

import type { WorkflowDefinition } from "../../api/types";
import { useApi } from "../../api/useApi";
import { useAppAuth } from "../../auth/AppAuthProvider";
import { SliceAccessNotice } from "../../components/slices/SliceAccessNotice";
import { SliceLoadingBlock, SliceNotice } from "../../components/slices/SlicePageParts";
import { SliceTabHeader } from "../../components/slices/SliceTabHeader";
import { Input } from "../../components/ui/Input";
import { Select } from "../../components/ui/Select";
import {
  LastRunPill,
  WorkflowCapabilityBadges,
  WorkflowProblemsBanner
} from "../../components/workflows/WorkflowBadges";
import { useSharedSlices, useSlicePermissions, type SlicePermissions } from "../../lib/permissions";
import { formatDepotPath, normalizeRepositoryPath } from "../../lib/repoPaths";
import { workflowDisplayTitle, workflowRouteParams } from "../../lib/workflows";
import { sliceRefQuery } from "../../queries/slices";
import {
  folderEffectiveChecksQuery,
  folderPolicyQuery,
  sliceRelatedWorkflowsQuery
} from "../../queries/workflows";
import { useSelection } from "../../state/selection";
import { InheritanceBadge, CheckCard, ProblemNotices } from "./folder-policy/PolicyShared";
import { WorkflowCard } from "./folder-policy/PolicyWorkflowsTab";

const panel = "min-w-0 rounded-lg border border-slate-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900";
const muted = "text-sm leading-6 text-slate-600 dark:text-zinc-400";

export default function SliceTools({ view, folder }: { view: "access" | "workflows"; folder?: string }) {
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
          <SliceAccessNotice
            error={query.error}
            isSignedIn={Boolean(isSignedIn)}
            sliceKey={account + "/" + slice}
          />
        </div>
      </section>
    );
  }
  const roots = (query.data.definition?.includedPaths ?? []).map(normalizeRepositoryPath);
  const selected = folder && normalizeRepositoryPath(folder);
  const scoped =
    selected && roots.some((root) => selected === root || selected.startsWith(root + "/"))
      ? selected
      : "";
  return (
    <section className="mx-auto w-full max-w-[100rem] pb-12">
      {header}
      <div className="mb-2 mt-4 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">
          {view === "access" ? "Your access" : "Workflows"}
        </h1>
        {view === "workflows" && account ? (
          <Link
            className="text-xs font-medium text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
            params={{ account }}
            search={{ tab: "workflows" }}
            to="/accounts/$account"
          >
            All @{account} workflows →
          </Link>
        ) : null}
      </div>
      {view === "access" ? (
        <AccessSummary permissions={permissions} roots={roots} signedIn={Boolean(isSignedIn)} />
      ) : roots.length ? (
        <Workflows
          account={account}
          folders={Array.from(new Set(scoped ? [scoped, ...roots] : roots))}
          key={JSON.stringify([account, slice, scoped, roots])}
          permissions={permissions}
          signedIn={Boolean(isSignedIn)}
          slice={slice}
        />
      ) : (
        <SliceNotice title="No folders configured">
          Add a folder to this slice to see its workflows.
        </SliceNotice>
      )}
    </section>
  );
}

function AccessSummary({
  permissions: p,
  signedIn,
  roots
}: {
  permissions: SlicePermissions;
  signedIn: boolean;
  roots: string[];
}) {
  const shared = useSharedSlices(signedIn);
  const selection = useSelection();
  if (signedIn && (selection.isLoading || shared.isPending)) return <SliceLoadingBlock />;
  if (signedIn && (selection.error || shared.isError)) {
    return (
      <SliceNotice title="Access details unavailable" tone="error">
        Reload to check your current memberships.
      </SliceNotice>
    );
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
      <p className={muted}>
        The highest account or slice role applies. Folder rules, approvals and scoped credentials
        can further limit actions.
      </p>
      {p.archived && <p className="my-3 font-medium">Archived slice · Read only</p>}
      <div className="mt-5 grid gap-4 md:grid-cols-2">
        <section className={panel}>
          <h2 className="mb-2 font-semibold">
            Effective role · {p.role || (signedIn ? "Public access" : "Signed out")}
          </h2>
          {signedIn ? (
            <dl className={muted}>
              <div className="flex justify-between">
                <dt>Account membership</dt>
                <dd>{p.accountRole || "No listed role"}</dd>
              </div>
              <div className="flex justify-between">
                <dt>Slice or group sharing</dt>
                <dd>{p.sliceRole || "No listed role"}</dd>
              </div>
            </dl>
          ) : (
            <p className={muted}>Sign in to see your account and slice permissions.</p>
          )}
          {p.sliceRole === "admin" && !p.isAccountAdmin && (
            <p className="mt-3 text-sm">
              Slice admins manage members. Only account admins and owners manage account secrets and
              runner assignments.
            </p>
          )}
          <h3 className="mb-2 mt-6 text-sm font-medium">Included folders</h3>
          {roots.map((path) => (
            <p className="break-all font-mono text-xs" key={path}>
              {formatDepotPath(path)}
            </p>
          ))}
        </section>
        <section className={panel}>
          <h2 className="mb-2 font-semibold">What you can do</h2>
          {rights.map(([label, allowed]) => (
            <div
              className="flex justify-between gap-4 border-b border-slate-100 py-3 text-sm last:border-0 dark:border-zinc-800"
              key={label}
            >
              <span>{label}</span>
              <span
                className={
                  allowed
                    ? "text-emerald-700 dark:text-emerald-300"
                    : "text-slate-500 dark:text-zinc-400"
                }
              >
                {allowed ? "Allowed" : signedIn ? "Restricted" : "Sign in"}
              </span>
            </div>
          ))}
        </section>
      </div>
      <Link
        className="mt-4 inline-block text-sm underline"
        hash="slice-roles"
        params={{ section: "concepts" }}
        to="/doc/$section"
      >
        How roles and approvals work
      </Link>
    </>
  );
}

function Workflows({
  account,
  slice,
  folders,
  signedIn,
  permissions
}: {
  account: string;
  slice: string;
  folders: string[];
  signedIn: boolean;
  permissions: SlicePermissions;
}) {
  const api = useApi();
  const [folder, setFolder] = useState(folders[0]);
  const [filter, setFilter] = useState("");
  const [event, setEvent] = useState("");
  const [chosen, setChosen] = useState("");

  const hasCatalogApi = typeof api.listWorkflows === "function";

  const relatedQuery = useQuery({
    ...sliceRelatedWorkflowsQuery(api, account, slice),
    enabled: Boolean(hasCatalogApi && account && slice)
  });

  const effectiveChecksQuery = useQuery({
    ...folderEffectiveChecksQuery(api, folder),
    enabled: Boolean(hasCatalogApi && folder)
  });

  const policy = useQuery({
    ...folderPolicyQuery(api, folder),
    enabled: Boolean(folder && typeof api.getFolderPolicy === "function")
  });

  const usingCatalog = Boolean(hasCatalogApi && relatedQuery.data && !relatedQuery.isError);
  const all: WorkflowDefinition[] = usingCatalog
    ? relatedQuery.data?.workflows ?? []
    : policy.data?.workflows ?? [];
  const effectiveChecks: WorkflowDefinition[] = effectiveChecksQuery.data?.workflows ?? [];

  const triggers = Array.from(new Set(all.flatMap((item) => item.on ?? []))).sort();
  const matches = (item: WorkflowDefinition) =>
    (!event || item.on?.includes(event)) &&
    [item.id, item.displayName, item.description, item.action, item.folder, item.targetSlice]
      .filter(Boolean)
      .join(" ")
      .toLowerCase()
      .includes(filter.trim().toLowerCase());
  const shown = all.filter(matches);
  const current = shown.find((item) => item.id === chosen) ?? shown[0];
  const blocked = !signedIn
    ? "Sign in to run"
    : permissions.archived
      ? "Archived slice"
      : current?.manual?.roles?.length &&
          !current.manual.roles.includes("writer") &&
          !permissions.isAccountAdmin
        ? "Requires account administration"
        : undefined;

  const isLoading = hasCatalogApi ? relatedQuery.isPending && policy.isPending : policy.isPending;
  const isError = hasCatalogApi ? relatedQuery.isError && policy.isError : policy.isError;

  const commitId = usingCatalog
    ? relatedQuery.data?.commitId || policy.data?.commitId
    : policy.data?.commitId;
  const resolvedRef = usingCatalog
    ? relatedQuery.data?.sourceRef || policy.data?.ref
    : policy.data?.ref;
  const catalogProblems = relatedQuery.data?.problems ?? [];
  const policyProblems = policy.data?.problems ?? [];

  return (
    <>
      <p className={muted}>
        Workflows defined inside <span className="font-mono">{account}/{slice}</span>, targeting
        this slice, or governing its checks.
      </p>
      <div className="my-4 flex flex-wrap items-center gap-3">
        {folders.length > 1 ? (
          <Select
            aria-label="Folder"
            onChange={(e) => {
              setFolder(e.target.value);
              setEvent("");
              setChosen("");
              setFilter("");
            }}
            value={folder}
          >
            {folders.map((path) => (
              <option key={path} value={path}>
                {formatDepotPath(path)}
              </option>
            ))}
          </Select>
        ) : (
          <code className="break-all text-sm">{formatDepotPath(folder)}</code>
        )}
        <Input
          aria-label="Find a workflow"
          className="min-w-0 flex-auto"
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Find a workflow"
          value={filter}
        />
        <Select aria-label="Trigger" onChange={(e) => setEvent(e.target.value)} value={event}>
          <option value="">All triggers</option>
          {triggers.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </Select>
        <Link className="text-sm underline" params={{ section: "workflows" }} to="/doc/$section">
          Setup guide
        </Link>
      </div>
      {isLoading ? (
        <SliceLoadingBlock />
      ) : isError ? (
        <SliceNotice title="Could not load slice workflows" tone="error">
          Check your folder access or try again.
        </SliceNotice>
      ) : (
        <>
          {catalogProblems.length > 0 ? (
            <div className="mb-4">
              <WorkflowProblemsBanner problems={catalogProblems} />
            </div>
          ) : (
            <ProblemNotices problems={policyProblems} />
          )}

          {current ? (
            <div className="grid min-w-0 gap-4 md:grid-cols-[minmax(15rem,1fr)_2fr]">
              <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-200 md:max-h-[55vh] dark:border-zinc-800">
                {shown.map((job) => (
                  <button
                    aria-pressed={job.id === current.id}
                    className="block w-full border-b border-slate-200 px-4 py-3 text-left text-sm last:border-0 hover:bg-slate-100 aria-pressed:bg-sky-50 aria-pressed:text-sky-900 dark:border-zinc-800 dark:hover:bg-zinc-900 dark:aria-pressed:bg-sky-950 dark:aria-pressed:text-sky-100"
                    key={job.id}
                    onClick={() => setChosen(job.id ?? "")}
                    type="button"
                  >
                    <strong className="block break-all font-mono text-xs sm:text-sm">
                      {workflowDisplayTitle(job)}
                    </strong>
                    <span className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-zinc-400">
                      <span>{job.on?.join(", ")}</span>
                      {job.folder ? (
                        <span className="font-mono text-[11px]">{formatDepotPath(job.folder)}</span>
                      ) : null}
                    </span>
                  </button>
                ))}
              </div>
              <div className="min-w-0">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold">
                    {signedIn ? "Workflow and recent runs" : "Workflow details"}
                  </h2>
                  {current.id ? (
                    <Link
                      className="text-xs font-medium text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
                      params={workflowRouteParams(account, current.id)}
                      to="/accounts/$account/workflows/$"
                    >
                      Open workflow page ↗
                    </Link>
                  ) : null}
                </div>
                {!signedIn ? (
                  <p className="mb-2 text-xs text-slate-500 dark:text-zinc-400">
                    Sign in to see recent runs.
                  </p>
                ) : null}
                <WorkflowCard
                  account={account}
                  api={api}
                  commitId={commitId}
                  folder={current.folder || folder}
                  key={current.id}
                  readOnlyReason={blocked}
                  resolvedRef={resolvedRef}
                  sliceRef={account && slice ? { account, slice } : undefined}
                  workflow={current}
                />
              </div>
            </div>
          ) : (
            <SliceNotice title={all.length ? "No matching workflows" : "No workflows configured"}>
              {all.length
                ? "Change the search or trigger filter."
                : "Use the setup guide to add your first workflow."}
            </SliceNotice>
          )}

          {/* Effective checks for the selected folder */}
          <details className="mt-5" open={effectiveChecks.length > 0}>
            <summary className="cursor-pointer font-semibold">
              Effective checks for {formatDepotPath(folder)} (
              {effectiveChecks.length || policy.data?.checks?.length || 0})
            </summary>
            <div className="mt-3 grid gap-2">
              {effectiveChecks.length > 0 ? (
                effectiveChecks.map((chk) => {
                  const checkKeys = (chk.checks ?? [])
                    .map((c) => c.checkKey || c.name)
                    .filter(Boolean);
                  return (
                    <div
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 px-3 py-2.5 dark:border-zinc-800"
                      key={chk.id}
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {chk.id ? (
                            <Link
                              className="break-all font-mono text-sm font-semibold text-zinc-950 underline-offset-2 hover:text-sky-700 hover:underline dark:text-zinc-50 dark:hover:text-sky-300"
                              params={workflowRouteParams(account, chk.id)}
                              to="/accounts/$account/workflows/$"
                            >
                              {workflowDisplayTitle(chk)}
                            </Link>
                          ) : null}
                          <WorkflowCapabilityBadges definition={chk} />
                          <InheritanceBadge
                            currentFolder={folder}
                            sourceFolder={chk.inheritedFrom || chk.folder || ""}
                          />
                        </div>
                        {checkKeys.length > 0 ? (
                          <p className="font-mono text-xs text-slate-500 dark:text-zinc-400">
                            checks: {checkKeys.join(", ")}
                          </p>
                        ) : null}
                      </div>
                      <LastRunPill run={chk.lastRun} />
                    </div>
                  );
                })
              ) : (
                policy.data?.checks?.map((check) => (
                  <CheckCard check={check} folder={folder} key={check.checkKey || check.name} />
                ))
              )}
            </div>
          </details>

          {/* Folder policy inspector preserved for debugging */}
          {policy.data ? (
            <details className="mt-4">
              <summary className="cursor-pointer text-sm font-semibold text-slate-700 dark:text-zinc-300">
                Folder policy inspector ({formatDepotPath(folder)})
              </summary>
              <div className="mt-2 space-y-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs dark:border-zinc-800 dark:bg-zinc-950/60">
                <p className="text-slate-600 dark:text-zinc-400">
                  Policy ref <code className="font-mono">{policy.data.ref || "main"}</code>
                  {policy.data.commitId ? (
                    <>
                      {" "}
                      · commit{" "}
                      <code className="font-mono">
                        {policy.data.commitId.replace(/^sha256:/, "").slice(0, 7)}
                      </code>
                    </>
                  ) : null}{" "}
                  · {policy.data.checks?.length ?? 0} checks · {policy.data.workflows?.length ?? 0}{" "}
                  direct/governing workflows
                </p>
                {(policy.data.checks ?? []).length > 0 ? (
                  <div className="grid gap-2">
                    {(policy.data.checks ?? []).map((check) => (
                      <CheckCard
                        check={check}
                        folder={folder}
                        key={check.checkKey || check.name}
                      />
                    ))}
                  </div>
                ) : null}
              </div>
            </details>
          ) : null}
        </>
      )}
    </>
  );
}
