import { ChevronDown } from "lucide-react";
import { createContext, useContext, type ReactNode } from "react";

import { cn } from "../lib/cn";
import { Button } from "./ui/Button";
import { Icon } from "./ui/Icon";

// On phones, a file or a changeset page starts with its details folded away
// (breadcrumbs, paths, counts, settings) so the content comes first; one
// toggle brings them back. Large screens always show them.

interface MobileDetailsState {
  open: boolean;
  toggle(): void;
}

const MobileDetailsContext = createContext<MobileDetailsState | null>(null);

export function MobileDetailsProvider({
  children,
  onToggle,
  open
}: {
  children: ReactNode;
  onToggle(): void;
  open: boolean;
}) {
  return (
    <MobileDetailsContext.Provider value={{ open, toggle: onToggle }}>
      {children}
    </MobileDetailsContext.Provider>
  );
}

/** The page's fold state, or null outside a page that folds its details. */
export function useMobileDetails() {
  return useContext(MobileDetailsContext);
}

/**
 * A class that hides an element below the lg breakpoint while the page's
 * details are folded; "" when they are shown or the page does not fold.
 */
export function useMobileDetailsClass() {
  const state = useContext(MobileDetailsContext);
  return state && !state.open ? "max-lg:hidden" : "";
}

export function MobileDetailsToggle({ className }: { className?: string }) {
  const state = useContext(MobileDetailsContext);
  if (!state) {
    return null;
  }
  return (
    <Button
      aria-expanded={state.open}
      className={cn("shrink-0 lg:hidden", className)}
      onClick={state.toggle}
      size="sm"
      variant="secondary"
    >
      {state.open ? "Hide details" : "Details"}
      <Icon
        className={cn("text-slate-400 transition-transform duration-150 dark:text-zinc-500", state.open && "rotate-180")}
        icon={ChevronDown}
        size="xs"
      />
    </Button>
  );
}
