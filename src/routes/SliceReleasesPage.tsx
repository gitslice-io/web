import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { Suspense, lazy, useEffect, useMemo, useState } from "react";

import { useApi } from "../api/useApi";
import { useAppAuth } from "../auth/AppAuthProvider";
import { Breadcrumb } from "../components/Breadcrumb";
import { PageHeader } from "../components/PageHeader";
import { SliceNavBar } from "../components/slices/SliceNavBar";
import {
  SliceLoadingBlock,
  SliceNotice,
  getErrorMessage
} from "../components/slices/SlicePageParts";
import { Button } from "../components/ui/Button";
import { useSlicePermissions } from "../lib/permissions";
import { sliceBreadcrumbItems } from "../lib/sliceRoutes";
import { releasesListQuery, releasesSliceKeyPrefix } from "../queries/releases";
import { sliceRefQuery } from "../queries/slices";
import { sliceTagsKey, sliceTagsQuery } from "../queries/tags";
import { useSelection } from "../state/selection";
import { ReleaseCard } from "./slice-releases/ReleaseCard";
import { ReleasesViewSwitch, type ReleasesView } from "./slice-releases/ReleasesViewSwitch";

const LazyTagsListContent = lazy(() =>
  import("./slice-detail/tags/TagsListContent").then((mod) => ({
    default: mod.TagsListContent
  }))
);
const LazyReleaseComposerForm = lazy(() =>
  import("./slice-releases/ReleaseComposerForm").then((mod) => ({
    default: mod.ReleaseComposerForm
  }))
);
const LazyTagComposerForm = lazy(() =>
  import("./slice-releases/TagComposerForm").then((mod) => ({
    default: mod.TagComposerForm
  }))
);

export function SliceReleasesPage() {
  const api = useApi();
  const queryClient = useQueryClient();
  const navigate = useNavigate({ from: "/slices/$account/$slice/releases" });
  const { getToken, isLoaded, isSignedIn } = useAppAuth();
  const { accounts: viewerAccounts } = useSelection();
  const params = useParams({ from: "/publicApp/slices/$account/$slice/releases" });
  const search = useSearch({ from: "/publicApp/slices/$account/$slice/releases" });
  const account = params.account ?? "";
  const slice = params.slice ?? "";
  const sliceRef = useMemo(() => ({ account, slice }), [account, slice]);
  const sliceRouteKey = `${account}/${slice}`;

  const view: ReleasesView = search.view === "tags" ? "tags" : "releases";
  const [composerOpen, setComposerOpen] = useState(false);
  const [tagComposerOpen, setTagComposerOpen] = useState(false);

  useEffect(() => {
    setComposerOpen(false);
    setTagComposerOpen(false);
  }, [sliceRouteKey]);

  const sliceQ = useQuery({
    ...sliceRefQuery(api, account, slice),
    enabled: Boolean(isLoaded && account && slice)
  });
  const sliceId = sliceQ.data?.id ?? "";
  const slicePermissions = useSlicePermissions(sliceQ.data ?? sliceRef);
  const canRelease = Boolean(isSignedIn && (slicePermissions.canWrite || slicePermissions.canAdmin));

  const releasesQ = useQuery({
    ...releasesListQuery(api, sliceRef, canRelease),
    // Wait for slice permissions when signed in so writers issue one
    // listReleases(includeDrafts: true) request instead of firing twice.
    enabled: Boolean(isLoaded && account && slice && (!isSignedIn || !sliceQ.isPending)),
    placeholderData: (previousData, previousQuery) =>
      previousQuery?.queryKey[1] === account && previousQuery?.queryKey[2] === slice
        ? previousData
        : undefined
  });

  const tagsQ = useQuery({
    ...sliceTagsQuery(api, sliceId || sliceRouteKey, sliceRef),
    enabled: Boolean(isLoaded && account && slice && view === "tags")
  });

  const invalidateReleases = async () => {
    await queryClient.invalidateQueries({ queryKey: releasesSliceKeyPrefix(account, slice) });
  };

  const invalidateTags = async () => {
    await queryClient.invalidateQueries({
      queryKey: sliceTagsKey(sliceId || sliceRouteKey, sliceRef)
    });
  };

  const releases = releasesQ.data ?? [];
  const tags = tagsQ.data?.tags ?? [];
  const latestPublishedId = useMemo(
    () => releases.find((r) => !r.draft && !r.prerelease)?.id ?? "",
    [releases]
  );
  const sliceCrumbs = sliceBreadcrumbItems(sliceRef, viewerAccounts);

  const handleSelectView = (nextView: ReleasesView) => {
    if (nextView === "releases") {
      setTagComposerOpen(false);
    } else {
      setComposerOpen(false);
    }
    void navigate({
      params: { account, slice },
      replace: false,
      resetScroll: false,
      search: nextView === "tags" ? { view: "tags" } : {},
      to: "/slices/$account/$slice/releases"
    });
  };

  return (
    <section className="mx-auto w-full max-w-[100rem]">
      <h1 className="sr-only">
        {account}/{slice} Releases &amp; Tags
      </h1>
      <PageHeader
        breadcrumb={
          <Breadcrumb
            items={[
              { label: "Home", to: "/" },
              ...sliceCrumbs
            ]}
          />
        }
        layout="tabs"
        primaryAction={
          canRelease ? (
            view === "releases" ? (
              <Button
                onClick={() => setComposerOpen((prev) => !prev)}
                size="sm"
                variant="primary"
              >
                {composerOpen ? "Close form" : "Draft a release"}
              </Button>
            ) : (
              <Button
                onClick={() => setTagComposerOpen((prev) => !prev)}
                size="sm"
                variant="primary"
              >
                {tagComposerOpen ? "Close form" : "New tag"}
              </Button>
            )
          ) : undefined
        }
      />

      <SliceNavBar
        account={account}
        active="releases"
        showSettings={slicePermissions.canAdmin}
        slice={slice}
      />

      <ReleasesViewSwitch
        onSelectView={handleSelectView}
        releasesCount={releasesQ.data ? releases.length : undefined}
        tagsCount={tagsQ.data ? tags.length : undefined}
        view={view}
      />

      {view === "releases" ? (
        <>
          {composerOpen ? (
            <Suspense fallback={<SliceLoadingBlock />}>
              <LazyReleaseComposerForm
                key={sliceRouteKey}
                onCancel={() => setComposerOpen(false)}
                onCreated={async () => {
                  setComposerOpen(false);
                  await invalidateReleases();
                }}
                sliceRef={sliceRef}
              />
            </Suspense>
          ) : null}

          {!isLoaded || releasesQ.isPending ? (
            <SliceLoadingBlock />
          ) : releasesQ.isError ? (
            <SliceNotice title="Could not load releases" tone="error">
              {getErrorMessage(releasesQ.error)}
            </SliceNotice>
          ) : releases.length === 0 ? (
            <SliceNotice title="No releases published yet.">
              Package versioned release notes and downloadable binaries with SHA-256 checksums directly on this slice.
            </SliceNotice>
          ) : (
            <div className="space-y-4">
              {releases.map((release) => (
                <ReleaseCard
                  account={account}
                  canRelease={canRelease}
                  getToken={isLoaded && isSignedIn ? getToken : undefined}
                  isLatest={release.id === latestPublishedId}
                  key={release.id || release.tagName}
                  onChanged={invalidateReleases}
                  release={release}
                  slice={slice}
                />
              ))}
            </div>
          )}
        </>
      ) : (
        <Suspense fallback={<SliceLoadingBlock />}>
          {tagComposerOpen && canRelease ? (
            <LazyTagComposerForm
              key={sliceRouteKey}
              onCancel={() => setTagComposerOpen(false)}
              onCreated={async () => {
                setTagComposerOpen(false);
                await invalidateTags();
              }}
              sliceRef={sliceRef}
            />
          ) : null}

          <LazyTagsListContent
            canCreate={canRelease}
            errorMessage={tagsQ.isError ? getErrorMessage(tagsQ.error) : undefined}
            isError={tagsQ.isError}
            isPending={!isLoaded || tagsQ.isPending}
            sliceId={sliceId || sliceRouteKey}
            sliceLabel={sliceRouteKey}
            sliceRef={sliceRef}
            tags={tags}
            variant="page"
          />
        </Suspense>
      )}
    </section>
  );
}
