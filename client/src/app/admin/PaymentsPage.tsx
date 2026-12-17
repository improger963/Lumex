import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { Banknote, Landmark, RefreshCcw } from 'lucide-react';
import { AdminPage } from '../../components/admin/AdminPage';
import { DataTable } from '../../components/admin/DataTable';
import { EmptyStateAdmin } from '../../components/admin/EmptyStateAdmin';
import { retailSelectClass } from '../../components/admin/RetailFormGuard';
import { StatusPill, type StatusPillTone } from '../../components/admin/StatusPill';
import { ErrorState } from '../../components/common/ErrorState';
import { FieldWrapper } from '../../components/common/FieldWrapper';
import { Segmented } from './finance/shared';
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
import {
  useConfirmBank,
  useConfirmCash,
  useCreatePaymentAttempt,
  useFailPaymentAttempt,
  usePaymentIntent,
  usePaymentIntents,
  usePaymentMethods,
  usePaymentTransactions,
  useReconcilePayment,
} from '../../features/admin';
import { formatDateTime } from '../../lib/utils';
import { formatMinor, majorToMinor } from '../../lib/minor';
import { api } from '../../services/apiClient';
import { useUiStore } from '../../store/uiStore';
import type { BackendPaymentAttempt, BackendPaymentIntent, BackendPaymentTransaction } from '../../services/http/commerce';
import type { Locale } from '../../services/types';

/**
 * V8.3.4 §01 — payment console (Backend V7 §14–§17).
 *
 * The endpoints and the transport shipped with V7, but no screen consumed them:
 * in backend mode staff could see an order and nothing else, while the demo
 * console refused to move money (`api.adminUpdateOrderPaymentStatus` rejects with
 * 501 by design). This page is that missing consumer — an intent directory, the
 * attempt-level money verbs and the transaction ledger, all read straight from
 * the server. Amounts arrive in AMD minor units and are only converted for
 * display; capture, outstanding balance and reconciliation are the server's
 * answers, never a client computation.
 */

type PaymentsTab = 'intents' | 'transactions';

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

const INTENT_STATUSES = ['created', 'authorized', 'captured', 'failed', 'cancelled', 'expired'] as const;

/** Collection is possible while the attempt is open and not yet decided. */
function isCollectible(attempt: BackendPaymentAttempt): boolean {
  return attempt.status === 'pending' || attempt.status === 'authorized';
}

function useLocale(): Locale {
  return useUiStore((state) => state.lang) as Locale;
}

function useFail() {
  const { t } = useTranslation();
  return (error: unknown) =>
    toast.error(error instanceof Error ? error.message : t('adminV84.common.saveFailed'));
}

/* ─── Attempt row actions ──────────────────────────────────────────────── */

function AttemptRow({ attempt }: { attempt: BackendPaymentAttempt }) {
  const { t } = useTranslation();
  const lang = useLocale();
  const fail = useFail();
  const [mode, setMode] = useState<'cash' | 'bank' | 'fail' | null>(null);
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');
  const [reason, setReason] = useState('');

  const confirmCash = useConfirmCash();
  const confirmBank = useConfirmBank();
  const failAttempt = useFailPaymentAttempt();
  const busy = confirmCash.isPending || confirmBank.isPending || failAttempt.isPending;
  const pending = majorToMinor(amount);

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
    <li className="space-y-2 rounded-card border border-border-subtle p-3">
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
            <FieldWrapper htmlFor={`at-amount-${attempt.id}`} label={t('adminV84.common.amount')} required>
              <Input
                id={`at-amount-${attempt.id}`}
                inputMode="decimal"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                placeholder="0.00"
              />
            </FieldWrapper>
          )}
          {mode === 'bank' && (
            <FieldWrapper htmlFor={`at-ref-${attempt.id}`} label={t('adminV84.payments.reference')}>
              <Input
                id={`at-ref-${attempt.id}`}
                value={reference}
                onChange={(event) => setReference(event.target.value)}
                maxLength={120}
              />
            </FieldWrapper>
          )}
          {mode === 'fail' && (
            <FieldWrapper htmlFor={`at-reason-${attempt.id}`} label={t('adminV84.payments.reasonCode')} required>
              <Input
                id={`at-reason-${attempt.id}`}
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

/* ─── Intent detail dialog ─────────────────────────────────────────────── */

function IntentDetail({ intentId, onClose }: { intentId: string | null; onClose: () => void }) {
  const { t } = useTranslation();
  const fail = useFail();
  const intent = usePaymentIntent(intentId);
  const createAttempt = useCreatePaymentAttempt();
  const reconcile = useReconcilePayment();

  const data = intent.data?.intent;

  return (
    <Dialog open={!!intentId} onOpenChange={(value) => { if (!value) onClose(); }}>
      <DialogContent width="md" className="lumex-admin-surface">
        <DialogHeader>
          <DialogTitle>{t('adminV84.payments.detailTitle')}</DialogTitle>
        </DialogHeader>
        <DialogBody className="pt-0">
          {intent.isError ? (
            <ErrorState onRetry={() => void intent.refetch()} />
          ) : intent.isLoading || !data ? (
            <div className="space-y-2" aria-busy="true">
              {[0, 1, 2].map((row) => (
                <div key={row} className="h-9 animate-pulse rounded-control bg-surface-muted" />
              ))}
            </div>
          ) : (
            <div className="space-y-4">
              <dl className="grid grid-cols-2 gap-3 text-small">
                <div>
                  <dt className="text-caption text-ink-muted">{t('adminV84.common.order')}</dt>
                  <dd>
                    <Link to={`/admin/orders/${data.orderId}`} className="text-ink underline-offset-4 hover:underline">
                      {data.orderNumber ?? data.orderId}
                    </Link>
                  </dd>
                </div>
                <div>
                  <dt className="text-caption text-ink-muted">{t('adminV84.common.status')}</dt>
                  <dd>
                    <StatusPill tone={INTENT_TONES[data.status] ?? 'neutral'} dot>
                      {t(`adminV84.payments.intentStatus.${data.status}`)}
                    </StatusPill>
                  </dd>
                </div>
                <div>
                  <dt className="text-caption text-ink-muted">{t('adminV84.payments.method')}</dt>
                  <dd>{data.methodCode}</dd>
                </div>
                <div>
                  <dt className="text-caption text-ink-muted">{t('adminV84.common.amount')}</dt>
                  <dd className="tabular-nums">{formatMinor(data.amountMinor)}</dd>
                </div>
                <div>
                  <dt className="text-caption text-ink-muted">{t('adminV84.payments.collected')}</dt>
                  <dd className="tabular-nums">{formatMinor(data.collectedMinor)}</dd>
                </div>
                <div>
                  <dt className="text-caption text-ink-muted">{t('adminV84.payments.refunded')}</dt>
                  <dd className="tabular-nums">{formatMinor(data.refundedMinor)}</dd>
                </div>
              </dl>

              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  loading={createAttempt.isPending}
                  disabled={createAttempt.isPending || data.status === 'captured' || data.status === 'cancelled' || data.status === 'expired'}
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

              <section aria-labelledby="attempts-heading" className="space-y-2">
                <h3 id="attempts-heading" className="text-small font-semibold">
                  {t('adminV84.payments.attempts')}
                </h3>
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
            </div>
          )}
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={onClose}>
            {t('adminV84.common.close')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ─── Intents tab ──────────────────────────────────────────────────────── */

function IntentsTab({ orderFilter }: { orderFilter?: string }) {
  const { t } = useTranslation();
  const lang = useLocale();
  const [status, setStatus] = useState<'all' | (typeof INTENT_STATUSES)[number]>('all');
  const [methodCode, setMethodCode] = useState('');
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<string | null>(null);

  const methods = usePaymentMethods();
  const query = useMemo(
    () => ({
      page,
      pageSize: 25,
      ...(status !== 'all' ? { status } : {}),
      ...(methodCode ? { methodCode } : {}),
      ...(orderFilter ? { orderId: orderFilter } : {}),
    }),
    [page, status, methodCode, orderFilter],
  );
  const intents = usePaymentIntents(query);

  const columns = useMemo<ColumnDef<BackendPaymentIntent, unknown>[]>(() => [
    {
      accessorKey: 'orderNumber',
      header: t('adminV84.common.order'),
      cell: ({ row }) => (
        <Link to={`/admin/orders/${row.original.orderId}`} className="text-ink underline-offset-4 hover:underline">
          {row.original.orderNumber ?? row.original.orderId}
        </Link>
      ),
    },
    { accessorKey: 'methodCode', header: t('adminV84.payments.method') },
    {
      id: 'amount',
      header: t('adminV84.common.amount'),
      cell: ({ row }) => <span className="tabular-nums">{formatMinor(row.original.amountMinor)}</span>,
    },
    {
      id: 'collected',
      header: t('adminV84.payments.collected'),
      cell: ({ row }) => <span className="tabular-nums">{formatMinor(row.original.collectedMinor)}</span>,
    },
    {
      id: 'refunded',
      header: t('adminV84.payments.refunded'),
      cell: ({ row }) =>
        row.original.refundedMinor > 0 ? (
          <span className="tabular-nums">{formatMinor(row.original.refundedMinor)}</span>
        ) : (
          '—'
        ),
    },
    {
      accessorKey: 'status',
      header: t('adminV84.common.status'),
      cell: ({ row }) => (
        <StatusPill tone={INTENT_TONES[row.original.status] ?? 'neutral'} dot>
          {t(`adminV84.payments.intentStatus.${row.original.status}`)}
        </StatusPill>
      ),
    },
    {
      accessorKey: 'createdAt',
      header: t('adminV84.common.date'),
      cell: ({ row }) => (row.original.createdAt ? formatDateTime(row.original.createdAt, lang) : '—'),
    },
    {
      id: 'actions',
      header: t('adminV84.common.actions'),
      cell: ({ row }) => (
        <Button size="sm" variant="secondary" onClick={() => setOpenId(row.original.id)}>
          {t('adminV84.payments.open')}
        </Button>
      ),
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [t, lang]);

  const total = intents.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / 25));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <FieldWrapper htmlFor="pi-status" label={t('adminV84.common.status')}>
          <select
            id="pi-status"
            className={retailSelectClass}
            value={status}
            onChange={(event) => { setStatus(event.target.value as typeof status); setPage(1); }}
          >
            <option value="all">{t('adminV84.common.all')}</option>
            {INTENT_STATUSES.map((value) => (
              <option key={value} value={value}>{t(`adminV84.payments.intentStatus.${value}`)}</option>
            ))}
          </select>
        </FieldWrapper>
        <FieldWrapper htmlFor="pi-method" label={t('adminV84.payments.method')}>
          <select
            id="pi-method"
            className={retailSelectClass}
            value={methodCode}
            onChange={(event) => { setMethodCode(event.target.value); setPage(1); }}
          >
            <option value="">{t('adminV84.common.all')}</option>
            {(methods.data?.methods ?? []).map((method) => (
              <option key={method.code} value={method.code}>{method.name ?? method.code}</option>
            ))}
          </select>
        </FieldWrapper>
        {orderFilter && (
          <span className="text-caption text-ink-muted">
            {t('adminV84.common.order')}: {orderFilter}
          </span>
        )}
      </div>

      {intents.isError ? (
        <ErrorState onRetry={() => void intents.refetch()} />
      ) : (
        <DataTable
          data={intents.data?.items ?? []}
          columns={columns}
          getRowId={(row) => row.id}
          isLoading={intents.isLoading}
          isFetching={intents.isFetching}
          density="compact"
          emptyState={
            <EmptyStateAdmin
              title={t('adminV84.payments.emptyIntents')}
              description={t('adminV84.payments.emptyIntentsHint')}
            />
          }
        />
      )}

      {pages > 1 && (
        <div className="flex items-center justify-between gap-3">
          <span className="text-caption text-ink-muted">
            {t('adminV84.common.pageOf', { page, pages, total })}
          </span>
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              {t('adminV84.common.prev')}
            </Button>
            <Button variant="secondary" size="sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>
              {t('adminV84.common.next')}
            </Button>
          </div>
        </div>
      )}

      <IntentDetail intentId={openId} onClose={() => setOpenId(null)} />
    </div>
  );
}

/* ─── Transactions tab ─────────────────────────────────────────────────── */

const TRANSACTION_TONES: Record<string, StatusPillTone> = {
  succeeded: 'success',
  pending: 'warning',
  failed: 'danger',
  cancelled: 'neutral',
};

function TransactionsTab({ orderFilter }: { orderFilter?: string }) {
  const { t } = useTranslation();
  const lang = useLocale();
  const [page, setPage] = useState(1);
  const transactions = usePaymentTransactions({
    page,
    pageSize: 25,
    ...(orderFilter ? { orderId: orderFilter } : {}),
  });

  const columns = useMemo<ColumnDef<BackendPaymentTransaction, unknown>[]>(() => [
    { accessorKey: 'id', header: t('adminV84.common.document') },
    {
      accessorKey: 'type',
      header: t('adminV84.payments.transactionType'),
      cell: ({ row }) => row.original.typeLabel ?? row.original.type,
    },
    {
      id: 'amount',
      header: t('adminV84.common.amount'),
      cell: ({ row }) => <span className="tabular-nums">{formatMinor(row.original.amountMinor)}</span>,
    },
    {
      accessorKey: 'status',
      header: t('adminV84.common.status'),
      cell: ({ row }) => (
        <StatusPill tone={TRANSACTION_TONES[row.original.status] ?? 'neutral'} dot>
          {t(`adminV84.payments.transactionStatus.${row.original.status}`)}
        </StatusPill>
      ),
    },
    {
      id: 'order',
      header: t('adminV84.common.order'),
      cell: ({ row }) =>
        row.original.orderId ? (
          <Link to={`/admin/orders/${row.original.orderId}`} className="text-ink underline-offset-4 hover:underline">
            {row.original.orderId}
          </Link>
        ) : (
          '—'
        ),
    },
    {
      accessorKey: 'providerRef',
      header: t('adminV84.payments.providerRef'),
      cell: ({ row }) => row.original.providerRef || '—',
    },
    {
      accessorKey: 'createdAt',
      header: t('adminV84.common.date'),
      cell: ({ row }) => (row.original.createdAt ? formatDateTime(row.original.createdAt, lang) : '—'),
    },
  ], [t, lang]);

  const total = transactions.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / 25));

  return (
    <div className="space-y-4">
      {transactions.isError ? (
        <ErrorState onRetry={() => void transactions.refetch()} />
      ) : (
        <DataTable
          data={transactions.data?.items ?? []}
          columns={columns}
          getRowId={(row) => row.id}
          isLoading={transactions.isLoading}
          isFetching={transactions.isFetching}
          density="compact"
          emptyState={
            <EmptyStateAdmin
              title={t('adminV84.payments.emptyTransactions')}
              description={t('adminV84.payments.emptyTransactionsHint')}
            />
          }
        />
      )}
      {pages > 1 && (
        <div className="flex items-center justify-between gap-3">
          <span className="text-caption text-ink-muted">
            {t('adminV84.common.pageOf', { page, pages, total })}
          </span>
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              {t('adminV84.common.prev')}
            </Button>
            <Button variant="secondary" size="sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>
              {t('adminV84.common.next')}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ─── Page ─────────────────────────────────────────────────────────────── */

export function PaymentsPage() {
  const { t } = useTranslation();
  const [searchParams] = useSearchParams();
  const orderFilter = searchParams.get('orderId') ?? undefined;
  const [tab, setTab] = useState<PaymentsTab>('intents');
  const backend = api.commerceV7Api.isBackend();

  if (!backend) {
    return (
      <AdminPage title={t('adminV84.payments.title')} subtitle={t('adminV84.payments.subtitle')}>
        <EmptyStateAdmin
          title={t('adminV83.demoNoticeTitle')}
          description={t('adminV83.demoNoticeBody')}
          action={<span className="text-caption text-ink-muted">{t('adminV83.demoNoticeHint')}</span>}
        />
      </AdminPage>
    );
  }

  return (
    <AdminPage
      title={t('adminV84.payments.title')}
      subtitle={t('adminV84.payments.subtitle')}
      actions={(
        <span className="inline-flex items-center gap-2 text-caption text-ink-muted">
          <Banknote className="size-4" aria-hidden="true" />
          {t('adminV84.payments.backendSource')}
        </span>
      )}
    >
      <div className="mb-4">
        <Segmented
          ariaLabel={t('adminV84.payments.title')}
          value={tab}
          onChange={setTab}
          options={[
            { value: 'intents', label: t('adminV84.payments.tabIntents') },
            { value: 'transactions', label: t('adminV84.payments.tabTransactions') },
          ]}
        />
      </div>
      {tab === 'intents' ? <IntentsTab orderFilter={orderFilter} key={orderFilter ?? 'all'} /> : null}
      {tab === 'transactions' ? <TransactionsTab orderFilter={orderFilter} key={`tx-${orderFilter ?? 'all'}`} /> : null}
    </AdminPage>
  );
}

export default PaymentsPage;
