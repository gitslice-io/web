import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useApi } from "../../api/useApi";
import { formatDepotPath, normalizeRepositoryPath } from "../../lib/repoPaths";
import { folderPolicyQuery } from "../../queries/automations";
import { Select } from "../ui/Select";

function covers(root: string, folder: string) {
  return root === folder || folder.startsWith(root + "/");
}

function closest(paths: string[], folder: string) {
  return paths.reduce((best, path) => covers(path, folder) && path.length > best.length ? path : best, "");
}

export function resolutionAt(folder: string, paths: string[], otherPaths: string[]) {
  const own = closest(paths, folder);
  const other = closest(otherPaths, folder);
  if (own && own === other) return "Conflict at " + formatDepotPath(own);
  if (other.length > own.length) return "Other definition at " + formatDepotPath(other);
  return own ? "This secret at " + formatDepotPath(own) : "Outside scope";
}

interface Props {
  account: string;
  name: string;
  paths: string[];
  previous: string[];
  otherPaths?: string[];
  slices?: { label: string; paths: string[] }[];
}

// Only metadata reaches this component. The server resolves the final scope on save.
export function ScopePreview({ account, name, previous, paths, otherPaths, slices }: Props) {
  const [selection, setSelection] = useState("");
  const [inspect, setInspect] = useState(false);
  const attached = paths.filter((path) => !previous.includes(path));
  const removed = previous.filter((path) => !paths.includes(path));
  const affected = Array.from(new Set([...paths, ...previous]));
  if (!affected.length) return null;

  const related = (path: string) => affected.some((p) => covers(p, path) || covers(path, p));
  const overlaps = slices?.filter((s) => s.paths.some(related));
  const definitions = otherPaths?.filter(related);
  const candidates = Array.from(new Set([
    ...affected,
    ...(definitions ?? []),
    ...(overlaps ?? []).flatMap((s) => s.paths.filter(related))
  ])).sort();
  const folder = candidates.includes(selection) ? selection : (attached[0] ?? removed[0] ?? affected[0]);
  const display = (items: string[]) => items.map(formatDepotPath).join(", ");
  return (
    <section aria-label="Scope preview" className="grid min-w-0 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs leading-5 dark:border-zinc-700 dark:bg-zinc-900">
      <h3 className="font-semibold">Scope preview</h3>
      {paths.includes("/" + account) && (
        <p className="font-medium text-amber-800 dark:text-amber-300">Account-wide scope includes future subfolders. Closer definitions take precedence.</p>
      )}
      <div aria-live="polite" className="break-all">
        {attached.length > 0 && <p>Adding · {display(attached)}</p>}
        {removed.length > 0 && <p>Removing · {display(removed)}</p>}
        {!attached.length && !removed.length && <p>Folder scope unchanged</p>}
        {overlaps ? <p>Overlapping active slices · {overlaps.map((s) => s.label).join(", ") || "None found"}</p> : <p>Slice coverage unavailable</p>}
        {!!definitions?.length && <p>Other definitions of this name · {display(definitions)}</p>}
        {definitions?.some((path) => paths.includes(path)) && <p className="font-medium text-rose-700 dark:text-rose-300">A secret with this name already exists at a selected folder.</p>}
      </div>
      <Select aria-label="Inspect folder" value={folder} onChange={(e) => setSelection(e.target.value)}>
        {candidates.map((path) => <option key={path} value={path}>{formatDepotPath(path)}</option>)}
      </Select>
      {name && otherPaths ? (
        <div aria-live="polite" className="break-all">
          <p>Before · {resolutionAt(folder, previous, otherPaths)}</p>
          <p>After · {resolutionAt(folder, paths, otherPaths)}</p>
        </div>
      ) : <p>{name ? "Other definitions unavailable. Confirm the final scope before saving." : "Enter a name to compare definitions."}</p>}
      <button className="justify-self-start font-medium text-sky-700 underline dark:text-sky-300" type="button" aria-expanded={inspect} onClick={() => setInspect(!inspect)}>
        {inspect ? "Hide folder policy" : "Check workflow references and runners"}
      </button>
      {inspect && <FolderUsage folder={folder} name={name} />}
      <p className="text-slate-600 dark:text-zinc-400">Overlapping slices show where files are shared. Actual use depends on each workflow’s defining folder and permissions.</p>
    </section>
  );
}

function FolderUsage({ folder, name }: { folder: string; name: string }) {
  const api = useApi();
  const query = useQuery(folderPolicyQuery(api, folder));
  if (query.isPending) return <p>Checking folder policy…</p>;
  if (query.isError || !query.data.canManageSecrets) return <p>Folder details unavailable.</p>;
  const jobs = (query.data.automations ?? []).filter((job) =>
    normalizeRepositoryPath(job.folder ?? "") === folder &&
    (job.secrets?.includes(name) || Object.values(job.secretBindings ?? {}).includes(name))
  );
  return (
    <div className="break-words">
      {name && <p>Direct references here · {jobs.map((job) => job.id).join(", ") || "None listed"}</p>}
      <p>Account runner pool · {query.data.ciDaemonNames?.join(", ") || "No named runners listed"}</p>
      <p>Only this folder’s definitions are checked. Nested jobs, mirrors and runner overrides need separate review.</p>
      {!!query.data.problems?.length && <p>Configuration errors may make this list incomplete.</p>}
    </div>
  );
}
