import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";

import { useApi } from "../api/useApi";
import { Breadcrumb } from "../components/Breadcrumb";
import { PageHeader } from "../components/PageHeader";
import {
  SliceDefinitionForm,
  validateIncludedPaths,
  type VisibilityOption
} from "../components/slices/SliceDefinitionForm";
import {
  SliceNotice,
  SlicePanel,
  getErrorMessage
} from "../components/slices/SlicePageParts";
import { useAppAuth } from "../auth/AppAuthProvider";
import { Button, buttonClassName } from "../components/ui/Button";
import { canAdmin, kindLabel } from "../lib/accounts";
import { normalizeDepotPathInput } from "../lib/repoPaths";
import { toSliceRouteParams } from "../lib/sliceRoutes";
import { accountSlicesKeyPrefix } from "../queries/accounts";
import { pathExistsKeyPrefix, pathSuggestKeyPrefix } from "../queries/repository";
import { seedSliceCache, slicesKeyPrefix, targetRefKeyPrefix } from "../queries/slices";
import { useSelection } from "../state/selection";
import { Select } from "../components/ui/Select";

export function SliceCreatePage() {
  const { authKind } = useAppAuth();
  const api = useApi();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const selection = useSelection();
  const search = useSearch({ from: "/app/slices/new" });
  // A slice can be created in any account where the viewer is an owner or
  // admin: their own, or an organization's. It starts in the one asked for
  // (?account=), else the active account.
  const eligible = selection.memberships.filter((m) => canAdmin(m));
  const requested = search.account ?? "";
  const [picked, setPicked] = useState("");
  const account =
    [picked, requested, selection.activeAccount, eligible[0]?.account ?? ""].find(
      (candidate) => candidate && eligible.some((m) => m.account === candidate)
    ) ?? "";
  const [sliceName, setSliceName] = useState("");
  const [visibility, setVisibility] = useState<VisibilityOption>("private");
  const [includedPaths, setIncludedPaths] = useState<string[]>([]);
  const [pendingPathDraft, setPendingPathDraft] = useState("");
  const [nameError, setNameError] = useState("");
  const [clientErrors, setClientErrors] = useState<string[]>([]);
  const [serverError, setServerError] = useState("");

  const createMutation = useMutation({
    mutationFn: async (normalizedPaths: string[]) => {
      const name = sliceName.trim();

      if (!account) {
        throw new Error("Choose an account you own or administer.");
      }

      const created = await api.createSlice({
        ref: { account, slice: name },
        includedPaths: normalizedPaths,
        visibility
      });

      if (!created.id) {
        throw new Error("The server created the slice without returning an id.");
      }

      return created;
    },
    onError: (error) => {
      setServerError(getErrorMessage(error));
    },
    onMutate: () => {
      setServerError("");
    },
    onSuccess: async (created) => {
      const routeParams =
        toSliceRouteParams(created.ref) || {
          account,
          slice: sliceName.trim()
        };

      if (!routeParams.account || !routeParams.slice) {
        return;
      }

      seedSliceCache(queryClient, [created]);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: slicesKeyPrefix }),
        queryClient.invalidateQueries({ queryKey: accountSlicesKeyPrefix }),
        queryClient.invalidateQueries({ queryKey: targetRefKeyPrefix }),
        queryClient.invalidateQueries({ queryKey: pathExistsKeyPrefix }),
        queryClient.invalidateQueries({ queryKey: pathSuggestKeyPrefix })
      ]);
      void navigate({
        params: routeParams,
        to: "/slices/$account/$slice"
      });
    }
  });

  function createSlice(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const nextNameError = validateSliceName(sliceName);
    const normalizedPendingDraft = pendingPathDraft
      ? normalizeDepotPathInput(pendingPathDraft)
      : "";
    const effectivePaths =
      pendingPathDraft &&
      !includedPaths.some((path) => normalizeDepotPathInput(path) === normalizedPendingDraft)
        ? [...includedPaths, pendingPathDraft]
        : includedPaths;
    const validation = validateIncludedPaths(effectivePaths);
    const nextClientErrors = [...validation.errors];

    if (!account) {
      nextClientErrors.unshift("Choose an account you own or administer.");
    }

    setNameError(nextNameError);
    setClientErrors(nextClientErrors);
    setServerError("");

    if (nextNameError || nextClientErrors.length > 0) {
      return;
    }

    if (effectivePaths !== includedPaths) {
      setIncludedPaths(effectivePaths);
    }
    createMutation.mutate(validation.paths);
  }

  const isBusy = createMutation.isPending;

  return (
    <section className="mx-auto w-full max-w-3xl">
      <PageHeader
        breadcrumb={
          <Breadcrumb
            items={
              account
                ? [
                    { label: "Home", to: "/" },
                    { label: `@${account}`, params: { account }, to: "/accounts/$account" },
                    { label: "New slice" }
                  ]
                : [
                    { label: "Home", to: "/" },
                    { label: "New slice" }
                  ]
            }
          />
        }
        title={
          <h1 className="truncate text-base font-semibold tracking-normal text-zinc-950 dark:text-zinc-50 sm:text-lg">
            New slice
          </h1>
        }
      />
      <p className="text-sm leading-6 text-slate-600 dark:text-zinc-400">
        A slice defines which folders a developer or coding agent works on — giving them a focused,
        isolated workspace.
      </p>
      <Link
        className="group mt-4 flex items-center justify-between gap-3 rounded-lg border border-sky-200/80 bg-sky-50/60 px-4 py-3 text-sm text-sky-950 transition hover:border-sky-300 hover:bg-sky-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2 dark:border-sky-900/70 dark:bg-sky-950/30 dark:text-sky-100 dark:hover:border-sky-800 dark:hover:bg-sky-950/50 dark:focus-visible:ring-offset-zinc-950"
        to="/connect/github"
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <svg
            aria-hidden="true"
            className="h-4 w-4 shrink-0 text-sky-700 dark:text-sky-300"
            fill="currentColor"
            viewBox="0 0 24 24"
          >
            <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z" />
          </svg>
          <span className="leading-5">
            <span className="font-semibold">Already have a GitHub repository?</span>{" "}
            <span className="text-sky-900/90 dark:text-sky-200/90">
              Connect it in 3 steps (read-only, GitHub PRs, or native sync) →
            </span>
          </span>
        </span>
      </Link>
      <form className="mt-5 space-y-6" onSubmit={createSlice}>
        <SlicePanel className="space-y-4">
          <h2 className="text-base font-semibold text-zinc-950 dark:text-zinc-50">
            Slice identity
          </h2>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="grid gap-2 text-sm font-medium text-zinc-950 dark:text-zinc-50">
              Account
              <Select
                className="h-10 w-full font-mono"
                disabled={selection.isLoading || isBusy || eligible.length === 0}
                onChange={(event) => setPicked(event.target.value)}
                value={account}
              >
                {selection.isLoading ? <option value="">Loading...</option> : null}
                {eligible.map((m) => (
                  <option key={m.account} value={m.account}>
                    {m.account} ({authKind === "agent" && m.kind === "personal" ? "agent" : kindLabel(m.kind).toLowerCase()})
                  </option>
                ))}
              </Select>
            </label>

            <label className="grid gap-2 text-sm font-medium text-zinc-950 dark:text-zinc-50">
              Slice name
              <input
                className="h-10 min-w-0 rounded-md border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 font-mono text-base sm:text-sm text-zinc-950 dark:text-zinc-50 outline-none transition focus:border-slate-500 dark:focus:border-zinc-50 disabled:cursor-not-allowed disabled:bg-slate-100 dark:disabled:bg-zinc-800 disabled:text-slate-500 dark:disabled:text-zinc-400"
                disabled={isBusy}
                onChange={(event) => {
                  setSliceName(event.target.value);
                  if (nameError) {
                    setNameError("");
                  }
                }}
                placeholder="payment-api"
                spellCheck={false}
                value={sliceName}
              />
              <span className="text-xs font-normal leading-5 text-slate-500 dark:text-zinc-400">
                Use lowercase letters, digits, and hyphens.
              </span>
              {nameError ? (
                <span className="text-xs font-semibold leading-5 text-rose-700 dark:text-rose-300">
                  {nameError}
                </span>
              ) : null}
            </label>
          </div>
        </SlicePanel>

        <SliceDefinitionForm
          account={account}
          allowNewDirs
          disabled={isBusy}
          includedPaths={includedPaths}
          onIncludedPathsChange={setIncludedPaths}
          onPendingPathDraftChange={setPendingPathDraft}
          onVisibilityChange={setVisibility}
          visibility={visibility}
        />

        {selection.error ? (
          <SliceNotice title="Could not load your home account" tone="error">
            {getErrorMessage(selection.error)}
          </SliceNotice>
        ) : null}

        {clientErrors.length > 0 ? (
          <SliceNotice title="Fix slice definition" tone="error">
            <ul className="list-disc space-y-1 pl-5">
              {clientErrors.map((error) => (
                <li className="break-all" key={error}>
                  {error}
                </li>
              ))}
            </ul>
          </SliceNotice>
        ) : null}

        {serverError ? (
          <SliceNotice title="Could not create slice" tone="error">
            {serverError}
          </SliceNotice>
        ) : null}

        <div className="flex flex-wrap items-center gap-3">
          <Button
            disabled={selection.isLoading || isBusy}
            size="md"
            type="submit"
            variant="primary"
          >
            {isBusy ? "Creating..." : "Create slice"}
          </Button>
          {account ? (
            <Link
              className={buttonClassName({ size: "md", variant: "secondary" })}
              params={{ account }}
              to="/accounts/$account"
            >
              Cancel
            </Link>
          ) : (
            <Link
              className={buttonClassName({ size: "md", variant: "secondary" })}
              to="/"
            >
              Cancel
            </Link>
          )}
        </div>
      </form>
    </section>
  );
}

function validateSliceName(value: string) {
  const name = value.trim();

  if (!name) {
    return "Slice name is required.";
  }

  if (name.length > 63) {
    return "Slice name must be 63 characters or fewer.";
  }

  if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(name)) {
    return "Use lowercase letters, digits, and hyphens; do not start or end with a hyphen.";
  }

  return "";
}
