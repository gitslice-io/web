import { useEffect, useState } from "react";
import { Toaster as SonnerToaster } from "sonner";

import { THEME_CHANGE_EVENT, resolvedTheme, type ColorTheme } from "../../theme";

function readCurrentTheme(): ColorTheme {
  if (typeof document !== "undefined") {
    const attr = document.documentElement.dataset.theme;
    if (attr === "dark" || attr === "light") {
      return attr;
    }
    if (document.documentElement.classList.contains("dark")) {
      return "dark";
    }
  }
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    return resolvedTheme();
  }
  return "light";
}

/**
 * App-wide Sonner toast host synchronized with Gitslice's light/dark theme.
 * Client-only mount avoids SSR hydration mismatches.
 */
export function Toaster() {
  const [mounted, setMounted] = useState(false);
  const [theme, setTheme] = useState<ColorTheme>("light");

  useEffect(() => {
    setMounted(true);
    setTheme(readCurrentTheme());
    const onThemeChange = (event: Event) => {
      const detail = (event as CustomEvent<ColorTheme>).detail;
      setTheme(detail === "dark" || detail === "light" ? detail : readCurrentTheme());
    };
    window.addEventListener(THEME_CHANGE_EVENT, onThemeChange);
    return () => {
      window.removeEventListener(THEME_CHANGE_EVENT, onThemeChange);
    };
  }, []);

  if (!mounted) {
    return null;
  }

  return (
    <SonnerToaster
      closeButton
      position="bottom-right"
      theme={theme}
      toastOptions={{
        classNames: {
          toast:
            "rounded-lg border border-slate-200 bg-white text-zinc-950 shadow-lg shadow-slate-900/10 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-50 dark:shadow-black/50",
          title: "text-sm font-medium",
          description: "text-xs text-slate-600 dark:text-zinc-400",
          actionButton:
            "rounded-md bg-zinc-950 px-2.5 py-1 text-xs font-medium text-white dark:bg-zinc-100 dark:text-zinc-950",
          cancelButton:
            "rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300",
          closeButton:
            "border-slate-200 bg-white text-slate-500 hover:bg-slate-50 hover:text-zinc-950 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-50"
        }
      }}
    />
  );
}
