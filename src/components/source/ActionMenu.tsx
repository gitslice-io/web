import { Check, EllipsisVertical } from "lucide-react";

import { Icon } from "../ui/Icon";
import { IconButton } from "../ui/IconButton";
import { PortalMenu } from "../ui/PortalMenu";

export interface ActionMenuItem {
  label: string;
  onSelect(): void;
  onPrefetch?(): void;
  tone?: "default" | "danger";
  disabled?: boolean;
  title?: string;
  // A toggle: shown with a check when on, and announced as a checkbox.
  checked?: boolean;
  // Only on phones, for an action a wider screen has a button for.
  phoneOnly?: boolean;
}

export function ActionMenu({
  items,
  label = "Actions",
  align = "right"
}: {
  items: ActionMenuItem[];
  label?: string;
  align?: "left" | "right";
}): JSX.Element {
  const hasToggle = items.some((item) => item.checked !== undefined);

  return (
    <PortalMenu
      align={align}
      panelClassName="max-h-[60vh] min-w-36 overflow-auto p-1"
      renderTrigger={({ open, ref, toggle }) => (
        <IconButton
          aria-expanded={open}
          aria-haspopup="menu"
          aria-label={label}
          onClick={toggle}
          ref={ref}
          size="sm"
          variant="secondary"
        >
          <Icon icon={EllipsisVertical} size="sm" />
        </IconButton>
      )}
    >
      {({ close }) =>
        items.map((item) => {
          const isDanger = item.tone === "danger";
          // With a toggle in the list, the others line up with its label.
          const indent = hasToggle && item.checked === undefined;
          return (
            <button
              aria-checked={item.checked === undefined ? undefined : item.checked}
              className={[
                "w-full whitespace-nowrap rounded-md px-3 py-2 text-left text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sky-500 disabled:cursor-not-allowed disabled:opacity-50",
                item.phoneOnly ? "block sm:hidden" : "block",
                indent ? "pl-8" : "",
                isDanger
                  ? "text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                  : "text-slate-700 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-zinc-800/70"
              ].join(" ")}
              disabled={item.disabled}
              key={item.label}
              onClick={() => {
                item.onSelect();
                close();
              }}
              onFocus={item.onPrefetch}
              onMouseEnter={item.onPrefetch}
              role={item.checked === undefined ? "menuitem" : "menuitemcheckbox"}
              title={item.title}
              type="button"
            >
              {item.checked === undefined ? (
                item.label
              ) : (
                <span className="flex items-center gap-2">
                  <Icon
                    className={item.checked ? "text-zinc-950 dark:text-zinc-50" : "invisible"}
                    icon={Check}
                    size="xs"
                  />
                  {item.label}
                </span>
              )}
            </button>
          );
        })
      }
    </PortalMenu>
  );
}
