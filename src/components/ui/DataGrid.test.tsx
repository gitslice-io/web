import "@testing-library/jest-dom/vitest";

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DataGrid, type DataGridColumnDef } from "./DataGrid";

interface WorkflowRow {
  id: string;
  name: string;
  runs: number;
  trigger: string;
}

const COLUMNS: DataGridColumnDef<WorkflowRow>[] = [
  { accessorKey: "name", header: "Workflow" },
  { accessorKey: "trigger", header: "Trigger" },
  { accessorKey: "runs", header: "Runs" }
];

const ROWS: WorkflowRow[] = [
  { id: "deploy", name: "Deploy staging", trigger: "Manual", runs: 4 },
  { id: "tests", name: "Test backend", trigger: "On change", runs: 42 },
  { id: "cleanup", name: "Nightly cleanup", trigger: "Scheduled", runs: 12 }
];

afterEach(cleanup);

describe("DataGrid", () => {
  it("sorts columns on header click and filters globally", () => {
    const onRowClick = vi.fn();
    render(
      <DataGrid
        ariaLabel="Workflows"
        columns={COLUMNS}
        data={ROWS}
        getRowId={(row) => row.id}
        onRowClick={onRowClick}
        searchPlaceholder="Filter workflows…"
      />
    );

    const getRowNames = () =>
      screen
        .getAllByRole("row")
        .slice(1)
        .map((row) => within(row).getAllByRole("cell")[0].textContent);

    expect(getRowNames()).toEqual(["Deploy staging", "Test backend", "Nightly cleanup"]);

    // Numeric columns default to descending first, then ascending on second click.
    const runsHeader = screen.getByRole("columnheader", { name: "Runs" });
    fireEvent.click(within(runsHeader).getByRole("button"));
    expect(runsHeader).toHaveAttribute("aria-sort", "descending");
    expect(getRowNames()).toEqual(["Test backend", "Nightly cleanup", "Deploy staging"]);

    fireEvent.click(within(runsHeader).getByRole("button"));
    expect(runsHeader).toHaveAttribute("aria-sort", "ascending");
    expect(getRowNames()).toEqual(["Deploy staging", "Nightly cleanup", "Test backend"]);

    // Filter rows by trigger text.
    fireEvent.change(screen.getByPlaceholderText("Filter workflows…"), {
      target: { value: "manual" }
    });
    expect(getRowNames()).toEqual(["Deploy staging"]);

    fireEvent.click(screen.getByRole("cell", { name: "Deploy staging" }));
    expect(onRowClick).toHaveBeenCalledWith(ROWS[0]);
  });

  it("renders the empty state when no rows match", () => {
    render(
      <DataGrid
        columns={COLUMNS}
        data={ROWS}
        emptyMessage="No workflows found."
        searchPlaceholder="Filter workflows…"
      />
    );

    fireEvent.change(screen.getByPlaceholderText("Filter workflows…"), {
      target: { value: "nonexistent" }
    });
    expect(screen.getByText("No workflows found.")).toBeInTheDocument();
  });
});
