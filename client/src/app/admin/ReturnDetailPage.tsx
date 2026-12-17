import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, Check, X, Package } from 'lucide-react';
import { toast } from 'sonner';
import { AdminPage } from '../../components/admin/AdminPage';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import { OperationRecovery, retailSelectClass } from '../../components/admin/RetailFormGuard';
import { ErrorState } from '../../components/common/ErrorState';
import { FieldWrapper } from '../../components/common/FieldWrapper';
import { InlineProgressTrack, PresenceFade } from '../../components/common/MotionPrimitives';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { useAdminReturn, useAdminApproveReturn, useAdminRejectReturn, useAdminReceiveReturn, useAdminRecordRefund } from '../../features/admin';
import { useRetailOperation } from '../../hooks/admin/useRetailOperation';
import { formatAmd, formatDateTime, getLocalized } from '../../lib/utils';
import { api } from '../../services/apiClient';
import { RmaDetailConsole } from './RmaConsole';
import type { Locale, ReturnRecord, Order } from '../../services/types';
import { useAuthStore } from '../../store/authStore';
import { useUiStore } from '../../store/uiStore';
import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '../../lib/queryKeys';

export function ReturnDetailPage() {
  const { id = '' } = useParams<{ id: string }>();
  // §01 — backend mode works the real RMA (ReturnEngine §32-§43); the demo
  // machinery below writes IndexedDB and would leave the ledger untouched.
  if (api.commerceV7Api.isBackend()) return <RmaDetailConsole id={id} />;
  return <DemoReturnDetailPage />;
}

/** Demo (IndexedDB) return console. Unchanged behaviour for offline mode. */
function DemoReturnDetailPage() {
  const { id = '' } = useParams<{ id: string }>();
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const role = useAuthStore((s) => s.role);
  const query = useAdminReturn(id);

  if (query.isError) return <ErrorState onRetry={() => void query.refetch()} />;
  if (query.isLoading) return <AdminPage title="...">{null}</AdminPage>;

  const record = query.data!;
  return (
    <AdminPage title={`${t('retail.return')}: ${record.id}`} subtitle={t(`retail.returnStatusMap.${record.status}`)}>
      <InlineProgressTrack active={query.isFetching && !query.isLoading} className="mb-3" />
      <div className="mb-4">
        <Button variant="secondary" nativeButton={false} render={<Link to="/admin/returns" />} size="sm">
          <ArrowLeft className="size-4 mr-1" />{t('retail.backToReturns')}
        </Button>
      </div>
      <ReturnSummary record={record} lang={lang} />
      <ReturnLines record={record} lang={lang} />
      <ReturnHistory record={record} lang={lang} />
      <ReturnActions record={record} role={role} />
    </AdminPage>
  );
}

/* ─── Summary Card ─────────────────────────────────────────────────────── */

function ReturnSummary({ record, lang }: { record: ReturnRecord; lang: Locale }) {
  const { t } = useTranslation();
  return (
    <section className="mb-6 rounded-card border border-border-subtle bg-surface p-4">
      <h2 className="text-body font-semibold text-ink mb-3">{t('retail.returnSummary')}</h2>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-small">
        <dt className="text-ink-muted">{t('retail.orderId')}</dt>
        <dd><Link to={`/admin/orders/${record.orderId}`} className="text-lime-700 underline">{record.orderId}</Link></dd>
        <dt className="text-ink-muted">{t('retail.returnStatus')}</dt>
        <dd>{t(`retail.returnStatusMap.${record.status}`)}</dd>
        <dt className="text-ink-muted">{t('retail.refundStatus')}</dt>
        <dd>{t(`retail.refundStatusMap.${record.refundStatus}`)}</dd>
        {record.refundAmount != null && (
          <><dt className="text-ink-muted">{t('retail.refundAmount')}</dt><dd>{formatAmd(record.refundAmount)}</dd></>
        )}
        {record.replacementOrderId && (
          <><dt className="text-ink-muted">{t('retail.replacementOrder')}</dt>
          <dd><Link to={`/admin/orders/${record.replacementOrderId}`} className="text-lime-700 underline">{record.replacementOrderId}</Link></dd></>
        )}
        <dt className="text-ink-muted">{t('retail.returnReason')}</dt><dd>{record.reason}</dd>
        <dt className="text-ink-muted">{t('retail.date')}</dt><dd>{formatDateTime(record.createdAt, lang)}</dd>
      </dl>
    </section>
  );
}

/* ─── Lines ────────────────────────────────────────────────────────────── */

function ReturnLines({ record, lang }: { record: ReturnRecord; lang: Locale }) {
  const { t } = useTranslation();
  const orderQuery = useQuery({
    queryKey: queryKeys.admin.order(record.orderId),
    queryFn: () => api.adminGetOrder(record.orderId),
  });
  const order = orderQuery.data;

  return (
    <section className="mb-6 rounded-card border border-border-subtle bg-surface p-4">
      <h2 className="text-body font-semibold text-ink mb-3">{t('retail.returnLines')}</h2>
      {order ? (
        <table className="w-full text-small">
          <thead><tr>
            <th className="text-left py-1">{t('retail.product')}</th>
            <th className="text-right py-1">{t('retail.quantity')}</th>
            <th className="text-center py-1">{t('retail.condition')}</th>
            <th className="text-center py-1">{t('retail.restock')}</th>
          </tr></thead>
          <tbody>
            {record.lines.map((line, i) => {
              const src = order.items[line.lineIndex];
              return (
                <tr key={i} className="border-t border-border-subtle">
                  <td className="py-1">{src ? getLocalized(src.name, lang) : `#${line.lineIndex}`}</td>
                  <td className="py-1 text-right">{line.quantity}</td>
                  <td className="py-1 text-center">{t(`retail.conditionMap.${line.condition}`)}</td>
                  <td className="py-1 text-center">{line.restock ? '✓' : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : <p className="text-ink-muted">{t('common.loading')}</p>}
    </section>
  );
}

/* ─── History ──────────────────────────────────────────────────────────── */

function ReturnHistory({ record, lang }: { record: ReturnRecord; lang: Locale }) {
  const { t } = useTranslation();
  if (record.history.length === 0) return null;
  return (
    <section className="mb-6 rounded-card border border-border-subtle bg-surface p-4">
      <h2 className="text-body font-semibold text-ink mb-3">{t('retail.returnHistory')}</h2>
      <ul className="space-y-2 text-small">
        {record.history.map((h, i) => (
          <li key={i} className="flex items-start gap-2">
            <span className="mt-0.5 size-2 shrink-0 rounded-full bg-lime-600" />
            <div>
              <span className="font-medium">{t(`retail.returnActionMap.${h.action}`)}</span>
              {' · '}{formatDateTime(h.createdAt, lang)}
              {h.note && <p className="text-ink-muted">{h.note}</p>}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ─── Actions Panel ────────────────────────────────────────────────────── */

function ReturnActions({ record, role }: { record: ReturnRecord; role: string | null | undefined }) {
  const { t } = useTranslation();
  const [action, setAction] = useState<'approve' | 'reject' | 'receive' | 'refund' | null>(null);
  const operation = useRetailOperation(`return-actions:${record.id}`, ['returnChanged']);
  const approveMut = useAdminApproveReturn();
  const rejectMut = useAdminRejectReturn();
  const receiveMut = useAdminReceiveReturn();
  const refundMut = useAdminRecordRefund();

  if (record.status === 'received' && record.refundStatus === 'recorded') {
    return null; // All done.
  }

  return (
    <section className="rounded-card border border-border-subtle bg-surface p-4">
      <h2 className="text-body font-semibold text-ink mb-3">{t('retail.returnActions')}</h2>
      <OperationRecovery pending={!!operation.pending} busy={operation.busy} onRecover={() => void operation.recover()} />
      {record.status === 'requested' && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => setAction('approve')} disabled={operation.busy}>
            <Check className="size-4 mr-1" />{t('retail.approveReturn')}
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setAction('reject')} disabled={operation.busy}>
            <X className="size-4 mr-1" />{t('retail.rejectReturn')}
          </Button>
        </div>
      )}
      {record.status === 'approved' && (
        <Button size="sm" onClick={() => setAction('receive')} disabled={operation.busy}>
          <Package className="size-4 mr-1" />{t('retail.receiveReturn')}
        </Button>
      )}
      {record.status === 'received' && record.refundStatus === 'pending' && role === 'admin' && (
        <Button size="sm" onClick={() => setAction('refund')} disabled={operation.busy}>
          {t('retail.recordRefund')}
        </Button>
      )}
      {action === 'approve' && <ApproveDialog record={record} onClose={() => setAction(null)} mutate={approveMut} operation={operation} />}
      <PresenceFade show={action === 'reject' || action === 'receive' || action === 'refund'} itemKey={action ?? 'none'}>
        {action === 'reject' && <RejectDialog record={record} onClose={() => setAction(null)} mutate={rejectMut} operation={operation} />}
        {action === 'receive' && <ReceiveDialog record={record} onClose={() => setAction(null)} mutate={receiveMut} operation={operation} />}
        {action === 'refund' && <RefundDialog record={record} onClose={() => setAction(null)} mutate={refundMut} operation={operation} />}
      </PresenceFade>
    </section>
  );
}

/* ─── Approve Dialog ───────────────────────────────────────────────────── */

function ApproveDialog({ record, onClose, mutate, operation }: {
  record: ReturnRecord; onClose: () => void; mutate: ReturnType<typeof useAdminApproveReturn>; operation: ReturnType<typeof useRetailOperation>;
}) {
  const { t } = useTranslation();
  const confirm = async () => {
    const saved = await operation.execute('return_approve', { returnId: record.id, expectedVersion: record.version }, (operationId) =>
      mutate.mutateAsync({ returnId: record.id, expectedVersion: record.version, operationId }),
    );
    if (saved) {
      toast.success(t('retail.returnApprovedToast'));
      onClose();
    }
  };
  return (
    <ConfirmDialog open onOpenChange={(v) => { if (!v) onClose(); }} title={t('retail.approveReturnTitle')} description={t('retail.approveReturnDesc', { id: record.id })} onConfirm={confirm} loading={mutate.isPending} />
  );
}

/* ─── Reject Dialog ────────────────────────────────────────────────────── */

function RejectDialog({ record, onClose, mutate, operation }: {
  record: ReturnRecord; onClose: () => void; mutate: ReturnType<typeof useAdminRejectReturn>; operation: ReturnType<typeof useRetailOperation>;
}) {
  const { t } = useTranslation();
  const [reason, setReason] = useState('');
  const confirm = async () => {
    if (reason.trim().length < 3) return;
    const saved = await operation.execute('return_reject', { returnId: record.id, expectedVersion: record.version, reason: reason.trim() }, (operationId) =>
      mutate.mutateAsync({ returnId: record.id, expectedVersion: record.version, reason: reason.trim(), operationId }),
    );
    if (saved) {
      toast.success(t('retail.returnRejectedToast'));
      onClose();
    }
  };
  return (
    <div className="mt-4 space-y-3 border-t border-border-subtle pt-4">
      <FieldWrapper htmlFor="reject-reason" label={t('retail.rejectReason')} required>
        <Input id="reject-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
      </FieldWrapper>
      <div className="flex gap-2">
        <Button size="sm" loading={mutate.isPending} onClick={confirm} disabled={reason.trim().length < 3 || mutate.isPending}>{t('retail.confirmReject')}</Button>
        <Button size="sm" variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
      </div>
    </div>
  );
}

/* ─── Receive Dialog ───────────────────────────────────────────────────── */

function ReceiveDialog({ record, onClose, mutate, operation }: {
  record: ReturnRecord; onClose: () => void; mutate: ReturnType<typeof useAdminReceiveReturn>; operation: ReturnType<typeof useRetailOperation>;
}) {
  const { t } = useTranslation();
  const [dispositions, setDispositions] = useState(() => record.lines.map((l) => ({
    lineIndex: l.lineIndex, quantity: l.quantity, condition: l.condition, restock: l.restock,
  })));
  const update = (i: number, patch: Partial<(typeof dispositions)[number]>) => {
    setDispositions((prev) => prev.map((d, idx) => idx === i ? { ...d, ...patch } : d));
  };
  const confirm = async () => {
    const saved = await operation.execute('return_receive', { returnId: record.id, expectedVersion: record.version, dispositions }, (operationId) =>
      mutate.mutateAsync({ returnId: record.id, expectedVersion: record.version, dispositions, operationId }),
    );
    if (saved) {
      toast.success(t('retail.returnReceivedToast'));
      onClose();
    }
  };
  return (
    <div className="mt-4 space-y-3 border-t border-border-subtle pt-4">
      {dispositions.map((d, i) => (
        <div key={i} className="flex items-center gap-2 text-small">
          <span className="w-32 truncate">{t('retail.lineIndex', { index: d.lineIndex + 1 })}</span>
          <label className="flex items-center gap-1">
            {t('retail.quantity')}
            <Input type="number" min={1} className="w-16" value={d.quantity} onChange={(e) => update(i, { quantity: Number(e.target.value) || 1 })} />
          </label>
          <label className="flex items-center gap-1">
            {t('retail.condition')}
            <select className={retailSelectClass} value={d.condition} onChange={(e) => update(i, { condition: e.target.value as typeof d.condition })}>
              <option value="sellable">{t('retail.conditionMap.sellable')}</option>
              <option value="damaged">{t('retail.conditionMap.damaged')}</option>
              <option value="unknown">{t('retail.conditionMap.unknown')}</option>
            </select>
          </label>
          <label className="flex items-center gap-1">
            <input type="checkbox" checked={d.restock} onChange={(e) => update(i, { restock: e.target.checked })} />
            {t('retail.restock')}
          </label>
        </div>
      ))}
      <div className="flex gap-2">
        <Button size="sm" loading={mutate.isPending} onClick={confirm} disabled={mutate.isPending}>{t('retail.confirmReceive')}</Button>
        <Button size="sm" variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
      </div>
    </div>
  );
}

/* ─── Refund Dialog ────────────────────────────────────────────────────── */

function RefundDialog({ record, onClose, mutate, operation }: {
  record: ReturnRecord; onClose: () => void; mutate: ReturnType<typeof useAdminRecordRefund>; operation: ReturnType<typeof useRetailOperation>;
}) {
  const { t } = useTranslation();
  const orderQuery = useQuery({
    queryKey: queryKeys.admin.order(record.orderId),
    queryFn: () => api.adminGetOrder(record.orderId),
  });
  const order = orderQuery.data as Order | undefined;
  const suggested = order ? api.computeSuggestedRefund(order, record.lines) : null;
  const [goodsAmount, setGoodsAmount] = useState(suggested?.goodsAmount ?? 0);
  const [goodsEdited, setGoodsEdited] = useState(false);
  const [shippingAmount, setShippingAmount] = useState(0);
  const [reason, setReason] = useState('');
  const [reference, setReference] = useState('');

  useEffect(() => {
    if (!goodsEdited && suggested) {
      setGoodsAmount(suggested.goodsAmount);
    }
  }, [goodsEdited, suggested]);

  const confirm = async () => {
    if (reason.trim().length < 3 || goodsAmount < 0) return;
    const saved = await operation.execute('return_refund', {
      returnId: record.id, expectedVersion: record.version,
      goodsAmount, shippingAmount, reason: reason.trim(), reference: reference.trim() || undefined,
    }, (operationId) => mutate.mutateAsync({
      returnId: record.id, expectedVersion: record.version,
      goodsAmount, shippingAmount, reason: reason.trim(), reference: reference.trim() || undefined, operationId,
    }));
    if (saved) {
      toast.success(t('retail.refundRecordedToast'));
      onClose();
    }
  };

  return (
    <div className="mt-4 space-y-3 border-t border-border-subtle pt-4">
      {suggested && (
        <p className="text-small text-ink-muted">
          {t('retail.suggestedRefund')}: {formatAmd(suggested.goodsAmount)}
          {suggested.lineDetails.length > 0 && (
            <span className="ml-2">({suggested.lineDetails.map((l) => `#${l.lineIndex + 1}: ${l.netRefund}`).join(', ')})</span>
          )}
        </p>
      )}
      <div className="flex gap-4">
        <FieldWrapper htmlFor="refund-goods" label={t('retail.goodsAmount')} required>
          <Input id="refund-goods" type="number" min={0} value={goodsAmount} onChange={(e) => { setGoodsEdited(true); setGoodsAmount(Number(e.target.value) || 0); }} className="w-32" />
        </FieldWrapper>
        <FieldWrapper htmlFor="refund-shipping" label={t('retail.shippingAmount')}>
          <Input id="refund-shipping" type="number" min={0} value={shippingAmount} onChange={(e) => setShippingAmount(Number(e.target.value) || 0)} className="w-32" />
        </FieldWrapper>
      </div>
      <FieldWrapper htmlFor="refund-reason" label={t('retail.refundReason')} required>
        <Input id="refund-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
      </FieldWrapper>
      <FieldWrapper htmlFor="refund-ref" label={t('retail.refundReference')}>
        <Input id="refund-ref" value={reference} onChange={(e) => setReference(e.target.value)} />
      </FieldWrapper>
      <p className="text-caption text-ink-muted">{t('retail.refundNoTransfer')}</p>
      <div className="flex gap-2">
        <Button size="sm" loading={mutate.isPending} onClick={confirm} disabled={reason.trim().length < 3 || mutate.isPending}>{t('retail.confirmRefund')}</Button>
        <Button size="sm" variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
      </div>
    </div>
  );
}
