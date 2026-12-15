import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Plus } from 'lucide-react';
import { toast } from 'sonner';
import { AdminPage } from '../../components/admin/AdminPage';
import { DataTable } from '../../components/admin/DataTable';
import { StatusPill, type StatusPillTone } from '../../components/admin/StatusPill';
import { retailSelectClass } from '../../components/admin/RetailFormGuard';
import { ErrorState } from '../../components/common/ErrorState';
import { FieldWrapper } from '../../components/common/FieldWrapper';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import { useAdminProducts } from '../../features/admin';
import { queryKeys } from '../../lib/queryKeys';
import { getLocalized } from '../../lib/utils';
import { api } from '../../services/apiClient';
import type { BackendCountStatus, BackendInventoryCount } from '../../services/http/inventory';

// Inventory counts (V4 §13 / §29). Backend-only — the demo store has no stock model.
type CountForm = {
  warehouseId: string;
  scope: 'full' | 'selected';
  productId: string;
  name: string;
  notes: string;
};

const COUNT_TONES: Record<BackendCountStatus, StatusPillTone> = {
  draft: 'neutral',
  in_progress: 'info',
  pending_approval: 'warning',
  completed: 'success',
  cancelled: 'danger',
};

export function CountsPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [recording, setRecording] = useState<BackendInventoryCount | null>(null);
  const [countedQty, setCountedQty] = useState<Record<string, string>>({});

  const counts = useQuery({
    queryKey: queryKeys.admin.counts,
    queryFn: async () => (await api.inventoryApi.listCounts({ pageSize: 100 })).items,
  });
  const warehouses = useQuery({
    queryKey: queryKeys.admin.warehouses,
    queryFn: async () => (await api.inventoryApi.listWarehouses({ pageSize: 100 })).items,
  });
  const products = useAdminProducts({ pageSize: 200 });

  const form = useForm<CountForm>({
    defaultValues: { warehouseId: '', scope: 'full', productId: '', name: '', notes: '' },
  });
  const scope = form.watch('scope');

  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.admin.counts });
  const fail = (error: Error) => toast.error(error.message || t('retail.fieldError'));

  const create = useMutation({
    mutationFn: (values: CountForm) =>
      api.inventoryApi.createCount({
        warehouseId: values.warehouseId,
        scope: values.scope,
        name: values.name || null,
        notes: values.notes || null,
        lines: values.scope === 'selected' && values.productId
          ? [{ sellableType: 'product', sellableId: values.productId }]
          : undefined,
      }),
    onSuccess: () => {
      toast.success(t('retail.saved'));
      refresh();
      form.reset({ warehouseId: '', scope: 'full', productId: '', name: '', notes: '' });
      setOpen(false);
    },
    onError: fail,
  });

  const act = useMutation({
    mutationFn: ({ kind, id, version, payload }: {
      kind: 'record' | 'submit' | 'approve' | 'cancel';
      id: string;
      version: number;
      payload?: unknown;
    }) => {
      const inv = api.inventoryApi;
      if (kind === 'record') return inv.recordCountLines(id, { lines: (payload as { lines: Parameters<typeof inv.recordCountLines>[1]['lines'] }).lines });
      if (kind === 'submit') return inv.submitCount(id, version);
      if (kind === 'approve') return inv.approveCount(id, version);
      return inv.cancelCount(id);
    },
    onSuccess: () => {
      toast.success(t('retail.saved'));
      refresh();
      setRecording(null);
    },
    onError: fail,
  });

  const beginRecord = async (count: BackendInventoryCount) => {
    const fresh = await api.inventoryApi.getCount(count.id).catch(() => count);
    setRecording(fresh);
    setCountedQty(Object.fromEntries(fresh.items.map((i) => [i.sellableId, String(i.countedQty)])));
  };

  const submitRecord = () => {
    if (!recording) return;
    const lines = recording.items
      .filter((i) => (countedQty[i.sellableId] ?? '') !== '')
      .map((i) => ({ sellableType: i.sellableType, sellableId: i.sellableId, countedQty: Number(countedQty[i.sellableId]) }));
    act.mutate({ kind: 'record', id: recording.id, version: recording.version, payload: { lines } });
  };

  const columns = useMemo<ColumnDef<BackendInventoryCount, unknown>[]>(() => [
    { accessorKey: 'referenceNumber', header: t('retail.document') },
    { id: 'warehouse', header: t('retail.warehouse'), cell: ({ row }) => row.original.warehouseName ?? '—' },
    {
      id: 'status',
      header: t('retail.status'),
      cell: ({ row }) => (
        <StatusPill tone={COUNT_TONES[row.original.status]}>{t(`retail.countStatus.${row.original.status}`)}</StatusPill>
      ),
    },
    {
      id: 'scope',
      header: t('retail.countScope'),
      cell: ({ row }) => t(`retail.scope.${row.original.scope}`),
    },
    {
      id: 'items',
      header: t('retail.lines'),
      cell: ({ row }) => row.original.items.length,
    },
    {
      id: 'actions',
      header: t('admin.common.actions'),
      cell: ({ row }) => {
        const s = row.original.status;
        const { id, version } = row.original;
        return (
          <div className="flex flex-wrap gap-2">
            {(s === 'draft' || s === 'in_progress') && (
              <Button variant="secondary" disabled={act.isPending} onClick={() => void beginRecord(row.original)}>
                {t('retail.recordCount')}
              </Button>
            )}
            {(s === 'draft' || s === 'in_progress') && (
              <Button variant="secondary" disabled={act.isPending} onClick={() => act.mutate({ kind: 'submit', id, version })}>
                {t('retail.submitCount')}
              </Button>
            )}
            {s === 'pending_approval' && (
              <Button variant="secondary" disabled={act.isPending} onClick={() => act.mutate({ kind: 'approve', id, version })}>
                {t('retail.approve')}
              </Button>
            )}
            {s !== 'completed' && s !== 'cancelled' && (
              <Button variant="ghost" disabled={act.isPending} onClick={() => act.mutate({ kind: 'cancel', id, version })}>
                {t('admin.common.delete')}
              </Button>
            )}
          </div>
        );
      },
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [t, act.isPending]);

  if (counts.isError) return <ErrorState onRetry={() => void counts.refetch()} />;

  return (
    <AdminPage title={t('retail.counts')}>
      <div className="space-y-4">
        <p className="text-small text-ink-muted">{t('retail.countHint')}</p>
        <div className="flex flex-wrap gap-3">
          <Button onClick={() => setOpen(true)} disabled={create.isPending}>
            <Plus className="size-4" />
            {t('retail.newCount')}
          </Button>
        </div>
        <DataTable data={counts.data ?? []} columns={columns} getRowId={(row) => row.id} isLoading={counts.isLoading} isFetching={counts.isFetching} />
      </div>

      <Dialog open={open} onOpenChange={(value) => { if (!value && !create.isPending) setOpen(false); }}>
        <DialogContent width="lg" className="lumex-admin-surface" showCloseButton={!create.isPending}>
          <DialogHeader><DialogTitle>{t('retail.newCount')}</DialogTitle></DialogHeader>
          <form onSubmit={form.handleSubmit((values) => create.mutate(values))} className="flex min-h-0 flex-1 flex-col">
            <DialogBody className="pt-0">
              <fieldset disabled={create.isPending} className="space-y-4">
                <FieldWrapper htmlFor="ct-warehouse" label={t('retail.warehouse')} required>
                  <select id="ct-warehouse" className={retailSelectClass} {...form.register('warehouseId', { required: true })}>
                    <option value="">{t('retail.select')}</option>
                    {(warehouses.data ?? []).filter((w) => w.isActive).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                  </select>
                </FieldWrapper>
                <FieldWrapper htmlFor="ct-scope" label={t('retail.countScope')}>
                  <select id="ct-scope" className={retailSelectClass} {...form.register('scope')}>
                    <option value="full">{t('retail.scope.full')}</option>
                    <option value="selected">{t('retail.scope.selected')}</option>
                  </select>
                </FieldWrapper>
                {scope === 'selected' && (
                  <FieldWrapper htmlFor="ct-product" label={t('retail.product')} required>
                    <select id="ct-product" className={retailSelectClass} {...form.register('productId', { required: scope === 'selected' })}>
                      <option value="">{t('retail.select')}</option>
                      {(products.data?.items ?? []).map((p) => <option key={p.id} value={p.id}>{getLocalized(p.name, 'hy')} · {p.sku}</option>)}
                    </select>
                  </FieldWrapper>
                )}
                <FieldWrapper htmlFor="ct-name" label={t('retail.name')}>
                  <Input id="ct-name" maxLength={120} {...form.register('name')} />
                </FieldWrapper>
                <FieldWrapper htmlFor="ct-notes" label={t('retail.notes')}>
                  <Input id="ct-notes" maxLength={500} {...form.register('notes')} />
                </FieldWrapper>
              </fieldset>
            </DialogBody>
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setOpen(false)} disabled={create.isPending}>{t('admin.common.cancel')}</Button>
              <Button type="submit" loading={create.isPending} disabled={create.isPending}>{t('admin.common.save')}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(recording)} onOpenChange={(value) => { if (!value && !act.isPending) setRecording(null); }}>
        <DialogContent width="lg" className="lumex-admin-surface" showCloseButton={!act.isPending}>
          <DialogHeader><DialogTitle>{t('retail.recordCount')}</DialogTitle></DialogHeader>
          <DialogBody className="pt-0">
            <p className="mb-3 text-small text-ink-muted">{recording?.referenceNumber}</p>
            <div className="space-y-3">
              {(recording?.items ?? []).map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-3">
                  <span className="min-w-0 text-small">
                    <span className="block truncate">{getLocalized(item.productName ?? { hy: '', ru: '' }, 'hy') || item.sku || item.sellableId}</span>
                    <span className="text-ink-muted">{t('retail.expectedQty')}: {item.expectedQty}</span>
                  </span>
                  <Input
                    className="w-28"
                    type="number"
                    min={0}
                    step={1}
                    value={countedQty[item.sellableId] ?? ''}
                    onChange={(event) => setCountedQty((prev) => ({ ...prev, [item.sellableId]: event.target.value }))}
                  />
                </div>
              ))}
            </div>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setRecording(null)} disabled={act.isPending}>{t('admin.common.cancel')}</Button>
            <Button type="button" loading={act.isPending} disabled={act.isPending} onClick={submitRecord}>{t('admin.common.save')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AdminPage>
  );
}
