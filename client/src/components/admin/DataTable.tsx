import { Fragment, useRef, useState, type ReactNode } from 'react';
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
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronDown } from 'lucide-react';
import { cn } from '../../lib/utils';
import { CollapseRegion, InlineProgressTrack } from '../common/MotionPrimitives';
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
  isFetching?: boolean;
  emptyState?: ReactNode;
  rowSelection?: RowSelectionState;
  onRowSelectionChange?: (next: RowSelectionState) => void;
  columnVisibility?: VisibilityState;
  onColumnVisibilityChange?: (next: VisibilityState) => void;
  sort?: DataTableSortState | null;
  onSortChange?: (next: DataTableSortState) => void;
  onRowClick?: (row: TData) => void;
  renderSubRow?: (row: TData) => ReactNode;
  /** Restricts the expand affordance to rows that actually own children. */
  canExpandRow?: (row: TData) => boolean;
  virtualize?: boolean;
  estimateRowHeight?: number;
  density?: 'comfortable' | 'compact';
  maxHeightClassName?: string;
  scrollRestoreId?: string;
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
  isFetching = false,
  emptyState,
  rowSelection,
  onRowSelectionChange,
  columnVisibility,
  onColumnVisibilityChange,
  sort,
  onSortChange,
  onRowClick,
  renderSubRow,
  canExpandRow,
  virtualize,
  estimateRowHeight = 60,
  density = 'comfortable',
  maxHeightClassName = 'max-h-[640px]',
  scrollRestoreId = 'admin-data-table',
  renderMobileCard,
}: DataTableProps<TData>) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const { t } = useTranslation();
  const [expandedRowIds, setExpandedRowIds] = useState<Record<string, boolean>>({});

  const toggleExpandRow = (id: string) => {
    setExpandedRowIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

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
    initialRect: { width: 1024, height: 600 },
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

  const colCount = table.getVisibleLeafColumns().length + (renderSubRow ? 1 : 0);

  return (
    <div
      aria-busy={isLoading || isFetching || undefined}
      className="relative min-w-0 w-full overflow-hidden rounded-card border border-border-subtle bg-surface shadow-1"
    >
      <InlineProgressTrack
        active={Boolean(isFetching && !isLoading)}
        label={t('common.loading')}
        className="rounded-none"
      />
      <div
        className={cn(
          'divide-y divide-border-subtle transition-opacity duration-(--motion-hover) motion-reduce:transition-none sm:hidden',
          isFetching && !isLoading && 'opacity-75',
        )}
      >
        {rows.map((row) => {
          const isSelected = row.getIsSelected();
          const onToggleSelect = onRowSelectionChange
            ? () => row.toggleSelected(!isSelected)
            : undefined;
          if (renderMobileCard) {
            return (
              <div
                key={row.id}
                data-scroll-anchor={`row-${row.id}`}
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
                  'p-4 transition-colors duration-(--motion-button) motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-lime-700',
                  isSelected && 'bg-surface-select',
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
              data-scroll-anchor={`row-${row.id}`}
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
                'space-y-3 p-4 transition-colors duration-(--motion-button) motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-lime-700',
                isSelected && 'bg-surface-select',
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
                        <span className="min-w-0 break-words text-caption font-medium text-ink-muted">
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
        data-scroll-restore-id={scrollRestoreId}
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
          'hidden w-full overflow-auto overscroll-contain transition-opacity duration-(--motion-hover) motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-lime-700 sm:block',
          isFetching && !isLoading && 'opacity-75',
          maxHeightClassName,
        )}
      >
        <table className="w-full border-collapse text-left text-small tabular-nums">
          <thead className="sticky top-0 z-10 border-b border-border-subtle bg-surface-soft text-caption font-semibold text-ink-secondary">
            {table.getHeaderGroups().map((headerGroup) => (
              <tr key={headerGroup.id}>
                {renderSubRow && (
                  <th scope="col" className="w-10 px-2 py-2" aria-label={t('admin.common.more')} />
                )}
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
                            'inline-flex min-h-9 items-center gap-1 font-semibold transition-[colors,transform] duration-(--motion-button) hover:text-ink active:scale-95 motion-reduce:transition-none motion-reduce:transform-none motion-reduce:active:scale-100 [@media(pointer:coarse)]:min-h-11',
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
                              <ArrowUp className="size-3.5 text-lime-700" />
                            ) : (
                              <ArrowDown className="size-3.5 text-lime-700" />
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

            {visibleRows.map((row) => {
              const expandable = Boolean(renderSubRow) && (canExpandRow ? canExpandRow(row.original) : true);
              const isExpanded = expandable && Boolean(expandedRowIds[row.id]);
              return (
                <Fragment key={row.id}>
                  <tr
                    data-scroll-anchor={`row-${row.id}`}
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
                      'group transition-colors duration-(--motion-button) motion-reduce:transition-none hover:bg-surface-soft',
                      row.getIsSelected() && 'bg-surface-select',
                      onRowClick && 'cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-lime-700',
                    )}
                  >
                    {renderSubRow && (
                      <td className="w-10 px-2 py-2 align-middle">
                        {expandable ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleExpandRow(row.id);
                            }}
                            aria-expanded={isExpanded}
                            aria-label={t('admin.common.toggleChildren')}
                            className="inline-flex size-8 items-center justify-center rounded-control text-ink-muted transition-colors duration-(--motion-button) hover:bg-surface-muted hover:text-ink motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700"
                          >
                            <ChevronDown
                              className={cn(
                                'size-4 transition-transform duration-(--motion-button) motion-reduce:transition-none',
                                !isExpanded && '-rotate-90',
                              )}
                              aria-hidden="true"
                            />
                          </button>
                        ) : null}
                      </td>
                    )}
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
                                'sticky left-0 z-10 shadow-edge transition-colors motion-reduce:transition-none',
                                row.getIsSelected()
                                  ? 'bg-surface-select'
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
                  {/* Expanded children render under virtualization too - the row
                      heights are estimated anyway, and a parent whose children
                      never show would otherwise depend on the page size. */}
                  {expandable && (
                    <tr className="border-0 bg-surface-muted/40">
                      <td colSpan={colCount} className="p-0">
                        <CollapseRegion open={isExpanded}>
                          <div className="border-t border-border-subtle px-5 py-3">
                            {renderSubRow?.(row.original)}
                          </div>
                        </CollapseRegion>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}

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
