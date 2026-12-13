import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { useTranslation } from 'react-i18next';
import { Plus, Trash2 } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { AdminPage } from '../../components/admin/AdminPage';
import { DataTable } from '../../components/admin/DataTable';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import { OperationRecovery, RetailFormGuard, retailSelectClass } from '../../components/admin/RetailFormGuard';
import { ErrorState } from '../../components/common/ErrorState';
import { FieldWrapper } from '../../components/common/FieldWrapper';
import { enterExitFade, useLumexVariants } from '../../lib/motion';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { useAdminProducts } from '../../features/admin';
import { useRetailOperation } from '../../hooks/admin/useRetailOperation';
import { queryKeys } from '../../lib/queryKeys';
import { formatAmd, formatDateTime, getLocalized } from '../../lib/utils';
import { api } from '../../services/apiClient';
import type { Locale, PurchasePayload, PurchaseView } from '../../services/types';
import { useAuthStore } from '../../store/authStore';
import { useUiStore } from '../../store/uiStore';

type DraftLine = PurchasePayload['lines'][number] & { label: string };

export function PurchaseDraftEditor({ initial, onDone }: { initial?: PurchaseView; onDone: () => void }) {
  const { t } = useTranslation();
  const lang = useUiStore((state) => state.lang) as Locale;
  const [baseVersion] = useState(initial?.version);
  const [supplierId, setSupplierId] = useState(initial?.supplierId ?? '');
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [lines, setLines] = useState<DraftLine[]>(() => (initial?.lines ?? []).map((line) => ({
    productId: line.productId, variantId: line.variantId, quantity: line.quantity, unitCost: line.unitCost ?? 0,
    label: `${line.sku} · ${getLocalized(line.name, lang)}${line.variantId ? ` · ${line.variantId}` : ''}`,
  })));
  const [dirty, setDirty] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [error, setError] = useState(false);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [productId, setProductId] = useState('');
  const [variantId, setVariantId] = useState('');
  const suppliers = useQuery({ queryKey: queryKeys.admin.suppliers, queryFn: api.adminGetSuppliers });
  const products = useAdminProducts({ q: search || undefined, page, pageSize: 25 });
  const operation = useRetailOperation(`purchase-draft:${initial?.id ?? 'new'}`, ['purchaseChanged']);
  const lineVariants = useLumexVariants(enterExitFade);
  const product = products.data?.items.find((entry) => entry.id === productId);
  const variants = product?.variants?.filter((variant) => typeof variant.stock === 'number') ?? [];
  const total = lines.reduce((sum, line) => sum + line.quantity * line.unitCost, 0);
  const add = () => {
    if (!product || (variants.length > 0 && !variantId)) { setError(true); return; }
    if (lines.some((line) => line.productId === product.id && (line.variantId ?? '') === variantId)) { setError(true); return; }
    const variant = variants.find((entry) => entry.id === variantId);
    setLines([...lines, { productId: product.id, variantId: variant?.id, quantity: 1, unitCost: 0,
      label: `${product.sku} · ${getLocalized(product.name, lang)}${variant ? ` · ${getLocalized(variant.label, lang)}` : ''}` }]);
    setDirty(true); setError(false);
  };
  const save = async () => {
    const payload = { id: initial?.id, expectedVersion: baseVersion,
      purchase: { supplierId, notes, lines: lines.map(({ label: _label, ...line }) => line) } };
    const saved = await operation.execute('purchase_save', payload, (operationId) => api.adminSavePurchase({ ...payload, operationId }));
    if (saved) { setDirty(false); onDone(); } else setConfirm(false);
  };
  return <div className="space-y-4">
    <RetailFormGuard dirty={dirty} busy={operation.busy} />
    <OperationRecovery pending={Boolean(operation.pending)} busy={operation.busy} onRecover={() => void operation.recover().then((id) => { if (id) onDone(); })} />
    {(suppliers.isError || products.isError) && <ErrorState onRetry={() => { void suppliers.refetch(); void products.refetch(); }} />}
    <form className="space-y-4" onSubmit={(event) => {
      event.preventDefault();
      if (!supplierId || !lines.length || !Number.isSafeInteger(total) || lines.some((line) => !Number.isSafeInteger(line.quantity) || line.quantity < 1 || !Number.isSafeInteger(line.unitCost) || line.unitCost < 0)) { setError(true); return; }
      setError(false); setConfirm(true);
    }}>
      <fieldset disabled={operation.busy} className="space-y-4 rounded-card border border-border-subtle bg-surface p-4">
        <FieldWrapper htmlFor="purchase-supplier" label={t('retail.supplier')} required>
          <select id="purchase-supplier" className={retailSelectClass} value={supplierId} required onChange={(event) => { setSupplierId(event.target.value); setDirty(true); }}>
            <option value="">{t('retail.select')}</option>
            {(suppliers.data ?? []).filter((supplier) => supplier.active || supplier.id === supplierId).map((supplier) => <option key={supplier.id} value={supplier.id} disabled={!supplier.active}>{supplier.name}</option>)}
          </select>
          <Link className="inline-flex min-h-11 items-center text-small text-lime-700" to="/admin/suppliers">{t('retail.suppliers')}</Link>
        </FieldWrapper>
        <div className="grid gap-3 sm:grid-cols-2">
          <FieldWrapper htmlFor="purchase-search" label={t('retail.search')}><Input id="purchase-search" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); setProductId(''); setVariantId(''); }} /></FieldWrapper>
          <FieldWrapper htmlFor="purchase-product" label={t('retail.product')}>
            <select id="purchase-product" className={retailSelectClass} value={productId} onChange={(event) => { setProductId(event.target.value); setVariantId(''); }}>
              <option value="">{t('retail.select')}</option>
              {(products.data?.items ?? []).filter((entry) => !entry.archivedAt).map((entry) => <option value={entry.id} key={entry.id}>{entry.sku} · {getLocalized(entry.name, lang)}</option>)}
            </select>
          </FieldWrapper>
          {variants.length > 0 && <FieldWrapper htmlFor="purchase-variant" label={t('retail.variant')}>
            <select id="purchase-variant" className={retailSelectClass} value={variantId} onChange={(event) => setVariantId(event.target.value)}>
              <option value="">{t('retail.select')}</option>{variants.map((variant) => <option key={variant.id} value={variant.id}>{getLocalized(variant.label, lang)}</option>)}
            </select>
          </FieldWrapper>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" disabled={page <= 1} onClick={() => { setPage(page - 1); setProductId(''); }}>{t('retail.previous')}</Button>
          <Button type="button" variant="secondary" disabled={page >= (products.data?.totalPages ?? 1)} onClick={() => { setPage(page + 1); setProductId(''); }}>{t('retail.next')}</Button>
          <Button type="button" variant="secondary" disabled={!product || lines.length >= 200} onClick={add}><Plus className="size-4" />{t('retail.addLine')}</Button>
        </div>
        <AnimatePresence initial={false}>
          {lines.map((line, index) => <motion.div key={`${line.productId}:${line.variantId ?? ''}`} layout="position" variants={lineVariants} initial="hidden" animate="visible" exit="exit" className="grid items-end gap-3 rounded-control border border-border-subtle p-3 sm:grid-cols-[1fr_7rem_9rem_auto]">
            <p className="break-words text-small">{line.label}</p>
            {(['quantity', 'unitCost'] as const).map((field) => <FieldWrapper key={field} htmlFor={`${field}-${index}`} label={t(`retail.${field}`)} required>
              <Input id={`${field}-${index}`} type="number" step="1" required min={field === 'quantity' ? 1 : 0} max={field === 'quantity' ? 1000000 : 1000000000}
                value={Number.isNaN(line[field]) ? '' : line[field]} onChange={(event) => { setLines(lines.map((entry, i) => i === index ? { ...entry, [field]: event.target.valueAsNumber } : entry)); setDirty(true); }} />
            </FieldWrapper>)}
            <Button type="button" variant="ghost" aria-label={t('retail.removeLine')} onClick={() => { setLines(lines.filter((_, i) => i !== index)); setDirty(true); }}><Trash2 className="size-4" /></Button>
          </motion.div>)}
        </AnimatePresence>
        <FieldWrapper htmlFor="purchase-notes" label={t('retail.notes')} hint={t('retail.operationalNotes')}><Input id="purchase-notes" maxLength={1000} value={notes} onChange={(event) => { setNotes(event.target.value); setDirty(true); }} /></FieldWrapper>
        <p className="text-small font-semibold">{t('retail.total')}: {formatAmd(Number.isFinite(total) ? total : 0)}</p>
        {error && <p role="alert" className="text-small text-status-danger">{t('retail.purchaseFieldError')}</p>}
        <div className="flex flex-wrap justify-end gap-2"><Button type="button" variant="secondary" onClick={() => dirty ? setDiscard(true) : onDone()}>{t('admin.common.cancel')}</Button>
          <Button type="submit" loading={operation.busy} disabled={operation.busy || !lines.length}>{t('retail.reviewDraft')}</Button></div>
      </fieldset>
    </form>
    <ConfirmDialog open={confirm} onOpenChange={setConfirm} loading={operation.busy} title={t('retail.reviewDraft')}
      description={t('retail.draftHint')}
      onConfirm={() => void save()}>
      <p>{suppliers.data?.find((supplier) => supplier.id === supplierId)?.name}</p>
      {lines.map((line, index) => <p key={index}>{line.label}: {line.quantity} × {formatAmd(line.unitCost)}</p>)}
      <p className="font-semibold">{t('retail.total')}: {formatAmd(total)}</p>
    </ConfirmDialog>
    <ConfirmDialog open={discard} onOpenChange={setDiscard} title={t('retail.unsaved')} description={t('retail.unsavedHint')} onConfirm={onDone} />
  </div>;
}

export function PurchasesPage() {
  const { t } = useTranslation();
  const lang = useUiStore((state) => state.lang) as Locale;
  const isAdmin = useAuthStore((state) => state.user?.role === 'admin');
  const query = useQuery({ queryKey: queryKeys.admin.purchases, queryFn: api.adminGetPurchases });
  const [creating, setCreating] = useState(false);
  const [status, setStatus] = useState('');
  const columns: ColumnDef<PurchaseView, unknown>[] = [
    { id: 'id', header: t('retail.document'), cell: ({ row }) => <Link className="inline-flex min-h-11 items-center text-lime-700" to={`/admin/purchases/${row.original.id}`}>{row.original.id}</Link> },
    { accessorKey: 'supplierName', header: t('retail.supplier') },
    { id: 'status', header: t('retail.status'), cell: ({ row }) => t(`retail.purchaseStatus.${row.original.status}`) },
    { id: 'progress', header: t('retail.received'), cell: ({ row }) => `${row.original.lines.reduce((sum, line) => sum + line.received, 0)} / ${row.original.lines.reduce((sum, line) => sum + line.quantity, 0)}` },
    { id: 'createdAt', header: t('retail.date'), cell: ({ row }) => formatDateTime(row.original.createdAt, lang) },
  ];
  if (query.isError) return <ErrorState onRetry={() => void query.refetch()} />;
  return <AdminPage title={t('retail.purchases')}>
    {creating && isAdmin ? <PurchaseDraftEditor onDone={() => setCreating(false)} /> : <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        {isAdmin && <Button onClick={() => setCreating(true)}><Plus className="size-4" />{t('retail.newPurchase')}</Button>}
        <select aria-label={t('retail.status')} value={status} onChange={(event) => setStatus(event.target.value)} className={`${retailSelectClass} sm:max-w-xs`}>
          <option value="">{t('admin.common.all')}</option>{['draft', 'ordered', 'partially_received', 'received', 'cancelled'].map((value) => <option value={value} key={value}>{t(`retail.purchaseStatus.${value}`)}</option>)}
        </select>
        <Link to="/admin/inventory" className="inline-flex min-h-11 items-center text-small text-lime-700">{t('adminExtra.inventoryTitle')}</Link>
      </div>
      <p className="text-small text-ink-muted">{t(isAdmin ? 'retail.purchaseHint' : 'retail.managerPurchaseHint')}</p>
      <DataTable data={(query.data ?? []).filter((entry) => !status || entry.status === status)} columns={columns} getRowId={(row) => row.id} isLoading={query.isLoading} isFetching={query.isFetching} />
    </div>}
  </AdminPage>;
}
