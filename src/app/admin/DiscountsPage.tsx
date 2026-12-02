import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { ColumnDef, RowSelectionState } from '@tanstack/react-table';
import { useTranslation } from 'react-i18next';
import { Pencil, Plus, Search, Sparkles, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { AdminPageHeader } from '../../components/admin/AdminPageHeader';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import { DataTable } from '../../components/admin/DataTable';
import { EmptyStateAdmin } from '../../components/admin/EmptyStateAdmin';
import { TablePagination } from '../../components/admin/TablePagination';
import { ErrorState } from '../../components/common/ErrorState';
import { LumexImage } from '../../components/common/LumexImage';
import { SparkSpinner } from '../../components/common/SparkSpinner';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Checkbox } from '../../components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import { Input } from '../../components/ui/input';
import { Switch } from '../../components/ui/switch';
import {
  useAdminBulkDeleteDiscount,
  useAdminBulkToggleDiscount,
  useAdminDiscounts,
  useAdminProducts,
} from '../../features/admin';
import { cn, formatAmd, formatShortDate, getLocalized } from '../../lib/utils';
import type {
  AdminProduct,
  DiscountStatus,
  Locale,
} from '../../services/types';
import { useUiStore } from '../../store/uiStore';

function getStatusBadgeVariant(
  status: DiscountStatus,
): 'default' | 'info' | 'secondary' {
  switch (status) {
    case 'active':
      return 'default';
    case 'scheduled':
      return 'info';
    case 'expired':
    case 'inactive':
    default:
      return 'secondary';
  }
}

export function DiscountsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const lang = useUiStore((s) => s.lang) as Locale;

  const qParam = searchParams.get('q') ?? '';
  const typeParam = (searchParams.get('type') ?? 'all') as
    | 'all'
    | 'percent'
    | 'fixed';
  const statusParam = (searchParams.get('status') ?? 'all') as
    | 'all'
    | DiscountStatus;
  const expiringSoonParam = searchParams.get('expiringSoon') === 'true';
  const page = Math.max(1, Number(searchParams.get('page') ?? 1) || 1);
  const pageSize = Math.min(
    100,
    Math.max(20, Number(searchParams.get('pageSize') ?? 20) || 20),
  );

  const [searchInput, setSearchInput] = useState(qParam);
  const prevQRef = useRef(qParam);
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [deleteTargets, setDeleteTargets] = useState<AdminProduct[] | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerSearch, setPickerSearch] = useState('');
  const [debouncedPickerSearch, setDebouncedPickerSearch] = useState('');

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

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedPickerSearch(pickerSearch.trim());
    }, 220);
    return () => window.clearTimeout(timer);
  }, [pickerSearch]);

  const updateParam = (key: string, value: string, resetPage = true) => {
    const next = new URLSearchParams(searchParams);
    if (!value || value === 'all' || value === 'false') {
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

  const discountsQuery = useAdminDiscounts({
    q: qParam || undefined,
    type: typeParam,
    status: statusParam,
    expiringSoon: expiringSoonParam || undefined,
    page,
    pageSize,
  });

  const pickerProductsQuery = useAdminProducts({
    q: debouncedPickerSearch || undefined,
    page: 1,
    pageSize: 25,
    sort: 'createdAt_desc',
  });

  const bulkToggleMutation = useAdminBulkToggleDiscount();
  const bulkDeleteMutation = useAdminBulkDeleteDiscount();

  const items = discountsQuery.data?.items ?? [];
  const selectedIds = useMemo(
    () => Object.keys(rowSelection).filter((id) => rowSelection[id]),
    [rowSelection],
  );
  const selectedProducts = useMemo(
    () => items.filter((p) => selectedIds.includes(p.id)),
    [items, selectedIds],
  );

  const handleToggleSingle = async (product: AdminProduct) => {
    const nextActive = !(product.discount?.active ?? false);
    try {
      await bulkToggleMutation.mutateAsync({
        ids: [product.id],
        active: nextActive,
      });
      toast.success(
        nextActive
          ? t('admin.discounts.activatedToast')
          : t('admin.discounts.deactivatedToast'),
      );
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
          ? t('admin.discounts.activatedToast')
          : t('admin.discounts.deactivatedToast'),
      );
      setRowSelection({});
    } catch {
      toast.error(t('common.error'));
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTargets || deleteTargets.length === 0) return;
    try {
      await bulkDeleteMutation.mutateAsync(deleteTargets.map((p) => p.id));
      toast.success(t('toast.discountDeleted'));
      setDeleteTargets(null);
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
            aria-label={t('admin.common.selected', { count: items.length })}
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
        id: 'product',
        header: t('admin.discounts.columns.product'),
        cell: ({ row }) => {
          const p = row.original;
          return (
            <div className="flex min-w-[210px] items-center gap-3">
              <div className="size-10 shrink-0 overflow-hidden rounded-md border border-lumex-mist bg-lumex-sand">
                <LumexImage
                  src={p.images[0] ?? ''}
                  alt={getLocalized(p.name, lang)}
                  className="size-full object-cover"
                />
              </div>
              <div className="min-w-0">
                <p className="line-clamp-1 max-w-[240px] font-medium text-lumex-graphite">
                  {getLocalized(p.name, lang)}
                </p>
                <span className="font-mono text-caption text-lumex-stone">
                  {p.sku}
                </span>
              </div>
            </div>
          );
        },
      },
      {
        id: 'originalPrice',
        header: t('admin.discounts.columns.originalPrice'),
        meta: { align: 'right' },
        cell: ({ row }) => (
          <span className="block text-right font-mono text-lumex-stone tabular-nums whitespace-nowrap">
            {formatAmd(row.original.originalPrice ?? row.original.price)}
          </span>
        ),
      },
      {
        id: 'discount',
        header: t('admin.discounts.columns.discount'),
        meta: { align: 'right' },
        cell: ({ row }) => {
          const d = row.original.discount;
          if (!d) return <span className="text-lumex-stone">—</span>;
          return (
            <div className="flex items-center justify-end gap-1.5 whitespace-nowrap">
              <span className="font-mono font-semibold text-lumex-mint-deep tabular-nums">
                {d.type === 'percent' ? `-${d.value}%` : `-${formatAmd(d.value)}`}
              </span>
              <span className="text-caption text-lumex-stone">
                ({d.type === 'percent' ? t('discount.percent') : t('discount.fixed')})
              </span>
            </div>
          );
        },
      },
      {
        id: 'finalPrice',
        header: t('admin.discounts.columns.finalPrice'),
        meta: { align: 'right' },
        cell: ({ row }) => (
          <span className="block text-right font-mono font-semibold text-lumex-graphite tabular-nums whitespace-nowrap">
            {formatAmd(row.original.price)}
          </span>
        ),
      },
      {
        id: 'status',
        header: t('admin.discounts.columns.status'),
        meta: { align: 'center' },
        cell: ({ row }) => {
          const status = (row.original.discountStatus ?? 'inactive') as DiscountStatus;
          return (
            <div className="flex justify-center">
              <Badge
                variant={getStatusBadgeVariant(status)}
                className={cn(
                  status === 'expired' && 'bg-lumex-sand/60 text-lumex-stone',
                  status === 'inactive' && 'bg-lumex-sand text-lumex-stone',
                )}
              >
                {status === 'active' && (
                  <Sparkles className="size-3" aria-hidden="true" />
                )}
                <span>{t(`admin.discounts.status.${status}`)}</span>
              </Badge>
            </div>
          );
        },
      },
      {
        id: 'period',
        header: t('admin.discounts.columns.period'),
        cell: ({ row }) => {
          const d = row.original.discount;
          if (!d?.startsAt && !d?.endsAt) {
            return (
              <span className="text-caption text-lumex-stone">
                {t('admin.discounts.noDates')}
              </span>
            );
          }
          const startLabel = d.startsAt ? formatShortDate(d.startsAt, lang) : '—';
          const endLabel = d.endsAt ? formatShortDate(d.endsAt, lang) : '∞';
          return (
            <span className="font-mono text-caption text-lumex-stone whitespace-nowrap tabular-nums">
              {startLabel} — {endLabel}
            </span>
          );
        },
      },
      {
        id: 'actions',
        header: t('admin.discounts.columns.actions'),
        meta: { align: 'right' },
        cell: ({ row }) => {
          const p = row.original;
          return (
            <div className="flex items-center justify-end gap-2">
              <Switch
                checked={Boolean(p.discount?.active)}
                disabled={bulkToggleMutation.isPending}
                onCheckedChange={() => void handleToggleSingle(p)}
                aria-label={getLocalized(p.name, lang)}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => navigate(`/admin/products/${p.id}?focus=discount`)}
                aria-label={t('admin.common.edit')}
              >
                <Pencil className="size-4" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => setDeleteTargets([p])}
                aria-label={t('admin.discounts.deleteDiscount')}
                className="text-lumex-stone hover:bg-lumex-error/10 hover:text-lumex-error"
              >
                <Trash2 className="size-4" />
              </Button>
            </div>
          );
        },
      },
    ],
    [lang, t, items.length, navigate, bulkToggleMutation.isPending],
  );

  const hasFilters = Boolean(
    qParam || typeParam !== 'all' || statusParam !== 'all' || expiringSoonParam,
  );

  if (discountsQuery.isError) {
    return <ErrorState onRetry={() => void discountsQuery.refetch()} />;
  }

  return (
    <div className="space-y-4 pb-20">
      <AdminPageHeader
        title={t('admin.discounts.title')}
        subtitle={
          discountsQuery.data
            ? t('admin.discounts.subtitleCount', { count: discountsQuery.data.total })
            : t('admin.discounts.subtitle')
        }
        actions={
          <Button
            size="sm"
            onClick={() => {
              setPickerSearch('');
              setPickerOpen(true);
            }}
          >
            <Plus className="size-4" />
            <span>{t('admin.discounts.add')}</span>
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-2.5 rounded-lg border border-lumex-mist bg-white p-4 shadow-soft sm:grid-cols-2 lg:grid-cols-12">
        <div className="relative lg:col-span-4">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-lumex-stone" />
          <Input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder={t('admin.discounts.searchPlaceholder')}
            className="h-10 pl-9"
          />
        </div>

        <select
          value={typeParam}
          onChange={(e) => updateParam('type', e.target.value)}
          aria-label={t('admin.discounts.filters.type')}
          className="h-11 sm:h-10 rounded-md border border-lumex-mist bg-card px-2.5 text-small text-lumex-graphite focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumex-mint-deep lg:col-span-2"
        >
          <option value="all">{t('admin.discounts.filters.typeAll')}</option>
          <option value="percent">{t('discount.percent')}</option>
          <option value="fixed">{t('discount.fixed')}</option>
        </select>

        <select
          value={statusParam}
          onChange={(e) => updateParam('status', e.target.value)}
          aria-label={t('admin.discounts.filters.status')}
          className="h-11 sm:h-10 rounded-md border border-lumex-mist bg-card px-2.5 text-small text-lumex-graphite focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumex-mint-deep lg:col-span-2"
        >
          <option value="all">{t('admin.discounts.filters.statusAll')}</option>
          <option value="active">{t('admin.discounts.status.active')}</option>
          <option value="scheduled">{t('admin.discounts.status.scheduled')}</option>
          <option value="expired">{t('admin.discounts.status.expired')}</option>
          <option value="inactive">{t('admin.discounts.status.inactive')}</option>
        </select>

        <div className="flex items-center justify-between gap-2 lg:col-span-4">
          <label className="flex cursor-pointer items-center gap-2 rounded-md border border-lumex-mist bg-lumex-sand/40 px-3 py-2 text-small font-medium text-lumex-graphite">
            <Switch
              checked={expiringSoonParam}
              onCheckedChange={(val) =>
                updateParam('expiringSoon', val ? 'true' : 'false')
              }
            />
            <span className="whitespace-nowrap">
              {t('admin.discounts.filters.expiringSoon')}
            </span>
          </label>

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
        data={items}
        columns={columns}
        getRowId={(row) => row.id}
        isLoading={discountsQuery.isLoading}
        rowSelection={rowSelection}
        onRowSelectionChange={setRowSelection}
        onRowClick={(row) => navigate(`/admin/products/${row.id}?focus=discount`)}
        emptyState={
          <EmptyStateAdmin
            title={
              hasFilters
                ? t('admin.common.noResults')
                : t('admin.discounts.empty')
            }
            description={
              hasFilters
                ? t('admin.common.noResultsDesc')
                : t('admin.discounts.emptyDesc')
            }
            action={
              hasFilters ? (
                <Button variant="outline" size="sm" onClick={resetFilters}>
                  {t('admin.common.reset')}
                </Button>
              ) : (
                <Button
                  size="sm"
                  onClick={() => {
                    setPickerSearch('');
                    setPickerOpen(true);
                  }}
                >
                  <Plus className="size-4" />
                  <span>{t('admin.discounts.add')}</span>
                </Button>
              )
            }
          />
        }
      />

      {discountsQuery.data && (
        <TablePagination
          page={discountsQuery.data.page}
          pageSize={discountsQuery.data.pageSize}
          total={discountsQuery.data.total}
          totalPages={discountsQuery.data.totalPages}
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
          className="fixed right-4 bottom-4 left-4 z-30 mx-auto flex max-w-2xl flex-wrap items-center justify-between gap-3 rounded-lg bg-lumex-graphite px-4 py-3 text-white shadow-float lg:left-[268px]"
        >
          <span className="text-small font-semibold text-white">
            {t('admin.common.selected', { count: selectedIds.length })}
          </span>
          <div className="flex flex-wrap items-center gap-2">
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
              className="text-white hover:bg-white/10 hover:text-white"
              onClick={() => void handleBulkToggle(false)}
              disabled={bulkToggleMutation.isPending}
            >
              {t('admin.products.bulk.deactivate')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="destructive"
              onClick={() => setDeleteTargets(selectedProducts)}
            >
              {t('admin.discounts.deleteDiscount')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="text-lumex-silver hover:bg-white/10 hover:text-white"
              onClick={() => setRowSelection({})}
            >
              {t('admin.common.clearSelection')}
            </Button>
          </div>
        </div>
      )}

      <Dialog open={pickerOpen} onOpenChange={setPickerOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t('admin.discounts.pickerTitle')}</DialogTitle>
            <DialogDescription>
              {t('admin.discounts.pickerSubtitle')}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-lumex-stone" />
              <Input
                value={pickerSearch}
                onChange={(e) => setPickerSearch(e.target.value)}
                placeholder={t('admin.products.searchPlaceholder')}
                className="h-10 pl-9"
                autoFocus
              />
            </div>

            <div className="max-h-80 divide-y divide-lumex-mist overflow-y-auto rounded-md border border-lumex-mist">
              {pickerProductsQuery.isLoading ? (
                <div className="flex items-center justify-center py-8">
                  <SparkSpinner size={22} />
                </div>
              ) : (pickerProductsQuery.data?.items ?? []).length === 0 ? (
                <p className="py-8 text-center text-small text-lumex-stone">
                  {t('admin.common.noResults')}
                </p>
              ) : (
                (pickerProductsQuery.data?.items ?? []).map((prod) => (
                  <button
                    key={prod.id}
                    type="button"
                    onClick={() => {
                      setPickerOpen(false);
                      navigate(`/admin/products/${prod.id}?focus=discount`);
                    }}
                    className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left transition-colors hover:bg-lumex-mint-soft/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-lumex-mint"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="size-9 shrink-0 overflow-hidden rounded border border-lumex-mist bg-lumex-sand">
                        <LumexImage
                          src={prod.images[0] ?? ''}
                          alt={getLocalized(prod.name, lang)}
                          className="size-full object-cover"
                        />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-small font-medium text-lumex-graphite">
                          {getLocalized(prod.name, lang)}
                        </p>
                        <p className="font-mono text-caption text-lumex-stone">
                          {prod.sku}
                        </p>
                      </div>
                    </div>
                    <div className="shrink-0 text-right font-mono tabular-nums">
                      <span className="text-small font-semibold text-lumex-graphite">
                        {formatAmd(prod.originalPrice ?? prod.price)}
                      </span>
                      {prod.discount && (
                        <span className="block text-caption text-lumex-mint-deep">
                          {prod.discount.type === 'percent'
                            ? `-${prod.discount.value}%`
                            : `-${formatAmd(prod.discount.value)}`}
                        </span>
                      )}
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteTargets && deleteTargets.length > 0)}
        onOpenChange={(open) => {
          if (!open) setDeleteTargets(null);
        }}
        title={t('admin.discounts.confirmDeleteTitle')}
        description={t('admin.discounts.confirmDeleteDesc', {
          count: deleteTargets?.length ?? 0,
        })}
        variant="destructive"
        confirmLabel={t('admin.discounts.deleteDiscount')}
        loading={bulkDeleteMutation.isPending}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
}
