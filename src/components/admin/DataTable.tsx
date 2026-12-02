import { useRef, type ReactNode } from 'react';
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
  type RowSelectionState,
  type Updater,
  type VisibilityState,
} from '@tanstack/react-table';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { cn } from '../../lib/utils';
import { Skeleton } from '../ui/skeleton';

export type DataTableSortState = {
  key: string;
  dir: 'asc' | 'desc';
};

type DataTableProps<TData> = {
  data: TData[];
  columns: ColumnDef<TData, unknown>[];
  getRowId?: (row: TData) => string;
  isLoading?: boolean;
  emptyState?: ReactNode;
  rowSelection?: RowSelectionState;
  onRowSelectionChange?: (next: RowSelectionState) => void;
  columnVisibility?: VisibilityState;
  onColumnVisibilityChange?: (next: VisibilityState) => void;
  sort?: DataTableSortState | null;
  onSortChange?: (next: DataTableSortState) => void;
  onRowClick?: (row: TData) => void;
  virtualize?: boolean;
  estimateRowHeight?: number;
  maxHeightClassName?: string;
};

export function DataTable<TData>({
  data,
  columns,
  getRowId,
  isLoading = false,
  emptyState,
  rowSelection,
  onRowSelectionChange,
  columnVisibility,
  onColumnVisibilityChange,
  sort,
  onSortChange,
  onRowClick,
  virtualize,
  estimateRowHeight = 60,
  maxHeightClassName = 'max-h-[640px]',
}: DataTableProps<TData>) {
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const handleRowSelectionChange = (updater: Updater<RowSelectionState>) => {
    if (!onRowSelectionChange) return;
    const current = rowSelection ?? {};
    const next = typeof updater === 'function' ? updater(current) : updater;
    onRowSelectionChange(next);
  };

  const handleColumnVisibilityChange = (updater: Updater<VisibilityState>) => {
    if (!onColumnVisibilityChange) return;
    const current = columnVisibility ?? {};
    const next = typeof updater === 'function' ? updater(current) : updater;
    onColumnVisibilityChange(next);
  };

  const table = useReactTable({
    data,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getRowId,
    enableRowSelection: Boolean(onRowSelectionChange),
    state: {
      ...(rowSelection ? { rowSelection } : {}),
      ...(columnVisibility ? { columnVisibility } : {}),
    },
    onRowSelectionChange: handleRowSelectionChange,
    onColumnVisibilityChange: handleColumnVisibilityChange,
  });

  const rows = table.getRowModel().rows;
  const shouldVirtualize = virtualize ?? rows.length > 50;

  const virtualizer = useVirtualizer({
    count: shouldVirtualize ? rows.length : 0,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => estimateRowHeight,
    overscan: 8,
  });

  if (isLoading) {
    return (
      <div className="space-y-2 rounded-lg border border-lumex-mist bg-white p-4 shadow-soft">
        <Skeleton className="h-9 w-full rounded-md" />
        {Array.from({ length: 6 }).map((_, idx) => (
          <Skeleton key={idx} className="h-12 w-full rounded-md" />
        ))}
      </div>
    );
  }

  if (rows.length === 0 && emptyState) {
    return <>{emptyState}</>;
  }

  const virtualItems = shouldVirtualize ? virtualizer.getVirtualItems() : [];
  const paddingTop =
    shouldVirtualize && virtualItems.length > 0 ? virtualItems[0].start : 0;
  const paddingBottom =
    shouldVirtualize && virtualItems.length > 0
      ? virtualizer.getTotalSize() - virtualItems[virtualItems.length - 1].end
      : 0;

  const visibleRows = shouldVirtualize
    ? virtualItems.map((vi) => rows[vi.index])
    : rows;

  const handleSortClick = (sortKey: string) => {
    if (!onSortChange) return;
    if (sort?.key === sortKey) {
      onSortChange({ key: sortKey, dir: sort.dir === 'asc' ? 'desc' : 'asc' });
    } else {
      onSortChange({ key: sortKey, dir: 'asc' });
    }
  };

  const handleRowClick = (
    e: React.MouseEvent<HTMLTableRowElement>,
    row: TData,
  ) => {
    if (!onRowClick) return;
    const target = e.target as HTMLElement;
    if (
      target.closest(
        'button, a, input, select, textarea, [role="checkbox"], [role="switch"], [data-stop-row-click]',
      )
    ) {
      return;
    }
    onRowClick(row);
  };

  const colCount = table.getVisibleLeafColumns().length;

  return (
    <div className="overflow-hidden rounded-xl border border-lumex-mist/85 bg-white lumex-specular">
      <div
        ref={scrollRef}
        className={cn(
          'w-full overflow-x-auto overflow-y-auto',
          shouldVirtualize && maxHeightClassName,
        )}
      >
        <table className="w-full border-collapse text-left text-small">
          <thead className="sticky top-0 z-10 border-b border-lumex-mist bg-lumex-sand/75 text-eyebrow uppercase text-lumex-stone">
            {table.getHeaderGroups().map((headerGroup) => (
              <tr key={headerGroup.id}>
                {headerGroup.headers.map((header) => {
                  const meta = header.column.columnDef.meta as
                    | { sortKey?: string; align?: 'left' | 'right' | 'center' }
                    | undefined;
                  const sortKey = meta?.sortKey;
                  const isSorted = Boolean(sortKey && sort?.key === sortKey);
                  const ariaSort: 'ascending' | 'descending' | 'none' | undefined =
                    sortKey
                      ? isSorted
                        ? sort?.dir === 'asc'
                          ? 'ascending'
                          : 'descending'
                        : 'none'
                      : undefined;

                  return (
                    <th
                      key={header.id}
                      scope="col"
                      aria-sort={ariaSort}
                      className={cn(
                        'px-3 py-2.5 whitespace-nowrap select-none',
                        meta?.align === 'right' && 'text-right',
                        meta?.align === 'center' && 'text-center',
                      )}
                    >
                      {header.isPlaceholder ? null : sortKey && onSortChange ? (
                        <button
                          type="button"
                          onClick={() => handleSortClick(sortKey)}
                          className={cn(
                            'inline-flex items-center gap-1 font-semibold transition-colors hover:text-lumex-graphite',
                            isSorted && 'text-lumex-graphite',
                          )}
                        >
                          <span>
                            {flexRender(
                              header.column.columnDef.header,
                              header.getContext(),
                            )}
                          </span>
                          {isSorted ? (
                            sort?.dir === 'asc' ? (
                              <ArrowUp className="size-3.5 text-lumex-mint-deep" />
                            ) : (
                              <ArrowDown className="size-3.5 text-lumex-mint-deep" />
                            )
                          ) : (
                            <ArrowUpDown className="size-3.5 opacity-50" />
                          )}
                        </button>
                      ) : (
                        flexRender(
                          header.column.columnDef.header,
                          header.getContext(),
                        )
                      )}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>

          <tbody className="divide-y divide-lumex-mist">
            {paddingTop > 0 && (
              <tr aria-hidden="true">
                <td colSpan={colCount} style={{ height: `${paddingTop}px` }} />
              </tr>
            )}

            {visibleRows.map((row) => (
              <tr
                key={row.id}
                tabIndex={onRowClick ? 0 : undefined}
                onClick={(e) => handleRowClick(e, row.original)}
                onKeyDown={(e) => {
                  if (
                    onRowClick &&
                    (e.key === 'Enter' || e.key === ' ') &&
                    e.target === e.currentTarget
                  ) {
                    e.preventDefault();
                    onRowClick(row.original);
                  }
                }}
                className={cn(
                  'transition-colors even:bg-lumex-sand/25 hover:bg-lumex-mint-soft/30',
                  row.getIsSelected() && 'bg-lumex-mint-soft/45',
                  onRowClick && 'cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-lumex-mint-deep',
                )}
              >
                {row.getVisibleCells().map((cell) => {
                  const meta = cell.column.columnDef.meta as
                    | { align?: 'left' | 'right' | 'center' }
                    | undefined;
                  return (
                    <td
                      key={cell.id}
                      className={cn(
                        'px-3 py-2.5 align-middle',
                        meta?.align === 'right' && 'text-right',
                        meta?.align === 'center' && 'text-center',
                      )}
                    >
                      {flexRender(
                        cell.column.columnDef.cell,
                        cell.getContext(),
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}

            {paddingBottom > 0 && (
              <tr aria-hidden="true">
                <td colSpan={colCount} style={{ height: `${paddingBottom}px` }} />
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
