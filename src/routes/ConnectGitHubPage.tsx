import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState, type FormEvent } from "react";

import { useApi } from "../api/useApi";
import { useAppAuth } from "../auth/AppAuthProvider";
import { Breadcrumb } from "../components/Breadcrumb";
import { PageHeader } from "../components/PageHeader";
import {
  SliceNotice,
  SlicePanel,
  getErrorMessage
} from "../components/slices/SlicePageParts";
import { Button, buttonClassName } from "../components/ui/Button";
import { CopyButton } from "../components/ui/CopyButton";
import { Input } from "../components/ui/Input";
import { Select } from "../components/ui/Select";
import { canAdmin, kindLabel } from "../lib/accounts";
import { cn } from "../lib/cn";
import { githubIdentityKey, githubIdentityQuery } from "../queries/accounts";
import { useSelection } from "../state/selection";

export type AdoptionMode = "explore" | "alongside" | "native";

interface ModeDefinition {
  id: AdoptionMode;
  title: string;
  badge: string;
  badgeTone: "neutral" | "sky" | "emerald";
  cliSummary: string;
  description: string;
  sourceOfTruth: string;
  permissionsTitle: string;
  permissionsBody: string;
  syncBody: string;
}

const ADOPTION_MODES: readonly ModeDefinition[] = [
  {
    id: "explore",
    title: "Explore (Read-only)",
    badge: "Zero write access",
    badgeTone: "neutral",
    cliSummary: "--mode follow",
    description:
      "Read your GitHub repository in Gitslice with fast search, SCIP symbol navigation, and read-only workspaces. Zero write access.",
    sourceOfTruth: "GitHub",
    permissionsTitle: "Contents: Read-only",
    permissionsBody:
      "Public repositories need no token at all. Private repositories require only Contents (Read-only) on the selected repository — Gitslice cannot push branches, open PRs, or alter settings.",
    syncBody:
      "A GitHub push webhook plus a 60-second polling fallback keep Gitslice continuously in sync with GitHub main, including Git LFS objects and pinned submodules."
  },
  {
    id: "alongside",
    title: "Work alongside GitHub",
    badge: "Recommended",
    badgeTone: "sky",
    cliSummary: "--mode follow --open-prs",
    description:
      "Give coding agents scoped slices and open clean pull requests on GitHub. Your team keeps reviewing and merging on GitHub.",
    sourceOfTruth: "GitHub (auto-opened PRs)",
    permissionsTitle: "Contents + Pull requests: Read & write",
    permissionsBody:
      "Fine-grained token scoped to only the selected repository with Contents and Pull requests (Read & write). Direct submits to main are blocked — changes land exclusively through your GitHub PR reviews and merge queue.",
    syncBody:
      "GitHub stays the source of truth. Draft changesets push to gitslice/cs-* branches and open PRs under your GitHub handle; once merged on GitHub, Gitslice ingests main and cleans up the branch automatically."
  },
  {
    id: "native",
    title: "Use Gitslice natively",
    badge: "Native sync",
    badgeTone: "emerald",
    cliSummary: "--mode push",
    description:
      "Review, stack, AST-merge, and land changesets directly in Gitslice while keeping GitHub mirrored automatically.",
    sourceOfTruth: "Gitslice (mirrored to GitHub)",
    permissionsTitle: "Contents: Read & write (fast-forward only)",
    permissionsBody:
      "Fine-grained token with Contents (Read & write) on only the selected repository. Gitslice only fast-forwards commits and tags — it never force-pushes or overwrites divergent remote history.",
    syncBody:
      "Every landed changeset and new tag on the slice mirrors to GitHub within seconds, keeping existing GitHub Actions, releases, and backups running automatically."
  }
] as const;

export interface ParsedGitHubRepo {
  host: string;
  owner: string;
  repo: string;
  url: string;
  repoSlice: string;
  isDefault: boolean;
}

export function slugifySliceName(value: string, fallback = "app"): string {
  const slug = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 63)
    .replace(/-+$/g, "");
  return slug || fallback;
}

export function parseGitHubRepoInput(raw: string): ParsedGitHubRepo {
  const trimmed = raw.trim();
  if (!trimmed) {
    return {
      host: "github.com",
      owner: "acme",
      repo: "storefront",
      url: "https://github.com/acme/storefront.git",
      repoSlice: "storefront",
      isDefault: true
    };
  }

  let host = "github.com";
  let pathPart = trimmed;

  const sshMatch = /^git@([^:]+):(.+)$/i.exec(trimmed);
  if (sshMatch) {
    host = sshMatch[1].trim().toLowerCase() || "github.com";
    pathPart = sshMatch[2];
  } else if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      host = parsed.hostname.toLowerCase() || "github.com";
      pathPart = parsed.pathname;
    } catch {
      pathPart = trimmed.replace(/^https?:\/\//i, "");
    }
  } else {
    const firstSlash = trimmed.indexOf("/");
    if (firstSlash > 0 && trimmed.slice(0, firstSlash).includes(".")) {
      host = trimmed.slice(0, firstSlash).toLowerCase();
      pathPart = trimmed.slice(firstSlash + 1);
    }
  }

  const segments = pathPart
    .replace(/^\/+|\/+$/g, "")
    .split("/")
    .filter(Boolean);

  const owner = segments[0] || "acme";
  const rawRepo = (segments[1] || "storefront").replace(/\.git$/i, "");
  const repo = rawRepo || "storefront";
  const repoSlice = slugifySliceName(repo, "app");

  return {
    host,
    owner,
    repo,
    url: `https://${host}/${owner}/${repo}.git`,
    repoSlice,
    isDefault: false
  };
}

export function normalizeFolderPath(raw: string): string {
  return raw
    .trim()
    .replace(/^\/+|\/+$/g, "")
    .replace(/\/+/g, "/");
}

interface CommandStep {
  id: string;
  stepNumber: number;
  title: string;
  caption: string;
  command: string;
}

function buildCommandsForMode(
  mode: AdoptionMode,
  account: string,
  parsedRepo: ParsedGitHubRepo,
  folderPath: string
): {
  steps: CommandStep[];
  targetSlice: string;
  allCommands: string;
} {
  const safeAccount = account.trim() || parsedRepo.owner || "acme";
  const baseSliceRef = `${safeAccount}/${parsedRepo.repoSlice}`;
  const normalizedFolder = normalizeFolderPath(folderPath);
  const folderLeaf = normalizedFolder.split("/").filter(Boolean).pop() ?? "";
  const scopedSliceName = normalizedFolder
    ? slugifySliceName(
        folderLeaf === parsedRepo.repoSlice
          ? `${parsedRepo.repoSlice}-${normalizedFolder.replace(/\//g, "-")}`
          : folderLeaf,
        "scoped"
      )
    : "";
  const targetSlice = normalizedFolder
    ? `${safeAccount}/${scopedSliceName}`
    : baseSliceRef;
  const targetDir = `./${normalizedFolder ? scopedSliceName : parsedRepo.repoSlice}`;
  const scopedSliceLine = normalizedFolder
    ? `\ngs slice create ${targetSlice} --path //${safeAccount}/${parsedRepo.repoSlice}/${normalizedFolder}`
    : "";
  const hostFlag =
    parsedRepo.host !== "github.com" ? ` --host ${parsedRepo.host}` : "";

  let steps: CommandStep[];

  if (mode === "explore") {
    steps = [
      {
        id: "mirror",
        stepNumber: 1,
        title: "Create a follower slice (read-only)",
        caption:
          "Mirrors GitHub main into Gitslice for fast search, SCIP symbol navigation, and read-only workspaces. Omit --token-secret for public repos.",
        command: [
          `gs slice create ${baseSliceRef} --path //${baseSliceRef}`,
          `gs slice secret set ${baseSliceRef} GITHUB_TOKEN < token.txt`,
          `gs slice mirror set ${baseSliceRef} \\`,
          `  --mode follow \\`,
          `  --url ${parsedRepo.url} \\`,
          `  --token-secret GITHUB_TOKEN`,
          `gs slice mirror sync ${baseSliceRef}`
        ].join("\n") + scopedSliceLine
      },
      {
        id: "init",
        stepNumber: 2,
        title: "Open an instant lazy workspace",
        caption:
          "Mounts the repository on demand in milliseconds without downloading the full Git history.",
        command: `gs init --lazy ${targetSlice} ${targetDir}`
      }
    ];
  } else if (mode === "alongside") {
    steps = [
      {
        id: "auth",
        stepNumber: 1,
        title: "Link your GitHub PR identity",
        caption:
          "One-time setup so draft branches and pull requests open under your personal GitHub handle (or link with a PAT in the panel below).",
        command: `gs auth github --from-gh${hostFlag}`
      },
      {
        id: "mirror",
        stepNumber: 2,
        title: "Connect the repository with auto-opened PRs",
        caption:
          "Follows GitHub main and pushes each draft changeset to a branch with an automatically updated GitHub pull request.",
        command: [
          `gs slice create ${baseSliceRef} --path //${baseSliceRef}`,
          `gs slice secret set ${baseSliceRef} GITHUB_TOKEN < token.txt`,
          `gs slice mirror set ${baseSliceRef} \\`,
          `  --mode follow \\`,
          `  --url ${parsedRepo.url} \\`,
          `  --token-secret GITHUB_TOKEN \\`,
          `  --open-prs`,
          `gs slice mirror sync ${baseSliceRef}`
        ].join("\n") + scopedSliceLine
      },
      {
        id: "init",
        stepNumber: 3,
        title: "Check out a scoped workspace & open a PR",
        caption:
          "Developers and coding agents work inside the slice; gs create pushes a draft branch and opens a clean GitHub PR.",
        command: [
          `gs init ${targetSlice} ${targetDir}`,
          `cd ${targetDir}`,
          `gs create -m "feat: update ${normalizedFolder || parsedRepo.repo}"`
        ].join("\n")
      }
    ];
  } else {
    steps = [
      {
        id: "mirror",
        stepNumber: 1,
        title: "Import history & enable automatic GitHub push mirroring",
        caption:
          "Imports commit history into Gitslice and fast-forwards every landed changeset and tag back to GitHub automatically.",
        command: [
          `gs import ${parsedRepo.url} //${baseSliceRef} --deep`,
          `gs slice create ${baseSliceRef} --path //${baseSliceRef}`,
          `gs slice secret set ${baseSliceRef} GITHUB_MIRROR_TOKEN < token.txt`,
          `gs slice mirror set ${baseSliceRef} \\`,
          `  --mode push \\`,
          `  --url ${parsedRepo.url} \\`,
          `  --token-secret GITHUB_MIRROR_TOKEN`
        ].join("\n") + scopedSliceLine
      },
      {
        id: "init",
        stepNumber: 2,
        title: "Initialize your workspace & land natively",
        caption:
          "Review, stack, and AST-merge directly in Gitslice while GitHub stays continuously mirrored.",
        command: [
          `gs init ${targetSlice} ${targetDir}`,
          `cd ${targetDir}`,
          `gs create -m "feat: update ${normalizedFolder || parsedRepo.repo}" --submit`
        ].join("\n")
      }
    ];
  }

  return {
    steps,
    targetSlice,
    allCommands: steps.map((step) => step.command).join("\n\n")
  };
}

export function ConnectGitHubPage() {
  const api = useApi();
  const queryClient = useQueryClient();
  const { authKind, isLoaded, isSignedIn } = useAppAuth();
  const selection = useSelection();

  const [mode, setMode] = useState<AdoptionMode>("alongside");
  const [repoInput, setRepoInput] = useState("");
  const [folderInput, setFolderInput] = useState("");
  const [pickedAccount, setPickedAccount] = useState("");

  // GitHub PR identity panel state (used when signed in)
  const [host, setHost] = useState("github.com");
  const [debouncedHost, setDebouncedHost] = useState("github.com");
  const [token, setToken] = useState("");
  const [identityMessage, setIdentityMessage] = useState("");
  const [identityError, setIdentityError] = useState("");

  const signedIn = Boolean(isLoaded && isSignedIn);
  const eligibleAccounts = useMemo(
    () => selection.memberships.filter((m) => canAdmin(m)),
    [selection.memberships]
  );

  const selectedAccount = useMemo(() => {
    if (!signedIn) {
      return "";
    }
    return (
      [
        pickedAccount,
        selection.activeAccount,
        eligibleAccounts[0]?.account ?? "",
        selection.account
      ].find(
        (candidate) =>
          candidate &&
          (eligibleAccounts.length === 0 ||
            eligibleAccounts.some((m) => m.account === candidate))
      ) ?? ""
    );
  }, [signedIn, pickedAccount, selection.activeAccount, selection.account, eligibleAccounts]);

  const parsedRepo = useMemo(() => parseGitHubRepoInput(repoInput), [repoInput]);
  const effectiveAccount = selectedAccount || parsedRepo.owner || "acme";
  const activeMode =
    ADOPTION_MODES.find((item) => item.id === mode) ?? ADOPTION_MODES[1];

  const { steps, targetSlice, allCommands } = useMemo(
    () => buildCommandsForMode(mode, effectiveAccount, parsedRepo, folderInput),
    [mode, effectiveAccount, parsedRepo, folderInput]
  );

  const trimmedHost = host.trim() || "github.com";
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedHost(trimmedHost), 350);
    return () => window.clearTimeout(timer);
  }, [trimmedHost]);

  const canQueryIdentity =
    signedIn && typeof api.getGitHubIdentity === "function";

  const identityQuery = useQuery({
    ...githubIdentityQuery(api, debouncedHost),
    enabled: canQueryIdentity
  });

  const saveIdentity = useMutation({
    mutationFn: () =>
      api.setGitHubIdentity({
        host: trimmedHost,
        token: token.trim()
      }),
    onSuccess: async (saved) => {
      setToken("");
      setIdentityError("");
      setIdentityMessage(
        `Linked GitHub (${saved.host || trimmedHost}) as @${saved.githubLogin}.`
      );
      setDebouncedHost(trimmedHost);
      queryClient.setQueryData(githubIdentityKey(trimmedHost), saved);
      await queryClient.invalidateQueries({
        queryKey: githubIdentityKey(trimmedHost)
      });
    },
    onError: (err) => {
      setIdentityMessage("");
      setIdentityError(getErrorMessage(err));
    }
  });

  const disconnectIdentity = useMutation({
    mutationFn: () => api.deleteGitHubIdentity({ host: trimmedHost }),
    onSuccess: async () => {
      setIdentityError("");
      setIdentityMessage(`Disconnected GitHub identity for ${trimmedHost}.`);
      setDebouncedHost(trimmedHost);
      queryClient.setQueryData(githubIdentityKey(trimmedHost), {
        host: trimmedHost,
        connected: false
      });
      await queryClient.invalidateQueries({
        queryKey: githubIdentityKey(trimmedHost)
      });
    },
    onError: (err) => {
      setIdentityMessage("");
      setIdentityError(getErrorMessage(err));
    }
  });

  const identity = identityQuery.data;
  const identityBusy = saveIdentity.isPending || disconnectIdentity.isPending;

  const handleIdentitySubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!token.trim()) {
      return;
    }
    saveIdentity.mutate();
  };

  return (
    <section className="mx-auto w-full max-w-5xl pb-14">
      <PageHeader
        breadcrumb={
          <Breadcrumb
            items={[
              { label: "Home", to: "/" },
              { label: "Connect GitHub" }
            ]}
          />
        }
        primaryAction={
          signedIn ? (
            <Link
              className={buttonClassName({ size: "sm", variant: "secondary" })}
              search={selectedAccount ? { account: selectedAccount } : {}}
              to="/slices/new"
            >
              New slice
            </Link>
          ) : (
            <Link
              className={buttonClassName({ size: "sm", variant: "primary" })}
              to="/signup"
            >
              Sign up free
            </Link>
          )
        }
        title={
          <h1 className="truncate text-base font-semibold tracking-normal text-zinc-950 dark:text-zinc-50 sm:text-lg">
            Connect GitHub
          </h1>
        }
      />

      {/* Intro */}
      <div className="mt-2 max-w-3xl">
        <p className="text-xs font-semibold uppercase tracking-wider text-sky-700 dark:text-sky-400">
          Progressive GitHub adoption
        </p>
        <p className="mt-1.5 text-sm leading-6 text-slate-600 dark:text-zinc-400">
          Adopt Gitslice at your team&apos;s pace without a flag-day migration.
          Start read-only, open GitHub pull requests from scoped slices, or land
          changesets natively with automatic mirroring — and switch modes
          anytime with zero re-import.
        </p>
      </div>

      {/* Step 1: 3-Mode Selector */}
      <div className="mt-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
            1. Choose how you want to work with GitHub
          </h2>
          <span className="font-mono text-xs text-slate-500 dark:text-zinc-400">
            Active mode: {activeMode.cliSummary}
          </span>
        </div>

        <div
          aria-label="GitHub adoption mode"
          className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3"
          role="group"
        >
          {ADOPTION_MODES.map((option) => {
            const selected = option.id === mode;
            return (
              <button
                aria-pressed={selected}
                className={cn(
                  "group flex flex-col justify-between rounded-xl border p-4 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-zinc-950",
                  selected
                    ? "border-sky-500 bg-sky-50/50 shadow-sm shadow-sky-500/10 ring-1 ring-sky-500/30 dark:border-sky-500/80 dark:bg-sky-950/20"
                    : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/70 dark:border-zinc-800 dark:bg-zinc-900/70 dark:hover:border-zinc-700 dark:hover:bg-zinc-900"
                )}
                key={option.id}
                onClick={() => setMode(option.id)}
                type="button"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <span
                      className={cn(
                        "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border",
                        selected
                          ? "border-sky-200 bg-sky-100 text-sky-700 dark:border-sky-800/80 dark:bg-sky-950 dark:text-sky-300"
                          : "border-slate-200 bg-slate-50 text-slate-600 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400"
                      )}
                    >
                      <ModeIcon mode={option.id} />
                    </span>
                    <span
                      className={cn(
                        "inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium",
                        option.badgeTone === "sky"
                          ? "border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-900/70 dark:bg-sky-950/60 dark:text-sky-300"
                          : option.badgeTone === "emerald"
                            ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/70 dark:bg-emerald-950/50 dark:text-emerald-300"
                            : "border-slate-200 bg-slate-50 text-slate-600 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400"
                      )}
                    >
                      {option.badge}
                    </span>
                  </div>
                  <h3 className="mt-3 text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                    {option.title}
                  </h3>
                  <p className="mt-1.5 text-xs leading-5 text-slate-600 dark:text-zinc-400">
                    {option.description}
                  </p>
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-slate-200/80 pt-2.5 text-[11px] dark:border-zinc-800/80">
                  <span className="text-slate-500 dark:text-zinc-400">
                    Source of truth
                  </span>
                  <span className="font-medium text-zinc-900 dark:text-zinc-100">
                    {option.sourceOfTruth}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Step 2: Live Repository & Command Generator */}
      <SlicePanel className="mt-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
              2. Generate commands for your repository
            </h2>
            <p className="mt-1 text-xs leading-5 text-slate-600 dark:text-zinc-400">
              Enter your GitHub repository and an optional subfolder to tailor
              commands for{" "}
              <span className="font-medium text-zinc-900 dark:text-zinc-100">
                {activeMode.title}
              </span>
              .
            </p>
          </div>
          <CopyButton
            ariaLabel="Copy all setup commands"
            label="Copy all commands"
            size="sm"
            value={allCommands}
            variant="secondary"
          />
        </div>

        <div
          className={cn(
            "mt-4 grid grid-cols-[minmax(0,1fr)] gap-3",
            signedIn && eligibleAccounts.length > 0
              ? "sm:grid-cols-[12rem_minmax(0,1fr)_minmax(0,1fr)]"
              : "sm:grid-cols-2"
          )}
        >
          {signedIn && eligibleAccounts.length > 0 ? (
            <label className="grid gap-1.5 text-xs font-medium text-slate-700 dark:text-zinc-300">
              Gitslice account
              <Select
                aria-label="Gitslice account"
                className="h-9 w-full font-mono"
                disabled={selection.isLoading}
                onChange={(event) => setPickedAccount(event.target.value)}
                value={selectedAccount}
              >
                {eligibleAccounts.map((m) => (
                  <option key={m.account} value={m.account}>
                    {m.account} (
                    {authKind === "agent" && m.kind === "personal"
                      ? "agent"
                      : kindLabel(m.kind).toLowerCase()}
                    )
                  </option>
                ))}
              </Select>
            </label>
          ) : null}

          <label className="grid gap-1.5 text-xs font-medium text-slate-700 dark:text-zinc-300">
            GitHub repository
            <Input
              aria-label="GitHub repository"
              autoComplete="off"
              monospace
              onChange={(event) => setRepoInput(event.target.value)}
              placeholder="acme/storefront or https://github.com/acme/storefront"
              spellCheck={false}
              value={repoInput}
            />
          </label>

          <label className="grid gap-1.5 text-xs font-medium text-slate-700 dark:text-zinc-300">
            Folder slice path (optional)
            <Input
              aria-label="Folder slice path"
              autoComplete="off"
              monospace
              onChange={(event) => setFolderInput(event.target.value)}
              placeholder="services/checkout"
              spellCheck={false}
              value={folderInput}
            />
          </label>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-zinc-400">
          <span>
            Remote:{" "}
            <code className="font-mono text-zinc-800 dark:text-zinc-200">
              {parsedRepo.url}
            </code>
          </span>
          <span>
            Target workspace slice:{" "}
            <code className="font-mono text-zinc-800 dark:text-zinc-200">
              {targetSlice}
            </code>
          </span>
        </div>

        <div className="mt-5 space-y-4">
          {steps.map((step) => (
            <div
              className="overflow-hidden rounded-lg border border-slate-200 bg-slate-950 dark:border-zinc-800"
              key={`${mode}-${step.id}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 bg-zinc-900/80 px-3.5 py-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-sky-500/20 font-mono text-[10px] font-semibold text-sky-300">
                      {step.stepNumber}
                    </span>
                    <h3 className="truncate text-xs font-semibold text-zinc-100">
                      {step.title}
                    </h3>
                  </div>
                  <p className="mt-0.5 text-[11px] leading-4 text-zinc-400">
                    {step.caption}
                  </p>
                </div>
                <CopyButton
                  ariaLabel={`Copy ${step.title} commands`}
                  className="border-zinc-700 bg-zinc-900 text-zinc-200 hover:bg-zinc-800 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                  label="Copy"
                  size="xs"
                  value={step.command}
                  variant="secondary"
                />
              </div>
              <pre
                aria-label={step.title}
                className="overflow-x-auto p-3.5 font-mono text-xs leading-5 text-slate-100"
                role="region"
                tabIndex={0}
              >
                <code>{step.command}</code>
              </pre>
            </div>
          ))}
        </div>
      </SlicePanel>

      {/* Step 3: GitHub Identity (Signed-in live connection OR Signed-out CTA) */}
      <SlicePanel className="mt-6">
        {signedIn ? (
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                  3. Link your GitHub PR identity
                </h2>
                <p className="mt-1 max-w-2xl text-xs leading-5 text-slate-600 dark:text-zinc-400">
                  Store an encrypted, host-bound personal access token so
                  mirrored slices with{" "}
                  <code className="font-mono">--open-prs</code> push draft
                  branches and open PRs under your GitHub handle (or run{" "}
                  <code className="font-mono">gs auth github --from-gh</code>).
                </p>
              </div>
              <a
                className="text-xs font-medium text-sky-700 underline-offset-4 hover:underline dark:text-sky-400"
                href="https://github.com/settings/personal-access-tokens/new"
                rel="noopener noreferrer"
                target="_blank"
              >
                Create fine-grained PAT on GitHub ↗
              </a>
            </div>

            {identityQuery.isPending && canQueryIdentity ? (
              <p className="mt-3 text-xs text-slate-500 dark:text-zinc-400">
                Checking connection for{" "}
                <code className="font-mono">{debouncedHost}</code>…
              </p>
            ) : identityQuery.isError ? (
              <div className="mt-3">
                <SliceNotice
                  title="Could not check GitHub identity"
                  tone="error"
                >
                  {getErrorMessage(identityQuery.error)}
                </SliceNotice>
              </div>
            ) : identity?.connected ? (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50/60 px-3.5 py-2.5 text-sm dark:border-emerald-900/60 dark:bg-emerald-950/30">
                <div className="flex flex-wrap items-center gap-1.5 text-zinc-800 dark:text-zinc-200">
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 rounded-full bg-emerald-500"
                  />
                  <span className="font-medium">
                    Connected on {identity.host || debouncedHost}
                  </span>
                  <span>as</span>
                  <code className="font-mono text-xs font-semibold">
                    @{identity.githubLogin}
                  </code>
                  {identity.githubEmail ? (
                    <span className="text-xs text-slate-500 dark:text-zinc-400">
                      &lt;{identity.githubEmail}&gt;
                    </span>
                  ) : null}
                </div>
                <Button
                  disabled={identityBusy}
                  onClick={() => disconnectIdentity.mutate()}
                  size="sm"
                  variant="danger"
                >
                  {disconnectIdentity.isPending
                    ? "Disconnecting..."
                    : "Disconnect"}
                </Button>
              </div>
            ) : (
              <p className="mt-3 text-xs text-slate-500 dark:text-zinc-400">
                Not connected for{" "}
                <code className="font-mono">{debouncedHost}</code>.
              </p>
            )}

            <form
              className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-[12rem_minmax(0,1fr)_auto] sm:items-end"
              onSubmit={handleIdentitySubmit}
            >
              <label className="grid gap-1 text-xs font-medium text-slate-600 dark:text-zinc-400">
                GitHub host
                <Input
                  autoComplete="off"
                  disabled={identityBusy}
                  monospace
                  onChange={(event) => setHost(event.target.value)}
                  placeholder="github.com"
                  spellCheck={false}
                  value={host}
                />
              </label>
              <label className="grid gap-1 text-xs font-medium text-slate-600 dark:text-zinc-400">
                {identity?.connected
                  ? "Replace personal access token"
                  : "Personal access token (Contents + Pull requests: Read & write)"}
                <Input
                  autoComplete="off"
                  disabled={identityBusy}
                  monospace
                  onChange={(event) => setToken(event.target.value)}
                  placeholder="github_pat_..."
                  spellCheck={false}
                  type="password"
                  value={token}
                />
              </label>
              <Button
                disabled={identityBusy || !token.trim()}
                size="md"
                type="submit"
                variant="primary"
              >
                {saveIdentity.isPending
                  ? "Verifying..."
                  : identity?.connected
                    ? "Update token"
                    : "Connect GitHub"}
              </Button>
            </form>

            {identityError ? (
              <div className="mt-3">
                <SliceNotice
                  title="Could not update GitHub identity"
                  tone="error"
                >
                  {identityError}
                </SliceNotice>
              </div>
            ) : identityMessage ? (
              <p
                className="mt-3 text-sm text-emerald-700 dark:text-emerald-300"
                role="status"
              >
                {identityMessage}
              </p>
            ) : null}
          </div>
        ) : (
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="max-w-2xl">
              <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                3. Sign in to link your GitHub account
              </h2>
              <p className="mt-1 text-xs leading-5 text-slate-600 dark:text-zinc-400">
                Create a free Gitslice account or sign in to link your encrypted
                GitHub PR identity right here, create your first mirrored slice,
                and open pull requests under your own GitHub handle.
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2.5">
              <Link
                className={buttonClassName({ size: "md", variant: "primary" })}
                to="/signup"
              >
                Sign up free
              </Link>
              <Link
                className={buttonClassName({
                  size: "md",
                  variant: "secondary"
                })}
                to="/login"
              >
                Sign in to link GitHub
              </Link>
            </div>
          </div>
        )}
      </SlicePanel>

      {/* Transparent Permissions & Safe Disconnection Strip */}
      <section
        aria-label="Permissions and safe disconnection"
        className="mt-6 rounded-xl border border-slate-200 bg-slate-50/70 p-5 dark:border-zinc-800 dark:bg-zinc-900/40"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 pb-3 dark:border-zinc-800/80">
          <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
            Permissions, sync behavior &amp; safe disconnection
          </h2>
          <Link
            className="text-xs font-medium text-sky-700 underline-offset-4 hover:underline dark:text-sky-400"
            params={{ section: "mirrors" }}
            to="/doc/$section"
          >
            Read full Git Mirrors guide →
          </Link>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="rounded-lg border border-slate-200/80 bg-white p-3.5 dark:border-zinc-800 dark:bg-zinc-900/70">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
              Required permissions
            </p>
            <p className="mt-1 text-xs font-semibold text-zinc-950 dark:text-zinc-50">
              {activeMode.permissionsTitle}
            </p>
            <p className="mt-1.5 text-xs leading-5 text-slate-600 dark:text-zinc-400">
              {activeMode.permissionsBody}
            </p>
          </div>

          <div className="rounded-lg border border-slate-200/80 bg-white p-3.5 dark:border-zinc-800 dark:bg-zinc-900/70">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
              How sync works
            </p>
            <p className="mt-1 text-xs font-semibold text-zinc-950 dark:text-zinc-50">
              {activeMode.sourceOfTruth}
            </p>
            <p className="mt-1.5 text-xs leading-5 text-slate-600 dark:text-zinc-400">
              {activeMode.syncBody}
            </p>
          </div>

          <div className="rounded-lg border border-slate-200/80 bg-white p-3.5 dark:border-zinc-800 dark:bg-zinc-900/70">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
              Safe disconnection
            </p>
            <p className="mt-1 text-xs font-semibold text-zinc-950 dark:text-zinc-50">
              Zero lock-in, GitHub untouched
            </p>
            <p className="mt-1.5 text-xs leading-5 text-slate-600 dark:text-zinc-400">
              Disconnect your identity, revoke the token on GitHub, or run{" "}
              <code className="font-mono text-[11px]">
                gs slice mirror rm {effectiveAccount}/{parsedRepo.repoSlice}
              </code>{" "}
              at any time. Your GitHub commit history, branches, and PRs remain
              completely untouched.
            </p>
          </div>
        </div>
      </section>
    </section>
  );
}

function ModeIcon({ mode }: { mode: AdoptionMode }) {
  if (mode === "explore") {
    return (
      <svg
        aria-hidden="true"
        className="h-4 w-4"
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.75"
        viewBox="0 0 24 24"
      >
        <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
        <circle cx="12" cy="12" r="3" />
      </svg>
    );
  }
  if (mode === "alongside") {
    return (
      <svg
        aria-hidden="true"
        className="h-4 w-4"
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.75"
        viewBox="0 0 24 24"
      >
        <circle cx="18" cy="18" r="3" />
        <circle cx="6" cy="6" r="3" />
        <path d="M13 6h3a2 2 0 0 1 2 2v7" />
        <line x1="6" x2="6" y1="9" y2="21" />
      </svg>
    );
  }
  return (
    <svg
      aria-hidden="true"
      className="h-4 w-4"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.75"
      viewBox="0 0 24 24"
    >
      <path d="M12 2L2 7l10 5 10-5-10-5Z" />
      <path d="m2 17 10 5 10-5" />
      <path d="m2 12 10 5 10-5" />
    </svg>
  );
}
