import { Check, ChevronDown } from "lucide-react";

import { cn } from "../../lib/cn";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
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
        <Button
          aria-expanded={open}
          aria-haspopup="menu"
          aria-label={ariaLabel}
          className="shrink-0"
          disabled={disabled}
          onClick={toggle}
          ref={ref}
          size="sm"
          variant="secondary"
        >
          <span>{currentRole || "role"}</span>
          <Icon
            className={cn("text-slate-400 transition-transform duration-150 dark:text-zinc-500", open && "rotate-180")}
            icon={ChevronDown}
            size="xs"
          />
        </Button>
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
                className="flex w-full items-start gap-2 rounded-md px-2.5 py-1.5 text-left transition hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-zinc-800 dark:focus-visible:bg-zinc-800"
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
                <Icon
                  className={cn("mt-0.5 text-zinc-900 dark:text-zinc-100", !selected && "invisible")}
                  icon={Check}
                  size="xs"
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-medium text-zinc-950 dark:text-zinc-50">
                    {option.role}
                  </span>
                  {subtitle ? (
                    <span className="block text-2xs text-slate-500 dark:text-zinc-400">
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
                className="block w-full rounded-md px-2.5 py-1.5 pl-8 text-left text-xs font-medium text-rose-700 transition hover:bg-rose-50 focus-visible:bg-rose-50 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 dark:text-rose-300 dark:hover:bg-rose-950/30 dark:focus-visible:bg-rose-950/30"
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
                  <span className="block text-2xs font-normal text-slate-500 dark:text-zinc-400">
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
