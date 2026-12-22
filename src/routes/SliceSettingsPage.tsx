import { useQuery } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";

import { useApi } from "../api/useApi";
import { SliceTabHeader } from "../components/slices/SliceTabHeader";
import { SliceConfigFilesPanel } from "../components/slices/SliceConfigFilesPanel";
import { SliceMembersPanel } from "../components/slices/SliceMembersPanel";
import {
  SliceLoadingBlock,
  SliceNotice,
  SlicePageHeader,
  getErrorMessage,
  sliceDisplayName
} from "../components/slices/SlicePageParts";
import { SliceVisibilityPanel } from "../components/slices/SliceVisibilityPanel";
import { useSlicePermissions } from "../lib/permissions";
import { toSliceRouteParams } from "../lib/sliceRoutes";
import { sliceRefQuery } from "../queries/slices";

export function SliceSettingsPage() {
  const api = useApi();
  const params = useParams({ from: "/app/slices/$account/$slice/settings" });
  const routeAccount = params.account ?? "";
  const routeSlice = params.slice ?? "";
  const routeSliceRef =
    routeAccount && routeSlice
      ? { account: routeAccount, slice: routeSlice }
      : undefined;

  const sliceQuery = useQuery({
    ...sliceRefQuery(api, routeAccount, routeSlice),
    enabled: Boolean(routeSliceRef)
  });

  const slice = sliceQuery.data;
  const slicePermissions = useSlicePermissions(slice ?? routeSliceRef);
  const sliceRouteParams = toSliceRouteParams(slice?.ref ?? routeSliceRef);
  const sliceRouteKey = sliceRouteParams
    ? `${sliceRouteParams.account}/${sliceRouteParams.slice}`
    : `${routeAccount}/${routeSlice}`;

  if (sliceQuery.isLoading) {
    return (
      <section className="mx-auto w-full max-w-[100rem]">
        <SliceTabHeader
          account={routeAccount}
          active="settings"
          showSettings
          slice={routeSlice}
          sliceRef={routeSliceRef}
        />
        <SliceLoadingBlock />
      </section>
    );
  }

  if (sliceQuery.isError) {
    return (
      <section className="mx-auto w-full max-w-[100rem]">
        <SlicePageHeader title="Slice Settings" />
        <div className="mt-8">
          <SliceNotice title="Could not load slice" tone="error">
            {getErrorMessage(sliceQuery.error)}
          </SliceNotice>
        </div>
      </section>
    );
  }

  if (!slice) {
    return (
      <section className="mx-auto w-full max-w-[100rem]">
        <SlicePageHeader title="Slice Settings" />
        <div className="mt-8">
          <SliceNotice title="Slice not found">
            No slice was returned for {sliceRouteKey || "unknown"}.
          </SliceNotice>
        </div>
      </section>
    );
  }

  const sliceLabel = sliceDisplayName(slice);
  // Slice admins manage slice members; account owners and admins manage
  // control-plane visibility, secrets, and mirror sync operations.
  const settingsSlice = slice.ref ?? routeSliceRef;
  const canManageMembers = Boolean(settingsSlice) && slicePermissions.canAdmin;
  const canManageAccountSettings = Boolean(settingsSlice) && slicePermissions.isAccountAdmin;

  return (
    <section className="mx-auto w-full max-w-[100rem]">
      <h1 className="sr-only">{`Slice Settings: ${sliceLabel}`}</h1>
      <SliceTabHeader
        account={sliceRouteParams?.account ?? routeAccount}
        active="settings"
        fallbackLabel={sliceLabel}
        showSettings
        slice={sliceRouteParams?.slice ?? routeSlice}
        sliceRef={settingsSlice}
      />

      <div className="mt-1 space-y-8">
        <SliceVisibilityPanel
          canEdit={canManageAccountSettings}
          isReloading={sliceQuery.isFetching}
          key={sliceRouteKey}
          onReload={() => {
            void sliceQuery.refetch();
          }}
          routeAccount={routeAccount}
          routeSlice={routeSlice}
          slice={slice}
        />

        <SliceConfigFilesPanel
          canManageAccountSettings={canManageAccountSettings}
          key={sliceRouteKey}
          routeAccount={routeAccount}
          routeSlice={routeSlice}
          slice={slice}
        />

        {canManageMembers && settingsSlice ? (
          <SliceMembersPanel key={sliceRouteKey} slice={settingsSlice} />
        ) : null}
      </div>
    </section>
  );
}
