import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { ArrowDownUp, Boxes, Search } from 'lucide-react';
import { AdminPage } from '../../components/admin/AdminPage';
import { DataTable } from '../../components/admin/DataTable';
import { EmptyStateAdmin } from '../../components/admin/EmptyStateAdmin';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import { InventoryPlanning } from '../../components/admin/InventoryPlanning';
import { OperationRecovery, RetailFormGuard, retailSelectClass } from '../../components/admin/RetailFormGuard';
import { useRetailOperation } from '../../hooks/admin/useRetailOperation';
import { api } from '../../services/apiClient';
import { StatusPill } from '../../components/admin/StatusPill';
import { ErrorState } from '../../components/common/ErrorState';
import { FieldWrapper } from '../../components/common/FieldWrapper';
import { SelectionIndicator } from '../../components/common/MotionPrimitives';
import { StockBadge } from '../../components/common/StockBadge';
import { Button } from '../../components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import { Input } from '../../components/ui/input';
import { Switch } from '../../components/ui/switch';
import {
  useAdminProducts,
  useAdminStockMovements,
} from '../../features/admin';
import { cn, formatDateTime, getLocalized } from '../../lib/utils';
import { queryKeys } from '../../lib/queryKeys';
import {
  stockAdjustmentSchema,
  type StockAdjustmentFormValues,
} from '../../lib/validation';
import {
  type AdminProduct,
  type Locale,
  type StockMovement,
  type StockMovementReason,
} from '../../services/types';
import { useUiStore } from '../../store/uiStore';

function getReasonLabelKey(reason: StockMovementReason): string {
  switch (reason) {
    case 'order':
      return 'adminExtra.stockMovementOrder';
    case 'cancel_restore':
      return 'adminExtra.stockMovementCancelRestore';
    case 'return_restore':
      return 'adminExtra.stockMovementReturnRestore';
    case 'restock':
      return 'adminExtra.inventoryReasonRestock';
    case 'deduction':
      return 'retail.deduction';
    case 'damage':
      return 'adminExtra.inventoryReasonDamage';
    case 'correction':
    default:
      return 'adminExtra.inventoryReasonCorrection';
  }
}

export function InventoryPage() {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;

  const [searchParams, setSearchParams] = useSearchParams();
  const [tab, setTab] = useState<'stock' | 'ledger' | 'incoming' | 'planning'>('stock');
  const [page, setPage] = useState(1);
  const [stockFilter, setStockFilter] = useState<'all' | 'out' | 'incoming'>('all');
  const [reviewAdjustment, setReviewAdjustment] = useState<StockAdjustmentFormValues | null>(null);
  const [discardAdjustment, setDiscardAdjustment] = useState(false);
  const [search, setSearch] = useState('');
  const [lowStockOnly, setLowStockOnly] = useState(
    () => searchParams.get('low') === '1',
  );
  const [adjustTarget, setAdjustTarget] = useState<AdminProduct | null>(null);

  useEffect(() => {
    setLowStockOnly(searchParams.get('low') === '1');
  }, [searchParams]);

  const productsQuery = useAdminProducts({
    page,
    pageSize: 50,
    q: search.trim() || undefined,
    stock: stockFilter === 'out' ? 'out' : lowStockOnly ? 'low' : undefined,
    incomingOnly: stockFilter === 'incoming',
    sort: 'stock_asc',
  });
  const movementsQuery = useAdminStockMovements();
  const operation = useRetailOperation('inventory', ['stockChanged', 'productChanged']);

  const adjustForm = useForm<StockAdjustmentFormValues>({
    resolver: zodResolver(stockAdjustmentSchema),
    defaultValues: {
      delta: 1,
      reason: 'restock',
      note: '',
    },
  });

  const adjustVariantId = adjustForm.watch('variantId');
  const adjustVariants = adjustTarget?.variants ?? [];
  const hasAdjustVariants = adjustVariants.length > 0;
  const productPictureQuery = useQuery({
    queryKey: queryKeys.admin.inventoryPicture.product(adjustTarget?.id),
    queryFn: () => api.inventoryApi.getPicture(`product:${adjustTarget!.id}`),
    enabled: Boolean(adjustTarget) && !hasAdjustVariants,
    staleTime: 0,
  });
  const variantPictureQuery = useQuery({
    queryKey: queryKeys.admin.inventoryPicture.variant(adjustVariantId),
    queryFn: () => api.inventoryApi.getPicture(`variant:${adjustVariantId}`),
    enabled: Boolean(adjustTarget) && hasAdjustVariants && Boolean(adjustVariantId),
    staleTime: 0,
  });
  const adjustPicture = hasAdjustVariants ? variantPictureQuery.data : productPictureQuery.data;
  const adjustPictureLoading = hasAdjustVariants ? variantPictureQuery.isLoading : productPictureQuery.isLoading;
  const adjustPictureError = hasAdjustVariants ? variantPictureQuery.isError : productPictureQuery.isError;
  const retryAdjustPicture = () => {
    if (hasAdjustVariants) void variantPictureQuery.refetch();
    else void productPictureQuery.refetch();
  };

  const openAdjust = (product: AdminProduct) => {
    setAdjustTarget(product);
    setReviewAdjustment(null);
    adjustForm.reset({ delta: 1, reason: 'restock', note: '', variantId: '' });
  };

  const closeAdjustment = () => {
    if (operation.busy) return;
    if (adjustForm.formState.isDirty) setDiscardAdjustment(true); else setAdjustTarget(null);
  };
  const handleAdjustSubmit = (values: StockAdjustmentFormValues) => {
    if (hasAdjustVariants && !values.variantId) {
      adjustForm.setError('variantId', { message: 'retail.errors.VARIANT_REQUIRED' });
      return;
    }
    if (!adjustPicture) {
      adjustForm.setError('root', { message: 'adminExtra.inventoryUnavailable' });
      return;
    }
    setReviewAdjustment(values);
  };
  const commitAdjustment = async () => {
    if (!adjustTarget || !reviewAdjustment || !adjustPicture) return;
    const payload = { productId: adjustTarget.id, expectedVersion: adjustTarget.version ?? 1,
      change: { kind: 'adjust' as const, ...reviewAdjustment, variantId: reviewAdjustment.variantId || undefined } };
    const saved = await operation.execute('inventory_change', payload, (operationId) => api.adminCommitInventory({ ...payload, operationId }));
    if (saved) { setReviewAdjustment(null); setAdjustTarget(null); adjustForm.reset(); }
  };

  const productColumns = useMemo<ColumnDef<AdminProduct, unknown>[]>(
    () => [
      {
        id: 'code',
        header: t('admin.products.columns.code'),
        cell: ({ row }) => (
          <span className="font-mono text-caption font-medium text-ink tabular-nums">
            #{row.original.internalCode}
          </span>
        ),
      },
      {
        id: 'product',
        header: t('admin.products.columns.product'),
        cell: ({ row }) => (
          <div className="min-w-[200px]">
            <Link
              to={`/admin/products/${row.original.id}/edit`}
              className="inline-flex min-h-11 items-center break-words font-medium text-ink hover:text-lime-700"
            >
              {getLocalized(row.original.name, lang)}
            </Link>
            <p className="font-mono text-caption text-ink-muted">
              {row.original.sku}
            </p>
          </div>
        ),
      },
      {
        id: 'stock',
        header: t('admin.products.columns.stock'),
        meta: { align: 'center' },
        cell: ({ row }) => (
          <div className="flex flex-col items-center gap-1">
            <span className="font-sans text-small font-semibold tabular-nums">
              {row.original.stock}
            </span>
            <StockBadge stock={row.original.stock} threshold={row.original.lowStockThreshold} />
          </div>
        ),
      },
      {
        id: 'actions',
        header: t('admin.common.actions'),
        meta: { align: 'right' },
        cell: ({ row }) => (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => openAdjust(row.original)}
          >
            <ArrowDownUp className="size-3.5" aria-hidden="true" />
            <span>{t('adminExtra.inventoryAdjust')}</span>
          </Button>
        ),
      },
    ],
    [lang, t],
  );

  const ledgerColumns = useMemo<ColumnDef<StockMovement, unknown>[]>(
    () => [
      {
        id: 'date',
        header: t('adminExtra.auditDate'),
        cell: ({ row }) => (
          <span className="text-caption text-ink-muted whitespace-nowrap">
            {formatDateTime(row.original.createdAt, lang)}
          </span>
        ),
      },
      {
        id: 'product',
        header: t('admin.products.columns.product'),
        cell: ({ row }) => (
          <div className="min-w-[180px]">
            <p className="font-medium text-ink">
              {getLocalized(row.original.productName, lang)}
            </p>
            <p className="font-mono text-caption text-ink-muted">
              {row.original.sku}
            </p>
          </div>
        ),
      },
      {
        id: 'delta',
        header: t('adminExtra.stockDeltaLabel'),
        meta: { align: 'center' },
        cell: ({ row }) => {
          const d = row.original.delta;
          return (
            <StatusPill
              tone={d > 0 ? 'success' : 'danger'}
              className="font-sans tabular-nums"
            >
              {d > 0 ? `+${d}` : d}
            </StatusPill>
          );
        },
      },
      {
        id: 'beforeAfter',
        header: t('adminExtra.stockBeforeAfter'),
        meta: { align: 'center' },
        cell: ({ row }) => (
          <span className="font-sans text-small tabular-nums text-ink-muted">
            {row.original.previousStock} → {row.original.nextStock}
          </span>
        ),
      },
      {
        id: 'reason',
        header: t('adminExtra.stockReasonLabel'),
        cell: ({ row }) => (
          <div className="space-y-1">
            <p className="text-small text-ink">
              {t(getReasonLabelKey(row.original.reason))}
            </p>
            {(row.original.refOrderId || row.original.note || row.original.actorName) && (
              <p className="font-mono text-caption text-ink-muted">
                {[
                  row.original.refOrderId,
                  row.original.refPurchaseId,
                  row.original.refReturnId,
                  row.original.variantId,
                  row.original.actorName,
                  row.original.note,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            )}
          </div>
        ),
      },
    ],
    [lang, t],
  );

  if (productsQuery.isError || movementsQuery.isError) {
    return (
      <ErrorState
        error={productsQuery.error ?? movementsQuery.error}
        onRetry={() => {
          void productsQuery.refetch();
          void movementsQuery.refetch();
        }}
      />
    );
  }

  return (
    <AdminPage title={t('adminExtra.inventoryTitle')}>
      <RetailFormGuard dirty={Boolean(adjustTarget && adjustForm.formState.isDirty)} busy={operation.busy} />
      <div className="space-y-6">
        <p className="text-small text-ink-muted">{t('retail.availableHint')}</p>
        <OperationRecovery pending={Boolean(operation.pending)} busy={operation.busy} onRecover={() => void operation.recover().then((result) => {
          if (result) { setReviewAdjustment(null); setAdjustTarget(null); adjustForm.reset(); }
        })} />
        <div role="group" aria-label={t('adminExtra.inventoryTitle')} className="flex flex-wrap items-center gap-1 rounded-card border border-border-subtle bg-surface p-2">
          <button
            type="button"
            onClick={() => setTab('stock')}
            aria-pressed={tab === 'stock'}
            className={cn(
              'relative flex min-h-11 items-center gap-2 rounded-control px-4 py-2 text-small font-medium transition-colors active:scale-[0.98] motion-reduce:transition-none',
              tab === 'stock'
                ? 'text-ink'
                : 'text-ink-muted hover:text-ink',
            )}
          >
            {tab === 'stock' && (
              <SelectionIndicator
                layoutId="inventory-tab-indicator"
                className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-lime-600"
              />
            )}
            <Boxes className="size-4" aria-hidden="true" />
            <span>{t('adminExtra.stockProductsTitle')}</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('ledger')}
            aria-pressed={tab === 'ledger'}
            className={cn(
              'relative flex min-h-11 items-center gap-2 rounded-control px-4 py-2 text-small font-medium transition-colors active:scale-[0.98] motion-reduce:transition-none',
              tab === 'ledger'
                ? 'text-ink'
                : 'text-ink-muted hover:text-ink',
            )}
          >
            {tab === 'ledger' && (
              <SelectionIndicator
                layoutId="inventory-tab-indicator"
                className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-lime-600"
              />
            )}
            <ArrowDownUp className="size-4" aria-hidden="true" />
            <span>{t('adminExtra.stockLedgerTitle')}</span>
          </button>
          {(['incoming', 'planning'] as const).map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setTab(value)}
              aria-pressed={tab === value}
              className={cn(
                'relative flex min-h-11 items-center gap-2 rounded-control px-4 py-2 text-small font-medium transition-colors active:scale-[0.98] motion-reduce:transition-none',
                tab === value
                  ? 'text-ink'
                  : 'text-ink-muted hover:text-ink',
              )}
            >
              {tab === value && (
                <SelectionIndicator
                  layoutId="inventory-tab-indicator"
                  className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-lime-600"
                />
              )}
              <span>{t(`retail.${value}`)}</span>
            </button>
          ))}
        </div>

        {tab === 'stock' ? (
          <>
            <div className="flex flex-col gap-3 rounded-card border border-border-subtle bg-surface p-4 shadow-1 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative w-full sm:max-w-sm">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-muted" />
                <Input
                  value={search}
                  onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                  placeholder={t('admin.products.searchPlaceholder')}
                  aria-label={t('admin.products.searchPlaceholder')}
                  className="h-11 sm:h-10 pl-9"
                />
              </div>
              <label className="flex min-h-11 sm:min-h-0 cursor-pointer items-center gap-3 text-small font-medium text-ink">
                <Switch
                  checked={lowStockOnly}
                  onCheckedChange={(val) => {
                    const nextLow = Boolean(val);
                    setLowStockOnly(nextLow);
                    setPage(1);
                    const nextParams = new URLSearchParams(searchParams);
                    if (nextLow) {
                      nextParams.set('low', '1');
                    } else {
                      nextParams.delete('low');
                    }
                    setSearchParams(nextParams, { replace: true });
                  }}
                />
                <span>{t('adminExtra.lowStockOnlyFilter')}</span>
              </label>
              <select className={`${retailSelectClass} sm:max-w-xs`} aria-label={t('admin.products.columns.stock')} value={stockFilter}
                onChange={(event) => { setStockFilter(event.target.value as typeof stockFilter); setPage(1); }}>
                <option value="all">{t('admin.common.all')}</option><option value="out">{t('retail.outOfStock')}</option><option value="incoming">{t('retail.onOrder')}</option>
              </select>
            </div>

          <DataTable
            scrollRestoreId="inventory-stock"
            data={productsQuery.data?.items ?? []}
            columns={productColumns}
            getRowId={(r) => r.id}
            isLoading={productsQuery.isLoading}
            isFetching={productsQuery.isFetching}
            virtualize={(productsQuery.data?.items.length ?? 0) > 25}
            maxHeightClassName="max-h-[640px]"
            emptyState={
              <EmptyStateAdmin title={t('admin.common.noResults')} />
            }
          />
          <div className="flex gap-2"><Button variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>{t('retail.previous')}</Button>
            <Button variant="secondary" disabled={page >= (productsQuery.data?.totalPages ?? 1)} onClick={() => setPage(page + 1)}>{t('retail.next')}</Button></div>
        </>
      ) : tab === 'ledger' ? (
        <DataTable
          scrollRestoreId="inventory-ledger"
          data={movementsQuery.data ?? []}
          columns={ledgerColumns}
          getRowId={(r) => r.id}
          isLoading={movementsQuery.isLoading}
          isFetching={movementsQuery.isFetching}
          virtualize={(movementsQuery.data?.length ?? 0) > 25}
          maxHeightClassName="max-h-[640px]"
          emptyState={<EmptyStateAdmin title={t('admin.common.noResults')} />}
        />
      ) : <InventoryPlanning incomingOnly={tab === 'incoming'} />}

      <Dialog
        open={Boolean(adjustTarget) && !discardAdjustment}
        onOpenChange={(open) => {
          if (!open) {
            if (reviewAdjustment) {
              if (!operation.busy) setReviewAdjustment(null);
              return;
            }
            closeAdjustment();
          }
        }}
      >
        <DialogContent width="md" className="lumex-admin-surface" showCloseButton={!operation.busy}>
          <DialogHeader>
            <DialogTitle>{t('adminExtra.inventoryAdjust')}</DialogTitle>
          </DialogHeader>
          {adjustTarget && (
            <>
              <form
                noValidate
                onSubmit={adjustForm.handleSubmit(handleAdjustSubmit)}
                className={reviewAdjustment ? 'hidden' : 'flex min-h-0 flex-1 flex-col'}
              >
                <DialogBody className="pt-0">
                <div className="rounded-control border border-border-subtle bg-surface-muted/60 p-3 text-small">
                  <p className="font-medium text-ink">
                    {getLocalized(adjustTarget.name, lang)}
                  </p>
                  <p className="font-mono text-caption text-ink-muted">
                    {adjustTarget.sku}
                  </p>
                </div>

                {hasAdjustVariants && (
                  <FieldWrapper
                    htmlFor="adjust-variant"
                    label={t('retail.variant')}
                    required
                    error={adjustForm.formState.errors.variantId?.message ? t(adjustForm.formState.errors.variantId.message) : undefined}
                  >
                    <select id="adjust-variant" className={retailSelectClass} {...adjustForm.register('variantId')} disabled={operation.busy}>
                      <option value="">{t('retail.select')}</option>
                      {adjustVariants.map((variant) => (
                        <option key={variant.id} value={variant.id}>{getLocalized(variant.label, lang) || variant.id}</option>
                      ))}
                    </select>
                  </FieldWrapper>
                )}

                {adjustPicture ? (
                  <dl className="grid grid-cols-2 gap-2 rounded-control border border-border-subtle bg-surface-muted/50 p-3 text-caption sm:grid-cols-4">
                    {(
                      [
                        ['onHand', t('adminExtra.inventoryOnHand'), adjustPicture.totals.onHand],
                        ['reserved', t('adminExtra.inventoryReserved'), adjustPicture.totals.reserved],
                        ['available', t('adminExtra.inventoryAvailable'), adjustPicture.totals.available],
                        ['incoming', t('adminExtra.inventoryIncoming'), adjustPicture.totals.incoming],
                      ] as const
                    ).map(([key, label, value]) => (
                      <div key={key}>
                        <dt className="text-ink-muted">{label}</dt>
                        <dd className="font-sans text-small font-semibold text-ink tabular-nums">{value}</dd>
                      </div>
                    ))}
                  </dl>
                ) : (
                  <div role="status" className="flex flex-wrap items-center gap-2 text-caption text-ink-muted">
                    <span>{adjustPictureLoading ? t('common.loading') : t('adminExtra.inventoryUnavailable')}</span>
                    {adjustPictureError && !adjustPictureLoading && (
                      <Button type="button" variant="secondary" size="sm" onClick={retryAdjustPicture}>
                        {t('common.retry')}
                      </Button>
                    )}
                  </div>
                )}
                {adjustForm.formState.errors.root?.message && (
                  <p role="alert" className="text-caption text-lumex-error-text">
                    {t(adjustForm.formState.errors.root.message)}
                  </p>
                )}
                <p className="text-caption text-ink-muted">{t('adminExtra.inventoryManagedHint')}</p>
                <FieldWrapper
                  htmlFor="adjust-delta"
                  label={t('adminExtra.stockDeltaLabel')}
                  error={
                    adjustForm.formState.errors.delta?.message
                      ? t(adjustForm.formState.errors.delta.message)
                      : undefined
                  }
                  required
                >
                  <Input
                    id="adjust-delta"
                    type="number"
                    step="1"
                    {...adjustForm.register('delta', { valueAsNumber: true })}
                    className="font-sans tabular-nums"
                  />
                </FieldWrapper>

                <FieldWrapper
                  htmlFor="adjust-reason"
                  label={t('adminExtra.stockReasonLabel')}
                  required
                >
                  <select
                    id="adjust-reason"
                    {...adjustForm.register('reason')}
                    className="h-11 sm:h-10 w-full rounded-control border border-border-subtle bg-surface px-3 text-base sm:text-small text-ink transition-colors focus-visible:border-lime-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700/20"
                  >
                    <option value="restock">
                      {t('adminExtra.inventoryReasonRestock')}
                    </option>
                    <option value="deduction">{t('retail.deduction')}</option>
                    <option value="damage">
                      {t('adminExtra.inventoryReasonDamage')}
                    </option>
                    <option value="correction">
                      {t('adminExtra.inventoryReasonCorrection')}
                    </option>
                  </select>
                </FieldWrapper>

                <FieldWrapper
                  htmlFor="adjust-note"
                  label={t('adminExtra.stockNoteLabel')}
                  required
                  error={adjustForm.formState.errors.note?.message ? t(adjustForm.formState.errors.note.message) : undefined}
                >
                  <Input id="adjust-note" {...adjustForm.register('note')} />
                </FieldWrapper>
                </DialogBody>

                <DialogFooter>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={closeAdjustment}
                    disabled={operation.busy}
                  >
                    {t('admin.common.cancel')}
                  </Button>
                  <Button type="submit" loading={operation.busy} disabled={operation.busy || !adjustPicture}>
                    <span>{t('admin.common.save')}</span>
                  </Button>
                </DialogFooter>
              </form>

              {reviewAdjustment && (
                <div className="flex min-h-0 flex-1 flex-col">
                  <DialogBody className="pt-0">
                  <div className="space-y-2 rounded-control border border-border-subtle bg-surface-muted/60 p-3 text-small">
                    <p className="font-medium text-ink">
                      {getLocalized(adjustTarget.name, lang)}
                      {reviewAdjustment.variantId ? ` · ${reviewAdjustment.variantId}` : ''}
                    </p>
                    {adjustPicture && (
                      <p className="font-sans tabular-nums text-ink">
                        {t('adminExtra.inventoryAvailable')}: {adjustPicture.totals.available} →{' '}
                        {adjustPicture.totals.available + reviewAdjustment.delta}
                      </p>
                    )}
                    <p className="text-caption text-ink-muted">
                      {t(getReasonLabelKey(reviewAdjustment.reason))}: {reviewAdjustment.note}
                    </p>
                  </div>
                  </DialogBody>
                  <DialogFooter>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => setReviewAdjustment(null)}
                      disabled={operation.busy}
                    >
                      {t('admin.common.cancel')}
                    </Button>
                    <Button
                      type="button"
                      onClick={() => void commitAdjustment()}
                      loading={operation.busy}
                      disabled={operation.busy}
                    >
                      <span>{t('admin.common.confirm')}</span>
                    </Button>
                  </DialogFooter>
                </div>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={discardAdjustment}
        onOpenChange={setDiscardAdjustment}
        title={t('retail.unsaved')}
        description={t('retail.unsavedHint')}
        onConfirm={() => { setDiscardAdjustment(false); setReviewAdjustment(null); setAdjustTarget(null); adjustForm.reset(); }}
      />
      </div>
    </AdminPage>
  );
}
