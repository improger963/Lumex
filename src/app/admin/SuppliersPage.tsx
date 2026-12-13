import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Plus, Pencil } from 'lucide-react';
import { AdminPage } from '../../components/admin/AdminPage';
import { DataTable } from '../../components/admin/DataTable';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import { OperationRecovery, RetailFormGuard } from '../../components/admin/RetailFormGuard';
import { ErrorState } from '../../components/common/ErrorState';
import { FieldWrapper } from '../../components/common/FieldWrapper';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import { useRetailOperation } from '../../hooks/admin/useRetailOperation';
import { queryKeys } from '../../lib/queryKeys';
import { api } from '../../services/apiClient';
import type { Supplier, SupplierPayload } from '../../services/types';

const emptySupplier: SupplierPayload = { name: '', contactPerson: '', phone: '', email: '', address: '', notes: '', active: true };
const fields = ['name', 'contactPerson', 'phone', 'email', 'address', 'notes'] as const;

export function SuppliersPage() {
  const { t } = useTranslation();
  const query = useQuery({ queryKey: queryKeys.admin.suppliers, queryFn: api.adminGetSuppliers });
  const operation = useRetailOperation('suppliers', ['supplierChanged']);
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<Supplier | null>(null);
  const [open, setOpen] = useState(false);
  const [discard, setDiscard] = useState(false);
  const form = useForm<SupplierPayload>({ defaultValues: emptySupplier });
  const begin = (supplier: Supplier | null) => {
    setEditing(supplier);
    form.reset(supplier ? { name: supplier.name, contactPerson: supplier.contactPerson, phone: supplier.phone,
      email: supplier.email, address: supplier.address, notes: supplier.notes, active: supplier.active } : emptySupplier);
    setOpen(true);
  };
  const close = () => {
    if (operation.busy) return;
    if (form.formState.isDirty) setDiscard(true); else setOpen(false);
  };
  const submit = async (supplier: SupplierPayload) => {
    const payload = { id: editing?.id, expectedVersion: editing?.version, supplier };
    const value = await operation.execute('supplier_save', payload, (operationId) => api.adminSaveSupplier({ ...payload, operationId }));
    if (value) { form.reset(emptySupplier); setOpen(false); }
  };
  const columns: ColumnDef<Supplier, unknown>[] = [
    { accessorKey: 'name', header: t('retail.name') },
    { accessorKey: 'contactPerson', header: t('retail.contactPerson') },
    { accessorKey: 'phone', header: t('retail.phone'), cell: ({ row }) => <a href={`tel:${row.original.phone}`} className="inline-flex min-h-11 items-center">{row.original.phone}</a> },
    { id: 'active', header: t('retail.active'), cell: ({ row }) => t(row.original.active ? 'retail.active' : 'retail.inactive') },
    { id: 'edit', header: t('admin.common.actions'), cell: ({ row }) => <Button variant="secondary" disabled={operation.busy} onClick={() => begin(row.original)}><Pencil className="size-4" />{t('admin.common.edit')}</Button> },
  ];
  if (query.isError) return <ErrorState onRetry={() => void query.refetch()} />;
  return <AdminPage title={t('retail.suppliers')}>
    <RetailFormGuard dirty={open && form.formState.isDirty} busy={operation.busy} />
    <div className="space-y-4">
      <p className="text-small text-ink-muted">{t('retail.supplierHint')}</p>
      <OperationRecovery pending={Boolean(operation.pending)} busy={operation.busy} onRecover={() => void operation.recover().then((id) => {
        if (id) { form.reset(emptySupplier); setEditing(null); setOpen(false); setDiscard(false); }
      })} />
      <div className="flex flex-wrap gap-3">
        <Input aria-label={t('retail.search')} placeholder={t('retail.search')} value={search} onChange={(event) => setSearch(event.target.value)} className="sm:max-w-sm" />
        <Button onClick={() => begin(null)} disabled={operation.busy}><Plus className="size-4" />{t('retail.newSupplier')}</Button>
      </div>
      <DataTable data={(query.data ?? []).filter((supplier) => `${supplier.name} ${supplier.phone} ${supplier.contactPerson}`.toLocaleLowerCase().includes(search.toLocaleLowerCase()))}
        columns={columns} getRowId={(row) => row.id} isLoading={query.isLoading} isFetching={query.isFetching} />
    </div>
    <Dialog open={open} onOpenChange={(value) => { if (!value) close(); }}>
      <DialogContent width="lg" className="lumex-admin-surface" showCloseButton={!operation.busy}>
        <DialogHeader><DialogTitle>{t(editing ? 'retail.editSupplier' : 'retail.newSupplier')}</DialogTitle></DialogHeader>
        <form onSubmit={form.handleSubmit(submit)} className="flex min-h-0 flex-1 flex-col">
          <DialogBody className="pt-0">
          <fieldset disabled={operation.busy} className="space-y-4">
            {fields.map((field) => <FieldWrapper key={field} htmlFor={`supplier-${field}`} label={t(`retail.${field}`)} required={field === 'name'}
              error={form.formState.errors[field] ? t('retail.fieldError') : undefined} hint={field === 'notes' ? t('retail.operationalNotes') : undefined}>
              <Input id={`supplier-${field}`} type={field === 'email' ? 'email' : field === 'phone' ? 'tel' : 'text'}
                maxLength={field === 'notes' ? 1000 : field === 'address' ? 300 : field === 'phone' ? 40 : 160}
                {...form.register(field, { validate: (value) => field !== 'name' || value.trim().length > 0 })} />
            </FieldWrapper>)}
            <label className="flex min-h-11 items-center gap-3 text-small"><input type="checkbox" {...form.register('active')} />{t('retail.active')}</label>
          </fieldset>
          </DialogBody>
          <DialogFooter><Button type="button" variant="secondary" onClick={close} disabled={operation.busy}>{t('admin.common.cancel')}</Button>
            <Button type="submit" loading={operation.busy} disabled={operation.busy}>{t('admin.common.save')}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
    <ConfirmDialog open={discard} onOpenChange={setDiscard} title={t('retail.unsaved')} description={t('retail.unsavedHint')}
      onConfirm={() => { form.reset(emptySupplier); setDiscard(false); setOpen(false); }} />
  </AdminPage>;
}
