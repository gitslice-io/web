import { useState, type FormEvent } from "react";

import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
import { Textarea } from "../../components/ui/Textarea";
import { ErrorBox } from "./ErrorBox";

const MAX_TITLE = 200;

// InfoEditor edits a changeset's title (one line, like a commit subject) and
// its description (Markdown). It is shown in place of both while editing.
export function InfoEditor({
  description,
  onCancel,
  onSave,
  title
}: {
  description: string;
  onCancel(): void;
  onSave(title: string, description: string): Promise<void>;
  title: string;
}) {
  const [draftTitle, setDraftTitle] = useState(title);
  const [draftDescription, setDraftDescription] = useState(description);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const trimmed = draftTitle.trim();
  const unchanged = trimmed === title && draftDescription.trim() === description.trim();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!trimmed || saving) return;
    setSaving(true);
    setError("");
    try {
      await onSave(trimmed, draftDescription.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the changes.");
      setSaving(false);
    }
  }

  return (
    <form className="grid gap-3" onSubmit={(event) => void submit(event)}>
      <label className="grid gap-1.5 text-xs font-medium text-slate-600 dark:text-zinc-400">
        Title
        <Input
          autoFocus
          className="w-full"
          maxLength={MAX_TITLE}
          onChange={(event) => setDraftTitle(event.target.value)}
          value={draftTitle}
        />
        <span className="font-normal tabular-nums text-slate-500 dark:text-zinc-500">
          One line, like a commit subject ({draftTitle.length}/{MAX_TITLE}).
        </span>
      </label>
      <label className="grid gap-1.5 text-xs font-medium text-slate-600 dark:text-zinc-400">
        Description
        <Textarea
          className="min-h-32 w-full"
          monospace
          onChange={(event) => setDraftDescription(event.target.value)}
          placeholder="What changed and why. Markdown is supported."
          value={draftDescription}
        />
      </label>
      {error ? <ErrorBox message={error} /> : null}
      <div className="flex gap-2">
        <Button
          disabled={!trimmed || unchanged || saving}
          size="md"
          type="submit"
          variant="primary"
        >
          {saving ? "Saving…" : "Save"}
        </Button>
        <Button disabled={saving} onClick={onCancel} size="md" variant="secondary">
          Cancel
        </Button>
      </div>
    </form>
  );
}
