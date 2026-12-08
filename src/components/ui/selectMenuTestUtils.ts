import { fireEvent, screen } from "@testing-library/react";

// chooseSelectOption is the test replacement for
// `fireEvent.change(select, { target: { value } })` now that dropdowns render
// SelectMenu (a combobox button + listbox) instead of a native <select>.
export function chooseSelectOption(trigger: HTMLElement, value: string | number): void {
  if (trigger.getAttribute("aria-expanded") !== "true") {
    fireEvent.click(trigger);
  }
  const listboxId = trigger.getAttribute("aria-controls");
  const listbox = listboxId ? document.getElementById(listboxId) : screen.getByRole("listbox");
  const option = listbox?.querySelector<HTMLElement>(`[role="option"][data-value="${CSS.escape(String(value))}"]`);
  if (!option) {
    throw new Error(`SelectMenu option with value ${JSON.stringify(String(value))} not found`);
  }
  fireEvent.click(option);
}
