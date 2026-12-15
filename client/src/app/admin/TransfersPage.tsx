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
import type { BackendInventoryTransfer, BackendTransferStatus } from '../../services/http/inventory';

// Warehouse transfers (V4 §12 / §29). Backend-only: the demo store has no
// physical stock, so `api.inventoryApi` rejects loudly in mock mode (§28).
type TransferForm = {
  fromWarehouseId: string;
  toWarehouseId: string;
  productId: string;
  requestedQty: number;
  notes: string;
};

const TRANSFER_TONES: Record<BackendTransferStatus, StatusPillTone> = {
  draft: 'neutral',
  approved: 'info',
  dispatched: 'warning',
  partially_received: 'warning',
  received: 'success',
  cancelled: 'danger',
};

export function TransfersPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [receiving, setReceiving] = useState<BackendInventoryTransfer | null>(null);
  const [receiveQty, setReceiveQty] = useState<Record<string, string>>({});

  const transfers = useQuery({
    queryKey: queryKeys.admin.transfers,
    queryFn: async () => (await api.inventoryApi.listTransfers({ pageSize: 100 })).items,
  });
  const warehouses = useQuery({
    queryKey: queryKeys.admin.warehouses,
    queryFn: async () => (await api.inventoryApi.listWarehouses({ pageSize: 100 })).items,
  });
  const products = useAdminProducts({ pageSize: 200 });

  const form = useForm<TransferForm>({
    defaultValues: { fromWarehouseId: '', toWarehouseId: '', productId: '', requestedQty: 1, notes: '' },
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.admin.transfers });
  const fail = (error: Error) => toast.error(error.message || t('retail.fieldError'));

  const create = useMutation({
    mutationFn: (values: TransferForm) =>
      api.inventoryApi.createTransfer({
        fromWarehouseId: values.fromWarehouseId,
        toWarehouseId: values.toWarehouseId,
        notes: values.notes || null,
        lines: [{ sellableType: 'product', sellableId: values.productId, requestedQty: Number(values.requestedQty) }],
      }),
    onSuccess: () => {
      toast.success(t('retail.saved'));
      refresh();
      form.reset({ fromWarehouseId: '', toWarehouseId: '', productId: '', requestedQty: 1, notes: '' });
      setOpen(false);
    },
    onError: fail,
  });

  const act = useMutation({
    mutationFn: ({ kind, id, version, payload }: {
      kind: 'approve' | 'dispatch' | 'cancel' | 'receive';
      id: string;
      version: number;
      payload?: unknown;
    }) => {
      const inv = api.inventoryApi;
      if (kind === 'approve') return inv.approveTransfer(id, version);
      if (kind === 'dispatch') return inv.dispatchTransfer(id, { expectedVersion: version });
      if (kind === 'cancel') return inv.cancelTransfer(id, { reason: (payload as { reason?: string })?.reason ?? null, expectedVersion: version });
      return inv.receiveTransfer(id, { lines: (payload as { lines: Record<string, number> }).lines, expectedVersion: version });
    },
    onSuccess: () => {
      toast.success(t('retail.saved'));
      refresh();
      setReceiving(null);
    },
    onError: fail,
  });

  const beginReceive = (transfer: BackendInventoryTransfer) => {
    setReceiving(transfer);
    setReceiveQty(Object.fromEntries(transfer.items.map((i) => [i.id, String(i.dispatchedQty - i.receivedQty)])));
  };

  const submitReceive = () => {
    if (!receiving) return;
    const lines: Record<string, number> = {};
    for (const item of receiving.items) {
      const qty = Number(receiveQty[item.id] ?? 0);
      if (qty > 0) lines[item.id] = qty;
    }
    act.mutate({ kind: 'receive', id: receiving.id, version: receiving.version, payload: { lines } });
  };

  const columns = useMemo<ColumnDef<BackendInventoryTransfer, unknown>[]>(() => [
    { accessorKey: 'referenceNumber', header: t('retail.document') },
    {
      id: 'route',
      header: t('retail.transferRoute'),
      cell: ({ row }) => `${row.original.fromWarehouseName ?? '—'} → ${row.original.toWarehouseName ?? '—'}`,
    },
    {
      id: 'status',
      header: t('retail.status'),
      cell: ({ row }) => (
        <StatusPill tone={TRANSFER_TONES[row.original.status]}>{t(`retail.transferStatus.${row.original.status}`)}</StatusPill>
      ),
    },
    {
      id: 'items',
      header: t('retail.lines'),
      cell: ({ row }) => row.original.items.reduce((sum, i) => sum + i.requestedQty, 0),
    },
    {
      id: 'actions',
      header: t('admin.common.actions'),
      cell: ({ row }) => {
        const s = row.original.status;
        const id = row.original.id;
        const v = row.original.version;
        return (
          <div className="flex flex-wrap gap-2">
            {s === 'draft' && (
              <Button variant="secondary" disabled={act.isPending} onClick={() => act.mutate({ kind: 'approve', id, version: v })}>
                {t('retail.approve')}
              </Button>
            )}
            {s === 'approved' && (
              <Button variant="secondary" disabled={act.isPending} onClick={() => act.mutate({ kind: 'dispatch', id, version: v })}>
                {t('retail.dispatch')}
              </Button>
            )}
            {(s === 'dispatched' || s === 'partially_received') && (
              <Button variant="secondary" disabled={act.isPending} onClick={() => beginReceive(row.original)}>
                {t('retail.receive')}
              </Button>
            )}
            {s !== 'received' && s !== 'cancelled' && (
              <Button variant="ghost" disabled={act.isPending} onClick={() => act.mutate({ kind: 'cancel', id, version: v })}>
                {t('admin.common.delete')}
              </Button>
            )}
          </div>
        );
      },
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [t, act.isPending]);

  if (transfers.isError) return <ErrorState onRetry={() => void transfers.refetch()} />;
  const activeWarehouses = (warehouses.data ?? []).filter((w) => w.isActive);

  return (
    <AdminPage title={t('retail.transfers')}>
      <div className="space-y-4">
        <p className="text-small text-ink-muted">{t('retail.transferHint')}</p>
        <div className="flex flex-wrap gap-3">
          <Button onClick={() => setOpen(true)} disabled={create.isPending}>
            <Plus className="size-4" />
            {t('retail.newTransfer')}
          </Button>
        </div>
        <DataTable data={transfers.data ?? []} columns={columns} getRowId={(row) => row.id} isLoading={transfers.isLoading} isFetching={transfers.isFetching} />
      </div>

      <Dialog open={open} onOpenChange={(value) => { if (!value && !create.isPending) setOpen(false); }}>
        <DialogContent width="lg" className="lumex-admin-surface" showCloseButton={!create.isPending}>
          <DialogHeader><DialogTitle>{t('retail.newTransfer')}</DialogTitle></DialogHeader>
          <form onSubmit={form.handleSubmit((values) => create.mutate(values))} className="flex min-h-0 flex-1 flex-col">
            <DialogBody className="pt-0">
              <fieldset disabled={create.isPending} className="space-y-4">
                <FieldWrapper htmlFor="tr-from" label={t('retail.fromWarehouse')} required>
                  <select id="tr-from" className={retailSelectClass} {...form.register('fromWarehouseId', { required: true })}>
                    <option value="">{t('retail.select')}</option>
                    {activeWarehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                  </select>
                </FieldWrapper>
                <FieldWrapper htmlFor="tr-to" label={t('retail.toWarehouse')} required>
                  <select id="tr-to" className={retailSelectClass} {...form.register('toWarehouseId', { required: true })}>
                    <option value="">{t('retail.select')}</option>
                    {activeWarehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                  </select>
                </FieldWrapper>
                <FieldWrapper htmlFor="tr-product" label={t('retail.product')} required>
                  <select id="tr-product" className={retailSelectClass} {...form.register('productId', { required: true })}>
                    <option value="">{t('retail.select')}</option>
                    {(products.data?.items ?? []).map((p) => <option key={p.id} value={p.id}>{getLocalized(p.name, 'hy')} · {p.sku}</option>)}
                  </select>
                </FieldWrapper>
                <FieldWrapper htmlFor="tr-qty" label={t('retail.quantity')} required>
                  <Input id="tr-qty" type="number" min={1} step={1} {...form.register('requestedQty', { required: true, min: 1, valueAsNumber: true })} />
                </FieldWrapper>
                <FieldWrapper htmlFor="tr-notes" label={t('retail.notes')}>
                  <Input id="tr-notes" maxLength={500} {...form.register('notes')} />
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

      <Dialog open={Boolean(receiving)} onOpenChange={(value) => { if (!value && !act.isPending) setReceiving(null); }}>
        <DialogContent width="lg" className="lumex-admin-surface" showCloseButton={!act.isPending}>
          <DialogHeader><DialogTitle>{t('retail.receiveTransfer')}</DialogTitle></DialogHeader>
          <DialogBody className="pt-0">
            <p className="mb-3 text-small text-ink-muted">{receiving?.referenceNumber}</p>
            <div className="space-y-3">
              {(receiving?.items ?? []).map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-3">
                  <span className="min-w-0 truncate text-small">{getLocalized(item.productName ?? { hy: '', ru: '' }, 'hy') || item.sku || item.sellableId}</span>
                  <Input
                    className="w-28"
                    type="number"
                    min={0}
                    max={item.dispatchedQty - item.receivedQty}
                    value={receiveQty[item.id] ?? '0'}
                    onChange={(event) => setReceiveQty((prev) => ({ ...prev, [item.id]: event.target.value }))}
                  />
                </div>
              ))}
            </div>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setReceiving(null)} disabled={act.isPending}>{t('admin.common.cancel')}</Button>
            <Button type="button" loading={act.isPending} disabled={act.isPending} onClick={submitReceive}>{t('retail.receive')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AdminPage>
  );
}
