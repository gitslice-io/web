import type { ReactNode } from "react";

import type { SliceRef } from "../../api/types";
import { sliceBreadcrumbItems, type Crumb } from "../../lib/sliceRoutes";
import { useSelection } from "../../state/selection";
import { Breadcrumb } from "../Breadcrumb";
import { PageHeader } from "../PageHeader";
import { SliceNavBar, type SliceNavTab } from "./SliceNavBar";

export interface SliceTabHeaderProps {
  account: string;
  slice: string;
  active: SliceNavTab;
  sliceRef?: SliceRef | null;
  fallbackLabel?: string;
  extraCrumbs?: Crumb[];
  primaryAction?: ReactNode;
  showSettings?: boolean;
  headerClassName?: string;
  navClassName?: string;
}

/**
 * Shared fixed-height header + tab bar for every slice detail tab
 * (Code, Changesets, Issues, Releases, Automations, Access, Settings).
 *
 * Keeping all tabs on this single header guarantees identical breadcrumbs
 * (`Home › @account › slice`) and zero vertical/horizontal layout shift when
 * switching between tabs or across loading states.
 */
export function SliceTabHeader({
  account,
  slice,
  active,
  sliceRef,
  fallbackLabel,
  extraCrumbs,
  primaryAction,
  showSettings = false,
  headerClassName,
  navClassName
}: SliceTabHeaderProps) {
  const { accounts: viewerAccounts } = useSelection();
  const ref = sliceRef ?? (account && slice ? { account, slice } : undefined);
  const sliceCrumbs = sliceBreadcrumbItems(ref, viewerAccounts);
  const label = fallbackLabel || (account && slice ? `${account}/${slice}` : "");
  const items: Crumb[] = [
    { label: "Home", to: "/" },
    ...(sliceCrumbs.length > 0 ? sliceCrumbs : label ? [{ label }] : []),
    ...(extraCrumbs ?? [])
  ];

  return (
    <>
      <PageHeader
        breadcrumb={<Breadcrumb items={items} />}
        className={headerClassName}
        layout="tabs"
        primaryAction={primaryAction}
      />
      <SliceNavBar
        account={account}
        active={active}
        className={navClassName}
        showSettings={showSettings}
        slice={slice}
      />
    </>
  );
}
