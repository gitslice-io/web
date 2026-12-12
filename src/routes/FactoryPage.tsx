import { Link, useParams } from "@tanstack/react-router";

import { FactoryControlRoom } from "../components/factory/FactoryControlRoom";
import { SliceNotice } from "../components/slices/SlicePageParts";
import { canAdmin, canWrite, membershipFor } from "../lib/accounts";
import { useSelection } from "../state/selection";

// Standalone Factory Control Room route (/accounts/$account/factory).
export function FactoryPage() {
  const params = useParams({ strict: false }) as { account?: string };
  const account = params.account ?? "";
  const { memberships } = useSelection();
  const membership = membershipFor(memberships, account);

  if (!account) {
    return (
      <section className="mx-auto w-full max-w-[100rem]">
        <SliceNotice title="Missing account">Specify an account to open the Factory Control Room.</SliceNotice>
      </section>
    );
  }

  return (
    <section className="mx-auto w-full max-w-[100rem]">
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <nav aria-label="Breadcrumb" className="text-xs text-slate-500 dark:text-zinc-400">
            <Link
              className="hover:text-zinc-950 hover:underline dark:hover:text-zinc-50"
              params={{ account }}
              to="/accounts/$account"
            >
              @{account}
            </Link>
            <span aria-hidden="true" className="mx-1.5">/</span>
            <span className="text-zinc-900 dark:text-zinc-100">Factory</span>
          </nav>
          <h1 className="mt-1 text-xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
            Factory Control Room
          </h1>
          <p className="mt-0.5 text-sm text-slate-600 dark:text-zinc-400">
            Monitor autonomous agent runs, resolve Human-in-the-Loop decisions, inspect BYOA runners, and engage the emergency kill-switch for{" "}
            <span className="font-mono">@{account}</span>.
          </p>
        </div>
      </header>

      <FactoryControlRoom
        account={account}
        canAdmin={canAdmin(membership)}
        canWrite={canWrite(membership)}
      />
    </section>
  );
}
