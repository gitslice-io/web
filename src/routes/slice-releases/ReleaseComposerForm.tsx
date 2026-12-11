import { useMutation } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";

import type { SliceRef } from "../../api/types";
import { useApi } from "../../api/useApi";
import { getErrorMessage } from "../../components/slices/SlicePageParts";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";

export function ReleaseComposerForm({
  onCancel,
  onCreated,
  sliceRef
}: {
  onCancel(): void;
  onCreated(): Promise<void>;
  sliceRef: SliceRef;
}) {
  const api = useApi();
  const [tagName, setTagName] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [prerelease, setPrerelease] = useState(false);
  const [draft, setDraft] = useState(false);
  const [formError, setFormError] = useState("");

  const createMutation = useMutation({
    mutationFn: () =>
      api.createRelease({
        slice: sliceRef,
        tagName: tagName.trim(),
        title: title.trim() || tagName.trim(),
        body: body.trim(),
        prerelease,
        draft
      }),
    onError: (err) => setFormError(getErrorMessage(err)),
    onSuccess: async () => {
      setTagName("");
      setTitle("");
      setBody("");
      setPrerelease(false);
      setDraft(false);
      setFormError("");
      await onCreated();
    }
  });

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!tagName.trim()) {
      setFormError("Enter a version tag (for example v1.0.0).");
      return;
    }
    setFormError("");
    createMutation.mutate();
  };

  return (
    <form
      className="mb-5 rounded-lg border border-slate-200 bg-white p-4 shadow-xs dark:border-zinc-800 dark:bg-zinc-900"
      onSubmit={handleSubmit}
    >
      <h2 className="mb-3 text-sm font-semibold text-zinc-950 dark:text-zinc-50">
        New release
      </h2>
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            aria-label="Tag version"
            autoFocus
            onChange={(e) => setTagName(e.target.value)}
            placeholder="Tag version (e.g. v1.2.0)"
            value={tagName}
          />
          <Input
            aria-label="Release title"
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Release title (defaults to tag name)"
            value={title}
          />
        </div>
        <textarea
          aria-label="Release notes"
          className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm text-zinc-950 outline-none focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50 dark:focus:ring-zinc-800"
          onChange={(e) => setBody(e.target.value)}
          placeholder="Write release notes (Markdown supported)..."
          rows={5}
          value={body}
        />
        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700 dark:text-zinc-300">
          <label className="inline-flex cursor-pointer items-center gap-1.5">
            <input
              checked={prerelease}
              className="accent-zinc-950 dark:accent-zinc-100"
              onChange={(e) => setPrerelease(e.target.checked)}
              type="checkbox"
            />
            Mark as pre-release
          </label>
          <label className="inline-flex cursor-pointer items-center gap-1.5">
            <input
              checked={draft}
              className="accent-zinc-950 dark:accent-zinc-100"
              onChange={(e) => setDraft(e.target.checked)}
              type="checkbox"
            />
            Save as draft
          </label>
        </div>
        {formError ? (
          <p className="text-xs text-rose-700 dark:text-rose-300">{formError}</p>
        ) : null}
        <div className="flex justify-end gap-2">
          <Button
            disabled={createMutation.isPending}
            onClick={onCancel}
            size="sm"
            type="button"
            variant="secondary"
          >
            Cancel
          </Button>
          <Button
            disabled={createMutation.isPending}
            size="sm"
            type="submit"
            variant="primary"
          >
            {createMutation.isPending
              ? "Saving..."
              : draft
                ? "Save draft"
                : "Publish release"}
          </Button>
        </div>
      </div>
    </form>
  );
}
