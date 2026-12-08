import { useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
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
  density?: 'comfortable' | 'compact';
  maxHeightClassName?: string;
  renderMobileCard?: (
    row: TData,
    meta: { isSelected: boolean; onToggleSelect?: () => void },
  ) => ReactNode;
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
  density = 'comfortable',
  maxHeightClassName = 'max-h-[640px]',
  renderMobileCard,
}: DataTableProps<TData>) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const { t } = useTranslation();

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

  const resolvedRowHeight =
    density === 'compact' ? Math.min(estimateRowHeight, 44) : estimateRowHeight;

  const virtualizer = useVirtualizer({
    count: shouldVirtualize ? rows.length : 0,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => resolvedRowHeight,
    overscan: 8,
  });

  if (isLoading) {
    return (
      <div role="status" aria-label={t('common.loading')} aria-busy="true" className="space-y-2 rounded-card border border-border-subtle bg-surface p-4 shadow-1">
        <Skeleton className="h-9 w-full rounded-control" />
        {Array.from({ length: 6 }).map((_, idx) => (
          <Skeleton key={idx} className="h-12 w-full rounded-control" />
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
    <div
      aria-busy={isLoading || undefined}
      className="min-w-0 w-full overflow-hidden rounded-card border border-border-subtle bg-surface shadow-1"
    >
      <div className="divide-y divide-border-subtle sm:hidden">
        {rows.map((row) => {
          const isSelected = row.getIsSelected();
          const onToggleSelect = onRowSelectionChange
            ? () => row.toggleSelected(!isSelected)
            : undefined;
          if (renderMobileCard) {
            return (
              <div
                key={row.id}
                tabIndex={onRowClick ? 0 : undefined}
                onKeyDown={(e) => {
                  if (onRowClick && e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    onRowClick(row.original);
                  }
                }}
                onClick={(e) => {
                  if (!onRowClick) return;
                  const target = e.target as HTMLElement;
                  if (
                    target.closest(
                      'button, a, input, select, textarea, [role="checkbox"], [role="switch"], [data-stop-row-click]',
                    )
                  ) {
                    return;
                  }
                  onRowClick(row.original);
                }}
                className={cn(
                  'p-4 transition-colors duration-(--motion-button) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-600',
                  isSelected && 'bg-surface-sage',
                  onRowClick && 'cursor-pointer active:bg-surface-soft',
                )}
              >
                {renderMobileCard(row.original, { isSelected, onToggleSelect })}
              </div>
            );
          }

          const visibleCells = row.getVisibleCells();
          const selectCell = visibleCells.find((c) => c.column.id === 'select');
          const actionCell = visibleCells.find((c) => c.column.id === 'actions');
          const dataCells = visibleCells.filter(
            (c) => c.column.id !== 'select' && c.column.id !== 'actions',
          );

          return (
            <div
              key={row.id}
              tabIndex={onRowClick ? 0 : undefined}
              onKeyDown={(e) => {
                if (onRowClick && e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                  e.preventDefault();
                  onRowClick(row.original);
                }
              }}
              onClick={(e) => {
                if (!onRowClick) return;
                const target = e.target as HTMLElement;
                if (
                  target.closest(
                    'button, a, input, select, textarea, [role="checkbox"], [role="switch"], [data-stop-row-click]',
                  )
                ) {
                  return;
                }
                onRowClick(row.original);
              }}
              className={cn(
                'space-y-3 p-4 transition-colors duration-(--motion-button) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-600',
                isSelected && 'bg-surface-sage',
                onRowClick && 'cursor-pointer active:bg-surface-soft',
              )}
            >
              {(selectCell || actionCell) && (
                <div className="flex items-center justify-between gap-2">
                  <div>
                    {selectCell &&
                      flexRender(
                        selectCell.column.columnDef.cell,
                        selectCell.getContext(),
                      )}
                  </div>
                  <div className="flex items-center gap-1">
                    {actionCell &&
                      flexRender(
                        actionCell.column.columnDef.cell,
                        actionCell.getContext(),
                      )}
                  </div>
                </div>
              )}

              <div className="space-y-2">
                {dataCells.map((cell) => {
                  const headerDef = cell.column.columnDef.header;
                  const headerLabel =
                    typeof headerDef === 'string' ? headerDef : null;
                  return (
                    <div
                      key={cell.id}
                      className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-small"
                    >
                      {headerLabel && (
                        <span className="shrink-0 text-caption font-medium text-ink-muted">
                          {headerLabel}
                        </span>
                      )}
                      <div className="min-w-0 max-w-full">
                        {flexRender(
                          cell.column.columnDef.cell,
                          cell.getContext(),
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      <div
        ref={scrollRef}
        role="region"
        aria-label={t('adminWorkspace.tableRegion')}
        tabIndex={0}
        className={cn(
          // Always bound the desktop scroll region, not only when virtualizing.
          // Otherwise a normal paginated list (e.g. 20 rows/page) grows to the
          // full content height, so the table never scrolls on its own: the
          // whole page scrolls, taking the sticky header, filters and pagination
          // out of view. With a max-height the region owns the vertical scroll
          // and the sticky <thead> works; short tables show no scrollbar.
          'hidden w-full overflow-auto overscroll-contain focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-600 sm:block',
          maxHeightClassName,
        )}
      >
        <table className="w-full border-collapse text-left text-small tabular-nums">
          <thead className="sticky top-0 z-10 border-b border-border-subtle bg-surface-soft text-caption font-semibold text-ink-secondary">
            {table.getHeaderGroups().map((headerGroup) => (
              <tr key={headerGroup.id}>
                {headerGroup.headers.map((header) => {
                  const meta = header.column.columnDef.meta as
                    | {
                        sortKey?: string;
                        align?: 'left' | 'right' | 'center';
                        sticky?: boolean;
                      }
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
                        density === 'compact' ? 'px-3 py-2' : 'px-4 py-3',
                        'whitespace-nowrap select-none',
                        meta?.sticky &&
                          'sticky left-0 z-20 bg-surface-soft shadow-edge',
                        meta?.align === 'right' && 'text-right tabular-nums',
                        meta?.align === 'center' && 'text-center',
                      )}
                    >
                      {header.isPlaceholder ? null : sortKey && onSortChange ? (
                        <button
                          type="button"
                          onClick={() => handleSortClick(sortKey)}
                          className={cn(
                            'inline-flex min-h-9 items-center gap-1 font-semibold transition-colors hover:text-ink [@media(pointer:coarse)]:min-h-11',
                            isSorted && 'text-ink',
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
                              <ArrowUp className="size-3.5 text-emerald-600" />
                            ) : (
                              <ArrowDown className="size-3.5 text-emerald-600" />
                            )
                          ) : (
                            <ArrowUpDown className="size-3.5 opacity-45" />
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

          <tbody className="divide-y divide-border-subtle">
            {paddingTop > 0 && (
              <tr aria-hidden="true">
                <td colSpan={colCount} style={{ height: `${paddingTop}px` }} />
              </tr>
            )}

            {visibleRows.map((row) => (
              <tr
                key={row.id}
                data-selected={row.getIsSelected() || undefined}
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
                  'group transition-colors duration-(--motion-button) hover:bg-surface-soft',
                  row.getIsSelected() && 'bg-surface-sage',
                  onRowClick && 'cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-600',
                )}
              >
                {row.getVisibleCells().map((cell) => {
                  const meta = cell.column.columnDef.meta as
                    | { align?: 'left' | 'right' | 'center'; sticky?: boolean }
                    | undefined;
                  return (
                    <td
                      key={cell.id}
                      className={cn(
                        density === 'compact' ? 'px-3 py-2 text-caption' : 'px-4 py-3',
                        'align-middle',
                        meta?.sticky &&
                          cn(
                            'sticky left-0 z-10 shadow-edge transition-colors',
                            row.getIsSelected()
                              ? 'bg-surface-sage'
                              : 'bg-surface group-hover:bg-surface-soft',
                          ),
                        meta?.align === 'right' && 'text-right tabular-nums',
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
