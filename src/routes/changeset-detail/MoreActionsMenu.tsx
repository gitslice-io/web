import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "../../components/ui/Button";
import { Icon } from "../../components/ui/Icon";
import { PortalMenu } from "../../components/ui/PortalMenu";
import { cn } from "../../lib/cn";

export function MoreActionsMenu({
  children,
  disabled,
  label = "More actions"
}: {
  children: ReactNode;
  disabled?: boolean;
  label?: string;
}) {
  return (
    <PortalMenu
      panelClassName="w-72 p-3"
      renderTrigger={({ open, ref, toggle }) => (
        <Button
          aria-expanded={open}
          aria-haspopup="menu"
          aria-label={label}
          disabled={disabled}
          onClick={toggle}
          ref={ref}
          size="sm"
          variant="secondary"
        >
          <span>More</span>
          <Icon
            className={cn("text-slate-400 transition-transform duration-150 dark:text-zinc-500", open && "rotate-180")}
            icon={ChevronDown}
            size="xs"
          />
        </Button>
      )}
    >
      {children}
    </PortalMenu>
  );
}
