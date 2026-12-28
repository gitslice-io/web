import { Moon, Sun } from "lucide-react";
import { useEffect } from "react";

import { cn } from "../lib/cn";
import { toggleTheme, watchSystemTheme } from "../theme";
import { Icon } from "./ui/Icon";

interface ThemeToggleProps {
  className?: string;
  inverted?: boolean;
}

export function ThemeToggle({ className, inverted = false }: ThemeToggleProps) {
  useEffect(() => watchSystemTheme(), []);

  return (
    <button
      aria-label="Toggle color theme"
      className={cn(
        "group inline-flex size-9 shrink-0 items-center justify-center rounded-full border shadow-2xs outline-none transition duration-200 active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2",
        inverted
          ? "border-zinc-300 bg-white/80 text-zinc-700 hover:bg-white focus-visible:ring-offset-slate-50 dark:border-white/10 dark:bg-white/[0.05] dark:text-zinc-300 dark:hover:bg-white/[0.1] dark:focus-visible:ring-offset-zinc-950"
          : "border-slate-300 bg-white text-slate-600 hover:border-slate-400 hover:bg-slate-50 hover:text-zinc-950 focus-visible:ring-offset-white dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-zinc-600 dark:hover:bg-zinc-800 dark:hover:text-white dark:focus-visible:ring-offset-zinc-950",
        className,
      )}
      onClick={toggleTheme}
      title="Toggle light and dark theme"
      type="button"
    >
      <Icon className="dark:hidden" icon={Moon} size="sm" />
      <Icon className="hidden dark:block" icon={Sun} size="sm" />
    </button>
  );
}
