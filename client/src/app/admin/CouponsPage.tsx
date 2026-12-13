import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import type { ColumnDef } from '@tanstack/react-table';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Copy, Pencil, Plus, Search, Trash2 } from 'lucide-react';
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
  useAdminCouponUsage,
  useAdminCoupons,
  useAdminCreateCoupon,
  useAdminDeleteCoupon,
  useAdminUpdateCoupon,
} from '../../features/admin';
import { cn, formatAmd, formatShortDate } from '../../lib/utils';
import { couponFormSchema, type CouponFormValues } from '../../lib/validation';
import { ApiError, type Coupon, type Locale } from '../../services/types';
import { useUiStore } from '../../store/uiStore';

export function CouponsPage() {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const lang = useUiStore((s) => s.lang) as Locale;

  const couponsQuery = useAdminCoupons();
  const usageQuery = useAdminCouponUsage();
  const createMutation = useAdminCreateCoupon();
  const updateMutation = useAdminUpdateCoupon();
  const deleteMutation = useAdminDeleteCoupon();

  const [search, setSearch] = useState('');
  const [activeOnly, setActiveOnly] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Coupon | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Coupon | null>(null);

  const form = useForm<CouponFormValues>({
    resolver: zodResolver(couponFormSchema),
    defaultValues: {
      code: '',
      type: 'percent',
      value: 10,
      minSubtotal: undefined,
      usageLimit: undefined,
      perUserLimit: undefined,
      expiresAt: '',
      active: true,
    },
  });

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = form;

  const openCreate = () => {
    setEditing(null);
    reset({
      code: '',
      type: 'percent',
      value: 10,
      minSubtotal: undefined,
      usageLimit: undefined,
      perUserLimit: undefined,
      expiresAt: '',
      active: true,
    });
    setModalOpen(true);
  };

  const openEdit = (coupon: Coupon) => {
    setEditing(coupon);
    reset({
      code: coupon.code,
      type: coupon.type,
      value: coupon.value,
      minSubtotal: coupon.minSubtotal,
      usageLimit: coupon.usageLimit,
      perUserLimit: coupon.perUserLimit,
      expiresAt: coupon.expiresAt ? coupon.expiresAt.slice(0, 10) : '',
      active: coupon.active,
    });
    setModalOpen(true);
  };

  useEffect(() => {
    if (searchParams.get('new') === '1') {
      openCreate();
      const next = new URLSearchParams(searchParams);
      next.delete('new');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const filteredCoupons = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (couponsQuery.data ?? []).filter((c) => {
      if (activeOnly && !c.active) return false;
      if (q && !c.code.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [couponsQuery.data, search, activeOnly]);

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      toast.success(t('admin.coupons.copiedToast', { code }));
    } catch {
      toast.error(t('common.errorDescription'));
    }
  };

  const handleToggleActive = async (coupon: Coupon) => {
    try {
      await updateMutation.mutateAsync({
        id: coupon.id,
        payload: { active: !coupon.active },
      });
      toast.success(t('admin.coupons.updatedToast'));
    } catch {
      toast.error(t('common.error'));
    }
  };

  const onSubmit = async (values: CouponFormValues) => {
    try {
      const payload = {
        code: values.code,
        type: values.type,
        value: values.value,
        minSubtotal: values.minSubtotal || undefined,
        usageLimit: values.usageLimit || undefined,
        perUserLimit: values.perUserLimit || undefined,
        expiresAt: values.expiresAt
          ? new Date(`${values.expiresAt}T23:59:59.000Z`).toISOString()
          : undefined,
        active: values.active,
      };
      if (editing) {
        await updateMutation.mutateAsync({ id: editing.id, payload });
        toast.success(t('admin.coupons.updatedToast'));
      } else {
        await createMutation.mutateAsync(payload);
        toast.success(t('admin.coupons.createdToast'));
      }
      setModalOpen(false);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'COUPON_EXISTS') {
        setError('code', { message: 'admin.coupons.errors.exists' });
        return;
      }
      toast.error(t('common.error'));
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteMutation.mutateAsync(deleteTarget.id);
      toast.success(t('admin.coupons.deletedToast'));
      setDeleteTarget(null);
    } catch {
      toast.error(t('common.error'));
    }
  };

  const usageMap = usageQuery.data ?? {};
  const saving = isSubmitting || createMutation.isPending || updateMutation.isPending;

  const columns = useMemo<ColumnDef<Coupon, unknown>[]>(
    () => [
      {
        id: 'code',
        header: t('admin.coupons.columns.code'),
        cell: ({ row }) => (
          <button
            type="button"
            onClick={() => void handleCopyCode(row.original.code)}
            className="group inline-flex min-h-11 max-w-full items-center gap-2 rounded-control px-2 py-1 font-mono font-bold text-ink transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--motion-button) hover:bg-lime-50 hover:text-lime-700 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700 motion-reduce:transition-none"
          >
            <span className="break-all">{row.original.code}</span>
            <Copy
              className="size-4 text-ink-muted opacity-70 transition-opacity group-hover:text-lime-700 group-hover:opacity-100"
              aria-hidden="true"
            />
          </button>
        ),
      },
      {
        id: 'type',
        header: t('admin.coupons.columns.type'),
        cell: ({ row }) => (
          <StatusPill tone={row.original.type === 'percent' ? 'lime' : 'neutral'}>
            {row.original.type === 'percent'
              ? t('admin.coupons.types.percent')
              : t('admin.coupons.types.fixed')}
          </StatusPill>
        ),
      },
      {
        id: 'value',
        header: t('admin.coupons.columns.value'),
        meta: { align: 'right' },
        cell: ({ row }) => (
          <span className="font-sans font-semibold tabular-nums">
            {row.original.type === 'percent'
              ? `${row.original.value}%`
              : formatAmd(row.original.value)}
          </span>
        ),
      },
      {
        id: 'minSubtotal',
        header: t('admin.coupons.columns.minSubtotal'),
        meta: { align: 'right' },
        cell: ({ row }) => (
          <span className="font-sans text-ink-muted tabular-nums">
            {row.original.minSubtotal
              ? formatAmd(row.original.minSubtotal)
              : '—'}
          </span>
        ),
      },
      {
        id: 'expiresAt',
        header: t('admin.coupons.columns.expiresAt'),
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-ink-muted">
            {row.original.expiresAt
              ? formatShortDate(row.original.expiresAt, lang)
              : t('admin.coupons.noExpiry')}
          </span>
        ),
      },
      {
        id: 'usage',
        header: t('admin.coupons.columns.usage'),
        meta: { align: 'center' },
        cell: ({ row }) => {
          if (!usageQuery.isSuccess) {
            return <span className="text-caption text-ink-muted">{t('customerSpace.dataUnavailable')}</span>;
          }
          const count = usageMap[row.original.code.toUpperCase()] ?? 0;
          const limit = row.original.usageLimit;
          return (
            <span
              title={t('admin.coupons.usageTooltip', { count })}
              className="inline-flex min-h-6 items-center justify-center rounded-control bg-surface-muted px-2 text-caption font-medium text-ink-muted tabular-nums"
            >
              {limit ? `${count} / ${limit}` : count}
            </span>
          );
        },
      },
      {
        id: 'active',
        header: t('admin.coupons.columns.active'),
        meta: { align: 'center' },
        cell: ({ row }) => (
          <div className="flex justify-center">
            <Switch
              checked={row.original.active}
              disabled={saving}
              onCheckedChange={() => void handleToggleActive(row.original)}
              aria-label={row.original.code}
            />
          </div>
        ),
      },
      {
        id: 'actions',
        header: t('admin.coupons.columns.actions'),
        meta: { align: 'right' },
        cell: ({ row }) => (
          <div className="flex items-center justify-end gap-1">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="[@media(pointer:coarse)]:size-11"
              onClick={() => openEdit(row.original)}
              aria-label={t('admin.common.edit')}
            >
              <Pencil className="size-4" />
            </Button>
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
          </div>
        ),
      },
    ],
    [lang, t, usageMap, usageQuery.isSuccess, saving],
  );

  if (couponsQuery.isError) {
    return <ErrorState onRetry={() => void couponsQuery.refetch()} />;
  }

  return (
    <AdminPage
      title={t('admin.coupons.title')}
      subtitle={t('admin.coupons.subtitle')}
      actions={
        <Button size="sm" onClick={openCreate}>
          <Plus className="size-4" />
          <span>{t('admin.coupons.add')}</span>
        </Button>
      }
    >
      <div className="flex flex-col gap-3 rounded-card border border-border-subtle bg-surface p-4 shadow-1 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-sm">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-muted" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label={t('admin.coupons.searchPlaceholder')}
            placeholder={t('admin.coupons.searchPlaceholder')}
            className="h-11 sm:h-10 pl-10"
          />
        </div>
        <label className="flex min-h-11 sm:min-h-10 cursor-pointer items-center gap-3 text-small font-medium text-ink">
          <Switch
            checked={activeOnly}
            onCheckedChange={(val) => setActiveOnly(Boolean(val))}
          />
          <span>{t('admin.coupons.filterActiveOnly')}</span>
        </label>
      </div>

      <DataTable
        data={filteredCoupons}
        columns={columns}
        getRowId={(r) => r.id}
        isLoading={couponsQuery.isLoading}
        isFetching={couponsQuery.isFetching}
        emptyState={
          <EmptyStateAdmin
            title={t('admin.common.noResults')}
            action={
              <Button size="sm" onClick={openCreate}>
                <Plus className="size-4" />
                <span>{t('admin.coupons.add')}</span>
              </Button>
            }
          />
        }
      />

      <Dialog open={modalOpen} onOpenChange={(open) => { if (!saving) setModalOpen(open); }}>
        <DialogContent width="lg" showCloseButton={!saving} className="lumex-admin-surface">
          <DialogHeader>
            <DialogTitle>
              {editing ? t('admin.coupons.editTitle') : t('admin.coupons.newTitle')}
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSubmit(onSubmit)} className="flex min-h-0 flex-1 flex-col">
            <DialogBody className="pt-0">
            <FieldWrapper
              htmlFor="coupon-code"
              label={t('admin.coupons.codeLabel')}
              error={errors.code?.message ? t(errors.code.message) : undefined}
              required
            >
              <Input
                id="coupon-code"
                {...register('code', {
                  onChange: (e) => {
                    e.target.value = e.target.value.toUpperCase();
                  },
                })}
                className="font-mono uppercase"
              />
            </FieldWrapper>

            <FieldWrapper label={t('admin.coupons.typeLabel')}>
              <div className="grid grid-cols-2 gap-2">
                {(['percent', 'fixed'] as const).map((optionType) => {
                  const selected = watch('type') === optionType;
                  return (
                    <label
                      key={optionType}
                      className={cn(
                        'flex min-h-11 sm:min-h-10 cursor-pointer items-center justify-center rounded-control border px-3 py-2 text-small font-medium transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--motion-button) active:scale-[0.98] focus-within:ring-2 focus-within:ring-lime-700 motion-reduce:transition-none',
                        selected
                          ? 'border-lime-700 bg-lime-50 text-lime-700 shadow-1'
                          : 'border-border-subtle bg-surface text-ink hover:bg-surface-muted',
                      )}
                    >
                      <input
                        type="radio"
                        value={optionType}
                        {...register('type')}
                        className="sr-only"
                      />
                      <span>
                        {optionType === 'percent'
                          ? t('admin.coupons.types.percent')
                          : t('admin.coupons.types.fixed')}
                      </span>
                    </label>
                  );
                })}
              </div>
            </FieldWrapper>

            <FieldWrapper
              htmlFor="coupon-value"
              label={t('admin.coupons.valueLabel')}
              error={errors.value?.message ? t(errors.value.message) : undefined}
              required
            >
              <Input
                id="coupon-value"
                type="number"
                min={1}
                {...register('value', { valueAsNumber: true })}
                className="tabular-nums"
              />
            </FieldWrapper>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FieldWrapper
                htmlFor="coupon-min"
                label={t('admin.coupons.minSubtotalLabel')}
              >
                <Input
                  id="coupon-min"
                  type="number"
                  min={0}
                  {...register('minSubtotal', {
                    setValueAs: (v) =>
                      v === '' || v === null || Number.isNaN(Number(v))
                        ? undefined
                        : Number(v),
                  })}
                  className="tabular-nums"
                />
              </FieldWrapper>

              <FieldWrapper
                htmlFor="coupon-expires"
                label={t('admin.coupons.expiresAtLabel')}
              >
                <Input
                  id="coupon-expires"
                  type="date"
                  {...register('expiresAt')}
                />
              </FieldWrapper>
            </div>

            <div className="space-y-2">
              <p className="text-caption font-medium text-ink-muted">
                {t('adminExtra.usageLimitsTitle')}
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <FieldWrapper
                  htmlFor="coupon-usage-limit"
                  label={t('adminExtra.usageLimitLabel')}
                >
                  <Input
                    id="coupon-usage-limit"
                    type="number"
                    min={1}
                    {...register('usageLimit', {
                      setValueAs: (v) =>
                        v === '' || v === null || Number.isNaN(Number(v))
                          ? undefined
                          : Number(v),
                    })}
                    className="tabular-nums"
                  />
                </FieldWrapper>

                <FieldWrapper
                  htmlFor="coupon-per-user-limit"
                  label={t('adminExtra.perUserLimitLabel')}
                >
                  <Input
                    id="coupon-per-user-limit"
                    type="number"
                    min={1}
                    {...register('perUserLimit', {
                      setValueAs: (v) =>
                        v === '' || v === null || Number.isNaN(Number(v))
                          ? undefined
                          : Number(v),
                    })}
                    className="tabular-nums"
                  />
                </FieldWrapper>
              </div>
            </div>

            <div className="flex items-center justify-between rounded-control border border-border-subtle bg-surface-muted/60 p-3">
              <Label htmlFor="coupon-active" className="cursor-pointer">
                {t('admin.coupons.activeLabel')}
              </Label>
              <Switch
                id="coupon-active"
                checked={watch('active')}
                onCheckedChange={(val) => setValue('active', Boolean(val))}
              />
            </div>
            </DialogBody>

            <DialogFooter>
              <Button
                type="button"
                variant="secondary"
                onClick={() => setModalOpen(false)}
                disabled={saving}
              >
                {t('admin.common.cancel')}
              </Button>
              <Button type="submit" loading={saving}>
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
        title={t('admin.coupons.deleteTitle')}
        description={
          deleteTarget
            ? t('admin.coupons.deleteDesc', { code: deleteTarget.code })
            : undefined
        }
        variant="destructive"
        confirmLabel={t('admin.common.delete')}
        loading={deleteMutation.isPending}
        onConfirm={() => void handleConfirmDelete()}
      />
    </AdminPage>
  );
}
