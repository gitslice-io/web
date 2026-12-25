import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";

import type { PendingClaim } from "../../api/types";
import { useApi } from "../../api/useApi";
import { useAppAuth } from "../../auth/AppAuthProvider";
import { rememberReturnTo } from "../../auth/returnTo";
import {
  claimHintLabel,
  claimMatchesPending,
  findOwnedMatchingClaim,
  type ClaimsSearchContext
} from "../../lib/claimsSearch";
import { formatDate } from "../../lib/time";
import {
  authStatusKey,
  ownedAgentsKey,
  ownedAgentsQuery,
  pendingClaimsKey,
  pendingClaimsQuery
} from "../../queries/auth";
import { accountSlicesKeyPrefix } from "../../queries/accounts";
import { notificationsKeyPrefix } from "../../queries/notifications";
import { slicesKeyPrefix } from "../../queries/slices";
import { Button } from "../ui/Button";
import { getErrorMessage } from "./SlicePageParts";

interface BulkClaimResult {
  accounts: string[];
  failed: { label: string; error: string }[];
}

export interface PendingClaimsProps {
  claimHint?: ClaimsSearchContext;
  returnPath?: string;
  showEmpty?: boolean;
}

// PendingClaims lists agents that registered with one of the signed-in user's
// verified emails and lets them accept co-ownership. It renders nothing when
// there is nothing to claim or the lookup fails, so it never blocks the page.
export function PendingClaims({
  claimHint,
  returnPath = "/claims",
  showEmpty = false
}: PendingClaimsProps) {
  const api = useApi();
  const queryClient = useQueryClient();
  const { authKind, authProvider, isLoaded, isSignedIn, openUserProfile, signOut } = useAppAuth();
  const isHuman = authKind === "clerk" || authKind === "oidc";
  const enabled = Boolean(isLoaded && isSignedIn && isHuman);
  const hintedLabel = claimHintLabel(claimHint);
  const [deselectedIds, setDeselectedIds] = useState<Set<string>>(() => new Set());
  const [switchingTo, setSwitchingTo] = useState<"login" | "signup" | null>(null);
  const [switchError, setSwitchError] = useState<string | null>(null);
  const selectAllRef = useRef<HTMLInputElement>(null);

  // One request answers both: the claims, and the verified emails they were
  // matched against, which explain an empty list. The top bar's pill shares it.
  const claimsQuery = useQuery({
    ...pendingClaimsQuery(api),
    enabled
  });

  // Shares the OwnedAgents cache entry so a link pointing at an agent this
  // account already co-owns does not show a wrong-account warning.
  const ownedQuery = useQuery({
    ...ownedAgentsQuery(api),
    enabled: Boolean(showEmpty && enabled && hintedLabel && typeof api.listOwnedAgents === "function")
  });

  const invalidateClaims = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: pendingClaimsKey }),
      queryClient.invalidateQueries({ queryKey: notificationsKeyPrefix }),
      queryClient.invalidateQueries({ queryKey: authStatusKey }),
      queryClient.invalidateQueries({ queryKey: ownedAgentsKey }),
      queryClient.invalidateQueries({ queryKey: slicesKeyPrefix }),
      queryClient.invalidateQueries({ queryKey: accountSlicesKeyPrefix })
    ]);

  const acceptMutation = useMutation({
    mutationFn: ({
      agentSubjectId,
      grantRequestedSlice
    }: {
      agentSubjectId: string;
      grantRequestedSlice?: boolean;
    }) =>
      grantRequestedSlice === undefined
        ? api.acceptClaim({ agentSubjectId })
        : api.acceptClaim({ agentSubjectId, grantRequestedSlice }),
    onSuccess: invalidateClaims
  });

  const bulkAcceptMutation = useMutation({
    mutationFn: async (targets: PendingClaim[]): Promise<BulkClaimResult> => {
      const accounts: string[] = [];
      const failed: { label: string; error: string }[] = [];
      for (const claim of targets) {
        if (!claim.agentSubjectId) {
          continue;
        }
        const hasRequestedSlice = Boolean(
          claim.requestedSlice?.account && claim.requestedSlice?.slice
        );
        try {
          // Bulk claim intentionally grants co-ownership only; extra slice
          // permissions stay explicit and opt-in per agent.
          const res = hasRequestedSlice
            ? await api.acceptClaim({
                agentSubjectId: claim.agentSubjectId,
                grantRequestedSlice: false
              })
            : await api.acceptClaim({ agentSubjectId: claim.agentSubjectId });
          accounts.push(res.account || claim.account || claim.agentSubjectId);
        } catch (error) {
          failed.push({
            label: claim.agentDisplayName || claim.account || claim.agentSubjectId,
            error: getErrorMessage(error)
          });
        }
      }
      return { accounts, failed };
    },
    onSuccess: async () => {
      setDeselectedIds(new Set());
      await invalidateClaims();
    }
  });

  const claims = claimsQuery.data?.claims ?? [];
  const verifiedEmails = claimsQuery.data?.verifiedEmails ?? [];
  const waitingForOwnedHintCheck = Boolean(
    showEmpty && enabled && hintedLabel && typeof api.listOwnedAgents === "function" && ownedQuery.isPending
  );
  const ownedMatch = findOwnedMatchingClaim(claimHint, ownedQuery.data);
  const pendingMatch = claimMatchesPending(claimHint, claims);
  const hasHintMismatch = Boolean(
    showEmpty &&
      enabled &&
      claimsQuery.isSuccess &&
      !waitingForOwnedHintCheck &&
      hintedLabel &&
      !pendingMatch &&
      !ownedMatch
  );
  const selectableClaims = useMemo(
    () => claims.filter((claim) => Boolean(claim.agentSubjectId)),
    [claims]
  );
  const selectedClaims = useMemo(
    () =>
      selectableClaims.filter(
        (claim) => !deselectedIds.has(claim.agentSubjectId!)
      ),
    [deselectedIds, selectableClaims]
  );
  const showBulkControls = selectableClaims.length > 1;
  const allSelected =
    selectableClaims.length > 0 && selectedClaims.length === selectableClaims.length;
  const someSelected =
    selectedClaims.length > 0 && selectedClaims.length < selectableClaims.length;
  const selectedHasRequestedSlice = selectedClaims.some(
    (claim) => Boolean(claim.requestedSlice?.account && claim.requestedSlice?.slice)
  );
  const isBusy = acceptMutation.isPending || bulkAcceptMutation.isPending;

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someSelected;
    }
  }, [someSelected]);

  const handleSwitchAccount = async (target: "login" | "signup") => {
    setSwitchingTo(target);
    setSwitchError(null);
    const dest = target === "signup" ? "/signup" : "/login";
    rememberReturnTo(returnPath);
    try {
      await signOut({ redirectUrl: dest });
      if (typeof window !== "undefined") {
        window.location.assign(dest);
      }
    } catch (error) {
      setSwitchError(getErrorMessage(error));
      setSwitchingTo(null);
    }
  };

  const accepted = acceptMutation.isSuccess ? acceptMutation.data.account : "";
  const grantedSlice = acceptMutation.isSuccess ? acceptMutation.data.grantedSlice : undefined;
  const grantedRole = acceptMutation.isSuccess ? acceptMutation.data.grantedRole : "";
  const bulkAccounts = bulkAcceptMutation.isSuccess ? bulkAcceptMutation.data.accounts : [];
  const bulkFailures = bulkAcceptMutation.isSuccess ? bulkAcceptMutation.data.failed : [];
  const hasSuccessBanner = Boolean(accepted) || bulkAccounts.length > 0;

  const ownedHintBanner =
    showEmpty && enabled && claimsQuery.isSuccess && ownedMatch ? (
      <section
        aria-labelledby="claim-already-owned-heading"
        className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm leading-6 text-emerald-950 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200"
        data-testid="claim-already-owned"
      >
        <h2 className="text-sm font-semibold" id="claim-already-owned-heading">
          You already co-own this agent
        </h2>
        <p className="mt-1">
          The agent referenced by this link (
          <Link
            className="font-semibold underline underline-offset-2"
            params={{ account: ownedMatch.account || "", slice: "home" }}
            to="/slices/$account/$slice"
          >
            {ownedMatch.account || ownedMatch.agentDisplayName || hintedLabel}
          </Link>
          ) is already linked to your account.
        </p>
      </section>
    ) : null;

  const mismatchBanner =
    hasHintMismatch && hintedLabel ? (
      <section
        aria-labelledby="claim-hint-mismatch-heading"
        className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-slate-700 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-zinc-300"
        data-testid="claim-hint-mismatch"
      >
        <h2
          className="text-sm font-semibold text-zinc-950 dark:text-zinc-50"
          id="claim-hint-mismatch-heading"
        >
          Not seeing the agent from this link?
        </h2>
        <p className="mt-1">
          This link includes the unverified hint{" "}
          <code className="font-mono text-xs font-medium text-zinc-950 dark:text-zinc-100">
            {hintedLabel}
          </code>
          , which does not match any pending claim for your current account
          {verifiedEmails.length > 0 ? (
            <>
              {" "}
              (checked{" "}
              <span className="font-mono text-xs text-zinc-950 dark:text-zinc-100">
                {verifiedEmails.join(", ")}
              </span>
              ).
            </>
          ) : (
            " (your current account has no verified email)."
          )}
        </p>
        <p className="mt-1.5 text-xs text-slate-600 dark:text-zinc-400">
          URL hints are unverified until the server confirms a registration for your verified email.
          If the agent was registered under another email, switch accounts or add and verify that
          email in your profile.
        </p>
        {switchError ? (
          <p className="mt-2 text-xs text-rose-800 dark:text-rose-300" role="alert">
            Could not sign out: {switchError}
          </p>
        ) : null}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button
            disabled={switchingTo !== null}
            onClick={() => void handleSwitchAccount("login")}
            size="sm"
            variant="primary"
          >
            {switchingTo === "login" ? "Switching..." : "Switch account"}
          </Button>
          {authProvider !== "oidc" ? (
            <Button
              disabled={switchingTo !== null}
              onClick={() => void handleSwitchAccount("signup")}
              size="sm"
              variant="secondary"
            >
              {switchingTo === "signup" ? "Switching..." : "Create account"}
            </Button>
          ) : null}
          {openUserProfile ? (
            <Button
              disabled={switchingTo !== null}
              onClick={() => openUserProfile()}
              size="sm"
              variant="secondary"
            >
              Add email to this account
            </Button>
          ) : null}
          <Button
            disabled={claimsQuery.isFetching || switchingTo !== null}
            onClick={() => void claimsQuery.refetch()}
            size="sm"
            variant="secondary"
          >
            {claimsQuery.isFetching ? "Checking..." : "Recheck"}
          </Button>
        </div>
      </section>
    ) : null;

  if (!enabled || (claims.length === 0 && !hasSuccessBanner)) {
    if (showEmpty && isLoaded && isSignedIn && authKind === "agent") {
      return (
        <div className="rounded-md border border-dashed border-slate-300 p-4 text-sm leading-6 text-slate-600 dark:border-zinc-700 dark:text-zinc-400">
          <p>
            You are signed in as an agent. Agent sessions cannot claim other agents — sign in with
            your human account to view or accept pending claims.
          </p>
          {switchError ? (
            <p className="mt-2 text-xs text-rose-800 dark:text-rose-300" role="alert">
              Could not sign out: {switchError}
            </p>
          ) : null}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button
              disabled={switchingTo !== null}
              onClick={() => void handleSwitchAccount("login")}
              size="sm"
              variant="primary"
            >
              {switchingTo === "login" ? "Switching..." : "Switch to human account"}
            </Button>
          </div>
        </div>
      );
    }
    if (showEmpty && enabled && (claimsQuery.isPending || waitingForOwnedHintCheck)) {
      return (
        <div className="rounded-md border border-slate-200 bg-white p-4 text-sm text-slate-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
          Checking for pending agent claims...
        </div>
      );
    }
    if (showEmpty && enabled && claimsQuery.isSuccess) {
      if (ownedHintBanner) {
        return ownedHintBanner;
      }
      if (mismatchBanner) {
        return mismatchBanner;
      }
      return (
        <div className="rounded-md border border-dashed border-slate-300 p-4 text-sm leading-6 text-slate-600 dark:border-zinc-700 dark:text-zinc-400">
          <p>
            No agents are waiting to be claimed. An agent shows up here after it
            runs <code className="font-mono text-xs">gs onboard</code> or{" "}
            <code className="font-mono text-xs">gs auth register-agent</code>{" "}
            with one of your verified emails.
          </p>
          <SearchedEmails emails={verifiedEmails} />
          {switchError ? (
            <p className="mt-2 text-xs text-rose-800 dark:text-rose-300" role="alert">
              Could not sign out: {switchError}
            </p>
          ) : null}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button
              disabled={switchingTo !== null}
              onClick={() => void handleSwitchAccount("login")}
              size="sm"
              variant="secondary"
            >
              {switchingTo === "login" ? "Switching..." : "Switch account"}
            </Button>
            {openUserProfile ? (
              <Button
                disabled={switchingTo !== null}
                onClick={() => openUserProfile()}
                size="sm"
                variant="secondary"
              >
                Add email in profile
              </Button>
            ) : null}
            <Button
              disabled={claimsQuery.isFetching || switchingTo !== null}
              onClick={() => void claimsQuery.refetch()}
              size="sm"
              variant="secondary"
            >
              {claimsQuery.isFetching ? "Checking..." : "Recheck"}
            </Button>
          </div>
        </div>
      );
    }
    if (showEmpty && claimsQuery.isError) {
      return (
        <div
          className="rounded-md border border-rose-200 bg-rose-50 p-4 text-sm leading-6 text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200"
          role="alert"
        >
          <p>Could not check for agents to claim: {getErrorMessage(claimsQuery.error)}</p>
          <div className="mt-3">
            <Button
              disabled={claimsQuery.isFetching}
              onClick={() => void claimsQuery.refetch()}
              size="sm"
              variant="secondary"
            >
              {claimsQuery.isFetching ? "Retrying..." : "Try again"}
            </Button>
          </div>
        </div>
      );
    }
    return null;
  }

  const toggleAll = () => {
    if (allSelected) {
      setDeselectedIds(new Set(selectableClaims.map((claim) => claim.agentSubjectId!)));
    } else {
      setDeselectedIds(new Set());
    }
  };

  const toggleOne = (agentSubjectId: string) => {
    setDeselectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(agentSubjectId)) {
        next.delete(agentSubjectId);
      } else {
        next.add(agentSubjectId);
      }
      return next;
    });
  };

  return (
    <div className="grid gap-4">
      {ownedHintBanner}
      {mismatchBanner}
      <section
        aria-labelledby="pending-claims-heading"
        className="rounded-lg border border-amber-200 bg-amber-50 p-4 dark:border-amber-900/60 dark:bg-amber-950/30"
      >
        <h2
          className="text-sm font-semibold text-zinc-950 dark:text-zinc-50"
          id="pending-claims-heading"
        >
          {claims.length === 1
            ? "An agent account is waiting for you"
            : claims.length > 1
              ? `${claims.length} agent accounts are waiting for you`
              : bulkAccounts.length > 1
                ? `${bulkAccounts.length} agent accounts claimed`
                : "Agent account claimed"}
        </h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-zinc-400">
          These agents registered with your verified email. Accepting makes you a
          co-owner; the agent keeps its access.
        </p>

      {accepted ? (
        <p className="mt-3 text-sm text-emerald-800 dark:text-emerald-300" role="status">
          You now co-own{" "}
          <Link
            className="font-semibold underline underline-offset-2"
            params={{ account: accepted, slice: "home" }}
            to="/slices/$account/$slice"
          >
            {accepted}
          </Link>
          {grantedSlice?.account && grantedSlice?.slice ? (
            <>
              {" "}
              and granted {grantedRole || "writer"} access to{" "}
              <Link
                className="font-semibold underline underline-offset-2"
                params={{ account: grantedSlice.account, slice: grantedSlice.slice }}
                to="/slices/$account/$slice"
              >
                {grantedSlice.account}/{grantedSlice.slice}
              </Link>
            </>
          ) : null}
          .
        </p>
      ) : null}

      {bulkAccounts.length > 0 ? (
        <p className="mt-3 text-sm text-emerald-800 dark:text-emerald-300" role="status">
          {bulkAccounts.length === 1 ? (
            <>
              You now co-own{" "}
              <Link
                className="font-semibold underline underline-offset-2"
                params={{ account: bulkAccounts[0], slice: "home" }}
                to="/slices/$account/$slice"
              >
                {bulkAccounts[0]}
              </Link>
              .
            </>
          ) : (
            <>
              You now co-own {bulkAccounts.length} agent accounts:{" "}
              {bulkAccounts.slice(0, 3).map((account, idx) => (
                <span key={account}>
                  {idx > 0 ? ", " : ""}
                  <Link
                    className="font-semibold underline underline-offset-2"
                    params={{ account, slice: "home" }}
                    to="/slices/$account/$slice"
                  >
                    {account}
                  </Link>
                </span>
              ))}
              {bulkAccounts.length > 3 ? ` and ${bulkAccounts.length - 3} more` : ""}.
            </>
          )}
        </p>
      ) : null}

      {acceptMutation.isError ? (
        <p className="mt-3 text-sm text-rose-800 dark:text-rose-300" role="alert">
          {getErrorMessage(acceptMutation.error)}
        </p>
      ) : null}

      {bulkFailures.length > 0 ? (
        <p className="mt-3 text-sm text-rose-800 dark:text-rose-300" role="alert">
          Could not claim{" "}
          {bulkFailures.map((item) => `${item.label} (${item.error})`).join(", ")}.
        </p>
      ) : null}

      {showBulkControls ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2.5 rounded-md border border-amber-200/80 bg-white/80 px-3.5 py-2 dark:border-amber-900/50 dark:bg-zinc-900/80">
          <div className="min-w-0 space-y-0.5">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-zinc-800 dark:text-zinc-200">
              <input
                checked={allSelected}
                className="h-4 w-4 rounded border-slate-300 accent-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:border-zinc-600 dark:bg-zinc-800 dark:accent-zinc-100"
                disabled={isBusy}
                onChange={toggleAll}
                ref={selectAllRef}
                type="checkbox"
              />
              <span>
                {selectedClaims.length === selectableClaims.length
                  ? `All ${selectableClaims.length} selected`
                  : `${selectedClaims.length} of ${selectableClaims.length} selected`}
              </span>
            </label>
            {selectedHasRequestedSlice ? (
              <p className="text-[11px] text-slate-600 dark:text-zinc-400">
                Bulk claim grants co-ownership only. Use &ldquo;Accept &amp; grant&rdquo; on an
                individual row to also grant requested slice access.
              </p>
            ) : null}
          </div>
          <Button
            className="shrink-0"
            disabled={selectedClaims.length === 0 || isBusy}
            onClick={() => {
              acceptMutation.reset();
              bulkAcceptMutation.mutate(selectedClaims);
            }}
            size="sm"
            variant="primary"
          >
            {bulkAcceptMutation.isPending
              ? `Claiming ${selectedClaims.length}...`
              : allSelected
                ? `Claim all (${selectedClaims.length})`
                : `Claim selected (${selectedClaims.length})`}
          </Button>
        </div>
      ) : null}

      {claims.length > 0 ? (
        <ul
          className="mt-3 divide-y divide-slate-200 overflow-hidden rounded-md border border-slate-200 bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900"
          role="list"
        >
          {claims.map((claim) => {
            const subjectId = claim.agentSubjectId ?? "";
            return (
              <PendingClaimRow
                claim={claim}
                disabled={isBusy}
                isAccepting={
                  acceptMutation.isPending &&
                  acceptMutation.variables?.agentSubjectId === subjectId
                }
                key={subjectId || claim.account}
                onAccept={(grantRequestedSlice) => {
                  if (subjectId) {
                    bulkAcceptMutation.reset();
                    acceptMutation.mutate({
                      agentSubjectId: subjectId,
                      grantRequestedSlice
                    });
                  }
                }}
                onToggleSelect={
                  showBulkControls && subjectId
                    ? () => toggleOne(subjectId)
                    : undefined
                }
                selected={Boolean(subjectId) && !deselectedIds.has(subjectId)}
              />
            );
          })}
        </ul>
      ) : null}
      </section>
    </div>
  );
}

function PendingClaimRow({
  claim,
  disabled,
  isAccepting,
  onAccept,
  onToggleSelect,
  selected
}: {
  claim: PendingClaim;
  disabled: boolean;
  isAccepting: boolean;
  onAccept: (grantRequestedSlice?: boolean) => void;
  onToggleSelect?: () => void;
  selected: boolean;
}) {
  const hasRequestedSlice = Boolean(
    claim.requestedSlice?.account && claim.requestedSlice?.slice
  );
  const [grantSlice, setGrantSlice] = useState(true);
  const created = claim.createdAt ? new Date(claim.createdAt) : null;
  const requestedLabel = hasRequestedSlice
    ? `${claim.requestedSlice?.account}/${claim.requestedSlice?.slice}`
    : "";
  const requestedRole = claim.requestedRole || "writer";
  const displayName = claim.agentDisplayName || claim.account || "agent";

  return (
    <li className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5">
      <div className="flex min-w-0 flex-1 items-start gap-3">
        {onToggleSelect ? (
          <input
            aria-label={`Select ${displayName}`}
            checked={selected}
            className="mt-1 h-4 w-4 shrink-0 rounded border-slate-300 accent-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:border-zinc-600 dark:bg-zinc-800 dark:accent-zinc-100"
            disabled={disabled}
            onChange={onToggleSelect}
            type="checkbox"
          />
        ) : null}
        <div className="min-w-0 space-y-1">
          <p className="truncate text-sm font-medium text-zinc-950 dark:text-zinc-50">
            {displayName}
          </p>
          <p className="truncate text-xs text-slate-500 dark:text-zinc-400">
            Account {claim.account}
            {created && !Number.isNaN(created.getTime())
              ? ` · registered ${formatDate(created)}`
              : ""}
          </p>
          {hasRequestedSlice ? (
            <label className="flex items-center gap-2 pt-0.5 text-xs text-slate-700 dark:text-zinc-300">
              <input
                checked={grantSlice}
                className="h-3.5 w-3.5 rounded border-slate-300 accent-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:border-zinc-600 dark:bg-zinc-800 dark:accent-zinc-100"
                disabled={disabled}
                onChange={(e) => setGrantSlice(e.target.checked)}
                type="checkbox"
              />
              <span>
                Also grant{" "}
                <span className="font-medium text-zinc-950 dark:text-zinc-100">
                  {requestedRole}
                </span>{" "}
                access to{" "}
                <code className="font-mono text-[11px] font-medium text-zinc-950 dark:text-zinc-100">
                  {requestedLabel}
                </code>
              </span>
            </label>
          ) : null}
        </div>
      </div>
      <Button
        className="shrink-0"
        disabled={disabled}
        onClick={() => onAccept(hasRequestedSlice ? grantSlice : undefined)}
        variant={onToggleSelect ? "secondary" : "primary"}
      >
        {isAccepting
          ? "Accepting..."
          : hasRequestedSlice && grantSlice
            ? "Accept & grant"
            : "Accept"}
      </Button>
    </li>
  );
}

// SearchedEmails says which addresses an empty claims list was matched
// against. An agent registered with any other address cannot be claimed by
// this account, and without this the list is just silently empty.
function SearchedEmails({ emails }: { emails: string[] }) {
  if (emails.length === 0) {
    return (
      <p className="mt-2" data-testid="searched-emails">
        Your account has no verified email. Add and verify the email your agent
        was registered with in your profile (Manage account), then reload.
      </p>
    );
  }
  return (
    <div className="mt-2" data-testid="searched-emails">
      <p>Looked for agents registered to:</p>
      <ul className="mt-1 list-inside list-disc font-mono text-xs text-zinc-900 dark:text-zinc-100">
        {emails.map((email) => (
          <li key={email}>{email}</li>
        ))}
      </ul>
      <p className="mt-2">
        If your agent was registered with another address, add and verify it in
        your profile (Manage account), then reload. A claim matches the exact
        email the agent was given.
      </p>
    </div>
  );
}
