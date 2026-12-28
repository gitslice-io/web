import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";

import { accountHomeIsProfile, kindLabel } from "../lib/accounts";
import { PageHeader } from "../components/PageHeader";
import { PendingClaims } from "../components/slices/PendingClaims";
import { PendingInvitations } from "../components/slices/PendingInvitations";
import { SlicesList } from "../components/slices/SlicesList";
import { SharedSlices } from "../components/slices/SharedSlices";
import { WorkInboxPanel } from "../components/slices/WorkInboxPanel";
import { buttonClassName } from "../components/ui/Button";
import { PageContainer } from "../components/ui/PageContainer";
import { useSelection } from "../state/selection";

export function HomePage() {
  const navigate = useNavigate();
  const { activeAccount, activeMembership } = useSelection();
  const personal = (activeMembership?.kind ?? "personal") === "personal";
  // An organization's or agent's Home is its profile page, so each account has
  // one page (old links and the Home button land there too).
  const showProfile = Boolean(activeAccount) && accountHomeIsProfile(activeMembership?.kind ?? "personal");
  useEffect(() => {
    if (showProfile) {
      void navigate({ to: "/accounts/$account", params: { account: activeAccount }, replace: true });
    }
  }, [showProfile, activeAccount, navigate]);

  if (showProfile) {
    return null;
  }

  return (
    <PageContainer size="wide">
      <PageHeader
        primaryAction={
          personal && activeAccount ? (
            <div className="flex flex-wrap items-center gap-2">
              <Link
                className={buttonClassName({ className: "md:hidden", size: "sm", variant: "secondary" })}
                to="/connect/github"
              >
                Connect GitHub
              </Link>
              <Link
                className={buttonClassName({ size: "sm", variant: "secondary" })}
                params={{ account: activeAccount }}
                to="/accounts/$account"
              >
                Manage account
              </Link>
            </div>
          ) : undefined
        }
        title={
          <h1 className="truncate text-base font-semibold tracking-tight text-zinc-950 dark:text-zinc-50 sm:text-lg">
            {personal || !activeAccount ? "Home" : `${activeAccount} · ${kindLabel(activeMembership?.kind ?? "")}`}
          </h1>
        }
      />
      <div className="mt-2 grid grid-cols-[minmax(0,1fr)] gap-6">
        <PendingInvitations />
        {personal ? <PendingClaims /> : null}
        <WorkInboxPanel />
        <SlicesList />
        {personal ? <SharedSlices /> : null}
      </div>
    </PageContainer>
  );
}
