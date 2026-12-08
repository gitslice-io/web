import {
  Children,
  Fragment,
  isValidElement,
  type ChangeEvent,
  type ReactElement,
  type ReactNode
} from "react";

import { SelectMenu, type SelectMenuOption, type SelectMenuSize } from "./SelectMenu";

export type SelectSize = SelectMenuSize;

export interface SelectProps {
  /** `<option value=...>` children, optionally wrapped in fragments or arrays. */
  children?: ReactNode;
  value?: string | number;
  /**
   * Receives a native-select-shaped event (`event.target.value`) so existing
   * handlers keep working unchanged.
   */
  onChange?: (event: ChangeEvent<HTMLSelectElement>) => void;
  size?: SelectSize;
  className?: string;
  disabled?: boolean;
  id?: string;
  name?: string;
  title?: string;
  /** Accepted for API parity; a SelectMenu always holds one of its options. */
  required?: boolean;
  align?: "left" | "right";
  "aria-label"?: string;
  "aria-labelledby"?: string;
}

// Select keeps the familiar <select>/<option> authoring API but renders the
// styled, accessible SelectMenu dropdown instead of the browser's native one,
// so every dropdown in the app looks and behaves the same on every platform.
export function Select({
  children,
  value,
  onChange,
  size = "md",
  className,
  disabled,
  id,
  name,
  title,
  align,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy
}: SelectProps) {
  const options = optionsFromChildren(children);
  const current = value === undefined || value === null ? "" : String(value);

  return (
    <SelectMenu
      align={align}
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      className={className}
      disabled={disabled}
      id={id}
      name={name}
      onChange={(next) => onChange?.(selectChangeEvent(next, name))}
      options={options}
      size={size}
      title={title}
      value={current}
    />
  );
}

type OptionElement = ReactElement<{
  value?: string | number;
  disabled?: boolean;
  children?: ReactNode;
}>;

export function optionsFromChildren(children: ReactNode): SelectMenuOption[] {
  const options: SelectMenuOption[] = [];
  const visit = (node: ReactNode) => {
    Children.forEach(node, (child) => {
      if (!isValidElement(child)) {
        return;
      }
      if (child.type === Fragment) {
        visit((child as ReactElement<{ children?: ReactNode }>).props.children);
        return;
      }
      if (child.type === "option") {
        const { value, disabled, children: label } = (child as OptionElement).props;
        const text = textOf(label);
        options.push({
          value: value === undefined ? text : String(value),
          label: text,
          disabled: Boolean(disabled)
        });
      }
    });
  };
  visit(children);
  return options;
}

function textOf(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === "boolean") {
    return "";
  }
  if (typeof node === "string" || typeof node === "number") {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(textOf).join("");
  }
  if (isValidElement(node)) {
    return textOf((node as ReactElement<{ children?: ReactNode }>).props.children);
  }
  return "";
}

function selectChangeEvent(value: string, name?: string): ChangeEvent<HTMLSelectElement> {
  const target = { value, name: name ?? "" } as unknown as HTMLSelectElement;
  return {
    target,
    currentTarget: target,
    type: "change",
    preventDefault() {},
    stopPropagation() {}
  } as unknown as ChangeEvent<HTMLSelectElement>;
}
