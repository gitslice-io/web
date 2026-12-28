import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import type { Slice } from "../../api/types";
import { useApi } from "../../api/useApi";
import { sliceRefKey } from "../../queries/slices";
import { Button } from "../ui/Button";
import { Textarea } from "../ui/Textarea";
import { SliceNotice, SlicePanel, getErrorMessage } from "./SlicePageParts";

// The server's limit (service.maxSliceDescriptionRunes).
export const MAX_SLICE_DESCRIPTION = 500;

/**
 * Edits a slice's description: a short note on its page, such as what it
 * holds or which project it mirrors. It saves on its own, apart from the
 * slice definition, because it is not part of the definition.
 */
export function SliceDescriptionPanel({ slice }: { slice: Slice }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const saved = slice.description ?? "";
  const [draft, setDraft] = useState(saved);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    setDraft(saved);
  }, [saved]);

  const mutation = useMutation({
    mutationFn: (description: string) =>
      api.setSliceDescription({ description, slice: slice.ref }),
    onMutate: () => setMessage(null),
    onSuccess: async (updated) => {
      setMessage(updated.description ? "Description saved." : "Description cleared.");
      await queryClient.invalidateQueries({
        queryKey: sliceRefKey(slice.ref?.account ?? "", slice.ref?.slice ?? "")
      });
    }
  });

  const length = [...draft.trim()].length;
  const tooLong = length > MAX_SLICE_DESCRIPTION;
  const unchanged = draft.trim() === saved;

  return (
    <SlicePanel>
      <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">Description</h2>
      <p className="mt-1 text-sm leading-6 text-slate-600 dark:text-zinc-400">
        Shown on the slice&apos;s page: what it holds, or which project it mirrors and who to credit.
      </p>
      <label className="mt-3 grid gap-1.5 text-sm font-medium text-zinc-800 dark:text-zinc-200">
        <span className="sr-only">Description</span>
        <Textarea
          aria-label="Description"
          className="min-h-24 w-full"
          disabled={mutation.isPending}
          invalid={tooLong}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="A mirror of example/project by its authors. File issues upstream."
          value={draft}
        />
      </label>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button
          disabled={mutation.isPending || tooLong || unchanged || !slice.ref}
          onClick={() => mutation.mutate(draft.trim())}
          size="md"
          variant="primary"
        >
          {mutation.isPending ? "Saving..." : "Save description"}
        </Button>
        <span className={tooLong ? "text-xs tabular-nums text-rose-700 dark:text-rose-400" : "text-xs tabular-nums text-slate-500 dark:text-zinc-400"}>
          {length}/{MAX_SLICE_DESCRIPTION}
        </span>
      </div>
      {mutation.error ? (
        <div className="mt-3">
          <SliceNotice title="Could not save the description" tone="error">
            {getErrorMessage(mutation.error)}
          </SliceNotice>
        </div>
      ) : null}
      {message ? (
        <div className="mt-3">
          <SliceNotice title={message} tone="success">
            The slice&apos;s page shows it now.
          </SliceNotice>
        </div>
      ) : null}
    </SlicePanel>
  );
}

const URL_PATTERN = /(https?:\/\/[^\s<>"')]+)/g;

/** A slice's description as text, with its web addresses as links. */
export function SliceDescription({ text, className }: { text: string; className?: string }) {
  const parts = text.split(URL_PATTERN);
  return (
    <p className={className}>
      {parts.map((part, index) =>
        index % 2 === 1 ? (
          <a
            className="underline decoration-slate-400 underline-offset-2 hover:text-zinc-950 dark:hover:text-zinc-50"
            href={part}
            key={index}
            rel="nofollow noopener noreferrer"
            target="_blank"
          >
            {part}
          </a>
        ) : (
          part
        )
      )}
    </p>
  );
}
