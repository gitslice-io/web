import {
  columnFilteringFeature,
  createFilteredRowModel,
  createSortedRowModel,
  filterFn_includesString,
  globalFilteringFeature,
  rowSortingFeature,
  sortFn_alphanumeric,
  tableFeatures,
  useTable,
  type ColumnDef,
  type RowData,
  type SortingState
} from "@tanstack/react-table";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { useState, type ReactNode } from "react";

import { cn } from "../../lib/cn";
import { Icon } from "./Icon";
import { Input } from "./Input";

export const dataGridFeatures = tableFeatures({
  columnFilteringFeature,
  globalFilteringFeature,
  rowSortingFeature,
  filteredRowModel: createFilteredRowModel(),
  sortedRowModel: createSortedRowModel(),
  filterFns: { includesString: filterFn_includesString },
  sortFns: { alphanumeric: sortFn_alphanumeric }
});

export type DataGridColumnDef<TData extends RowData> = ColumnDef<
  typeof dataGridFeatures,
  TData,
  unknown
>;

export interface DataGridProps<TData extends RowData> {
  ariaLabel?: string;
  className?: string;
  columns: DataGridColumnDef<TData>[];
  data: TData[];
  emptyMessage?: ReactNode;
  getRowId?: (row: TData, index: number) => string;
  initialSorting?: SortingState;
  onRowClick?: (row: TData) => void;
  searchPlaceholder?: string;
  toolbarExtra?: ReactNode;
}

/**
 * Reusable TanStack Table v9 data grid primitive with client-side sorting,
 * optional global filtering, keyboard-accessible headers, and Gitslice styling.
 * Use for dense sortable/filterable lists (Automations, Runs, Secrets, Audit).
 */
export function DataGrid<TData extends RowData>({
  ariaLabel,
  className,
  columns,
  data,
  emptyMessage = "No matching items.",
  getRowId,
  initialSorting = [],
  onRowClick,
  searchPlaceholder,
  toolbarExtra
}: DataGridProps<TData>) {
  const [sorting, setSorting] = useState<SortingState>(initialSorting);
  const [globalFilter, setGlobalFilter] = useState("");

  const table = useTable({
    features: dataGridFeatures,
    columns,
    data,
    getRowId,
    state: {
      sorting,
      globalFilter
    },
    onSortingChange: setSorting,
    onGlobalFilterChange: setGlobalFilter,
    globalFilterFn: "includesString"
  });

  const rows = table.getRowModel().rows;
  const showToolbar = Boolean(searchPlaceholder || toolbarExtra);

  return (
    <div className={cn("min-w-0", className)}>
      {showToolbar ? (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          {searchPlaceholder ? (
            <Input
              aria-label={searchPlaceholder}
              className="w-full sm:w-64"
              onChange={(event) => setGlobalFilter(event.target.value)}
              placeholder={searchPlaceholder}
              type="search"
              value={globalFilter}
            />
          ) : (
            <span />
          )}
          {toolbarExtra ? <div className="flex items-center gap-2">{toolbarExtra}</div> : null}
        </div>
      ) : null}

      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-2xs dark:border-zinc-800 dark:bg-zinc-900">
        <table aria-label={ariaLabel} className="min-w-full border-collapse text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50/80 text-2xs font-semibold uppercase tracking-wider text-slate-500 dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-400">
            {table.getHeaderGroups().map((group) => (
              <tr key={group.id}>
                {group.headers.map((header) => {
                  const canSort = header.column.getCanSort();
                  const sortDir = header.column.getIsSorted();
                  return (
                    <th
                      aria-sort={
                        canSort
                          ? sortDir === "asc"
                            ? "ascending"
                            : sortDir === "desc"
                              ? "descending"
                              : "none"
                          : undefined
                      }
                      className="px-3.5 py-2.5 font-semibold"
                      key={header.id}
                      scope="col"
                    >
                      {header.isPlaceholder ? null : canSort ? (
                        <button
                          className="inline-flex items-center gap-1 rounded font-semibold uppercase tracking-wider transition hover:text-zinc-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:hover:text-zinc-100"
                          onClick={header.column.getToggleSortingHandler()}
                          type="button"
                        >
                          <table.FlexRender header={header} />
                          <Icon
                            className={cn(
                              sortDir
                                ? "text-sky-600 dark:text-sky-400"
                                : "text-slate-300 dark:text-zinc-600"
                            )}
                            icon={
                              sortDir === "asc"
                                ? ArrowUp
                                : sortDir === "desc"
                                  ? ArrowDown
                                  : ArrowUpDown
                            }
                            size="xs"
                          />
                        </button>
                      ) : (
                        <table.FlexRender header={header} />
                      )}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-zinc-800">
            {rows.length === 0 ? (
              <tr>
                <td
                  className="px-3.5 py-6 text-center text-sm text-slate-500 dark:text-zinc-400"
                  colSpan={Math.max(1, columns.length)}
                >
                  {emptyMessage}
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr
                  className={cn(
                    "transition-colors hover:bg-slate-50/80 dark:hover:bg-zinc-800/40",
                    onRowClick && "cursor-pointer"
                  )}
                  key={row.id}
                  onClick={onRowClick ? () => onRowClick(row.original) : undefined}
                >
                  {row.getAllCells().map((cell) => (
                    <td className="px-3.5 py-2.5 text-zinc-900 dark:text-zinc-100" key={cell.id}>
                      <table.FlexRender cell={cell} />
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
