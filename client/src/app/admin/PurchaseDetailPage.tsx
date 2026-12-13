import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { AdminPage } from '../../components/admin/AdminPage';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import { OperationRecovery, RetailFormGuard } from '../../components/admin/RetailFormGuard';
import { ErrorState } from '../../components/common/ErrorState';
import { FieldWrapper } from '../../components/common/FieldWrapper';
import { InlineProgressTrack } from '../../components/common/MotionPrimitives';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Skeleton } from '../../components/ui/skeleton';
import { useRetailOperation } from '../../hooks/admin/useRetailOperation';
import { queryKeys } from '../../lib/queryKeys';
import { formatAmd, formatDateTime, getLocalized } from '../../lib/utils';
import { api } from '../../services/apiClient';
import type { Locale, PurchaseView } from '../../services/types';
import { useAuthStore } from '../../store/authStore';
import { useUiStore } from '../../store/uiStore';
import { PurchaseDraftEditor } from './PurchasesPage';

type Review =
  | { kind: 'status'; purchase: PurchaseView; status: 'ordered' | 'cancelled' }
  | { kind: 'receive'; expectedVersion: number; lines: { lineId: string; quantity: number; label: string }[] }
  | { kind: 'cost'; receiptId: string; lineId: string; expectedVersion: number; before: number; after: number; label: string };

export function PurchaseDetailPage() {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const lang = useUiStore((state) => state.lang) as Locale;
  const isAdmin = useAuthStore((state) => state.user?.role === 'admin');
  const query = useQuery({ queryKey: queryKeys.admin.purchase(id), queryFn: () => api.adminGetPurchase(id) });
  const operation = useRetailOperation(`purchase:${id}`, ['purchaseChanged', 'stockChanged', 'productChanged']);
  const [editing, setEditing] = useState(false);
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [receiptVersion, setReceiptVersion] = useState<number>();
  const [review, setReview] = useState<Review | null>(null);
  const [loadingCost, setLoadingCost] = useState(false);
  const [resetReceipt, setResetReceipt] = useState(false);
  const [error, setError] = useState(false);
  const purchase = query.data?.purchase;
  const busy = operation.busy || loadingCost;
  const confirm = async () => {
    if (!review) return;
    let success = false;
    if (review.kind === 'status') {
      const payload = { id, status: review.status, expectedVersion: review.purchase.version };
      success = Boolean(await operation.execute('purchase_status', payload, (operationId) => api.adminSetPurchaseStatus({ ...payload, operationId })));
    } else if (review.kind === 'receive') {
      const payload = { id, expectedVersion: review.expectedVersion, lines: review.lines.map(({ label: _label, ...line }) => line) };
      success = Boolean(await operation.execute('purchase_receive', payload, (operationId) => api.adminReceivePurchase({ ...payload, operationId })));
    } else {
      const payload = { receiptId: review.receiptId, lineId: review.lineId, expectedVersion: review.expectedVersion };
      success = Boolean(await operation.execute('purchase_cost', payload, (operationId) => api.adminApplyPurchaseCost({ ...payload, operationId })));
    }
    if (success) { setReview(null); setQuantities({}); setReceiptVersion(undefined); }
  };
  if (query.isError) return <ErrorState onRetry={() => void query.refetch()} />;
  if (!purchase) return <Skeleton className="h-64" />;
  if (editing && isAdmin) return <AdminPage title={t('retail.editPurchase')}><PurchaseDraftEditor initial={purchase} onDone={() => setEditing(false)} /></AdminPage>;
  const receiving = ['ordered', 'partially_received'].includes(purchase.status);
  return <AdminPage title={t('retail.purchaseDetail')}>
    <RetailFormGuard dirty={Object.values(quantities).some((value) => value !== '')} busy={busy} />
    <div className="space-y-5">
      <InlineProgressTrack active={query.isFetching && !query.isLoading} />
      <Link to="/admin/purchases" className="inline-flex min-h-11 items-center text-lime-700">{t('retail.purchases')}</Link>
      <OperationRecovery pending={Boolean(operation.pending)} busy={busy} onRecover={() => void operation.recover().then((result) => { if (result) { setQuantities({}); setReceiptVersion(undefined); setReview(null); } })} />
      <div className="space-y-2 rounded-card border border-border-subtle bg-surface p-4">
        <p className="break-all font-mono text-caption text-ink-muted">{purchase.id}</p>
        <p className="text-h3">{purchase.supplierName}</p>
        <p>{t(`retail.purchaseStatus.${purchase.status}`)} · {formatDateTime(purchase.createdAt, lang)}</p>
        {purchase.notes && <p className="whitespace-pre-wrap text-small text-ink-muted">{purchase.notes}</p>}
        <p className="text-small text-ink-muted">{t('retail.receiptHint')}</p>
        {isAdmin && <div className="flex flex-wrap gap-2">
          {purchase.status === 'draft' && <><Button variant="secondary" disabled={busy} onClick={() => setEditing(true)}>{t('admin.common.edit')}</Button>
            <Button disabled={busy} onClick={() => setReview({ kind: 'status', purchase, status: 'ordered' })}>{t('retail.orderPurchase')}</Button></>}
          {!['received', 'cancelled'].includes(purchase.status) && <Button variant="destructive" disabled={busy} onClick={() => setReview({ kind: 'status', purchase, status: 'cancelled' })}>{t('retail.cancelRemainder')}</Button>}
        </div>}
      </div>
      <form className="space-y-3" onSubmit={(event) => {
        event.preventDefault();
        const lines = purchase.lines.filter((line) => quantities[line.id]?.trim()).map((line) => ({ lineId: line.id, quantity: Number(quantities[line.id]), label: `${line.sku} · ${getLocalized(line.name, lang)}` }));
        if (!lines.length || lines.some((line) => !Number.isSafeInteger(line.quantity) || line.quantity <= 0)) { setError(true); return; }
        setError(false); setReview({ kind: 'receive', expectedVersion: receiptVersion ?? purchase.version, lines });
      }}>
        <fieldset disabled={busy} className="space-y-3">
          {purchase.lines.map((line) => <div key={line.id} className="grid gap-3 rounded-card border border-border-subtle bg-surface p-4 sm:grid-cols-[1fr_auto_auto]">
            <div><Link className="inline-flex min-h-11 items-center font-medium text-lime-700" to={`/admin/products/${line.productId}/edit`}>{getLocalized(line.name, lang)}</Link>
              <p className="text-caption text-ink-muted">{line.sku}{line.variantId ? ` · ${line.variantId}` : ''}</p></div>
            <div className="text-small"><p>{t('retail.received')}: {line.received} / {line.quantity}</p>
              {isAdmin && line.unitCost !== undefined && <p>{t('retail.unitCost')}: {formatAmd(line.unitCost)}</p>}</div>
            {receiving && line.received < line.quantity && <FieldWrapper htmlFor={`receive-${line.id}`} label={t('retail.receiveNow')}>
              <Input id={`receive-${line.id}`} type="number" min="1" max={line.quantity - line.received} step="1" className="sm:w-28" value={quantities[line.id] ?? ''}
                onChange={(event) => { setReceiptVersion(receiptVersion ?? purchase.version); setQuantities({ ...quantities, [line.id]: event.target.value }); }} />
            </FieldWrapper>}
          </div>)}
          {isAdmin && <p className="font-semibold">{t('retail.total')}: {formatAmd(purchase.lines.reduce((sum, line) => sum + line.quantity * (line.unitCost ?? 0), 0))}</p>}
          {error && <p role="alert" className="text-status-danger">{t('retail.receiptFieldError')}</p>}
          {receiving && <div className="flex flex-wrap gap-2"><Button type="submit" loading={operation.busy} disabled={busy}>{t('retail.reviewReceipt')}</Button>
            <Button type="button" variant="secondary" disabled={busy || Boolean(operation.pending)} onClick={() => setResetReceipt(true)}>{t('retail.reloadReceipt')}</Button></div>}
        </fieldset>
      </form>
      <h2 className="text-h3">{t('retail.receiptHistory')}</h2>
      {!query.data?.receipts.length && <p className="text-small text-ink-muted">{t('admin.common.noResults')}</p>}
      {query.data?.receipts.map((receipt) => <section key={receipt.id} className="space-y-3 rounded-card border border-border-subtle bg-surface p-4">
        <h3 className="text-small font-medium">{formatDateTime(receipt.createdAt, lang)} · {receipt.actorName}</h3>
        {receipt.lines.map((line) => {
          const original = purchase.lines.find((entry) => entry.id === line.lineId);
          const label = original ? `${original.sku} · ${getLocalized(original.name, lang)}` : line.productId;
          return <div key={line.lineId} className="flex flex-wrap items-center justify-between gap-3 text-small"><p>{label} · {line.quantity}{line.unitCost !== undefined ? ` × ${formatAmd(line.unitCost)}` : ''}</p>
            {isAdmin && line.unitCost !== undefined && line.unitCost > 0 && <Button variant="secondary" loading={loadingCost} disabled={busy} onClick={() => {
              setLoadingCost(true);
              void api.adminGetProduct(line.productId).then((product) => setReview({ kind: 'cost', receiptId: receipt.id, lineId: line.lineId,
                expectedVersion: product.version ?? 1, before: product.cost ?? 0, after: line.unitCost!, label }))
                .catch(() => toast.error(t('common.error'))).finally(() => setLoadingCost(false));
            }}>{t('retail.useCurrentCost')}</Button>}
          </div>;
        })}
      </section>)}
    </div>
    <ConfirmDialog open={resetReceipt} onOpenChange={setResetReceipt} title={t('retail.reloadReceipt')} description={t('retail.reloadReceiptHint')}
      onConfirm={() => { setQuantities({}); setReceiptVersion(undefined); setReview(null); setError(false); setResetReceipt(false); void query.refetch(); }} />
    <ConfirmDialog open={Boolean(review)} onOpenChange={(open) => { if (!open) setReview(null); }} loading={busy}
      title={t(review?.kind === 'cost' ? 'retail.useCurrentCost' : review?.kind === 'receive' ? 'retail.reviewReceipt' : review?.status === 'cancelled' ? 'retail.cancelRemainder' : 'retail.orderPurchase')}
      description={review
        ? t(review.kind === 'cost' ? 'retail.costHint' : review.kind === 'receive' ? 'retail.receiptHint' : review.status === 'cancelled' ? 'retail.cancelHint' : 'retail.orderHint')
        : undefined} onConfirm={() => void confirm()}>
      {review && (
        <>
          {review.kind === 'cost' && <p>{review.label}: {formatAmd(review.before)} → {formatAmd(review.after)}</p>}
          {review.kind === 'receive' && review.lines.map((line) => <p key={line.lineId}>{line.label}: +{line.quantity}</p>)}
          {review.kind === 'status' && review.purchase.lines.map((line) => <p key={line.id}>{line.sku}: {line.quantity} × {formatAmd(line.unitCost ?? 0)}</p>)}
        </>
      )}
    </ConfirmDialog>
  </AdminPage>;
}
