import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";

import type {
  FolderMergeRule,
  FolderOwnerRule,
  FolderSchemaRule,
  FolderSecretEntry
} from "../../../api/types";
import type { ApiClient } from "../../../api/useApi";
import { SliceNotice } from "../../../components/slices/SlicePageParts";
import { Drawer } from "../../../components/ui/Drawer";
import { formatDepotPath } from "../../../lib/repoPaths";
import { folderPolicyQuery } from "../../../queries/workflows";
import { CheckCard, InheritanceBadge, ProblemNotices } from "./PolicyShared";

export interface FolderPolicyDrawerProps {
  api: ApiClient;
  // Canonical folder shown, such as /acme or /acme/services/billing.
  folder: string;
  onClose(): void;
  open: boolean;
  sliceRouteParams?: { account: string; slice: string } | null;
}

// Read-only Effective Folder Policy drawer resolving ancestor-inherited rules
// at the head of main: path owners, governing checks, merge rules, file schemas,
// and effective folder secrets.
export function FolderPolicyDrawer({
  api,
  folder,
  onClose,
  open,
  sliceRouteParams
}: FolderPolicyDrawerProps) {
  const policyQuery = useQuery({
    ...folderPolicyQuery(api, folder),
    enabled: open && Boolean(folder)
  });

  const policy = policyQuery.data;
  const account = policy?.account || folder.split("/").filter(Boolean)[0] || "";
  const ownerRules = policy?.ownerRules ?? [];
  const checks = policy?.checks ?? [];
  const mergeRules = policy?.mergeRules ?? [];
  const schemaRules = policy?.schemaRules ?? [];
  const secrets = policy?.secrets ?? [];
  const problems = policy?.problems ?? [];
  const canViewSecrets = Boolean(
    policy?.canViewSecrets || policy?.canManageSecrets || secrets.length > 0
  );
  const hasMergePolicy = policy?.mergeOnSubmit !== undefined || mergeRules.length > 0;

  return (
    <Drawer
      closeLabel="Close folder policy"
      onClose={onClose}
      open={open}
      size="xl"
      subtitle={
        <>
          <p className="mt-0.5 break-all font-mono text-xs text-slate-600 dark:text-zinc-300">
            {formatDepotPath(folder)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-zinc-400">
            Effective owners, checks, merge rules, schemas, and secrets at the head of main.
            {sliceRouteParams ? (
              <Link
                className="ml-2 font-medium text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
                params={sliceRouteParams}
                search={{ view: "workflows", folder }}
                to="/slices/$account/$slice"
              >
                Browse workflows →
              </Link>
            ) : null}
          </p>
        </>
      }
      title="Folder policy"
    >
      <div className="flex-1 overflow-y-auto overflow-x-hidden px-4 py-4 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))]">
        {policyQuery.isPending ? (
          <div className="grid gap-2">
            <div className="h-16 animate-pulse rounded-md bg-slate-100 dark:bg-zinc-800" />
            <div className="h-16 animate-pulse rounded-md bg-slate-100 dark:bg-zinc-800" />
          </div>
        ) : policyQuery.isError ? (
          <SliceNotice title="Could not load folder policy" tone="error">
            {policyQuery.error?.message}
          </SliceNotice>
        ) : (
          <div className="grid min-w-0 gap-5">
            <ProblemNotices problems={problems} />

            <section aria-label="Path owners" className="min-w-0">
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-zinc-400">
                  Path owners
                </h3>
                {policy?.ownerSourceFolder ? (
                  <InheritanceBadge currentFolder={folder} sourceFolder={policy.ownerSourceFolder} />
                ) : null}
              </div>
              {policy?.ownerConfigPath ? (
                <p className="mb-2 break-all font-mono text-xs text-slate-500 dark:text-zinc-400">
                  {formatDepotPath(policy.ownerConfigPath)}
                </p>
              ) : null}
              {(policy?.ownerAgentApproval?.require ?? 0) > 0 ||
              policy?.ownerRequireResolvedP0P1 ||
              policy?.ownerBlockOnChangesRequested ? (
                <div className="mb-2 flex flex-wrap gap-1.5">
                  {(policy?.ownerAgentApproval?.require ?? 0) > 0 ? (
                    <span className="inline-flex items-center rounded border border-violet-200 bg-violet-50 px-2 py-0.5 text-[11px] font-medium text-violet-900 dark:border-violet-900/60 dark:bg-violet-950/40 dark:text-violet-200">
                      {formatAgentApprovalPolicyBadge(policy?.ownerAgentApproval)}
                    </span>
                  ) : null}
                  {policy?.ownerRequireResolvedP0P1 ? (
                    <span className="inline-flex items-center rounded border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
                      Require resolved P0/P1
                    </span>
                  ) : null}
                  {policy?.ownerBlockOnChangesRequested ? (
                    <span className="inline-flex items-center rounded border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                      Block on changes requested
                    </span>
                  ) : null}
                </div>
              ) : null}
              {ownerRules.length === 0 ? (
                (policy?.ownerAgentApproval?.require ?? 0) > 0 ||
                policy?.ownerRequireResolvedP0P1 ||
                policy?.ownerBlockOnChangesRequested ? null : (
                  <p className="text-xs text-slate-500 dark:text-zinc-400">
                    No owner rules apply. Add <code>owners:</code> in <code>.gitslice/config.yaml</code> to
                    require owner, human, or agent approvals.
                  </p>
                )
              ) : (
                <ul className="divide-y divide-slate-200 overflow-hidden rounded-md border border-slate-200 dark:divide-zinc-800 dark:border-zinc-800">
                  {ownerRules.map((rule, idx) => (
                    <OwnerRuleRow key={idx} rule={rule} />
                  ))}
                </ul>
              )}
            </section>

            <section aria-label="Governing checks" className="min-w-0">
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-zinc-400">
                  Governing checks
                </h3>
                <Link
                  className="shrink-0 text-xs font-medium text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
                  hash="check-actions"
                  params={{ section: "workflows" } as never}
                  to="/doc/$section"
                >
                  Checks docs
                </Link>
              </div>
              {checks.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  No checks gate this folder. Add <code>checks:</code> in{" "}
                  <code>.gitslice/config.yaml</code> or a check-producing workflow in{" "}
                  <code>.gitslice/workflows/</code>.
                </p>
              ) : (
                <div className="grid min-w-0 gap-2">
                  {checks.map((check) => (
                    <CheckCard
                      account={account}
                      check={check}
                      folder={folder}
                      key={check.checkKey || check.name}
                    />
                  ))}
                </div>
              )}
            </section>

            <section aria-label="Merge policy" className="min-w-0">
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-zinc-400">
                  Merge policy
                </h3>
                {policy?.mergeSourceFolder ? (
                  <InheritanceBadge currentFolder={folder} sourceFolder={policy.mergeSourceFolder} />
                ) : null}
              </div>
              {policy?.mergeConfigPath ? (
                <p className="mb-2 break-all font-mono text-xs text-slate-500 dark:text-zinc-400">
                  {formatDepotPath(policy.mergeConfigPath)}
                </p>
              ) : null}
              {!hasMergePolicy ? (
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  Default AST/3-way merge behavior applies.
                </p>
              ) : (
                <div className="grid gap-2">
                  {policy?.mergeOnSubmit !== undefined ? (
                    <div className="flex items-center justify-between gap-2 rounded-md border border-slate-200 px-3 py-2 text-xs dark:border-zinc-800">
                      <span className="font-medium text-zinc-900 dark:text-zinc-100">
                        Auto-merge on submit
                      </span>
                      <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-px font-mono text-[11px] font-medium text-slate-700 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300">
                        {policy.mergeOnSubmit ? "enabled" : "disabled"}
                      </span>
                    </div>
                  ) : null}
                  {mergeRules.length > 0 ? (
                    <ul className="divide-y divide-slate-200 overflow-hidden rounded-md border border-slate-200 dark:divide-zinc-800 dark:border-zinc-800">
                      {mergeRules.map((rule, idx) => (
                        <MergeRuleRow key={idx} rule={rule} />
                      ))}
                    </ul>
                  ) : null}
                </div>
              )}
            </section>

            {schemaRules.length > 0 ? (
              <section aria-label="File schemas" className="min-w-0">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-zinc-400">
                    File schemas
                  </h3>
                  {policy?.schemaSourceFolder ? (
                    <InheritanceBadge
                      currentFolder={folder}
                      sourceFolder={policy.schemaSourceFolder}
                    />
                  ) : null}
                </div>
                {policy?.schemaConfigPath ? (
                  <p className="mb-2 break-all font-mono text-xs text-slate-500 dark:text-zinc-400">
                    {formatDepotPath(policy.schemaConfigPath)}
                  </p>
                ) : null}
                <ul className="divide-y divide-slate-200 overflow-hidden rounded-md border border-slate-200 dark:divide-zinc-800 dark:border-zinc-800">
                  {schemaRules.map((rule, idx) => (
                    <SchemaRuleRow key={idx} rule={rule} />
                  ))}
                </ul>
              </section>
            ) : null}

            <section aria-label="Effective secrets" className="min-w-0">
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-zinc-400">
                  Effective secrets
                </h3>
                {account ? (
                  <Link
                    className="shrink-0 text-xs font-medium text-sky-700 underline-offset-2 hover:underline dark:text-sky-300"
                    params={{ account }}
                    search={{ tab: "secrets" }}
                    to="/accounts/$account"
                  >
                    Account secrets
                  </Link>
                ) : null}
              </div>
              {!canViewSecrets ? (
                <SliceNotice title="Secret details are restricted.">
                  Viewing secret names requires Writer access or higher for this folder. Secret values stay hidden.
                </SliceNotice>
              ) : secrets.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  No secrets configured for this folder.
                </p>
              ) : (
                <ul className="divide-y divide-slate-200 overflow-hidden rounded-md border border-slate-200 dark:divide-zinc-800 dark:border-zinc-800">
                  {secrets.map((secret) => (
                    <SecretRow folder={folder} key={secret.name} secret={secret} />
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </div>
    </Drawer>
  );
}

function formatAgentApprovalPolicyBadge(
  policy?: FolderOwnerRule["agentApproval"]
): string {
  const req = policy?.require ?? 0;
  if (req <= 0) return "";
  const base = `${req} agent approval${req === 1 ? "" : "s"}`;
  const mode = (policy?.modelPolicy || "").trim();
  let detail = "";
  if (mode === "different_family") {
    detail = "different model family";
  } else if (mode === "same_family") {
    detail = "same model family";
  } else if (mode === "specific_family" && (policy?.modelFamilies?.length ?? 0) > 0) {
    detail = (policy?.modelFamilies ?? []).join(" / ");
  }
  const attested = policy?.requireTrustedAttestation ? ", attested" : "";
  return detail ? `${base} (${detail}${attested})` : `${base}${attested ? " (attested)" : ""}`;
}

function OwnerRuleRow({ rule }: { rule: FolderOwnerRule }) {
  const parts: string[] = [];
  if ((rule.require ?? 0) > 0) {
    parts.push(`${rule.require} approval${rule.require === 1 ? "" : "s"}`);
  }
  if ((rule.requireHuman ?? 0) > 0) {
    parts.push(`${rule.requireHuman} human`);
  }
  const agentBadge = formatAgentApprovalPolicyBadge(rule.agentApproval);
  if (agentBadge) {
    parts.push(agentBadge);
  }
  if (rule.requireResolvedP0P1) {
    parts.push("resolved P0/P1");
  }
  if (rule.blockOnChangesRequested) {
    parts.push("block on changes requested");
  }
  const owners = rule.owners ?? [];
  return (
    <li className="px-3 py-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="break-all font-mono font-semibold text-zinc-950 dark:text-zinc-50">
          {(rule.paths ?? []).join(", ")}
        </span>
        {parts.length > 0 ? (
          <span className="shrink-0 rounded border border-slate-200 bg-slate-50 px-1.5 py-px text-[11px] font-medium text-slate-700 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300">
            {parts.join(" · ")}
          </span>
        ) : null}
      </div>
      {owners.length > 0 ? (
        <p className="mt-1 break-all text-slate-600 dark:text-zinc-400">
          Owners: <span className="font-mono">{owners.join(", ")}</span>
        </p>
      ) : null}
    </li>
  );
}

function MergeRuleRow({ rule }: { rule: FolderMergeRule }) {
  const extras: string[] = [];
  if ((rule.recheck ?? []).length > 0) {
    extras.push(`recheck: ${(rule.recheck ?? []).join(", ")}`);
  }
  if (rule.check) {
    extras.push(`check: ${rule.check}`);
  }
  if (rule.recheckOnBaseChange) {
    extras.push("recheck on base change");
  }
  return (
    <li className="px-3 py-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="break-all font-mono font-semibold text-zinc-950 dark:text-zinc-50">
          {(rule.paths ?? []).join(", ")}
        </span>
        <span className="shrink-0 rounded border border-slate-200 bg-slate-50 px-1.5 py-px font-mono text-[11px] font-medium text-slate-700 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300">
          {rule.strategy}
        </span>
      </div>
      {extras.length > 0 ? (
        <p className="mt-1 break-all font-mono text-[11px] text-slate-500 dark:text-zinc-400">
          {extras.join(" · ")}
        </p>
      ) : null}
    </li>
  );
}

function SchemaRuleRow({ rule }: { rule: FolderSchemaRule }) {
  return (
    <li className="px-3 py-2.5 text-xs">
      <p className="break-all font-mono font-semibold text-zinc-950 dark:text-zinc-50">
        {(rule.paths ?? []).join(", ")}
      </p>
      <p className="mt-1 break-all font-mono text-[11px] text-slate-600 dark:text-zinc-400">
        {[
          rule.schema ? `schema: ${rule.schema}` : "",
          rule.frontmatterSchema ? `frontmatter: ${rule.frontmatterSchema}` : ""
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
    </li>
  );
}

function SecretRow({ folder, secret }: { folder: string; secret: FolderSecretEntry }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs">
      <div className="min-w-0">
        <p className="break-all font-mono text-sm font-semibold text-zinc-950 dark:text-zinc-50">
          {secret.name}
        </p>
        {(secret.paths ?? []).length > 1 ? (
          <p className="mt-0.5 break-all font-mono text-[11px] text-slate-500 dark:text-zinc-400">
            scopes: {(secret.paths ?? []).map(formatDepotPath).join(", ")}
          </p>
        ) : null}
      </div>
      {secret.sourceFolder ? (
        <InheritanceBadge currentFolder={folder} sourceFolder={secret.sourceFolder} />
      ) : null}
    </li>
  );
}
