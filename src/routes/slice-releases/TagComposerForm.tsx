import { useMutation } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";

import type { SliceRef } from "../../api/types";
import { useApi } from "../../api/useApi";
import { getErrorMessage } from "../../components/slices/SlicePageParts";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";

export function TagComposerForm({
  onCancel,
  onCreated,
  sliceRef
}: {
  onCancel(): void;
  onCreated(): Promise<void>;
  sliceRef: SliceRef;
}) {
  const api = useApi();
  const [newTagName, setNewTagName] = useState("");
  const [newTagCommitId, setNewTagCommitId] = useState("");
  const [newTagMessage, setNewTagMessage] = useState("");
  const [tagFormError, setTagFormError] = useState("");

  const createTagMutation = useMutation({
    mutationFn: () =>
      api.createTag({
        slice: sliceRef,
        name: newTagName.trim(),
        ...(newTagCommitId.trim() ? { commitId: newTagCommitId.trim() } : {}),
        ...(newTagMessage.trim() ? { message: newTagMessage.trim() } : {})
      }),
    onError: (err) => setTagFormError(getErrorMessage(err)),
    onSuccess: async () => {
      setNewTagName("");
      setNewTagCommitId("");
      setNewTagMessage("");
      setTagFormError("");
      await onCreated();
    }
  });

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!newTagName.trim()) {
      setTagFormError("Enter a tag name (for example v1.2.0).");
      return;
    }
    setTagFormError("");
    createTagMutation.mutate();
  };

  return (
    <form
      className="mb-4 rounded-lg border border-slate-200 bg-white p-4 shadow-xs dark:border-zinc-800 dark:bg-zinc-900"
      onSubmit={handleSubmit}
    >
      <h2 className="mb-3 text-sm font-semibold text-zinc-950 dark:text-zinc-50">
        Create tag
      </h2>
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            aria-label="Tag name"
            autoFocus
            onChange={(e) => setNewTagName(e.target.value)}
            placeholder="Tag name (e.g. v1.2.0)"
            value={newTagName}
          />
          <Input
            aria-label="Commit (optional)"
            onChange={(e) => setNewTagCommitId(e.target.value)}
            placeholder="Commit hash (defaults to latest)"
            value={newTagCommitId}
          />
        </div>
        <Input
          aria-label="Tag message"
          onChange={(e) => setNewTagMessage(e.target.value)}
          placeholder="Optional annotation message"
          value={newTagMessage}
        />
        {tagFormError ? (
          <p className="text-xs text-rose-700 dark:text-rose-300">{tagFormError}</p>
        ) : null}
        <div className="flex justify-end gap-2">
          <Button
            disabled={createTagMutation.isPending}
            onClick={onCancel}
            size="sm"
            type="button"
            variant="secondary"
          >
            Cancel
          </Button>
          <Button
            disabled={createTagMutation.isPending}
            size="sm"
            type="submit"
            variant="primary"
          >
            {createTagMutation.isPending ? "Creating..." : "Create tag"}
          </Button>
        </div>
      </div>
    </form>
  );
}
