import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import type { ColumnDef } from '@tanstack/react-table';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Loader2, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { AdminPageHeader } from '../../components/admin/AdminPageHeader';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import { DataTable } from '../../components/admin/DataTable';
import { EmptyStateAdmin } from '../../components/admin/EmptyStateAdmin';
import { ErrorState } from '../../components/common/ErrorState';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import {
  Dialog,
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
import { formatAmd, formatShortDate } from '../../lib/utils';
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
    const list = couponsQuery.data ?? [];
    if (!q) return list;
    return list.filter((c) => c.code.toLowerCase().includes(q));
  }, [couponsQuery.data, search]);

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

  const columns = useMemo<ColumnDef<Coupon, unknown>[]>(
    () => [
      {
        id: 'code',
        header: t('admin.coupons.columns.code'),
        cell: ({ row }) => (
          <span className="font-mono font-bold text-lumex-graphite">
            {row.original.code}
          </span>
        ),
      },
      {
        id: 'type',
        header: t('admin.coupons.columns.type'),
        cell: ({ row }) => (
          <Badge variant="outline">
            {row.original.type === 'percent'
              ? t('admin.coupons.types.percent')
              : t('admin.coupons.types.fixed')}
          </Badge>
        ),
      },
      {
        id: 'value',
        header: t('admin.coupons.columns.value'),
        meta: { align: 'right' },
        cell: ({ row }) => (
          <span className="font-mono font-semibold tabular-nums">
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
          <span className="font-mono text-lumex-stone tabular-nums">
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
          <span className="whitespace-nowrap text-lumex-stone">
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
        cell: ({ row }) => (
          <Badge variant="secondary" className="font-mono">
            {usageMap[row.original.code.toUpperCase()] ?? 0}
          </Badge>
        ),
      },
      {
        id: 'active',
        header: t('admin.coupons.columns.active'),
        meta: { align: 'center' },
        cell: ({ row }) => (
          <div className="flex justify-center">
            <Switch
              checked={row.original.active}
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
              className="text-lumex-error hover:bg-lumex-error/10"
            >
              <Trash2 className="size-4" />
            </Button>
          </div>
        ),
      },
    ],
    [lang, t, usageMap],
  );

  if (couponsQuery.isError) {
    return <ErrorState onRetry={() => void couponsQuery.refetch()} />;
  }

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title={t('admin.coupons.title')}
        subtitle={t('admin.coupons.subtitle')}
        actions={
          <Button size="sm" onClick={openCreate}>
            <Plus className="size-4" />
            <span>{t('admin.coupons.add')}</span>
          </Button>
        }
      />

      <div className="relative max-w-sm">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-lumex-stone" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t('admin.coupons.searchPlaceholder')}
          className="bg-white pl-9"
        />
      </div>

      <DataTable
        data={filteredCoupons}
        columns={columns}
        getRowId={(r) => r.id}
        isLoading={couponsQuery.isLoading}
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

      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {editing ? t('admin.coupons.editTitle') : t('admin.coupons.newTitle')}
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="coupon-code">
                {t('admin.coupons.codeLabel')}
                <span className="ml-0.5 text-lumex-error">*</span>
              </Label>
              <Input
                id="coupon-code"
                {...register('code', {
                  onChange: (e) => {
                    e.target.value = e.target.value.toUpperCase();
                  },
                })}
                className="font-mono uppercase"
              />
              {errors.code?.message && (
                <p className="text-caption text-lumex-error">
                  {t(errors.code.message)}
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="coupon-type">{t('admin.coupons.typeLabel')}</Label>
                <select
                  id="coupon-type"
                  {...register('type')}
                  className="h-9 w-full rounded-md border border-lumex-mist bg-white px-2.5 text-small text-lumex-graphite focus:outline-none focus:ring-2 focus:ring-lumex-amber"
                >
                  <option value="percent">{t('admin.coupons.types.percent')}</option>
                  <option value="fixed">{t('admin.coupons.types.fixed')}</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="coupon-value">
                  {t('admin.coupons.valueLabel')}
                  <span className="ml-0.5 text-lumex-error">*</span>
                </Label>
                <Input
                  id="coupon-value"
                  type="number"
                  min={1}
                  {...register('value', { valueAsNumber: true })}
                  className="font-mono"
                />
                {errors.value?.message && (
                  <p className="text-caption text-lumex-error">
                    {t(errors.value.message)}
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="coupon-min">
                  {t('admin.coupons.minSubtotalLabel')}
                </Label>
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
                  className="font-mono"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="coupon-expires">
                  {t('admin.coupons.expiresAtLabel')}
                </Label>
                <Input
                  id="coupon-expires"
                  type="date"
                  {...register('expiresAt')}
                />
              </div>
            </div>

            <div className="flex items-center justify-between rounded-lg border border-lumex-mist bg-lumex-sand/40 p-3">
              <Label htmlFor="coupon-active" className="cursor-pointer">
                {t('admin.coupons.activeLabel')}
              </Label>
              <Switch
                id="coupon-active"
                checked={watch('active')}
                onCheckedChange={(val) => setValue('active', Boolean(val))}
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setModalOpen(false)}
              >
                {t('admin.common.cancel')}
              </Button>
              <Button
                type="submit"
                disabled={
                  isSubmitting ||
                  createMutation.isPending ||
                  updateMutation.isPending
                }
              >
                {(isSubmitting ||
                  createMutation.isPending ||
                  updateMutation.isPending) && (
                  <Loader2 className="mr-1.5 size-4 animate-spin" />
                )}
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
    </div>
  );
}
