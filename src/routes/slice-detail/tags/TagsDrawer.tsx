import { useQuery } from "@tanstack/react-query";

import type { SliceRef } from "../../../api/types";
import type { ApiClient } from "../../../api/useApi";
import { Drawer } from "../../../components/ui/Drawer";
import { sliceTagsQuery } from "../../../queries/tags";
import { TagsListContent } from "./TagsListContent";

export interface TagsDrawerProps {
  api: ApiClient;
  onClose(): void;
  open: boolean;
  sliceId: string;
  sliceLabel: string;
  sliceRef: SliceRef | undefined;
}

export function TagsDrawer({
  api,
  onClose,
  open,
  sliceId,
  sliceLabel,
  sliceRef,
}: TagsDrawerProps) {
  const tagsQuery = useQuery({
    ...sliceTagsQuery(api, sliceId, sliceRef),
    enabled: Boolean(open && sliceRef?.account && sliceRef?.slice),
  });
  // The server lists them newest first.
  const tags = tagsQuery.data?.tags ?? [];

  return (
    <Drawer
      badge={
        tags.length > 0 ? (
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium tabular-nums text-slate-600 dark:bg-zinc-800 dark:text-zinc-400">
            {tags.length}
          </span>
        ) : null
      }
      closeLabel="Close tags"
      onClose={onClose}
      open={open}
      size="md"
      subtitle={
        <p className="truncate text-xs text-slate-500 dark:text-zinc-400">
          {sliceLabel}
        </p>
      }
      title="Tags"
    >
      <TagsListContent
        errorMessage={tagsQuery.error?.message}
        isError={tagsQuery.isError}
        isPending={Boolean(open && tagsQuery.isPending)}
        sliceId={sliceId}
        sliceLabel={sliceLabel}
        sliceRef={sliceRef}
        tags={tags}
        variant="drawer"
      />
    </Drawer>
  );
}
