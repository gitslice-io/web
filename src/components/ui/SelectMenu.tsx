import {
  autoUpdate,
  flip,
  offset,
  shift,
  size as floatingSize,
  useFloating
} from "@floating-ui/react";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode
} from "react";
import { createPortal } from "react-dom";

import { cn } from "../../lib/cn";
import {
  MobileOverlayScrim,
  POPOVER_ENTER_CLASS,
  POPOVER_SURFACE_BASE_CLASS,
  topLayerPortalContainer
} from "./OverlaySurface";

export interface SelectMenuOption<T extends string = string> {
  value: T;
  label: string;
  /** Optional trailing count rendered as a tabular-number pill. */
  count?: number;
  /** Optional secondary line shown under the label inside the menu. */
  description?: ReactNode;
  disabled?: boolean;
}

export type SelectMenuSize = "sm" | "md";

const TRIGGER_SIZE_CLASSES: Record<SelectMenuSize, string> = {
  sm: "h-8 gap-1.5 pl-2.5 pr-2 text-xs",
  md: "h-9 gap-2 pl-3 pr-2.5 text-sm"
};

export interface SelectMenuProps<T extends string> {
  /** Accessible name; optional when the trigger sits inside a <label>. */
  "aria-label"?: string;
  "aria-labelledby"?: string;
  /** Renders a hidden input so the value submits with a surrounding <form>. */
  name?: string;
  /** Text shown when no option matches value. */
  placeholder?: string;
  title?: string;
  value: T;
  options: readonly SelectMenuOption<T>[];
  onChange(value: T): void;
  size?: SelectMenuSize;
  align?: "left" | "right";
  disabled?: boolean;
  className?: string;
  id?: string;
}

// SelectMenu is the styled replacement for a native <select>: a combobox
// trigger with a listbox popover rendered into document.body (so overflow
// containers never clip it). It supports click-outside, Escape, Tab,
// ArrowUp/ArrowDown, Home/End, Enter/Space, and first-letter typeahead.
//
// The trigger stacks every option label in one grid cell (only the selected
// one visible), so its width is always the widest option and never changes
// when the selection or a count changes — neighbouring controls stay put.
export function SelectMenu<T extends string>({
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
  name,
  placeholder = "Select…",
  title,
  value,
  options,
  onChange,
  size = "md",
  align = "left",
  disabled = false,
  className,
  id
}: SelectMenuProps<T>) {
  const generatedId = useId();
  const baseId = id ?? `select-menu-${generatedId.replace(/:/g, "")}`;
  const listboxId = `${baseId}-listbox`;
  const optionId = (index: number) => `${baseId}-option-${index}`;

  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);

  const { floatingStyles, isPositioned, placement, refs } = useFloating({
    open,
    onOpenChange: (next) => {
      if (!next) {
        setOpen(false);
      }
    },
    placement: align === "left" ? "bottom-start" : "bottom-end",
    strategy: "fixed",
    // Position with top/left so `.surface-popover-enter`'s transform keyframes
    // animate in place instead of overriding Floating UI's translate(x, y).
    transform: false,
    whileElementsMounted: autoUpdate,
    middleware: [
      offset(4),
      flip({ padding: 8 }),
      shift({ padding: 8 }),
      floatingSize({
        padding: 8,
        apply({ rects, elements }) {
          elements.floating.style.minWidth = `${Math.round(rects.reference.width)}px`;
        }
      })
    ]
  });

  const setTriggerRef = useCallback(
    (node: HTMLButtonElement | null) => {
      triggerRef.current = node;
      refs.setReference(node);
    },
    [refs]
  );

  const setListRef = useCallback(
    (node: HTMLUListElement | null) => {
      listRef.current = node;
      refs.setFloating(node);
    },
    [refs]
  );

  const selectedIndex = options.findIndex((option) => option.value === value);
  const selected = selectedIndex >= 0 ? options[selectedIndex] : undefined;

  const firstEnabled = useCallback(
    (from: number, step: 1 | -1): number => {
      const total = options.length;
      for (let i = 0; i < total; i++) {
        const index = (((from + step * i) % total) + total) % total;
        if (!options[index]?.disabled) {
          return index;
        }
      }
      return -1;
    },
    [options]
  );

  const openMenu = useCallback(
    (preferred?: number) => {
      if (disabled || options.length === 0) {
        return;
      }
      setActiveIndex(
        preferred !== undefined ? preferred : selectedIndex >= 0 ? selectedIndex : firstEnabled(0, 1)
      );
      setOpen(true);
    },
    [disabled, firstEnabled, options.length, selectedIndex]
  );

  const closeMenu = useCallback((restoreFocus: boolean) => {
    setOpen(false);
    if (restoreFocus) {
      triggerRef.current?.focus();
    }
  }, []);

  const commit = useCallback(
    (index: number) => {
      const option = options[index];
      if (!option || option.disabled) {
        return;
      }
      closeMenu(true);
      if (option.value !== value) {
        onChange(option.value);
      }
    },
    [closeMenu, onChange, options, value]
  );

  // Move DOM focus into the listbox once it is open so keyboard input and
  // aria-activedescendant work for screen readers.
  useEffect(() => {
    if (open) {
      listRef.current?.focus({ preventScroll: true });
    }
  }, [open]);

  useEffect(() => {
    if (!open || activeIndex < 0) {
      return;
    }
    const element = document.getElementById(optionId(activeIndex));
    element?.scrollIntoView?.({ block: "nearest" });
    // optionId is derived from a stable id.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, activeIndex]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onPointerDown = (event: Event) => {
      const target = event.target;
      if (!(target instanceof Node)) {
        return;
      }
      if (triggerRef.current?.contains(target) || listRef.current?.contains(target)) {
        return;
      }
      const labels = triggerRef.current?.labels;
      if (labels && Array.from(labels).some((label) => label.contains(target))) {
        return;
      }
      closeMenu(false);
    };
    const onReflow = (event: Event) => {
      if (event.type === "scroll" && event.target instanceof Node && listRef.current?.contains(event.target)) {
        return;
      }
      closeMenu(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("resize", onReflow);
    window.addEventListener("scroll", onReflow, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("resize", onReflow);
      window.removeEventListener("scroll", onReflow, true);
    };
  }, [open, closeMenu]);

  const typeahead = (key: string, from: number): number => {
    const needle = key.toLowerCase();
    const total = options.length;
    for (let i = 1; i <= total; i++) {
      const index = (from + i) % total;
      const option = options[index];
      if (option && !option.disabled && option.label.toLowerCase().startsWith(needle)) {
        return index;
      }
    }
    return -1;
  };

  const onTriggerKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    switch (event.key) {
      case "ArrowDown":
      case "ArrowUp":
      case "Enter":
      case " ":
        event.preventDefault();
        openMenu();
        return;
      case "Home":
        event.preventDefault();
        openMenu(firstEnabled(0, 1));
        return;
      case "End":
        event.preventDefault();
        openMenu(firstEnabled(options.length - 1, -1));
        return;
      default:
        if (event.key.length === 1 && /\S/.test(event.key) && !event.metaKey && !event.ctrlKey) {
          const match = typeahead(event.key, selectedIndex);
          if (match >= 0) {
            event.preventDefault();
            openMenu(match);
          }
        }
    }
  };

  const onListKeyDown = (event: ReactKeyboardEvent<HTMLUListElement>) => {
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        setActiveIndex((current) => firstEnabled(current + 1, 1));
        return;
      case "ArrowUp":
        event.preventDefault();
        setActiveIndex((current) => firstEnabled(current - 1, -1));
        return;
      case "Home":
        event.preventDefault();
        setActiveIndex(firstEnabled(0, 1));
        return;
      case "End":
        event.preventDefault();
        setActiveIndex(firstEnabled(options.length - 1, -1));
        return;
      case "Enter":
      case " ":
        event.preventDefault();
        commit(activeIndex);
        return;
      case "Escape":
        event.preventDefault();
        event.stopPropagation();
        closeMenu(true);
        return;
      case "Tab":
        closeMenu(true);
        return;
      default:
        if (event.key.length === 1 && /\S/.test(event.key) && !event.metaKey && !event.ctrlKey) {
          const match = typeahead(event.key, activeIndex);
          if (match >= 0) {
            event.preventDefault();
            setActiveIndex(match);
          }
        }
    }
  };

  return (
    <>
      <button
        aria-controls={open ? listboxId : undefined}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        className={cn(
          "group inline-flex min-w-0 cursor-pointer items-center justify-between rounded-md border border-slate-300 bg-white font-medium text-zinc-950 shadow-xs outline-none transition",
          "hover:border-slate-400 hover:bg-slate-50 focus-visible:border-zinc-500 focus-visible:ring-2 focus-visible:ring-zinc-200",
          "disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500",
          "dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-50 dark:hover:border-zinc-600 dark:hover:bg-zinc-800/70 dark:focus-visible:ring-zinc-700 dark:disabled:bg-zinc-950",
          open && "border-zinc-500 ring-2 ring-zinc-200 dark:border-zinc-500 dark:ring-zinc-700",
          TRIGGER_SIZE_CLASSES[size],
          className
        )}
        data-value={value}
        disabled={disabled}
        id={baseId}
        onClick={() => (open ? closeMenu(true) : openMenu())}
        onKeyDown={onTriggerKeyDown}
        ref={setTriggerRef}
        role="combobox"
        title={title}
        type="button"
      >
        <span className="grid min-w-0 grid-cols-[minmax(0,1fr)] text-left">
          {options.map((option) => (
            <span
              aria-hidden={option.value !== selected?.value ? true : undefined}
              className={cn(
                "col-start-1 row-start-1 inline-flex min-w-0 items-center gap-1.5 whitespace-nowrap",
                option.value !== selected?.value && "invisible"
              )}
              key={option.value}
            >
              <span className="truncate">{option.label}</span>
              {option.count !== undefined ? <CountPill count={option.count} /> : null}
            </span>
          ))}
          {!selected ? (
            <span className="col-start-1 row-start-1 truncate font-normal text-slate-400 dark:text-zinc-500">
              {placeholder}
            </span>
          ) : null}
        </span>
        <ChevronIcon open={open} />
      </button>
      {name ? <input name={name} type="hidden" value={value} /> : null}
      {open
        ? createPortal(
            <>
              <MobileOverlayScrim onClose={() => closeMenu(false)} />
              <ul
                aria-activedescendant={activeIndex >= 0 ? optionId(activeIndex) : undefined}
                aria-label={ariaLabel}
                aria-labelledby={ariaLabel ? undefined : ariaLabelledBy ?? baseId}
                className={cn(
                  "fixed z-[100] max-h-72 w-max max-w-[min(28rem,calc(100vw-1rem))] overflow-y-auto p-1 outline-none",
                  POPOVER_SURFACE_BASE_CLASS,
                  isPositioned && POPOVER_ENTER_CLASS
                )}
                data-side={placement.startsWith("top") ? "top" : "bottom"}
                id={listboxId}
                onKeyDown={onListKeyDown}
                ref={setListRef}
                role="listbox"
                style={
                  isPositioned
                    ? floatingStyles
                    : { ...floatingStyles, opacity: 0, pointerEvents: "none" }
                }
                tabIndex={-1}
              >
                {options.map((option, index) => {
                  const isSelected = option.value === value;
                  const isActive = index === activeIndex;
                  return (
                    <li
                      aria-disabled={option.disabled || undefined}
                      aria-selected={isSelected}
                      className={cn(
                        "flex cursor-pointer select-none items-start gap-2 rounded-md px-2.5 py-1.5 text-sm text-slate-700 dark:text-zinc-300",
                        isActive && "bg-slate-100 text-zinc-950 dark:bg-zinc-800 dark:text-zinc-50",
                        isSelected && "font-semibold text-zinc-950 dark:text-zinc-50",
                        option.disabled && "cursor-not-allowed opacity-50"
                      )}
                      data-value={option.value}
                      id={optionId(index)}
                      key={option.value}
                      onClick={() => commit(index)}
                      onMouseDown={(event) => event.preventDefault()}
                      onMouseMove={() => {
                        if (!option.disabled && activeIndex !== index) {
                          setActiveIndex(index);
                        }
                      }}
                      role="option"
                    >
                      <CheckIcon visible={isSelected} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-start justify-between gap-3">
                          <span className="min-w-0 break-words">{option.label}</span>
                          {option.count !== undefined ? <CountPill count={option.count} /> : null}
                        </span>
                        {option.description ? (
                          <span className="mt-0.5 block text-xs font-normal text-slate-500 dark:text-zinc-400">
                            {option.description}
                          </span>
                        ) : null}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </>,
            topLayerPortalContainer(triggerRef.current)
          )
        : null}
    </>
  );
}

function CountPill({ count }: { count: number }) {
  return (
    <span className="shrink-0 rounded-full bg-slate-100 px-1.5 py-px text-[11px] font-medium tabular-nums leading-4 text-slate-600 dark:bg-zinc-800 dark:text-zinc-300">
      {count}
    </span>
  );
}

function ChevronIcon({ open }: { open: boolean }) {
  return (
    <svg
      aria-hidden="true"
      className={cn(
        "h-4 w-4 shrink-0 text-slate-400 transition-transform duration-150 group-hover:text-slate-600 dark:text-zinc-500 dark:group-hover:text-zinc-300",
        open && "rotate-180"
      )}
      fill="none"
      viewBox="0 0 16 16"
    >
      <path d="M4 6l4 4 4-4" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" />
    </svg>
  );
}

function CheckIcon({ visible }: { visible: boolean }) {
  return (
    <svg
      aria-hidden="true"
      className={cn("mt-0.5 h-4 w-4 shrink-0 text-zinc-950 dark:text-zinc-50", !visible && "invisible")}
      fill="none"
      viewBox="0 0 16 16"
    >
      <path d="M3.5 8.5l3 3 6-7" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.75" />
    </svg>
  );
}
