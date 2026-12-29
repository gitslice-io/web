import { Link } from "@tanstack/react-router";
import { useEffect, useId, useState, type FormEvent } from "react";

import type { WorkflowDefinition } from "../../api/types";
import { Button, buttonClassName } from "../ui/Button";
import { CopyButton } from "../ui/CopyButton";
import { ModalDialog } from "../ui/ModalDialog";
import { Select } from "../ui/Select";

export interface RunWorkflowModalProps {
  workflow: WorkflowDefinition;
  busy: boolean;
  commitId?: string;
  confirmChallenge?: { token: string; message: string } | null;
  error?: string;
  loadingDefinition?: boolean;
  onClose(): void;
  onSubmit(inputs: Record<string, string>, confirmToken?: string): void;
  open: boolean;
  resolvedRef?: string;
  startedRunId?: string;
}

export function manualAccessLabel(workflow: WorkflowDefinition): string {
  const roles = workflow.manual?.roles ?? [];
  const access = roles.length && !roles.includes("writer") ? "Account admin or owner" : "Writer or higher";
  return workflow.manual?.requireHuman ? access + " · Human only" : access;
}

export function needsRunModal(workflow: WorkflowDefinition): boolean {
  return (
    Boolean(workflow.hasInputs) ||
    (workflow.inputs ?? []).length > 0 ||
    Boolean(workflow.manual?.confirm) ||
    (workflow.secrets ?? []).length > 0 ||
    workflow.action === "bash" ||
    workflow.action === "agent" ||
    workflow.action === "steps" ||
    workflow.action === "uses"
  );
}

// RunWorkflowModal collects typed inputs, displays the security boundary
// (secrets sealed vs revealed, egress tier, runtime), enforces manual.confirm,
// and handles two-step confirm_token challenges before firing TriggerWorkflow.
export function RunWorkflowModal({
  workflow,
  busy,
  commitId,
  confirmChallenge,
  error,
  loadingDefinition = false,
  onClose,
  onSubmit,
  open,
  resolvedRef,
  startedRunId
}: RunWorkflowModalProps) {
  const baseId = useId();
  const specs = workflow.inputs ?? [];
  const specsKey = specs.map((s) => `${s.name ?? ""}:${s.defaultValue ?? ""}`).join("|");
  const [values, setValues] = useState<Record<string, string>>({});
  const [confirmed, setConfirmed] = useState(false);

  useEffect(() => {
    if (!open) return;
    const initial: Record<string, string> = {};
    for (const spec of specs) {
      const name = spec.name ?? "";
      if (!name) continue;
      if (spec.defaultValue !== undefined && spec.defaultValue !== "") {
        initial[name] = spec.defaultValue;
      } else if (spec.type === "boolean") {
        initial[name] = "false";
      } else if (spec.type === "choice" && (spec.options ?? []).length > 0) {
        initial[name] = spec.options?.[0] ?? "";
      } else {
        initial[name] = "";
      }
    }
    setValues(initial);
    setConfirmed(false);
  }, [open, workflow.id, specsKey]);

  if (!open) {
    return null;
  }

  const secrets = workflow.secrets ?? [];
  const revealed = new Set(workflow.reveal ?? []);
  const network = workflow.network ?? [];
  const confirmPrompt = confirmChallenge?.message || workflow.manual?.confirm || "";
  const displayRef = resolvedRef || "main";
  const effectiveCommit = commitId || workflow.definitionCommit || "";
  const shortCommit = effectiveCommit ? effectiveCommit.replace(/^sha256:/, "").slice(0, 7) : "";

  const stepCount = (workflow.steps ?? []).length;
  const egressLabel =
    workflow.action === "bash"
      ? workflow.egress === "direct"
        ? "Direct internet (TCP/UDP)"
        : workflow.egress === "http-gate" || network.length > 0
          ? `HTTPS gate (${network.join(", ")})`
          : "Offline (no internet)"
      : workflow.action === "uses"
        ? network.length > 0
          ? `Template via HTTPS gate (${network.join(", ")})`
          : workflow.egress === "direct"
            ? "Template with direct internet"
            : "Template ceiling (caller-bounded)"
        : workflow.action === "steps"
          ? `${stepCount} sequential step${stepCount === 1 ? "" : "s"}`
          : network.length > 0
            ? `HTTPS gate (${network.join(", ")})`
            : workflow.action === "http"
              ? workflow.httpUrl || "HTTP webhook"
              : "Offline";

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (loadingDefinition || (confirmPrompt && !confirmed)) {
      return;
    }
    const payload: Record<string, string> = {};
    for (const spec of specs) {
      const name = spec.name ?? "";
      if (!name) continue;
      const val = values[name] ?? "";
      if (val !== "" || spec.type === "boolean") {
        payload[name] = val;
      }
    }
    onSubmit(payload, confirmChallenge?.token);
  }

  return (
    <ModalDialog
      closeLabel="Cancel"
      maxWidthClassName="max-w-lg"
      onClose={onClose}
      open={open}
      subtitle={
        <>
          <p className="mt-0.5 break-all font-mono text-xs text-slate-600 dark:text-zinc-300">
            {workflow.id}
          </p>
          {workflow.action === "uses" && workflow.uses?.ref ? (
            <p className="mt-0.5 break-all font-mono text-[11px] text-indigo-700 dark:text-indigo-300">
              uses {workflow.uses.ref}
            </p>
          ) : workflow.action === "steps" ? (
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-zinc-400">
              Pipeline ({stepCount} step{stepCount === 1 ? "" : "s"})
            </p>
          ) : null}
          {workflow.description ? (
            <p className="mt-1 text-xs text-slate-600 dark:text-zinc-400">{workflow.description}</p>
          ) : null}
        </>
      }
      title={startedRunId ? "Run started" : "Run workflow"}
    >
      {startedRunId ? (
        <div className="grid gap-4 px-4 py-4">
          <div
            className="rounded-md border border-emerald-200 bg-emerald-50/70 px-3 py-3 text-xs text-emerald-950 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-100"
            role="status"
          >
            <p className="font-semibold">Queued run for {workflow.id}</p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <code className="rounded bg-white/80 px-2 py-0.5 font-mono text-xs text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100">
                {startedRunId}
              </code>
              <CopyButton
                ariaLabel={`Copy run ID ${startedRunId}`}
                copiedLabel="Copied"
                label="Copy ID"
                size="xs"
                value={startedRunId}
                variant="secondary"
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3 dark:border-zinc-800">
            <Button onClick={onClose} size="sm" type="button" variant="secondary">
              View inline
            </Button>
            <Link
              className={buttonClassName({ size: "sm", variant: "primary" })}
              onClick={onClose}
              params={{ runId: startedRunId }}
              to="/runs/$runId"
            >
              Open run ↗
            </Link>
          </div>
        </div>
      ) : (
        <form className="grid gap-4 px-4 py-4" onSubmit={handleSubmit}>
          <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs dark:border-zinc-800 dark:bg-zinc-950">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                {workflow.action === "bash"
                  ? `Bash (${workflow.bash?.runtime || workflow.executionTarget || "container"}${workflow.bash?.size ? ` · ${workflow.bash.size}` : ""})`
                  : workflow.action}
              </span>
              <span className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                {manualAccessLabel(workflow)}
              </span>
            </div>
            <p className="mt-1 text-slate-600 dark:text-zinc-400">
              Uses the latest landed definition on <span className="font-mono">{displayRef}</span>
              {shortCommit ? (
                <>
                  {" "}· <span className="font-mono">{shortCommit}</span>
                </>
              ) : null}{" "}
              in <span className="font-mono">{workflow.folder}</span> · Egress: {egressLabel}
            </p>
            {(workflow.runsOn ?? []).length > 0 ? (
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <span className="text-slate-500 dark:text-zinc-400">Runners:</span>
                {(workflow.runsOn ?? []).map((label) => (
                  <span
                    className="rounded border border-slate-200 bg-white px-1.5 py-px font-mono text-[11px] text-zinc-800 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                    key={label}
                  >
                    {label}
                  </span>
                ))}
              </div>
            ) : null}
            {secrets.length > 0 ? (
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <span className="text-slate-500 dark:text-zinc-400">Secrets:</span>
                {secrets.map((name) => (
                  <span
                    className="rounded border border-slate-200 bg-white px-1.5 py-px font-mono text-[11px] text-zinc-800 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                    key={name}
                  >
                    {name}{" "}
                    <span className="font-sans text-[10px] text-slate-500 dark:text-zinc-400">
                      ({revealed.has(name) ? "revealed" : "sealed"})
                    </span>
                  </span>
                ))}
              </div>
            ) : null}
          </div>

          {loadingDefinition ? (
            <p className="text-xs text-slate-500 dark:text-zinc-400">Loading workflow inputs and policy…</p>
          ) : null}

          {!loadingDefinition && specs.length > 0 ? (
            <div className="grid gap-3">
              {specs.map((spec) => {
                const name = spec.name ?? "";
                const inputId = `${baseId}-input-${name}`;
                const value = values[name] ?? "";
                return (
                  <div className="grid gap-1" key={name}>
                    {spec.type === "boolean" ? (
                      <label className="flex items-center gap-2 text-xs font-medium text-zinc-900 dark:text-zinc-100" htmlFor={inputId}>
                        <input
                          checked={value === "true"}
                          className="h-4 w-4 rounded border-slate-300 dark:border-zinc-700"
                          id={inputId}
                          onChange={(e) => setValues((prev) => ({ ...prev, [name]: e.target.checked ? "true" : "false" }))}
                          type="checkbox"
                        />
                        <span className="font-mono">{name}</span>
                        {spec.description ? (
                          <span className="font-normal text-slate-500 dark:text-zinc-400">— {spec.description}</span>
                        ) : null}
                      </label>
                    ) : (
                      <>
                        <label className="text-xs font-medium text-zinc-900 dark:text-zinc-100" htmlFor={inputId}>
                          <span className="font-mono">{name}</span>
                          {spec.required ? <span className="ml-1 text-rose-600 dark:text-rose-400">*</span> : null}
                        </label>
                        {spec.description ? (
                          <p className="text-[11px] text-slate-500 dark:text-zinc-400">{spec.description}</p>
                        ) : null}
                        {spec.type === "choice" ? (
                          <Select
                            className="w-full"
                            id={inputId}
                            onChange={(e) => setValues((prev) => ({ ...prev, [name]: e.target.value }))}
                            required={Boolean(spec.required)}
                            size="sm"
                            value={value}
                          >
                            {(spec.options ?? []).map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </Select>
                        ) : (
                          <input
                            className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-zinc-950 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50"
                            id={inputId}
                            onChange={(e) => setValues((prev) => ({ ...prev, [name]: e.target.value }))}
                            pattern={spec.pattern || undefined}
                            placeholder={spec.defaultValue || undefined}
                            required={Boolean(spec.required)}
                            step={spec.type === "number" ? "any" : undefined}
                            type={spec.type === "number" ? "number" : "text"}
                            value={value}
                          />
                        )}
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          ) : null}

          {!loadingDefinition && confirmPrompt ? (
            <label className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950 dark:border-amber-800/80 dark:bg-amber-950/40 dark:text-amber-100">
              <input
                checked={confirmed}
                className="mt-0.5 h-4 w-4 shrink-0 rounded border-amber-400"
                onChange={(e) => setConfirmed(e.target.checked)}
                type="checkbox"
              />
              <span>{confirmPrompt}</span>
            </label>
          ) : null}

          {error ? (
            <p className="text-xs text-rose-700 dark:text-rose-300" role="alert">
              {error}
            </p>
          ) : null}

          <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3 dark:border-zinc-800">
            <Button onClick={onClose} size="sm" type="button" variant="secondary">
              Cancel
            </Button>
            <Button
              disabled={loadingDefinition || busy || (Boolean(confirmPrompt) && !confirmed)}
              size="sm"
              type="submit"
              variant="primary"
            >
              {busy ? "Starting…" : confirmChallenge ? "Confirm & run" : "Run workflow"}
            </Button>
          </div>
        </form>
      )}
    </ModalDialog>
  );
}
