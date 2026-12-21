import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { ColumnDef, RowSelectionState } from '@tanstack/react-table';
import { useTranslation } from 'react-i18next';
import { Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { toast } from 'sonner';
import { AdminPage } from '../../components/admin/AdminPage';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import { DataTable } from '../../components/admin/DataTable';
import { EmptyStateAdmin } from '../../components/admin/EmptyStateAdmin';
import { StatusPill, type StatusPillTone } from '../../components/admin/StatusPill';
import { TablePagination } from '../../components/admin/TablePagination';
import { ErrorState } from '../../components/common/ErrorState';
import { LumexImage } from '../../components/common/LumexImage';
import { SparkSpinner } from '../../components/common/SparkSpinner';
import { Button } from '../../components/ui/button';
import { enterExitSlideUp, useLumexVariants } from '../../lib/motion';
import { describeBulkDiscountOutcome } from '../../lib/promotions';
import type { BulkDiscountResult } from '../../services/http/promotions';
import { useVirtualKeyboardOpen } from '../../hooks/useVirtualKeyboardOpen';
import { cn, formatAmd, formatShortDate, getLocalized } from '../../lib/utils';
import { Checkbox } from '../../components/ui/checkbox';
import {
  Dialog,
  DialogBody,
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
import type {
  AdminProduct,
  DiscountStatus,
  Locale,
} from '../../services/types';
import { useUiStore } from '../../store/uiStore';

function getDiscountStatusTone(status: DiscountStatus): StatusPillTone {
  switch (status) {
    case 'active':
      return 'lime';
    case 'scheduled':
      return 'info';
    case 'expired':
    case 'inactive':
    default:
      return 'neutral';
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
  const keyboardOpen = useVirtualKeyboardOpen(selectedIds.length > 0);
  const selectedProducts = useMemo(
    () => items.filter((p) => selectedIds.includes(p.id)),
    [items, selectedIds],
  );

  /**
   * Reports the engine's per-row outcome instead of the intent.
   *
   * `product-discounts/bulk` answers with the rows it re-read plus a machine reason for
   * every refusal (a campaign without a window cannot be activated, a product may have
   * lost its discount in the meantime), so a batch that moved nothing can no longer
   * toast as if the whole selection did (BUG-017).
   */
  const reportBulk = (result: BulkDiscountResult, active: boolean) => {
    const outcome = describeBulkDiscountOutcome(result);
    if (outcome.kind === 'applied') {
      toast.success(
        t(active ? 'admin.discounts.activatedToast' : 'admin.discounts.deactivatedToast'),
      );
      return;
    }
    toast.warning(
      t('admin.discounts.partialToast', {
        changed: outcome.changed,
        refused: outcome.refused,
      }),
    );
  };

  const handleToggleSingle = async (product: AdminProduct) => {
    const nextActive = !(product.discount?.active ?? false);
    try {
      reportBulk(
        await bulkToggleMutation.mutateAsync({
          ids: [product.id],
          active: nextActive,
        }),
        nextActive,
      );
    } catch {
      toast.error(t('common.error'));
    }
  };

  const handleBulkToggle = async (active: boolean) => {
    if (selectedIds.length === 0) return;
    try {
      reportBulk(await bulkToggleMutation.mutateAsync({ ids: selectedIds, active }), active);
      setRowSelection({});
    } catch {
      toast.error(t('common.error'));
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTargets || deleteTargets.length === 0) return;
    try {
      const outcome = describeBulkDiscountOutcome(
        await bulkDeleteMutation.mutateAsync(deleteTargets.map((p) => p.id)),
      );
      if (outcome.kind === 'applied') {
        toast.success(t('toast.discountDeleted'));
      } else {
        toast.warning(
          t('admin.discounts.partialToast', {
            changed: outcome.changed,
            refused: outcome.refused,
          }),
        );
      }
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
              <div className="size-12 shrink-0 overflow-hidden rounded-control border border-border-subtle bg-surface p-1">
                <LumexImage
                  src={p.images[0] ?? ''}
                  alt={getLocalized(p.name, lang)}
                  fit="contain"
                  sizes="48px"
                  className="size-full"
                />
              </div>
              <div className="min-w-0">
                <p className="max-w-[240px] break-words font-medium text-ink">
                  {getLocalized(p.name, lang)}
                </p>
                <span className="font-mono text-caption text-ink-muted">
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
          <span className="block text-right font-sans text-ink-muted tabular-nums whitespace-nowrap">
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
          if (!d) return <span className="text-ink-muted">—</span>;
          return (
            <div className="flex items-center justify-end gap-2 whitespace-nowrap">
              <span className="font-sans font-semibold text-lime-700 tabular-nums">
                {d.type === 'percent' ? `-${d.value}%` : `-${formatAmd(d.value)}`}
              </span>
              <span className="text-caption text-ink-muted">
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
          <span className="block text-right font-sans font-semibold text-ink tabular-nums whitespace-nowrap">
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
              <StatusPill tone={getDiscountStatusTone(status)} dot>
                {t(`admin.discounts.status.${status}`)}
              </StatusPill>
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
              <span className="text-caption text-ink-muted">
                {t('admin.discounts.noDates')}
              </span>
            );
          }
          const startLabel = d.startsAt ? formatShortDate(d.startsAt, lang) : '—';
          const endLabel = d.endsAt ? formatShortDate(d.endsAt, lang) : '∞';
          return (
            <span className="text-caption text-ink-muted tabular-nums">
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
                className="[@media(pointer:coarse)]:size-11"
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
                className="[@media(pointer:coarse)]:size-11 text-ink-muted hover:bg-status-danger/10 hover:text-status-danger"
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

  const bulkBarVariants = useLumexVariants(enterExitSlideUp);

  const hasFilters = Boolean(
    qParam || typeParam !== 'all' || statusParam !== 'all' || expiringSoonParam,
  );

  if (discountsQuery.isError) {
    return <ErrorState onRetry={() => void discountsQuery.refetch()} />;
  }

  return (
    <AdminPage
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
    >
      <div className="space-y-5">
        <div className="grid grid-cols-1 gap-3 rounded-card border border-border-subtle bg-surface p-4 shadow-1 sm:grid-cols-2 lg:grid-cols-12">
          <div className="relative lg:col-span-4">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-muted" />
            <Input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              aria-label={t('admin.discounts.searchPlaceholder')}
              placeholder={t('admin.discounts.searchPlaceholder')}
              className="h-11 sm:h-10 pl-9"
            />
          </div>

          <select
            value={typeParam}
            onChange={(e) => updateParam('type', e.target.value)}
            aria-label={t('admin.discounts.filters.type')}
            className="h-11 sm:h-10 rounded-control border border-border-subtle bg-surface px-3 text-base sm:text-small text-ink transition-colors focus-visible:border-lime-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700/20 lg:col-span-2"
          >
            <option value="all">{t('admin.discounts.filters.typeAll')}</option>
            <option value="percent">{t('discount.percent')}</option>
            <option value="fixed">{t('discount.fixed')}</option>
          </select>

          <select
            value={statusParam}
            onChange={(e) => updateParam('status', e.target.value)}
            aria-label={t('admin.discounts.filters.status')}
            className="h-11 sm:h-10 rounded-control border border-border-subtle bg-surface px-3 text-base sm:text-small text-ink transition-colors focus-visible:border-lime-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700/20 lg:col-span-2"
          >
            <option value="all">{t('admin.discounts.filters.statusAll')}</option>
            <option value="active">{t('admin.discounts.status.active')}</option>
            <option value="scheduled">{t('admin.discounts.status.scheduled')}</option>
            <option value="expired">{t('admin.discounts.status.expired')}</option>
            <option value="inactive">{t('admin.discounts.status.inactive')}</option>
          </select>

          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 lg:col-span-4">
            <label className="flex min-h-11 sm:min-h-10 cursor-pointer items-center gap-2 rounded-control border border-border-subtle bg-surface-muted/70 px-3 py-2 text-small font-medium text-ink">
              <Switch
                checked={expiringSoonParam}
                onCheckedChange={(val) =>
                  updateParam('expiringSoon', val ? 'true' : 'false')
                }
              />
              <span className="min-w-0">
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
        isFetching={discountsQuery.isFetching}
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
                <Button variant="secondary" size="sm" onClick={resetFilters}>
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

      <AnimatePresence initial={false}>
        {selectedIds.length > 0 && (
          <motion.div
            key="discounts-bulk-bar"
            variants={bulkBarVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
            aria-live="polite"
            className={cn(
              'safe-bottom-bar sticky bottom-0 z-20 flex max-h-[45dvh] flex-wrap items-center justify-between gap-3 overflow-y-auto overscroll-contain rounded-card border border-lime-200 bg-surface px-4 py-3 text-ink shadow-2 sm:bottom-3',
              keyboardOpen && 'hidden sm:flex',
            )}
          >
            <span className="rounded-full bg-lime-50 px-3 py-1 text-small font-semibold text-lime-700">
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
                variant="secondary"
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
                disabled={bulkToggleMutation.isPending || bulkDeleteMutation.isPending}
              >
                {t('admin.discounts.deleteDiscount')}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setRowSelection({})}
                disabled={bulkToggleMutation.isPending || bulkDeleteMutation.isPending}
              >
                {t('admin.common.clearSelection')}
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <Dialog open={pickerOpen} onOpenChange={setPickerOpen}>
        <DialogContent width="lg" className="lumex-admin-surface">
          <DialogHeader>
            <DialogTitle>{t('admin.discounts.pickerTitle')}</DialogTitle>
            <DialogDescription>
              {t('admin.discounts.pickerSubtitle')}
            </DialogDescription>
          </DialogHeader>

          <DialogBody className="overflow-y-hidden pt-0">
            <div className="flex min-h-0 flex-1 flex-col gap-3">
            <div className="relative shrink-0">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-muted" />
              <Input
                value={pickerSearch}
                onChange={(e) => setPickerSearch(e.target.value)}
                aria-label={t('admin.products.searchPlaceholder')}
                placeholder={t('admin.products.searchPlaceholder')}
                className="h-11 sm:h-10 pl-9"
                autoFocus
              />
            </div>

            <div className="min-h-0 flex-1 divide-y divide-border-subtle overflow-y-auto rounded-control border border-border-subtle">
              {pickerProductsQuery.isLoading ? (
                <div className="flex items-center justify-center py-8">
                  <SparkSpinner size={22} />
                </div>
              ) : pickerProductsQuery.isError ? (
                <ErrorState onRetry={() => void pickerProductsQuery.refetch()} />
              ) : (pickerProductsQuery.data?.items ?? []).length === 0 ? (
                <p className="py-8 text-center text-small text-ink-muted">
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
                    className="flex min-h-14 w-full flex-wrap items-center justify-between gap-3 px-3 py-3 text-left transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--motion-button) hover:bg-lime-50/70 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-lime-700 motion-reduce:transition-none motion-reduce:transform-none"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="size-9 shrink-0 overflow-hidden rounded-control border border-border-subtle bg-surface p-1">
                        <LumexImage
                          src={prod.images[0] ?? ''}
                          alt={getLocalized(prod.name, lang)}
                          fit="contain"
                          sizes="36px"
                          className="size-full"
                        />
                      </div>
                      <div className="min-w-0">
                        <p className="break-words text-small font-medium text-ink">
                          {getLocalized(prod.name, lang)}
                        </p>
                        <p className="font-mono text-caption text-ink-muted">
                          {prod.sku}
                        </p>
                      </div>
                    </div>
                    <div className="shrink-0 text-right font-sans tabular-nums">
                      <span className="text-small font-semibold text-ink">
                        {formatAmd(prod.originalPrice ?? prod.price)}
                      </span>
                      {prod.discount && (
                        <span className="block text-caption font-semibold text-lime-700">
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
          </DialogBody>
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
    </AdminPage>
  );
}
