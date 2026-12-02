import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import type {
  ColumnDef,
  RowSelectionState,
  VisibilityState,
} from '@tanstack/react-table';
import { useTranslation } from 'react-i18next';
import {
  Columns3,
  Copy,
  MoreHorizontal,
  Pencil,
  Percent,
  Plus,
  Power,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { AdminPageHeader } from '../../components/admin/AdminPageHeader';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import {
  DataTable,
  type DataTableSortState,
} from '../../components/admin/DataTable';
import { EmptyStateAdmin } from '../../components/admin/EmptyStateAdmin';
import { TablePagination } from '../../components/admin/TablePagination';
import { ErrorState } from '../../components/common/ErrorState';
import { LumexImage } from '../../components/common/LumexImage';
import { StockBadge } from '../../components/common/StockBadge';
import { SparkSpinner } from '../../components/common/SparkSpinner';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Checkbox } from '../../components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Switch } from '../../components/ui/switch';
import {
  useAdminBulkDeleteProducts,
  useAdminBulkToggleProducts,
  useAdminBulkUpdateMarkup,
  useAdminDeleteProduct,
  useAdminOrderProductIds,
  useAdminProducts,
  useAdminToggleProduct,
} from '../../features/admin';
import { useBrands } from '../../hooks/useBrands';
import { useCategories } from '../../hooks/useCategories';
import { cn, formatAmd, getLocalized } from '../../lib/utils';
import type {
  AdminProduct,
  AdminProductSort,
  Locale,
} from '../../services/types';
import { useUiStore } from '../../store/uiStore';

function parseSortState(sortParam: string | null): DataTableSortState | null {
  switch (sortParam) {
    case 'name':
      return { key: 'name', dir: 'asc' };
    case 'name_desc':
      return { key: 'name', dir: 'desc' };
    case 'price_asc':
      return { key: 'price', dir: 'asc' };
    case 'price_desc':
      return { key: 'price', dir: 'desc' };
    case 'stock_asc':
      return { key: 'stock', dir: 'asc' };
    case 'stock_desc':
      return { key: 'stock', dir: 'desc' };
    case 'internalCode_asc':
      return { key: 'internalCode', dir: 'asc' };
    case 'internalCode_desc':
      return { key: 'internalCode', dir: 'desc' };
    case 'createdAt_asc':
      return { key: 'createdAt', dir: 'asc' };
    case 'createdAt_desc':
      return { key: 'createdAt', dir: 'desc' };
    default:
      return { key: 'createdAt', dir: 'desc' };
  }
}

function toApiSort(next: DataTableSortState): AdminProductSort {
  if (next.key === 'name') return next.dir === 'asc' ? 'name' : 'name_desc';
  if (next.key === 'price') return next.dir === 'asc' ? 'price_asc' : 'price_desc';
  if (next.key === 'stock') return next.dir === 'asc' ? 'stock_asc' : 'stock_desc';
  if (next.key === 'internalCode') {
    return next.dir === 'asc' ? 'internalCode_asc' : 'internalCode_desc';
  }
  return next.dir === 'asc' ? 'createdAt_asc' : 'createdAt_desc';
}

export function ProductsListPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const lang = useUiStore((s) => s.lang) as Locale;

  const qParam = searchParams.get('q') ?? '';
  const categoryId = searchParams.get('categoryId') ?? '';
  const brandId = searchParams.get('brandId') ?? '';
  const statusParam = (searchParams.get('status') ?? 'all') as
    | 'all'
    | 'active'
    | 'inactive';
  const stockParam = (searchParams.get('stock') ?? 'all') as
    | 'all'
    | 'low'
    | 'out';
  const sortParam = (searchParams.get('sort') ?? 'createdAt_desc') as AdminProductSort;
  const page = Math.max(1, Number(searchParams.get('page') ?? 1) || 1);
  const pageSize = Math.min(
    100,
    Math.max(20, Number(searchParams.get('pageSize') ?? 20) || 20),
  );

  const [searchInput, setSearchInput] = useState(qParam);
  const prevQRef = useRef(qParam);
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({
    cost: true,
    margin: true,
  });
  const [deleteTarget, setDeleteTarget] = useState<AdminProduct | null>(null);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkMarkupOpen, setBulkMarkupOpen] = useState(false);
  const [bulkMarkupInput, setBulkMarkupInput] = useState('50');
  const [bulkMarkupError, setBulkMarkupError] = useState<string | null>(null);

  useEffect(() => {
    if (prevQRef.current !== qParam) {
      prevQRef.current = qParam;
      setSearchInput(qParam);
    }
  }, [qParam]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const trimmed = searchInput.trim();
      if (trimmed === qParam) return;
      prevQRef.current = trimmed;
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (trimmed) {
            next.set('q', trimmed);
          } else {
            next.delete('q');
          }
          next.set('page', '1');
          return next;
        },
        { replace: true },
      );
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput, qParam, setSearchParams]);

  const updateParam = (key: string, value: string, resetPage = true) => {
    const next = new URLSearchParams(searchParams);
    if (!value || value === 'all') {
      next.delete(key);
    } else {
      next.set(key, value);
    }
    if (resetPage) next.set('page', '1');
    setSearchParams(next);
    setRowSelection({});
  };

  const resetFilters = () => {
    setSearchInput('');
    setSearchParams(new URLSearchParams());
    setRowSelection({});
  };

  const categoriesQuery = useCategories();
  const brandsQuery = useBrands();
  const orderProductIdsQuery = useAdminOrderProductIds();
  const productsQuery = useAdminProducts({
    q: qParam || undefined,
    categoryId: categoryId || undefined,
    brandId: brandId || undefined,
    status: statusParam,
    stock: stockParam === 'all' ? undefined : stockParam,
    sort: sortParam,
    page,
    pageSize,
  });

  const toggleMutation = useAdminToggleProduct();
  const deleteMutation = useAdminDeleteProduct();
  const bulkToggleMutation = useAdminBulkToggleProducts();
  const bulkDeleteMutation = useAdminBulkDeleteProducts();
  const bulkMarkupMutation = useAdminBulkUpdateMarkup();

  const categoryMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of categoriesQuery.data ?? []) {
      map.set(c.id, getLocalized(c.name, lang));
    }
    return map;
  }, [categoriesQuery.data, lang]);

  const brandMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const b of brandsQuery.data ?? []) {
      map.set(b.id, b.name);
    }
    return map;
  }, [brandsQuery.data]);

  const orderProductIds = useMemo(
    () => new Set(orderProductIdsQuery.data ?? []),
    [orderProductIdsQuery.data],
  );

  const selectedIds = useMemo(
    () => Object.keys(rowSelection).filter((id) => rowSelection[id]),
    [rowSelection],
  );

  const products = productsQuery.data?.items ?? [];

  const handleToggle = async (product: AdminProduct) => {
    try {
      await toggleMutation.mutateAsync(product.id);
      toast.success(t('admin.products.toggleToast'));
    } catch {
      toast.error(t('common.error'));
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteMutation.mutateAsync(deleteTarget.id);
      toast.success(t('admin.products.delete.deletedToast'));
      setDeleteTarget(null);
    } catch {
      toast.error(t('common.error'));
    }
  };

  const handleDeactivateInstead = async () => {
    if (!deleteTarget) return;
    try {
      if (deleteTarget.active) {
        await toggleMutation.mutateAsync(deleteTarget.id);
      }
      toast.success(t('admin.products.delete.deactivatedToast'));
      setDeleteTarget(null);
    } catch {
      toast.error(t('common.error'));
    }
  };

  const handleBulkToggle = async (active: boolean) => {
    if (selectedIds.length === 0) return;
    try {
      await bulkToggleMutation.mutateAsync({ ids: selectedIds, active });
      toast.success(
        active
          ? t('admin.products.bulk.activateToast')
          : t('admin.products.bulk.deactivateToast'),
      );
      setRowSelection({});
    } catch {
      toast.error(t('common.error'));
    }
  };

  const handleBulkDelete = async () => {
    if (selectedIds.length === 0) return;
    try {
      await bulkDeleteMutation.mutateAsync(selectedIds);
      toast.success(t('admin.products.bulk.deleteToast'));
      setBulkDeleteOpen(false);
      setRowSelection({});
    } catch {
      toast.error(t('common.error'));
    }
  };

  const handleBulkMarkupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedIds.length === 0) return;
    const numeric = Number(bulkMarkupInput);
    if (!Number.isFinite(numeric) || numeric < 0 || numeric > 500) {
      setBulkMarkupError(t('admin.products.pricing.invalidMarkup'));
      return;
    }
    setBulkMarkupError(null);
    try {
      const updated = await bulkMarkupMutation.mutateAsync({
        ids: selectedIds,
        markupPercent: numeric,
      });
      toast.success(
        t('admin.products.bulk.markupUpdated', { count: updated.length }),
      );
      setBulkMarkupOpen(false);
      setRowSelection({});
    } catch {
      toast.error(t('common.error'));
    }
  };

  const columns = useMemo<ColumnDef<AdminProduct, unknown>[]>(
    () => [
      {
        id: 'select',
        header: ({ table }) => (
          <Checkbox
            checked={table.getIsAllPageRowsSelected()}
            onCheckedChange={(val) => table.toggleAllPageRowsSelected(Boolean(val))}
            aria-label="Select all"
          />
        ),
        cell: ({ row }) => (
          <Checkbox
            checked={row.getIsSelected()}
            onCheckedChange={(val) => row.toggleSelected(Boolean(val))}
            aria-label={getLocalized(row.original.name, lang)}
          />
        ),
      },
      {
        id: 'internalCode',
        header: t('admin.products.columns.code'),
        meta: { sortKey: 'internalCode', align: 'left' },
        cell: ({ row }) => {
          const code = row.original.internalCode;
          return (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void (async () => {
                  try {
                    await navigator.clipboard?.writeText(String(code));
                    toast.success(t('admin.products.codeCopied'));
                  } catch {
                    toast.error(t('common.error'));
                  }
                })();
              }}
              title={t('admin.products.fields.internalCode')}
              className="group inline-flex items-center gap-1 rounded-xs px-1.5 py-0.5 font-mono text-small font-medium text-ink tabular-nums transition-colors hover:bg-alabaster-100 hover:text-emerald-700"
            >
              <span>{code}</span>
              <Copy className="size-3 text-ink-muted opacity-0 transition-opacity group-hover:opacity-100" />
            </button>
          );
        },
      },
      {
        id: 'name',
        header: t('admin.products.columns.product'),
        meta: { sortKey: 'name' },
        cell: ({ row }) => {
          const p = row.original;
          return (
            <div className="flex min-w-[220px] items-center gap-3">
              <div className="size-10 shrink-0 overflow-hidden rounded-md border border-alabaster-200 bg-alabaster-100">
                <LumexImage
                  src={p.images[0] ?? ''}
                  alt={getLocalized(p.name, lang)}
                  className="size-full object-cover"
                />
              </div>
              <div className="min-w-0">
                <Link
                  to={`/admin/products/${p.id}/edit`}
                  className="line-clamp-2 max-w-[240px] font-medium text-ink transition-colors hover:text-emerald-700"
                >
                  {getLocalized(p.name, lang)}
                </Link>
                <span className="font-mono text-caption text-ink-muted">
                  {p.sku}
                </span>
              </div>
            </div>
          );
        },
      },
      {
        id: 'category',
        header: t('admin.products.columns.category'),
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-ink-muted">
            {categoryMap.get(row.original.categoryId) ?? '—'}
          </span>
        ),
      },
      {
        id: 'brand',
        header: t('admin.products.columns.brand'),
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-ink">
            {brandMap.get(row.original.brandId) ?? '—'}
          </span>
        ),
      },
      {
        id: 'cost',
        header: t('admin.products.columns.cost'),
        meta: { align: 'right' },
        cell: ({ row }) => (
          <span className="block text-right font-mono text-ink-muted tabular-nums whitespace-nowrap">
            {formatAmd(row.original.cost)}
          </span>
        ),
      },
      {
        id: 'price',
        header: t('admin.products.columns.price'),
        meta: { sortKey: 'price', align: 'right' },
        cell: ({ row }) => {
          const p = row.original;
          const hasDiscount =
            typeof p.originalPrice === 'number' && p.originalPrice > p.price;
          return (
            <div className="text-right font-mono tabular-nums whitespace-nowrap">
              <span className="font-semibold text-ink">
                {formatAmd(p.price)}
              </span>
              {hasDiscount && (
                <span className="block text-caption text-ink-muted line-through">
                  {formatAmd(p.originalPrice!)}
                </span>
              )}
            </div>
          );
        },
      },
      {
        id: 'margin',
        header: t('admin.products.columns.margin'),
        meta: { align: 'right' },
        cell: ({ row }) => {
          const pct = row.original.marginPercent;
          const formatted = `${pct.toFixed(1).replace(/\.0$/, '')}%`;
          return (
            <span
              className={cn(
                'block text-right font-mono font-medium tabular-nums whitespace-nowrap',
                pct >= 30 ? 'text-status-success' : 'text-ink-muted',
              )}
            >
              {formatted}
            </span>
          );
        },
      },
      {
        id: 'stock',
        header: t('admin.products.columns.stock'),
        meta: { sortKey: 'stock', align: 'center' },
        cell: ({ row }) => (
          <div className="flex flex-col items-center gap-0.5">
            <span className="font-mono text-caption font-semibold tabular-nums">
              {row.original.stock}
            </span>
            <StockBadge stock={row.original.stock} />
          </div>
        ),
      },
      {
        id: 'status',
        header: t('admin.products.columns.status'),
        meta: { align: 'center' },
        cell: ({ row }) => {
          const p = row.original;
          return (
            <div className="flex items-center justify-center gap-2">
              <Switch
                checked={p.active}
                disabled={
                  toggleMutation.isPending && toggleMutation.variables === p.id
                }
                onCheckedChange={() => void handleToggle(p)}
                aria-label={t('admin.products.columns.status')}
              />
              <Badge variant={p.active ? 'success' : 'secondary'}>
                {p.active ? t('admin.common.active') : t('admin.common.inactive')}
              </Badge>
            </div>
          );
        },
      },
      {
        id: 'actions',
        header: t('admin.products.columns.actions'),
        meta: { align: 'right' },
        cell: ({ row }) => {
          const p = row.original;
          return (
            <div className="flex items-center justify-end gap-1">
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => navigate(`/admin/products/${p.id}/edit`)}
                aria-label={t('admin.common.edit')}
              >
                <Pencil className="size-4" />
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t('admin.common.more')}
                    />
                  }
                >
                  <MoreHorizontal className="size-4" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  <DropdownMenuItem onClick={() => navigate(`/admin/products/${p.id}/edit`)}>
                    <Pencil className="mr-2 size-4" />
                    <span>{t('admin.common.edit')}</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => void handleToggle(p)}>
                    <Power className="mr-2 size-4" />
                    <span>
                      {p.active
                        ? t('admin.products.bulk.deactivate')
                        : t('admin.products.bulk.activate')}
                    </span>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => setDeleteTarget(p)}
                    className="text-status-danger focus:text-status-danger"
                  >
                    <Trash2 className="mr-2 size-4" />
                    <span>{t('admin.common.delete')}</span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          );
        },
      },
    ],
    [lang, t, categoryMap, brandMap, navigate, toggleMutation.isPending, toggleMutation.variables],
  );

  const hasFilters = Boolean(
    qParam || categoryId || brandId || statusParam !== 'all' || stockParam !== 'all',
  );

  if (productsQuery.isError) {
    return <ErrorState onRetry={() => void productsQuery.refetch()} />;
  }

  const deleteTargetUsedInOrders = Boolean(
    deleteTarget && orderProductIds.has(deleteTarget.id),
  );

  return (
    <div className="space-y-4 pb-20">
      <AdminPageHeader
        title={t('admin.products.title')}
        subtitle={
          productsQuery.data
            ? t('admin.products.subtitleCount', { count: productsQuery.data.total })
            : t('admin.products.subtitle')
        }
        actions={
          <div className="flex items-center gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button type="button" variant="secondary" size="sm" />
                }
              >
                <Columns3 className="size-4" />
                <span className="hidden sm:inline">
                  {t('admin.products.columns.visibility')}
                </span>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                <DropdownMenuLabel>
                  {t('admin.products.columns.visibility')}
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuCheckboxItem
                  checked={columnVisibility.cost !== false}
                  onCheckedChange={(checked) =>
                    setColumnVisibility((prev) => ({
                      ...prev,
                      cost: Boolean(checked),
                    }))
                  }
                >
                  {t('admin.products.columns.cost')}
                </DropdownMenuCheckboxItem>
                <DropdownMenuCheckboxItem
                  checked={columnVisibility.margin !== false}
                  onCheckedChange={(checked) =>
                    setColumnVisibility((prev) => ({
                      ...prev,
                      margin: Boolean(checked),
                    }))
                  }
                >
                  {t('admin.products.columns.margin')}
                </DropdownMenuCheckboxItem>
              </DropdownMenuContent>
            </DropdownMenu>

            <Button
              size="sm"
              nativeButton={false}
              render={<Link to="/admin/products/new" />}
            >
              <Plus className="size-4" />
              <span>{t('admin.products.add')}</span>
            </Button>
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-2.5 rounded-md border border-alabaster-200 bg-alabaster-50 p-4 shadow-1 sm:grid-cols-2 lg:grid-cols-12">
        <div className="relative lg:col-span-4">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-muted" />
          <Input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder={t('admin.products.searchPlaceholder')}
            className="h-10 pl-9"
          />
        </div>

        <select
          value={categoryId}
          onChange={(e) => updateParam('categoryId', e.target.value)}
          aria-label={t('admin.products.filters.category')}
          className="h-11 sm:h-10 rounded-md border border-alabaster-300 bg-alabaster-50 px-2.5 text-small text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 lg:col-span-2"
        >
          <option value="">{t('admin.products.filters.category')}</option>
          {(categoriesQuery.data ?? []).map((c) => (
            <option key={c.id} value={c.id}>
              {c.parentId ? `— ${getLocalized(c.name, lang)}` : getLocalized(c.name, lang)}
            </option>
          ))}
        </select>

        <select
          value={brandId}
          onChange={(e) => updateParam('brandId', e.target.value)}
          aria-label={t('admin.products.filters.brand')}
          className="h-11 sm:h-10 rounded-md border border-alabaster-300 bg-alabaster-50 px-2.5 text-small text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 lg:col-span-2"
        >
          <option value="">{t('admin.products.filters.brand')}</option>
          {(brandsQuery.data ?? []).map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>

        <select
          value={statusParam}
          onChange={(e) => updateParam('status', e.target.value)}
          aria-label={t('admin.products.filters.status')}
          className="h-11 sm:h-10 rounded-md border border-alabaster-300 bg-alabaster-50 px-2.5 text-small text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 lg:col-span-2"
        >
          <option value="all">
            {t('admin.products.filters.status')}: {t('admin.common.all')}
          </option>
          <option value="active">{t('admin.common.active')}</option>
          <option value="inactive">{t('admin.common.inactive')}</option>
        </select>

        <div className="flex gap-2 lg:col-span-2">
          <select
            value={stockParam}
            onChange={(e) => updateParam('stock', e.target.value)}
            aria-label={t('admin.products.filters.stock')}
            className="h-11 sm:h-10 min-w-0 flex-1 rounded-md border border-alabaster-300 bg-alabaster-50 px-2.5 text-small text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
          >
            <option value="all">{t('admin.products.filters.stockAll')}</option>
            <option value="low">{t('admin.products.filters.stockLow')}</option>
            <option value="out">{t('admin.products.filters.stockOut')}</option>
          </select>

          {hasFilters && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={resetFilters}
              title={t('admin.common.reset')}
              aria-label={t('admin.common.reset')}
            >
              <X className="size-4" />
            </Button>
          )}
        </div>
      </div>

      <DataTable
        data={products}
        columns={columns}
        getRowId={(row) => row.id}
        isLoading={productsQuery.isLoading}
        rowSelection={rowSelection}
        onRowSelectionChange={setRowSelection}
        columnVisibility={columnVisibility}
        onColumnVisibilityChange={setColumnVisibility}
        sort={parseSortState(sortParam)}
        onSortChange={(next) => updateParam('sort', toApiSort(next), false)}
        virtualize={products.length > 25}
        maxHeightClassName="max-h-[680px]"
        emptyState={
          <EmptyStateAdmin
            title={
              hasFilters
                ? t('admin.common.noResults')
                : t('admin.products.empty')
            }
            description={
              hasFilters
                ? t('admin.common.noResultsDesc')
                : t('admin.products.emptyDesc')
            }
            action={
              hasFilters ? (
                <Button variant="secondary" size="sm" onClick={resetFilters}>
                  {t('admin.common.reset')}
                </Button>
              ) : (
                <Button
                  size="sm"
                  nativeButton={false}
                  render={<Link to="/admin/products/new" />}
                >
                  <Plus className="size-4" />
                  <span>{t('admin.products.addFirst')}</span>
                </Button>
              )
            }
          />
        }
      />

      {productsQuery.data && (
        <TablePagination
          page={productsQuery.data.page}
          pageSize={productsQuery.data.pageSize}
          total={productsQuery.data.total}
          totalPages={productsQuery.data.totalPages}
          onPageChange={(p) => updateParam('page', String(p), false)}
          onPageSizeChange={(ps) => {
            const next = new URLSearchParams(searchParams);
            next.set('pageSize', String(ps));
            next.set('page', '1');
            setSearchParams(next);
          }}
        />
      )}

      {selectedIds.length > 0 && (
        <div
          aria-live="polite"
          className="fixed right-4 bottom-4 left-4 z-30 mx-auto flex max-w-2xl flex-wrap items-center justify-between gap-3 rounded-md border border-obsidian-700 bg-obsidian-950 px-4 py-3 text-alabaster-50 shadow-3 lg:left-[268px]"
        >
          <span className="text-small font-semibold text-alabaster-50">
            {t('admin.common.selected', { count: selectedIds.length })}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="border-obsidian-700 bg-obsidian-800 text-alabaster-50 hover:bg-obsidian-700 hover:text-alabaster-50"
              onClick={() => {
                setBulkMarkupError(null);
                setBulkMarkupOpen(true);
              }}
              disabled={bulkMarkupMutation.isPending}
            >
              <Percent className="size-3.5" aria-hidden="true" />
              <span>{t('admin.products.bulk.changeMarkup')}</span>
            </Button>
            <Button
              type="button"
              size="sm"
              variant="default"
              onClick={() => void handleBulkToggle(true)}
              disabled={bulkToggleMutation.isPending}
            >
              {t('admin.products.bulk.activate')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="text-alabaster-50 hover:bg-obsidian-800 hover:text-alabaster-50"
              onClick={() => void handleBulkToggle(false)}
              disabled={bulkToggleMutation.isPending}
            >
              {t('admin.products.bulk.deactivate')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="destructive"
              onClick={() => setBulkDeleteOpen(true)}
            >
              {t('admin.products.bulk.delete')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="text-ink-subtle hover:bg-obsidian-800 hover:text-alabaster-50"
              onClick={() => setRowSelection({})}
            >
              {t('admin.common.clearSelection')}
            </Button>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title={t('admin.products.delete.title')}
        description={
          deleteTarget ? (
            <div className="space-y-2">
              <p>
                {t('admin.products.delete.desc', {
                  name: getLocalized(deleteTarget.name, lang),
                })}
              </p>
              {deleteTargetUsedInOrders && (
                <p className="rounded-md border border-accent-brass/35 bg-accent-brass-soft p-2.5 text-caption font-medium text-ink">
                  {t('admin.products.delete.usedInOrdersWarning')}
                </p>
              )}
            </div>
          ) : null
        }
        variant="destructive"
        confirmLabel={t('admin.common.delete')}
        loading={deleteMutation.isPending || toggleMutation.isPending}
        onConfirm={() => void handleConfirmDelete()}
        secondaryAction={
          deleteTargetUsedInOrders && deleteTarget?.active
            ? {
                label: t('admin.products.delete.deactivateInstead'),
                onClick: () => void handleDeactivateInstead(),
              }
            : undefined
        }
      />

      <ConfirmDialog
        open={bulkDeleteOpen}
        onOpenChange={setBulkDeleteOpen}
        title={t('admin.products.bulk.confirmDeleteTitle')}
        description={t('admin.products.bulk.confirmDeleteDesc')}
        variant="destructive"
        confirmLabel={t('admin.common.delete')}
        loading={bulkDeleteMutation.isPending}
        onConfirm={() => void handleBulkDelete()}
      />

      <Dialog open={bulkMarkupOpen} onOpenChange={setBulkMarkupOpen}>
        <DialogContent>
          <form noValidate onSubmit={handleBulkMarkupSubmit} className="space-y-4">
            <DialogHeader>
              <DialogTitle>{t('admin.products.bulk.changeMarkup')}</DialogTitle>
            </DialogHeader>
            <div className="space-y-2">
              <Label htmlFor="bulk-markup-input">
                {t('admin.products.pricing.markup')}
              </Label>
              <div className="relative">
                <Input
                  id="bulk-markup-input"
                  type="number"
                  min={0}
                  max={500}
                  step="0.1"
                  value={bulkMarkupInput}
                  onChange={(e) => {
                    setBulkMarkupInput(e.target.value);
                    if (bulkMarkupError) setBulkMarkupError(null);
                  }}
                  className="pr-8 font-mono"
                />
                <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 font-mono text-small text-ink-muted">
                  %
                </span>
              </div>
              <p className="text-caption text-ink-muted">
                {t('admin.products.pricing.markupHint')}
              </p>
              {bulkMarkupError && (
                <p className="text-small text-status-danger" role="alert">
                  {bulkMarkupError}
                </p>
              )}
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="secondary"
                onClick={() => setBulkMarkupOpen(false)}
                disabled={bulkMarkupMutation.isPending}
              >
                {t('admin.common.cancel')}
              </Button>
              <Button type="submit" disabled={bulkMarkupMutation.isPending}>
                {bulkMarkupMutation.isPending && <SparkSpinner size={16} />}
                <span>{t('admin.common.apply')}</span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
