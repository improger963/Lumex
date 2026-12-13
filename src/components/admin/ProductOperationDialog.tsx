import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { api } from '../../services/apiClient';
import type { AdminProduct, ProductOperationRequest, ProductOperationResult } from '../../services/types';
import { useAdminProductOperation } from '../../hooks/admin/useAdminProducts';
import { useCategories } from '../../hooks/useCategories';
import { useBrands } from '../../hooks/useBrands';
import { useUiStore } from '../../store/uiStore';
import { formatAmd, getLocalized } from '../../lib/utils';
import { canViewCostPrice } from '../../lib/permissions';
import { useAuthStore } from '../../store/authStore';
import { Button } from '../ui/button';
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';

export function ProductOperationDialog({ request, onClose }: { request: ProductOperationRequest; onClose: () => void }) {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang);
  const canSeeCost = canViewCostPrice(useAuthStore((s) => s.role));
  const submitLock = useRef(false);
  const [commitError, setCommitError] = useState(false);
  const categories = useCategories();
  const brands = useBrands();
  const mutation = useAdminProductOperation();
  const [rows, setRows] = useState<ProductOperationResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [committed, setCommitted] = useState(false);
  const [confirmed, setConfirmed] = useState<ProductOperationRequest>(request);
  const [previousSuccesses, setPreviousSuccesses] = useState(0);

  useEffect(() => {
    let cancelled = false;
    api.adminRunProductOperation(request).then((data) => {
      if (cancelled) return;
      setRows(data);
      setConfirmed({ ...request, ids: data.filter((r) => !r.errorCode).map((r) => r.id), expectedVersions: Object.fromEntries(data.map((r) => [r.id, r.before?.version ?? 1])) });
    }).catch(() => { if (!cancelled) setError(true); }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [request]);

  const refreshFailed = async () => {
    setLoading(true);
    setError(false);
    setCommitError(false);
    try {
      const failedIds = committed ? rows.filter((r) => r.errorCode).map((r) => r.id) : request.ids;
      const data = await api.adminRunProductOperation({ ...request, ids: failedIds });
      if (committed) setPreviousSuccesses((count) => count + rows.filter((r) => !r.errorCode).length);
      setRows(data);
      setConfirmed({ ...request, ids: data.filter((r) => !r.errorCode).map((r) => r.id), expectedVersions: Object.fromEntries(data.map((r) => [r.id, r.before?.version ?? 1])) });
      setCommitted(false);
    } catch { setError(true); } finally { setLoading(false); }
  };

  const commit = async () => {
    if (submitLock.current || loading || committed || !confirmed.ids.length) return;
    submitLock.current = true;
    setError(false);
    setCommitError(false);
    try {
      const result = await mutation.mutateAsync(confirmed);
      setRows((old) => old.map((row) => result.find((entry) => entry.id === row.id) ?? row));
      setCommitted(true);
    } catch { setError(true); setCommitError(true); }
    finally { submitLock.current = false; }
  };

  const describe = (product: AdminProduct | undefined) => {
    if (!product) return <span>{t('admin.common.delete')}</span>;
    const category = categories.data?.find((c) => c.id === product.categoryId);
    const brand = brands.data?.find((b) => b.id === product.brandId);
    const field = (label: string, value: string | number) => <div><dt className="inline text-ink-muted">{label}: </dt><dd className="inline">{value}</dd></div>;
    return <dl className="space-y-1 text-caption">
      {field(t('admin.products.form.sku'), product.sku)}
      {field(t('admin.products.columns.price'), formatAmd(product.price))}
      {field(t('admin.products.fields.originalPrice'), formatAmd(product.originalPrice ?? product.price))}
      {canSeeCost && field(t('admin.products.pricing.markup'), `${product.markupPercent}%`)}
      {field(t('admin.products.fields.discountValue'), product.discount ? `${product.discount.type === 'percent' ? `${product.discount.value}%` : formatAmd(product.discount.value)} · ${t(product.discount.active ? 'admin.common.active' : 'admin.common.inactive')}` : t('discount.none'))}
      {product.discount?.startsAt && field(t('admin.products.fields.discountStartsAt'), product.discount.startsAt)}
      {product.discount?.endsAt && field(t('admin.products.fields.discountEndsAt'), product.discount.endsAt)}
      {field(t('admin.products.columns.stock'), product.stock)}
      {field(t('admin.products.columns.status'), product.archivedAt ? t('adminV7.archived') : t(product.active ? 'admin.common.active' : 'admin.common.inactive'))}
      {field(t('admin.products.columns.category'), category ? getLocalized(category.name, lang) : product.categoryId)}
      {field(t('admin.products.columns.brand'), brand?.name ?? product.brandId)}
      {field(t('delivery.admin.availabilityType'), t(`adminV7.availability.${product.availabilityType ?? (product.stock > 0 ? 'in_stock' : 'on_order')}`))}
      {field(t('delivery.admin.leadMin'), product.leadTimeDays?.min ?? '—')}
      {field(t('delivery.admin.leadMax'), product.leadTimeDays?.max ?? '—')}
      {field(t('delivery.admin.handlingOverride'), product.handlingDays ?? '—')}
      {field(t('delivery.admin.pickupReady'), t(product.pickupReady === false ? 'adminV7.no' : 'adminV7.yes'))}
      {product.variants?.map((variant) => <div key={variant.id}><dt className="inline text-ink-muted">{t('adminExtra.variantStock')} · {getLocalized(variant.label, lang)}: </dt><dd className="inline">{variant.stock ?? '—'}</dd></div>)}
    </dl>;
  };
  const successCount = previousSuccesses + (committed ? rows.filter((r) => !r.errorCode).length : 0);
  return <Dialog open onOpenChange={(open) => { if (!open && !mutation.isPending && !loading) onClose(); }}>
    <DialogContent fullScreenMobile width="2xl">
      <DialogHeader><DialogTitle>{t(committed ? 'adminV7.results' : 'adminV7.previewChanges')}</DialogTitle></DialogHeader>
      <DialogBody>
      <p>{t('admin.common.selected', { count: request.ids.length })}</p>
      <p className="text-caption text-ink-muted">{t('adminV7.operationHint')}</p>
      {successCount > 0 && <p role="status">{t('adminV7.successCount', { count: successCount })}</p>}
      {error && <p role="alert" className="text-status-danger">{t(commitError ? 'adminV7.operationError' : 'common.error')}</p>}
      {loading ? <p role="status">{t('admin.common.loading')}</p> : <ul className="divide-y divide-border-subtle">
        {rows.map((row) => <li key={row.id} className="space-y-2 py-3">
          <p className="font-semibold break-words">{row.before ? getLocalized(row.before.name, lang) : row.id}</p>
          {row.errorCode ? <p role="status" className="text-status-danger">{t(`adminV7.errors.${row.errorCode}`, { defaultValue: t('common.error') })} <span className="font-mono">({row.errorCode})</span></p> : <>
            <div className="grid grid-cols-2 gap-4 break-words">
              <div><p className="font-semibold">{t('adminV7.before')}</p>{describe(row.before)}</div>
              <div><p className="font-semibold">{t('adminV7.after')}</p>{describe(row.after)}</div>
            </div>
            {committed && <p className="text-lime-700">{t('adminV7.applied')} {row.after && <Link className="underline" to={`/admin/products/${row.after.id}/edit`}>{t('admin.common.edit')}</Link>}</p>}
          </>}
        </li>)}
      </ul>}
      </DialogBody>
      <DialogFooter>
        <Button variant="secondary" onClick={onClose} disabled={loading || mutation.isPending}>{t('common.close')}</Button>
        {!commitError && (rows.some((r) => r.errorCode) || (!rows.length && error)) && <Button variant="secondary" disabled={loading || mutation.isPending} onClick={() => void refreshFailed()}>{t('adminV7.retryFailed')}</Button>}
        {!committed && <Button disabled={loading || !confirmed.ids.length || !rows.length || mutation.isPending} loading={mutation.isPending} onClick={() => void commit()}>{t('adminV7.confirmChanges')}</Button>}
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
