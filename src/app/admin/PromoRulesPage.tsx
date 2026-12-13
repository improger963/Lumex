import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { isPromoRuleExpiringSoon } from '../../lib/pricing';
import type { ColumnDef } from '@tanstack/react-table';
import { useTranslation } from 'react-i18next';
import { Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { AdminPage } from '../../components/admin/AdminPage';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import { DataTable } from '../../components/admin/DataTable';
import { EmptyStateAdmin } from '../../components/admin/EmptyStateAdmin';
import { StatusPill } from '../../components/admin/StatusPill';
import { ErrorState } from '../../components/common/ErrorState';
import { FieldWrapper } from '../../components/common/FieldWrapper';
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
import { Label } from '../../components/ui/label';
import { Switch } from '../../components/ui/switch';
import {
  useAdminCreatePromoRule,
  useAdminDeletePromoRule,
  useAdminUpdatePromoRule,
  usePromoRules,
} from '../../features/admin';
import { useBrands } from '../../hooks/useBrands';
import { useCategories } from '../../hooks/useCategories';
import { formatAmd, formatShortDate, getLocalized } from '../../lib/utils';
import type { Locale, PromoRule } from '../../services/types';
import { useUiStore } from '../../store/uiStore';

export function PromoRulesPage() {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const [searchParams, setSearchParams] = useSearchParams();
  const expiringOnly = searchParams.get('expiring') === '1';

  const rulesQuery = usePromoRules();
  const categoriesQuery = useCategories();
  const brandsQuery = useBrands();
  const createMutation = useAdminCreatePromoRule();
  const updateMutation = useAdminUpdatePromoRule();
  const deleteMutation = useAdminDeletePromoRule();

  const [modalOpen, setModalOpen] = useState(false);
  const [targetType, setTargetType] = useState<'category' | 'brand'>('category');
  const [targetId, setTargetId] = useState('');
  const [discountType, setDiscountType] = useState<'percent' | 'fixed'>('percent');
  const [discountValue, setDiscountValue] = useState('10');
  const [endsAt, setEndsAt] = useState('');
  const [active, setActive] = useState(true);
  const [deleteTarget, setDeleteTarget] = useState<PromoRule | null>(null);

  useEffect(() => {
    if (searchParams.get('new') !== '1' || !categoriesQuery.data) return;
    setTargetId(categoriesQuery.data[0]?.id ?? '');
    setModalOpen(true);
    setSearchParams((previous) => { const next = new URLSearchParams(previous); next.delete('new'); return next; }, { replace: true });
  }, [searchParams, setSearchParams, categoriesQuery.data]);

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

  const openCreate = () => {
    const firstCat = categoriesQuery.data?.[0]?.id ?? '';
    setTargetType('category');
    setTargetId(firstCat);
    setDiscountType('percent');
    setDiscountValue('10');
    setEndsAt('');
    setActive(true);
    setModalOpen(true);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const numeric = Number(discountValue);
    if (!targetId || !Number.isFinite(numeric) || numeric <= 0) {
      toast.error(t('validation.required'));
      return;
    }
    if (discountType === 'percent' && (numeric < 1 || numeric > 100)) {
      toast.error(t('admin.coupons.errors.percentRange'));
      return;
    }
    try {
      await createMutation.mutateAsync({
        targetType,
        targetId,
        discount: {
          type: discountType,
          value: numeric,
          endsAt: endsAt
            ? new Date(`${endsAt}T23:59:59.000Z`).toISOString()
            : undefined,
          active,
        },
      });
      toast.success(t('adminExtra.promoCreatedToast'));
      setModalOpen(false);
    } catch {
      toast.error(t('common.error'));
    }
  };

  const handleToggle = async (rule: PromoRule) => {
    try {
      await updateMutation.mutateAsync({
        id: rule.id,
        payload: {
          discount: { ...rule.discount, active: !rule.discount.active },
        },
      });
      toast.success(
        rule.discount.active
          ? t('admin.discounts.deactivatedToast')
          : t('admin.discounts.activatedToast'),
      );
    } catch {
      toast.error(t('common.error'));
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteMutation.mutateAsync(deleteTarget.id);
      toast.success(t('adminExtra.promoDeletedToast'));
      setDeleteTarget(null);
    } catch {
      toast.error(t('common.error'));
    }
  };

  const columns = useMemo<ColumnDef<PromoRule, unknown>[]>(
    () => [
      {
        id: 'targetType',
        header: t('adminExtra.promoTargetType'),
        cell: ({ row }) => (
          <StatusPill tone={row.original.targetType === 'category' ? 'lime' : 'info'}>
            {row.original.targetType === 'category'
              ? t('adminExtra.promoTargetCategory')
              : t('adminExtra.promoTargetBrand')}
          </StatusPill>
        ),
      },
      {
        id: 'target',
        header: t('adminExtra.promoTargetLabel'),
        cell: ({ row }) => {
          const r = row.original;
          const label =
            r.targetType === 'category'
              ? categoryMap.get(r.targetId) ?? r.targetId
              : brandMap.get(r.targetId) ?? r.targetId;
          return <span className="break-words font-medium text-ink">{label}</span>;
        },
      },
      {
        id: 'discount',
        header: t('admin.discounts.columns.discount'),
        meta: { align: 'right' },
        cell: ({ row }) => (
          <span className="font-sans font-semibold text-lime-700 tabular-nums">
            {row.original.discount.type === 'percent'
              ? `-${row.original.discount.value}%`
              : `-${formatAmd(row.original.discount.value)}`}
          </span>
        ),
      },
      {
        id: 'endsAt',
        header: t('admin.coupons.columns.expiresAt'),
        cell: ({ row }) => (
          <span className="text-caption text-ink-muted whitespace-nowrap">
            {row.original.discount.endsAt
              ? formatShortDate(row.original.discount.endsAt, lang)
              : t('admin.discounts.noDates')}
          </span>
        ),
      },
      {
        id: 'active',
        header: t('admin.coupons.columns.active'),
        meta: { align: 'center' },
        cell: ({ row }) => (
          <div className="flex justify-center">
            <Switch
              checked={row.original.discount.active}
              disabled={updateMutation.isPending}
              onCheckedChange={() => void handleToggle(row.original)}
              aria-label={row.original.id}
            />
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
            variant="ghost"
            size="icon-sm"
            onClick={() => setDeleteTarget(row.original)}
            aria-label={t('admin.common.delete')}
            className="[@media(pointer:coarse)]:size-11 text-ink-muted hover:bg-status-danger/10 hover:text-status-danger"
          >
            <Trash2 className="size-4" />
          </Button>
        ),
      },
    ],
    [lang, t, categoryMap, brandMap, updateMutation.isPending],
  );

  if (rulesQuery.isError) {
    return <ErrorState onRetry={() => void rulesQuery.refetch()} />;
  }

  return (
    <AdminPage
      title={t('adminExtra.promoRulesTitle')}
      actions={
        <Button size="sm" onClick={openCreate}>
          <Plus className="size-4" />
          <span>{t('adminExtra.promoRulesCreate')}</span>
        </Button>
      }
    >

      <label className="flex min-h-11 items-center gap-2 text-small">
        <input type="checkbox" checked={expiringOnly} onChange={(event) => setSearchParams((previous) => {
          const next = new URLSearchParams(previous);
          if (event.target.checked) next.set('expiring', '1'); else next.delete('expiring');
          return next;
        })} />
        {t('adminV7.expiringCampaigns')}
      </label>
      <DataTable
        data={(rulesQuery.data ?? []).filter((rule) => !expiringOnly || isPromoRuleExpiringSoon(rule))}
        columns={columns}
        getRowId={(r) => r.id}
        isLoading={rulesQuery.isLoading}
        isFetching={rulesQuery.isFetching}
        emptyState={
          <EmptyStateAdmin
            title={t('adminExtra.promoEmpty')}
            action={
              <Button size="sm" onClick={openCreate}>
                <Plus className="size-4" />
                <span>{t('adminExtra.promoRulesCreate')}</span>
              </Button>
            }
          />
        }
      />

      <Dialog open={modalOpen} onOpenChange={(open) => { if (!createMutation.isPending) setModalOpen(open); }}>
        <DialogContent width="lg" showCloseButton={!createMutation.isPending} className="lumex-admin-surface">
          <DialogHeader>
            <DialogTitle>{t('adminExtra.promoRulesCreate')}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreate} className="flex min-h-0 flex-1 flex-col">
            <DialogBody className="pt-0">
            <FieldWrapper label={t('adminExtra.promoTargetType')}>
              <div className="grid grid-cols-2 gap-2">
                {(['category', 'brand'] as const).map((typeOption) => (
                  <Button
                    key={typeOption}
                    type="button"
                    variant={targetType === typeOption ? 'default' : 'secondary'}
                    size="sm"
                    className="min-h-11 active:scale-[0.98] motion-reduce:transform-none"
                    aria-pressed={targetType === typeOption}
                    onClick={() => {
                      setTargetType(typeOption);
                      setTargetId(
                        typeOption === 'category'
                          ? categoriesQuery.data?.[0]?.id ?? ''
                          : brandsQuery.data?.[0]?.id ?? '',
                      );
                    }}
                  >
                    {typeOption === 'category'
                      ? t('adminExtra.promoTargetCategory')
                      : t('adminExtra.promoTargetBrand')}
                  </Button>
                ))}
              </div>
            </FieldWrapper>

            <FieldWrapper
              htmlFor="promo-target-id"
              label={t('adminExtra.promoTargetLabel')}
              required
            >
              <select
                id="promo-target-id"
                value={targetId}
                onChange={(e) => setTargetId(e.target.value)}
                className="h-11 sm:h-10 w-full rounded-control border border-border-subtle bg-surface px-3 text-base sm:text-small text-ink transition-colors focus-visible:border-lime-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700/20"
              >
                {targetType === 'category'
                  ? (categoriesQuery.data ?? []).map((c) => (
                      <option key={c.id} value={c.id}>
                        {getLocalized(c.name, lang)}
                      </option>
                    ))
                  : (brandsQuery.data ?? []).map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
              </select>
            </FieldWrapper>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FieldWrapper
                htmlFor="promo-disc-type"
                label={t('adminExtra.discountTypeLabel')}
              >
                <select
                  id="promo-disc-type"
                  value={discountType}
                  onChange={(e) =>
                    setDiscountType(e.target.value as 'percent' | 'fixed')
                  }
                  className="h-11 sm:h-10 w-full rounded-control border border-border-subtle bg-surface px-3 text-base sm:text-small text-ink transition-colors focus-visible:border-lime-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700/20"
                >
                  <option value="percent">{t('admin.coupons.types.percent')}</option>
                  <option value="fixed">{t('admin.coupons.types.fixed')}</option>
                </select>
              </FieldWrapper>

              <FieldWrapper
                htmlFor="promo-disc-val"
                label={t('adminExtra.discountValueLabel')}
                required
              >
                <Input
                  id="promo-disc-val"
                  type="number"
                  min={1}
                  max={discountType === 'percent' ? 100 : undefined}
                  value={discountValue}
                  onChange={(e) => setDiscountValue(e.target.value)}
                  className="font-sans tabular-nums"
                />
              </FieldWrapper>
            </div>

            <FieldWrapper
              htmlFor="promo-ends-at"
              label={t('admin.coupons.expiresAtLabel')}
            >
              <Input
                id="promo-ends-at"
                type="date"
                value={endsAt}
                onChange={(e) => setEndsAt(e.target.value)}
              />
            </FieldWrapper>

            <div className="flex items-center justify-between rounded-control border border-border-subtle bg-surface-muted/60 p-3">
              <Label htmlFor="promo-active" className="cursor-pointer">
                {t('adminExtra.promoActiveLabel')}
              </Label>
              <Switch
                id="promo-active"
                checked={active}
                onCheckedChange={(v) => setActive(Boolean(v))}
              />
            </div>

            </DialogBody>

            <DialogFooter>
              <Button
                type="button"
                variant="secondary"
                onClick={() => setModalOpen(false)}
                disabled={createMutation.isPending}
              >
                {t('admin.common.cancel')}
              </Button>
              <Button type="submit" loading={createMutation.isPending}>
                <span>{t('admin.common.save')}</span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title={t('admin.common.delete')}
        variant="destructive"
        confirmLabel={t('admin.common.delete')}
        loading={deleteMutation.isPending}
        onConfirm={() => void handleDelete()}
      />
    </AdminPage>
  );
}
