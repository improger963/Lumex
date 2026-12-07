import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import type { ColumnDef } from '@tanstack/react-table';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { ArrowDownUp, Boxes, Search } from 'lucide-react';
import { toast } from 'sonner';
import { AdminPage } from '../../components/admin/AdminPage';
import { DataTable } from '../../components/admin/DataTable';
import { EmptyStateAdmin } from '../../components/admin/EmptyStateAdmin';
import { StatusPill } from '../../components/admin/StatusPill';
import { ErrorState } from '../../components/common/ErrorState';
import { FieldWrapper } from '../../components/common/FieldWrapper';
import { StockBadge } from '../../components/common/StockBadge';
import { Button } from '../../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import { Input } from '../../components/ui/input';
import { Switch } from '../../components/ui/switch';
import {
  useAdminAdjustStock,
  useAdminProducts,
  useAdminStockMovements,
  useAdminUpdateLowStockThreshold,
  useStoreSettings,
} from '../../features/admin';
import { cn, formatDateTime, getLocalized } from '../../lib/utils';
import {
  stockAdjustmentSchema,
  type StockAdjustmentFormValues,
} from '../../lib/validation';
import {
  ApiError,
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
  const [tab, setTab] = useState<'stock' | 'ledger'>('stock');
  const [search, setSearch] = useState('');
  const [lowStockOnly, setLowStockOnly] = useState(
    () => searchParams.get('low') === '1',
  );
  const [adjustTarget, setAdjustTarget] = useState<AdminProduct | null>(null);
  const [thresholdDrafts, setThresholdDrafts] = useState<Record<string, string>>(
    {},
  );

  useEffect(() => {
    setLowStockOnly(searchParams.get('low') === '1');
  }, [searchParams]);

  const settingsQuery = useStoreSettings();
  const defaultThreshold = settingsQuery.data?.defaultLowStockThreshold ?? 3;

  const productsQuery = useAdminProducts({
    page: 1,
    pageSize: 1000,
    q: search.trim() || undefined,
    stock: lowStockOnly ? 'low' : undefined,
    sort: 'stock_asc',
  });
  const movementsQuery = useAdminStockMovements();
  const adjustMutation = useAdminAdjustStock();
  const thresholdMutation = useAdminUpdateLowStockThreshold();

  const adjustForm = useForm<StockAdjustmentFormValues>({
    resolver: zodResolver(stockAdjustmentSchema),
    defaultValues: {
      delta: 1,
      reason: 'restock',
      note: '',
    },
  });

  const openAdjust = (product: AdminProduct) => {
    setAdjustTarget(product);
    adjustForm.reset({ delta: 5, reason: 'restock', note: '' });
  };

  const handleAdjustSubmit = async (values: StockAdjustmentFormValues) => {
    if (!adjustTarget) return;
    try {
      await adjustMutation.mutateAsync({
        productId: adjustTarget.id,
        delta: values.delta,
        reason: values.reason,
        note: values.note || undefined,
      });
      toast.success(t('adminExtra.stockAdjustedToast'));
      setAdjustTarget(null);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'INVALID_STOCK') {
        adjustForm.setError('delta', { message: 'adminExtra.stockNegativeError' });
        return;
      }
      toast.error(t('common.error'));
    }
  };

  const handleSaveThreshold = async (product: AdminProduct) => {
    const raw = thresholdDrafts[product.id];
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < 0) return;
    try {
      await thresholdMutation.mutateAsync({
        productId: product.id,
        threshold: Math.floor(parsed),
      });
      toast.success(t('adminExtra.inlineSaved'));
    } catch {
      toast.error(t('common.error'));
    }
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
              className="inline-flex min-h-11 items-center break-words font-medium text-ink hover:text-emerald-700"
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
        id: 'threshold',
        header: t('adminExtra.inventoryThresholdLabel'),
        meta: { align: 'center' },
        cell: ({ row }) => {
          const p = row.original;
          const baseThreshold = p.lowStockThreshold ?? defaultThreshold;
          const current =
            thresholdDrafts[p.id] ?? String(baseThreshold);
          return (
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Input
                type="number"
                min={0}
                value={current}
                onChange={(e) =>
                  setThresholdDrafts((prev) => ({
                    ...prev,
                    [p.id]: e.target.value,
                  }))
                }
                className="h-9 [@media(pointer:coarse)]:h-11 w-20 text-center font-sans text-base sm:text-small tabular-nums"
                aria-label={t('adminExtra.inventoryThresholdLabel')}
              />
              {thresholdDrafts[p.id] !== undefined &&
                Number(thresholdDrafts[p.id]) !== baseThreshold && (
                  <Button
                    type="button"
                    size="xs"
                    variant="secondary"
                    className="[@media(pointer:coarse)]:min-h-11"
                    onClick={() => void handleSaveThreshold(p)}
                    disabled={thresholdMutation.isPending}
                  >
                    {t('adminExtra.inlineSave')}
                  </Button>
                )}
            </div>
          );
        },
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
    [lang, t, thresholdDrafts, thresholdMutation.isPending, defaultThreshold],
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
        onRetry={() => {
          void productsQuery.refetch();
          void movementsQuery.refetch();
        }}
      />
    );
  }

  return (
    <AdminPage title={t('adminExtra.inventoryTitle')}>
      <div className="space-y-6">
        <div role="group" aria-label={t('adminExtra.inventoryTitle')} className="flex flex-wrap items-center gap-1 rounded-card border border-border-subtle bg-surface p-2">
          <button
            type="button"
            onClick={() => setTab('stock')}
            aria-pressed={tab === 'stock'}
            className={cn(
              'flex min-h-11 items-center gap-2 border-b-2 px-4 py-2 text-small font-medium transition-colors',
              tab === 'stock'
                ? 'border-emerald-600 text-ink'
                : 'border-transparent text-ink-muted hover:text-ink',
            )}
          >
            <Boxes className="size-4" aria-hidden="true" />
            <span>{t('adminExtra.stockProductsTitle')}</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('ledger')}
            aria-pressed={tab === 'ledger'}
            className={cn(
              'flex min-h-11 items-center gap-2 border-b-2 px-4 py-2 text-small font-medium transition-colors',
              tab === 'ledger'
                ? 'border-emerald-600 text-ink'
                : 'border-transparent text-ink-muted hover:text-ink',
            )}
          >
            <ArrowDownUp className="size-4" aria-hidden="true" />
            <span>{t('adminExtra.stockLedgerTitle')}</span>
          </button>
        </div>

        {tab === 'stock' ? (
          <>
            <div className="flex flex-col gap-3 rounded-card border border-border-subtle bg-surface p-4 shadow-1 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative w-full sm:max-w-sm">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-muted" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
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
            </div>

          <DataTable
            data={productsQuery.data?.items ?? []}
            columns={productColumns}
            getRowId={(r) => r.id}
            isLoading={productsQuery.isLoading}
            virtualize={(productsQuery.data?.items.length ?? 0) > 25}
            maxHeightClassName="max-h-[640px]"
            emptyState={
              <EmptyStateAdmin title={t('admin.common.noResults')} />
            }
          />
        </>
      ) : (
        <DataTable
          data={movementsQuery.data ?? []}
          columns={ledgerColumns}
          getRowId={(r) => r.id}
          isLoading={movementsQuery.isLoading}
          virtualize={(movementsQuery.data?.length ?? 0) > 25}
          maxHeightClassName="max-h-[640px]"
          emptyState={<EmptyStateAdmin title={t('admin.common.noResults')} />}
        />
      )}

      <Dialog
        open={Boolean(adjustTarget)}
        onOpenChange={(open) => {
          if (!open && !adjustMutation.isPending) setAdjustTarget(null);
        }}
      >
        <DialogContent className="lumex-admin-surface max-h-[90dvh] overflow-y-auto sm:max-w-md" showCloseButton={!adjustMutation.isPending}>
          <DialogHeader>
            <DialogTitle>{t('adminExtra.inventoryAdjust')}</DialogTitle>
          </DialogHeader>
          {adjustTarget && (
            <form
              noValidate
              onSubmit={adjustForm.handleSubmit(handleAdjustSubmit)}
              className="space-y-4"
            >
              <div className="rounded-control border border-border-subtle bg-surface-muted/60 p-3 text-small">
                <p className="font-medium text-ink">
                  {getLocalized(adjustTarget.name, lang)}
                </p>
                <p className="font-mono text-caption text-ink-muted">
                  {adjustTarget.sku} · {t('admin.products.columns.stock')}:{' '}
                  {adjustTarget.stock}
                </p>
              </div>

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
                  className="h-11 sm:h-10 w-full rounded-control border border-border-subtle bg-surface px-3 text-base sm:text-small text-ink transition-colors focus-visible:border-emerald-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/20"
                >
                  <option value="restock">
                    {t('adminExtra.inventoryReasonRestock')}
                  </option>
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
              >
                <Input id="adjust-note" {...adjustForm.register('note')} />
              </FieldWrapper>

              <DialogFooter>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setAdjustTarget(null)}
                  disabled={adjustMutation.isPending}
                >
                  {t('admin.common.cancel')}
                </Button>
                <Button type="submit" loading={adjustMutation.isPending} disabled={adjustMutation.isPending}>
                  <span>{t('admin.common.save')}</span>
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
      </div>
    </AdminPage>
  );
}
