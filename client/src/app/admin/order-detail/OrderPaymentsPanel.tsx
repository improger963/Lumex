import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Banknote, Landmark, RefreshCcw, Wallet } from 'lucide-react';
import { StatusPill, getPaymentStatusTone, type StatusPillTone } from '../../../components/admin/StatusPill';
import { FieldWrapper } from '../../../components/common/FieldWrapper';
import { Button } from '../../../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../../../components/ui/card';
import { Input } from '../../../components/ui/input';
import {
  useConfirmBank,
  useConfirmCash,
  useCreatePaymentAttempt,
  useCreatePaymentIntent,
  useFailPaymentAttempt,
  usePaymentIntent,
  usePaymentIntents,
  usePaymentTransactions,
  useReconcilePayment,
} from '../../../features/admin';
import { can } from '../../../lib/permissions';
import { PAYMENT_STATUSES } from '../../../lib/constants';
import { formatMinor, majorToMinor } from '../../../lib/minor';
import { formatDateTime, getLocalized } from '../../../lib/utils';
import { useAuthStore } from '../../../store/authStore';
import { useUiStore } from '../../../store/uiStore';
import type { BackendPaymentAttempt, BackendPaymentIntent } from '../../../services/http/commerce';
import type { Locale, PaymentStatus } from '../../../services/types';

/**
 * Phase 03 §3 — payments live on the order detail page.
 *
 * This panel replaced the standalone payments console. It shows what actually
 * happened to the money — method, order total, received, outstanding, refunded
 * and the server-derived payment status — and lets authorized staff record
 * VERIFIED cash and bank collections through the existing PaymentEngine verbs.
 * There is deliberately no "set status to paid" control: the server derives the
 * status from intents, attempts and the ledger, and an unimplemented provider
 * can never be simulated into success here.
 */

const INTENT_TONES: Record<string, StatusPillTone> = {
  created: 'warning',
  authorized: 'info',
  captured: 'success',
  failed: 'danger',
  cancelled: 'neutral',
  expired: 'neutral',
};

const ATTEMPT_TONES: Record<string, StatusPillTone> = {
  pending: 'warning',
  authorized: 'info',
  captured: 'success',
  failed: 'danger',
  cancelled: 'neutral',
};

const TRANSACTION_TONES: Record<string, StatusPillTone> = {
  succeeded: 'success',
  pending: 'warning',
  failed: 'danger',
  cancelled: 'neutral',
};

/** Collection is possible while the attempt is open and not yet decided. */
function isCollectible(attempt: BackendPaymentAttempt): boolean {
  return attempt.status === 'pending' || attempt.status === 'authorized';
}

/* ─── Attempt row: the recorded-verification verbs ─────────────────────── */

function AttemptRow({ attempt }: { attempt: BackendPaymentAttempt }) {
  const { t } = useTranslation();
  const lang = useUiStore((state) => state.lang) as Locale;
  const [mode, setMode] = useState<'cash' | 'bank' | 'fail' | null>(null);
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');
  const [reason, setReason] = useState('');

  const confirmCash = useConfirmCash();
  const confirmBank = useConfirmBank();
  const failAttempt = useFailPaymentAttempt();
  const busy = confirmCash.isPending || confirmBank.isPending || failAttempt.isPending;
  const pending = majorToMinor(amount);

  const fail = (error: unknown) =>
    toast.error(error instanceof Error ? error.message : t('adminV84.common.saveFailed'));
  const close = () => {
    setMode(null);
    setAmount('');
    setReference('');
    setReason('');
  };

  const submit = () => {
    if (mode === 'cash') {
      if (pending <= 0) return;
      confirmCash.mutate(
        { attemptId: attempt.id, amountMinor: pending },
        {
          onSuccess: () => { toast.success(t('adminV84.payments.cashRecorded')); close(); },
          onError: fail,
        },
      );
      return;
    }
    if (mode === 'bank') {
      if (pending <= 0) return;
      confirmBank.mutate(
        { attemptId: attempt.id, receivedMinor: pending, reference: reference.trim() || undefined },
        {
          onSuccess: () => { toast.success(t('adminV84.payments.bankConfirmed')); close(); },
          onError: fail,
        },
      );
      return;
    }
    if (mode === 'fail') {
      if (reason.trim().length < 2) return;
      failAttempt.mutate(
        { attemptId: attempt.id, reasonCode: reason.trim() },
        {
          onSuccess: () => { toast.success(t('adminV84.payments.attemptFailed')); close(); },
          onError: fail,
        },
      );
    }
  };

  return (
    <li className="space-y-2 rounded-control border border-border-subtle p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-small font-semibold">#{attempt.id}</span>
        <StatusPill tone={ATTEMPT_TONES[attempt.status] ?? 'neutral'} dot>
          {t(`adminV84.payments.attemptStatus.${attempt.status}`)}
        </StatusPill>
        <span className="tabular-nums text-caption text-ink-muted">{formatMinor(attempt.amountMinor)}</span>
        {attempt.providerCode && (
          <span className="text-caption text-ink-muted">{attempt.providerCode}</span>
        )}
        {attempt.capturedAt && (
          <span className="text-caption text-ink-muted">{formatDateTime(attempt.capturedAt, lang)}</span>
        )}
      </div>

      {isCollectible(attempt) && !mode && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => setMode('cash')} disabled={busy}>
            <Banknote className="size-4" aria-hidden="true" />
            {t('adminV84.payments.confirmCash')}
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setMode('bank')} disabled={busy}>
            <Landmark className="size-4" aria-hidden="true" />
            {t('adminV84.payments.confirmBank')}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setMode('fail')} disabled={busy}>
            {t('adminV84.payments.markFailed')}
          </Button>
        </div>
      )}

      {mode && (
        <div className="space-y-2 rounded-control bg-surface-muted p-3">
          {mode !== 'fail' && (
            <FieldWrapper htmlFor={`op-amount-${attempt.id}`} label={t('adminV84.common.amount')} required>
              <Input
                id={`op-amount-${attempt.id}`}
                inputMode="decimal"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                placeholder="0.00"
              />
            </FieldWrapper>
          )}
          {mode === 'bank' && (
            <FieldWrapper htmlFor={`op-ref-${attempt.id}`} label={t('adminV84.payments.reference')}>
              <Input
                id={`op-ref-${attempt.id}`}
                value={reference}
                onChange={(event) => setReference(event.target.value)}
                maxLength={120}
              />
            </FieldWrapper>
          )}
          {mode === 'fail' && (
            <FieldWrapper htmlFor={`op-reason-${attempt.id}`} label={t('adminV84.payments.reasonCode')} required>
              <Input
                id={`op-reason-${attempt.id}`}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                maxLength={64}
              />
            </FieldWrapper>
          )}
          <p className="text-caption text-ink-muted">
            {mode === 'bank'
              ? t('adminV84.payments.bankHint')
              : mode === 'cash'
                ? t('adminV84.payments.cashHint')
                : t('adminV84.payments.failHint')}
          </p>
          <div className="flex gap-2">
            <Button size="sm" onClick={submit} loading={busy} disabled={mode === 'fail' ? reason.trim().length < 2 : pending <= 0}>
              {t('adminV84.common.save')}
            </Button>
            <Button size="sm" variant="secondary" onClick={close} disabled={busy}>
              {t('adminV84.common.cancel')}
            </Button>
          </div>
        </div>
      )}

      {attempt.failureReasonCode && (
        <p className="text-caption text-lumex-error-text">
          {t('adminV84.payments.failureReason')}: {attempt.failureReasonCode}
        </p>
      )}
    </li>
  );
}

/* ─── Intent block ─────────────────────────────────────────────────────── */

function IntentBlock({ intentId, canCollect }: { intentId: string; canCollect: boolean }) {
  const { t } = useTranslation();
  const fail = (error: unknown) =>
    toast.error(error instanceof Error ? error.message : t('adminV84.common.saveFailed'));
  const intent = usePaymentIntent(intentId);
  const createAttempt = useCreatePaymentAttempt();
  const reconcile = useReconcilePayment();

  const data = intent.data?.intent;
  if (intent.isLoading || !data) return null;

  return (
    <li className="space-y-3 rounded-control border border-border-subtle p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-small font-semibold">{data.methodCode}</span>
          <StatusPill tone={INTENT_TONES[data.status] ?? 'neutral'} dot>
            {t(`adminV84.payments.intentStatus.${data.status}`)}
          </StatusPill>
        </div>
        <span className="text-caption tabular-nums text-ink-muted">
          {t('adminV84.payments.collected')} {formatMinor(data.collectedMinor)}
          {data.refundedMinor > 0 && (
            <> · {t('adminV84.payments.refunded')} {formatMinor(data.refundedMinor)}</>
          )}
        </span>
      </div>

      {canCollect && (
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="secondary"
            loading={createAttempt.isPending}
            disabled={
              createAttempt.isPending
              || data.status === 'captured'
              || data.status === 'cancelled'
              || data.status === 'expired'
            }
            onClick={() =>
              createAttempt.mutate(data.id, {
                onSuccess: () => toast.success(t('adminV84.payments.attemptOpened')),
                onError: fail,
              })
            }
          >
            {t('adminV84.payments.newAttempt')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            loading={reconcile.isPending}
            disabled={reconcile.isPending}
            onClick={() =>
              reconcile.mutate(data.id, {
                onSuccess: (result) =>
                  toast.success(
                    result.balanced
                      ? t('adminV84.payments.reconciledBalanced')
                      : t('adminV84.payments.reconciledGap', { amount: formatMinor(result.outstandingMinor) }),
                  ),
                onError: fail,
              })
            }
          >
            <RefreshCcw className="size-4" aria-hidden="true" />
            {t('adminV84.payments.reconcile')}
          </Button>
        </div>
      )}

      <section aria-label={t('adminV84.payments.attempts')} className="space-y-2">
        {(data.attempts ?? []).length === 0 ? (
          <p className="text-caption text-ink-muted">{t('adminV84.payments.noAttempts')}</p>
        ) : (
          <ul className="space-y-2">
            {(data.attempts ?? []).map((attempt) => (
              <AttemptRow key={attempt.id} attempt={attempt} />
            ))}
          </ul>
        )}
      </section>
    </li>
  );
}

/* ─── Panel ────────────────────────────────────────────────────────────── */

export function OrderPaymentsPanel({
  backendOrderId,
  methodCode,
  orderTotal,
  paymentStatus,
}: {
  /** Numeric orders.id — the money endpoints filter on it. */
  backendOrderId: string | undefined;
  /** The order's payment method, passed to the engine when opening an intent. */
  methodCode: string;
  /** Frozen order total in major units — used only before an intent exists; once
   *  the server opens one, its own `amount_minor` (orders.total_minor) is authoritative. */
  orderTotal: number | null;
  /** The server-derived payment status; this panel never writes it directly. */
  paymentStatus: PaymentStatus | null | undefined;
}) {
  const { t } = useTranslation();
  const lang = useUiStore((state) => state.lang) as Locale;
  const role = useAuthStore((state) => state.role);
  const canCollect = can(role, 'payments');

  const intents = usePaymentIntents({ orderId: backendOrderId, pageSize: 10 });
  const transactions = usePaymentTransactions({ orderId: backendOrderId, pageSize: 10 });
  const createIntent = useCreatePaymentIntent();
  const fail = (error: unknown) =>
    toast.error(error instanceof Error ? error.message : t('adminV84.common.saveFailed'));

  // Everything below is the server's arithmetic; the panel only sums the
  // SUCCEEDED ledger rows it was handed for the money-movement display.
  const intentRows = intents.data?.items ?? [];
  const txRows = transactions.data?.items ?? [];
  // The intent amount IS orders.total_minor (§12); before one exists the frozen
  // order projection is the only honest figure, and `null` stays a dash.
  const totalMinor = intentRows[0]?.amountMinor
    ?? (orderTotal === null || orderTotal === undefined ? null : majorToMinor(orderTotal));
  const receivedMinor = txRows
    .filter((tx) => tx.status === 'succeeded' && tx.type !== 'refund')
    .reduce((sum, tx) => sum + tx.amountMinor, 0);
  const refundedMinor = intentRows.reduce((sum, intent) => sum + intent.refundedMinor, 0);
  const outstandingMinor = totalMinor === null ? null : Math.max(0, totalMinor - receivedMinor - refundedMinor);

  return (
    <Card className="no-print rounded-card border-border-subtle bg-surface shadow-1">
      <CardHeader className="border-b border-border-subtle pb-3">
        <CardTitle>{t('admin.orders.detail.paymentTitle')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 pt-4">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-small">
          <div>
            <dt className="text-caption text-ink-muted">{t('adminV84.payments.method')}</dt>
            <dd>{methodCode || '—'}</dd>
          </div>
          <div>
            <dt className="text-caption text-ink-muted">{t('checkout.summary.total')}</dt>
            <dd className="tabular-nums">{totalMinor === null ? '—' : formatMinor(totalMinor)}</dd>
          </div>
          <div>
            <dt className="text-caption text-ink-muted">{t('adminV84.payments.received')}</dt>
            <dd className="tabular-nums">{formatMinor(receivedMinor)}</dd>
          </div>
          <div>
            <dt className="text-caption text-ink-muted">{t('adminV84.payments.outstanding')}</dt>
            <dd className="tabular-nums">
              {outstandingMinor === null ? '—' : formatMinor(outstandingMinor)}
            </dd>
          </div>
          <div>
            <dt className="text-caption text-ink-muted">{t('adminV84.payments.refunded')}</dt>
            <dd className="tabular-nums">{refundedMinor > 0 ? formatMinor(refundedMinor) : '—'}</dd>
          </div>
          <div>
            <dt className="text-caption text-ink-muted">{t('checkoutExtra.paymentStatusLabel')}</dt>
            <dd>
              {/* The status is server-derived from intents/attempts/ledger; we only display it. */}
              <StatusPill tone={getPaymentStatusTone(paymentStatus)} dot>
                {getLocalized(
                  (PAYMENT_STATUSES[paymentStatus ?? 'unpaid'] ?? PAYMENT_STATUSES.unpaid).label,
                  lang,
                )}
              </StatusPill>
            </dd>
          </div>
        </dl>

        {intentRows.length === 0 ? (
          <p className="text-caption text-ink-muted">{t('adminV84.payments.orderEmptyIntents')}</p>
        ) : (
          <ul className="space-y-3">
            {intentRows.map((intent: BackendPaymentIntent) => (
              <IntentBlock key={intent.id} intentId={intent.id} canCollect={canCollect} />
            ))}
          </ul>
        )}

        {canCollect && intentRows.length === 0 && (
          <Button
            size="sm"
            variant="secondary"
            loading={createIntent.isPending}
            disabled={createIntent.isPending || !backendOrderId}
            onClick={() =>
              createIntent.mutate(
                { orderId: backendOrderId as string, ...(methodCode ? { methodCode } : {}) },
                {
                  onSuccess: () => toast.success(t('adminV84.payments.intentOpened')),
                  onError: fail,
                },
              )
            }
          >
            <Wallet className="size-4" aria-hidden="true" />
            {t('adminV84.payments.openIntent')}
          </Button>
        )}

        <section aria-label={t('adminV84.payments.tabTransactions')} className="space-y-2 border-t border-border-subtle pt-3">
          <p className="text-caption font-semibold text-ink-muted">{t('adminV84.payments.tabTransactions')}</p>
          {txRows.length === 0 ? (
            <p className="text-micro text-ink-muted">{t('adminV84.payments.emptyTransactions')}</p>
          ) : (
            <ul className="space-y-1">
              {txRows.map((tx) => (
                <li key={tx.id} className="flex flex-wrap items-center gap-2 text-caption">
                  <span className="font-medium">{tx.typeLabel ?? tx.type}</span>
                  <StatusPill tone={TRANSACTION_TONES[tx.status] ?? 'neutral'} dot>
                    {t(`adminV84.payments.transactionStatus.${tx.status}`)}
                  </StatusPill>
                  <span className="tabular-nums">{formatMinor(tx.amountMinor)}</span>
                  {tx.providerRef && <span className="text-ink-muted">{tx.providerRef}</span>}
                  <span className="ml-auto text-ink-muted">
                    {tx.createdAt ? formatDateTime(tx.createdAt, lang) : '—'}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {!canCollect && (
          <p className="text-micro text-ink-muted">{t('adminV84.payments.readOnlyNotice')}</p>
        )}
      </CardContent>
    </Card>
  );
}
