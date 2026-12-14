import { PortalMenu } from "../ui/PortalMenu";

export interface MemberRoleOption {
  role: string;
  help?: string;
  disabled?: boolean;
  disabledReason?: string;
}

export function MemberRoleMenu({
  ariaLabel,
  currentRole,
  disabled = false,
  onRemove,
  onSelectRole,
  options,
  removeDisabled = false,
  removeDisabledReason,
  removeLabel = "Remove"
}: {
  ariaLabel: string;
  currentRole: string;
  disabled?: boolean;
  onRemove?(): void;
  onSelectRole(role: string): void;
  options: readonly MemberRoleOption[];
  removeDisabled?: boolean;
  removeDisabledReason?: string;
  removeLabel?: string;
}) {
  return (
    <PortalMenu
      align="right"
      panelClassName="max-h-[60vh] w-56 overflow-auto p-1"
      renderTrigger={({ open, ref, toggle }) => (
        <button
          aria-expanded={open}
          aria-haspopup="menu"
          aria-label={ariaLabel}
          className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
          disabled={disabled}
          onClick={toggle}
          ref={ref}
          type="button"
        >
          <span>{currentRole || "role"}</span>
          <svg
            aria-hidden="true"
            className="h-3.5 w-3.5 text-slate-400 dark:text-zinc-500"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            viewBox="0 0 20 20"
          >
            <path d="M6 8l4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      )}
    >
      {({ close }) => (
        <>
          {options.map((option) => {
            const selected = currentRole === option.role;
            const isDisabled = disabled || Boolean(option.disabled);
            const subtitle = isDisabled && option.disabledReason ? option.disabledReason : option.help;
            return (
              <button
                aria-checked={selected}
                className="flex w-full items-start gap-2 rounded px-2.5 py-1.5 text-left transition hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-zinc-800 dark:focus-visible:bg-zinc-800"
                disabled={isDisabled}
                key={option.role}
                onClick={() => {
                  if (!selected && !isDisabled) {
                    onSelectRole(option.role);
                  }
                  close();
                }}
                role="menuitemradio"
                type="button"
              >
                <span
                  aria-hidden="true"
                  className="mt-0.5 w-3 shrink-0 text-xs font-semibold text-zinc-900 dark:text-zinc-100"
                >
                  {selected ? "✓" : ""}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-medium text-zinc-950 dark:text-zinc-50">
                    {option.role}
                  </span>
                  {subtitle ? (
                    <span className="block text-[11px] text-slate-500 dark:text-zinc-400">
                      {subtitle}
                    </span>
                  ) : null}
                </span>
              </button>
            );
          })}
          {onRemove ? (
            <>
              <div className="my-1 border-t border-slate-200 dark:border-zinc-800" role="separator" />
              <button
                className="block w-full rounded px-2.5 py-1.5 pl-7 text-left text-xs font-medium text-rose-700 transition hover:bg-rose-50 focus-visible:bg-rose-50 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 dark:text-rose-300 dark:hover:bg-rose-950/30 dark:focus-visible:bg-rose-950/30"
                disabled={disabled || removeDisabled}
                onClick={() => {
                  if (!disabled && !removeDisabled) {
                    onRemove();
                  }
                  close();
                }}
                role="menuitem"
                type="button"
              >
                <span className="block">{removeLabel}</span>
                {removeDisabled && removeDisabledReason ? (
                  <span className="block text-[11px] font-normal text-slate-500 dark:text-zinc-400">
                    {removeDisabledReason}
                  </span>
                ) : null}
              </button>
            </>
          ) : null}
        </>
      )}
    </PortalMenu>
  );
}
