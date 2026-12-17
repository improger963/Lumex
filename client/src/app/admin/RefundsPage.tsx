import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { Plus, Receipt } from 'lucide-react';
import { AdminPage } from '../../components/admin/AdminPage';
import { DataTable } from '../../components/admin/DataTable';
import { EmptyStateAdmin } from '../../components/admin/EmptyStateAdmin';
import { retailSelectClass } from '../../components/admin/RetailFormGuard';
import { StatusPill, type StatusPillTone } from '../../components/admin/StatusPill';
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
import { useApproveRefund, useCancelRefund, useCreateRefund, useExecuteRefund, useRefund, useRefunds } from '../../features/admin';
import { can } from '../../lib/permissions';
import { formatDateTime } from '../../lib/utils';
import { formatMinor, majorToMinor } from '../../lib/minor';
import { api } from '../../services/apiClient';
import { useAuthStore } from '../../store/authStore';
import { useUiStore } from '../../store/uiStore';
import type { BackendRefund } from '../../services/http/commerce';
import type { Locale } from '../../services/types';

/**
 * V8.3.4 §01 — refund obligation console (Backend V7 §38–§40).
 *
 * A refund is a two-step, separately-gated act on the server: an obligation is
 * raised (requested), approved (pending_execution) and only then executed, which
 * is what moves money and posts the journal entry. This screen mirrors that
 * machine instead of offering a single "mark refunded" button, because the demo
 * shortcut writes IndexedDB and would leave the ledger untouched (§6).
 *
 * Approve / execute / cancel are hidden unless the signed-in role holds
 * `returns.refund`; reads need only `returns`. Amounts stay integer minor and
 * come from the server — nothing here estimates a refundable total.
 */

const REFUND_STATUSES = [
  'requested',
  'pending_execution',
  'processing',
  'succeeded',
  'failed',
  'cancelled',
] as const;

const REFUND_SOURCES = ['cancellation', 'customer_return', 'correction', 'overcollection', 'failed_delivery'] as const;

const REFUND_TONES: Record<string, StatusPillTone> = {
  requested: 'warning',
  pending_execution: 'info',
  processing: 'info',
  succeeded: 'success',
  failed: 'danger',
  cancelled: 'neutral',
};

/**
 * The execution channel is derived from what the server says exists, never
 * guessed: a provider refund needs the original intent, so an obligation without
 * one is settled by bank transfer. `manual_cash` is deliberately not chosen here
 * because a cash payout names a register, and this screen has no register
 * context — that belongs to the treasury console.
 */
function executionMethodFor(refund: BackendRefund): 'provider' | 'manual_bank' {
  return refund.paymentIntentId ? 'provider' : 'manual_bank';
}

const TERMINAL = ['succeeded', 'failed', 'cancelled'];

function useLocale(): Locale {
  return useUiStore((state) => state.lang) as Locale;
}

function useFail() {
  const { t } = useTranslation();
  return (error: unknown) =>
    toast.error(error instanceof Error ? error.message : t('adminV84.common.saveFailed'));
}

/* ─── Detail dialog ────────────────────────────────────────────────────── */

function RefundDetail({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { t } = useTranslation();
  const lang = useLocale();
  const detail = useRefund(id);
  const refund = detail.data?.refund;

  return (
    <Dialog open={!!id} onOpenChange={(value) => { if (!value) onClose(); }}>
      <DialogContent width="md" className="lumex-admin-surface">
        <DialogHeader>
          <DialogTitle>{t('adminV84.refunds.detailTitle')}</DialogTitle>
        </DialogHeader>
        <DialogBody className="pt-0">
          {detail.isError ? (
            <ErrorState onRetry={() => void detail.refetch()} />
          ) : detail.isLoading || !refund ? (
            <div className="space-y-2" aria-busy="true">
              {[0, 1, 2].map((row) => (
                <div key={row} className="h-9 animate-pulse rounded-control bg-surface-muted" />
              ))}
            </div>
          ) : (
            <div className="space-y-4">
              <dl className="grid grid-cols-2 gap-3 text-small">
                <div>
                  <dt className="text-caption text-ink-muted">{t('adminV84.common.document')}</dt>
                  <dd className="tabular-nums">{refund.uuid.slice(0, 8)}</dd>
                </div>
                <div>
                  <dt className="text-caption text-ink-muted">{t('adminV84.common.order')}</dt>
                  <dd>
                    <Link to={`/admin/orders/${refund.orderId}`} className="text-ink underline-offset-4 hover:underline">
                      {refund.orderNumber ?? refund.orderId}
                    </Link>
                  </dd>
                </div>
                <div>
                  <dt className="text-caption text-ink-muted">{t('adminV84.common.amount')}</dt>
                  <dd className="tabular-nums">{formatMinor(refund.amountMinor)}</dd>
                </div>
                <div>
                  <dt className="text-caption text-ink-muted">{t('adminV84.common.status')}</dt>
                  <dd>
                    <StatusPill tone={REFUND_TONES[refund.status] ?? 'neutral'} dot>
                      {t(`adminV84.refunds.status.${refund.status}`)}
                    </StatusPill>
                  </dd>
                </div>
                <div>
                  <dt className="text-caption text-ink-muted">{t('adminV84.refunds.executionMethod')}</dt>
                  <dd>
                    {refund.executionMethod
                      ? t(`adminV84.refunds.execution.${refund.executionMethod}`)
                      : '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-caption text-ink-muted">{t('adminV84.refunds.executedAt')}</dt>
                  <dd>{refund.executedAt ? formatDateTime(refund.executedAt, lang) : '—'}</dd>
                </div>
              </dl>

              <section aria-labelledby="allocations-heading" className="space-y-2">
                <h3 id="allocations-heading" className="text-small font-semibold">
                  {t('adminV84.refunds.allocations')}
                </h3>
                {(refund.allocations ?? []).length === 0 ? (
                  <p className="text-caption text-ink-muted">{t('adminV84.refunds.noAllocations')}</p>
                ) : (
                  <ul className="space-y-1">
                    {(refund.allocations ?? []).map((allocation) => (
                      <li
                        key={allocation.id}
                        className="flex flex-wrap items-center gap-2 rounded-control bg-surface-muted px-3 py-2 text-caption"
                      >
                        <span className="font-medium">{allocation.sku ?? allocation.orderItemId}</span>
                        <span className="text-ink-muted">{allocation.quantity}</span>
                        <span className="ml-auto tabular-nums">{formatMinor(allocation.lineTotalMinor)}</span>
                      </li>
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

/* ─── Create obligation dialog ─────────────────────────────────────────── */

function CreateRefundDialog({
  open,
  onOpenChange,
  defaultOrderId,
}: {
  open: boolean;
  onOpenChange: (value: boolean) => void;
  defaultOrderId?: string;
}) {
  const { t } = useTranslation();
  const fail = useFail();
  const create = useCreateRefund();
  const [orderId, setOrderId] = useState(defaultOrderId ?? '');
  const [source, setSource] = useState<(typeof REFUND_SOURCES)[number]>('customer_return');
  const [amount, setAmount] = useState('');

  const amountMinor = majorToMinor(amount);
  const canSubmit = /^\d+$/.test(orderId.trim()) && amountMinor > 0 && !create.isPending;

  const submit = () => {
    if (!canSubmit) return;
    create.mutate(
      { orderId: Number(orderId.trim()), source, amountMinor },
      {
        onSuccess: (row) => {
          toast.success(t('adminV84.refunds.created', { id: row.refund.id }));
          onOpenChange(false);
          setAmount('');
        },
        onError: fail,
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={(value) => { if (!value && create.isPending) return; onOpenChange(value); }}>
      <DialogContent width="sm" className="lumex-admin-surface" showCloseButton={!create.isPending}>
        <DialogHeader>
          <DialogTitle>{t('adminV84.refunds.newObligation')}</DialogTitle>
        </DialogHeader>
        <form onSubmit={(event) => { event.preventDefault(); submit(); }} className="flex min-h-0 flex-1 flex-col">
          <DialogBody className="pt-0">
            <fieldset disabled={create.isPending} className="space-y-4">
              <FieldWrapper htmlFor="rf-order" label={t('adminV84.common.order')} required>
                <Input
                  id="rf-order"
                  inputMode="numeric"
                  value={orderId}
                  onChange={(event) => setOrderId(event.target.value)}
                />
              </FieldWrapper>
              <FieldWrapper htmlFor="rf-source" label={t('adminV84.refunds.source')} required>
                <select
                  id="rf-source"
                  className={retailSelectClass}
                  value={source}
                  onChange={(event) => setSource(event.target.value as typeof source)}
                >
                  {REFUND_SOURCES.map((value) => (
                    <option key={value} value={value}>{t(`adminV84.refunds.sources.${value}`)}</option>
                  ))}
                </select>
              </FieldWrapper>
              <FieldWrapper htmlFor="rf-amount" label={t('adminV84.common.amount')} required>
                <Input
                  id="rf-amount"
                  inputMode="decimal"
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  placeholder="0.00"
                />
              </FieldWrapper>
              <p className="text-caption text-ink-muted">{t('adminV84.refunds.amountHint')}</p>
            </fieldset>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)} disabled={create.isPending}>
              {t('adminV84.common.cancel')}
            </Button>
            <Button type="submit" loading={create.isPending} disabled={!canSubmit}>
              {t('adminV84.common.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ─── Page ─────────────────────────────────────────────────────────────── */

export function RefundsPage() {
  const { t } = useTranslation();
  const lang = useLocale();
  const fail = useFail();
  const role = useAuthStore((state) => state.role);
  const [searchParams] = useSearchParams();
  const orderFilter = searchParams.get('orderId') ?? undefined;
  const [status, setStatus] = useState<'all' | (typeof REFUND_STATUSES)[number]>('all');
  const [source, setSource] = useState<'all' | (typeof REFUND_SOURCES)[number]>('all');
  const [page, setPage] = useState(1);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const canRefund = can(role, 'returns.refund');
  const approve = useApproveRefund();
  const execute = useExecuteRefund();
  const cancel = useCancelRefund();
  const refunds = useRefunds({
    page,
    pageSize: 25,
    ...(status !== 'all' ? { status } : {}),
    ...(source !== 'all' ? { source } : {}),
    ...(orderFilter ? { orderId: orderFilter } : {}),
  });

  const columns = useMemo<ColumnDef<BackendRefund, unknown>[]>(() => [
    {
      accessorKey: 'orderNumber',
      header: t('adminV84.common.order'),
      cell: ({ row }) => (
        <Link to={`/admin/orders/${row.original.orderId}`} className="text-ink underline-offset-4 hover:underline">
          {row.original.orderNumber ?? row.original.orderId}
        </Link>
      ),
    },
    {
      accessorKey: 'source',
      header: t('adminV84.refunds.source'),
      cell: ({ row }) => t(`adminV84.refunds.sources.${row.original.source}`),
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
        <StatusPill tone={REFUND_TONES[row.original.status] ?? 'neutral'} dot>
          {t(`adminV84.refunds.status.${row.original.status}`)}
        </StatusPill>
      ),
    },
    {
      id: 'execution',
      header: t('adminV84.refunds.executionMethod'),
      cell: ({ row }) =>
        row.original.executionMethod
          ? t(`adminV84.refunds.execution.${row.original.executionMethod}`)
          : '—',
    },
    {
      accessorKey: 'createdAt',
      header: t('adminV84.common.date'),
      cell: ({ row }) => (row.original.createdAt ? formatDateTime(row.original.createdAt, lang) : '—'),
    },
    {
      id: 'actions',
      header: t('adminV84.common.actions'),
      cell: ({ row }) => {
        const refund = row.original;
        const settled = TERMINAL.includes(refund.status);
        return (
          <div className="flex flex-wrap gap-1">
            {canRefund && refund.status === 'requested' && (
              <Button
                size="sm"
                variant="secondary"
                disabled={approve.isPending}
                onClick={() =>
                  approve.mutate(refund.id, {
                    onSuccess: () => toast.success(t('adminV84.refunds.approved')),
                    onError: fail,
                  })
                }
              >
                {t('adminV84.refunds.approve')}
              </Button>
            )}
            {canRefund && refund.status === 'pending_execution' && (
              <Button
                size="sm"
                disabled={execute.isPending}
                onClick={() =>
                  execute.mutate(
                    { id: refund.id, executionMethod: executionMethodFor(refund) },
                    {
                      onSuccess: (result) => {
                        toast.success(
                          result.refund.status === 'succeeded'
                            ? t('adminV84.refunds.executed')
                            : t('adminV84.refunds.executionFailed'),
                        );
                      },
                      onError: fail,
                    },
                  )
                }
              >
                {t('adminV84.refunds.execute')}
              </Button>
            )}
            {canRefund && !settled && (
              <Button
                size="sm"
                variant="ghost"
                disabled={cancel.isPending}
                onClick={() =>
                  cancel.mutate(
                    { id: refund.id, reason: 'cancelled_by_staff' },
                    {
                      onSuccess: () => toast.success(t('adminV84.refunds.cancelledToast')),
                      onError: fail,
                    },
                  )
                }
              >
                {t('adminV84.common.cancel')}
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => setDetailId(refund.id)}>
              {t('adminV84.common.view')}
            </Button>
          </div>
        );
      },
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [t, lang, canRefund, approve.isPending, execute.isPending, cancel.isPending]);

  const total = refunds.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / 25));

  if (!api.commerceV7Api.isBackend()) {
    return (
      <AdminPage title={t('adminV84.refunds.title')} subtitle={t('adminV84.refunds.subtitle')}>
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
      title={t('adminV84.refunds.title')}
      subtitle={t('adminV84.refunds.subtitle')}
      actions={(
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-2 text-caption text-ink-muted">
            <Receipt className="size-4" aria-hidden="true" />
            {t('adminV84.refunds.backendSource')}
          </span>
          {canRefund && (
            <Button onClick={() => setCreating(true)}>
              <Plus className="size-4" aria-hidden="true" />
              {t('adminV84.refunds.newObligation')}
            </Button>
          )}
        </div>
      )}
    >
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <FieldWrapper htmlFor="rf-f-status" label={t('adminV84.common.status')}>
          <select
            id="rf-f-status"
            className={retailSelectClass}
            value={status}
            onChange={(event) => { setStatus(event.target.value as typeof status); setPage(1); }}
          >
            <option value="all">{t('adminV84.common.all')}</option>
            {REFUND_STATUSES.map((value) => (
              <option key={value} value={value}>{t(`adminV84.refunds.status.${value}`)}</option>
            ))}
          </select>
        </FieldWrapper>
        <FieldWrapper htmlFor="rf-f-source" label={t('adminV84.refunds.source')}>
          <select
            id="rf-f-source"
            className={retailSelectClass}
            value={source}
            onChange={(event) => { setSource(event.target.value as typeof source); setPage(1); }}
          >
            <option value="all">{t('adminV84.common.all')}</option>
            {REFUND_SOURCES.map((value) => (
              <option key={value} value={value}>{t(`adminV84.refunds.sources.${value}`)}</option>
            ))}
          </select>
        </FieldWrapper>
        {orderFilter && (
          <span className="text-caption text-ink-muted">
            {t('adminV84.common.order')}: {orderFilter}
          </span>
        )}
      </div>

      {!canRefund && (
        <p className="mb-3 text-caption text-ink-muted">{t('adminV84.refunds.readOnlyNotice')}</p>
      )}

      {refunds.isError ? (
        <ErrorState onRetry={() => void refunds.refetch()} />
      ) : (
        <DataTable
          data={refunds.data?.items ?? []}
          columns={columns}
          getRowId={(row) => row.id}
          isLoading={refunds.isLoading}
          isFetching={refunds.isFetching}
          density="compact"
          emptyState={
            <EmptyStateAdmin
              title={t('adminV84.refunds.empty')}
              description={t('adminV84.refunds.emptyHint')}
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

      <RefundDetail id={detailId} onClose={() => setDetailId(null)} />
      <CreateRefundDialog
        open={creating}
        onOpenChange={setCreating}
        defaultOrderId={orderFilter}
      />
    </AdminPage>
  );
}

export default RefundsPage;
