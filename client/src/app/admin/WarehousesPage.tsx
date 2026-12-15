import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Plus, Pencil, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { AdminPage } from '../../components/admin/AdminPage';
import { DataTable } from '../../components/admin/DataTable';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import { ErrorState } from '../../components/common/ErrorState';
import { FieldWrapper } from '../../components/common/FieldWrapper';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Switch } from '../../components/ui/switch';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import { queryKeys } from '../../lib/queryKeys';
import { api } from '../../services/apiClient';
import type { BackendWarehouse, WarehousePayload } from '../../services/http/inventory';

// Warehouse management (V4 §29). The demo store has no physical stock model, so
// this screen only exists against the backend: `api.inventoryApi` rejects loudly
// in mock mode rather than fabricating balances (§28).
const emptyWarehouse: WarehousePayload = {
  code: '',
  name: '',
  address: '',
  phone: '',
  email: '',
  notes: '',
  isActive: true,
  isDefault: false,
};

const textFields = ['code', 'name', 'address', 'phone', 'email', 'notes'] as const;

export function WarehousesPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: queryKeys.admin.warehouses,
    queryFn: async () => (await api.inventoryApi.listWarehouses()).items,
  });
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<BackendWarehouse | null>(null);
  const [open, setOpen] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [removing, setRemoving] = useState<BackendWarehouse | null>(null);

  const form = useForm<WarehousePayload>({ defaultValues: emptyWarehouse });

  const save = useMutation({
    mutationFn: (payload: WarehousePayload) =>
      editing
        ? api.inventoryApi.updateWarehouse(editing.id, { ...payload, expectedVersion: editing.version })
        : api.inventoryApi.createWarehouse(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.admin.warehouses });
      toast.success(t('retail.saved'));
      form.reset(emptyWarehouse);
      setEditing(null);
      setOpen(false);
    },
    onError: (error: Error) => toast.error(error.message || t('retail.fieldError')),
  });

  const remove = useMutation({
    mutationFn: (id: string) => api.inventoryApi.deleteWarehouse(id),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.admin.warehouses });
      toast.success(
        result && 'deactivated' in result && result.deactivated
          ? t('retail.warehouseDeactivated')
          : t('retail.warehouseDeleted'),
      );
      setRemoving(null);
    },
    onError: (error: Error) => toast.error(error.message || t('retail.fieldError')),
  });

  const begin = (warehouse: BackendWarehouse | null) => {
    setEditing(warehouse);
    form.reset(
      warehouse
        ? {
            code: warehouse.code,
            name: warehouse.name,
            address: warehouse.address ?? '',
            phone: warehouse.phone ?? '',
            email: warehouse.email ?? '',
            notes: warehouse.notes ?? '',
            isActive: warehouse.isActive,
            isDefault: warehouse.isDefault,
          }
        : emptyWarehouse,
    );
    setOpen(true);
  };

  const close = () => {
    if (save.isPending) return;
    if (form.formState.isDirty) setDiscard(true);
    else setOpen(false);
  };

  const submit = (payload: WarehousePayload) => save.mutate(payload);

  const columns: ColumnDef<BackendWarehouse, unknown>[] = [
    { accessorKey: 'name', header: t('retail.name') },
    { accessorKey: 'code', header: t('retail.warehouseCode') },
    {
      id: 'contact',
      header: t('retail.contactPerson'),
      cell: ({ row }) => row.original.address || row.original.phone || row.original.email || '—',
    },
    {
      id: 'default',
      header: t('retail.isDefault'),
      cell: ({ row }) => (row.original.isDefault ? t('retail.defaultWarehouse') : '—'),
    },
    {
      id: 'active',
      header: t('retail.active'),
      cell: ({ row }) => t(row.original.isActive ? 'retail.active' : 'retail.inactive'),
    },
    {
      id: 'edit',
      header: t('admin.common.actions'),
      cell: ({ row }) => (
        <div className="flex gap-2">
          <Button variant="secondary" disabled={save.isPending || remove.isPending} onClick={() => begin(row.original)}>
            <Pencil className="size-4" />
            {t('admin.common.edit')}
          </Button>
          <Button
            variant="ghost"
            disabled={save.isPending || remove.isPending || row.original.isDefault}
            onClick={() => setRemoving(row.original)}
          >
            <Trash2 className="size-4" />
            {t('admin.common.delete')}
          </Button>
        </div>
      ),
    },
  ];

  if (query.isError) return <ErrorState onRetry={() => void query.refetch()} />;

  const rows = (query.data ?? []).filter((warehouse) =>
    `${warehouse.name} ${warehouse.code}`.toLocaleLowerCase().includes(search.toLocaleLowerCase()),
  );

  return (
    <AdminPage title={t('retail.warehouses')}>
      <div className="space-y-4">
        <p className="text-small text-ink-muted">{t('retail.warehouseHint')}</p>
        <div className="flex flex-wrap gap-3">
          <Input
            aria-label={t('retail.search')}
            placeholder={t('retail.search')}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="sm:max-w-sm"
          />
          <Button onClick={() => begin(null)} disabled={save.isPending}>
            <Plus className="size-4" />
            {t('retail.newWarehouse')}
          </Button>
        </div>
        <DataTable
          data={rows}
          columns={columns}
          getRowId={(row) => row.id}
          isLoading={query.isLoading}
          isFetching={query.isFetching}
        />
      </div>

      <Dialog open={open} onOpenChange={(value) => { if (!value) close(); }}>
        <DialogContent width="lg" className="lumex-admin-surface" showCloseButton={!save.isPending}>
          <DialogHeader>
            <DialogTitle>{t(editing ? 'retail.editWarehouse' : 'retail.newWarehouse')}</DialogTitle>
          </DialogHeader>
          <form onSubmit={form.handleSubmit(submit)} className="flex min-h-0 flex-1 flex-col">
            <DialogBody className="pt-0">
              <fieldset disabled={save.isPending} className="space-y-4">
                {textFields.map((field) => (
                  <FieldWrapper
                    key={field}
                    htmlFor={`warehouse-${field}`}
                    label={t(field === 'code' ? 'retail.warehouseCode' : `retail.${field}`)}
                    required={field === 'name' || field === 'code'}
                    error={form.formState.errors[field] ? t('retail.fieldError') : undefined}
                    hint={field === 'notes' ? t('retail.operationalNotes') : undefined}
                  >
                    <Input
                      id={`warehouse-${field}`}
                      type={field === 'email' ? 'email' : field === 'phone' ? 'tel' : 'text'}
                      maxLength={field === 'notes' ? 1000 : field === 'address' ? 500 : field === 'code' ? 32 : field === 'phone' ? 40 : 160}
                      {...form.register(field, {
                        validate: (value) => {
                          if (field !== 'name' && field !== 'code') return true;
                          return typeof value === 'string' && value.trim().length > 0;
                        },
                      })}
                    />
                  </FieldWrapper>
                ))}
                <label className="flex min-h-11 items-center gap-3 text-small">
                  <input type="checkbox" {...form.register('isActive')} />
                  {t('retail.active')}
                </label>
                <div className="flex min-h-11 items-center gap-3">
                  <Switch
                    checked={form.watch('isDefault') ?? false}
                    onCheckedChange={(checked) => form.setValue('isDefault', checked, { shouldDirty: true })}
                    disabled={save.isPending}
                  />
                  <span className="text-small">{t('retail.defaultWarehouse')}</span>
                </div>
              </fieldset>
            </DialogBody>
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={close} disabled={save.isPending}>
                {t('admin.common.cancel')}
              </Button>
              <Button type="submit" loading={save.isPending} disabled={save.isPending}>
                {t('admin.common.save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={discard}
        onOpenChange={setDiscard}
        title={t('retail.unsaved')}
        description={t('retail.unsavedHint')}
        onConfirm={() => {
          form.reset(emptyWarehouse);
          setDiscard(false);
          setOpen(false);
        }}
      />

      <ConfirmDialog
        open={Boolean(removing)}
        onOpenChange={(value) => { if (!value) setRemoving(null); }}
        title={t('retail.warehouse')}
        description={t('retail.warehouseDeleteHint')}
        confirmLabel={t('admin.common.delete')}
        variant="destructive"
        loading={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing.id)}
      />
    </AdminPage>
  );
}
