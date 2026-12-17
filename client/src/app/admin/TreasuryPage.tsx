import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { ArrowRightLeft, Plus, Wallet } from 'lucide-react';
import { AdminPage } from '../../components/admin/AdminPage';
import { DataTable } from '../../components/admin/DataTable';
import { EmptyStateAdmin } from '../../components/admin/EmptyStateAdmin';
import { StatusPill, type StatusPillTone } from '../../components/admin/StatusPill';
import { retailSelectClass } from '../../components/admin/RetailFormGuard';
import { SectionCard, Segmented } from './finance/shared';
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
import {
  useCreateTreasuryCategory,
  useCreateTreasuryMovement,
  useCreateTreasuryTransfer,
  useCancelTreasuryTransfer,
  usePostTreasuryTransfer,
  useSettlementAccounts,
  useTreasuryBalances,
  useTreasuryCategories,
  useTreasuryMovements,
  useTreasuryTransfers,
  useUpdateTreasuryCategory,
  useVoidTreasuryMovement,
} from '../../features/admin';
import { formatMinor, majorToMinor } from '../../lib/minor';
import { api } from '../../services/apiClient';
import { useUiStore } from '../../store/uiStore';
import type {
  BackendFinancialCategory,
  BackendFinancialMovement,
  BackendFinancialTransfer,
  BackendMovementDirection,
} from '../../services/http/finance';
import type { Locale } from '../../services/types';

/**
 * V8.3.3 §5 — treasury console (§2 surface): income / expense movements, internal
 * transfers between cash and bank, the category chart and the recorded treasury
 * position per settlement account.
 *
 * Backend-only. In demo transport the page explains that the treasury ledger
 * lives on the server instead of rendering IndexedDB stand-ins (§6) — money and
 * journal effects are never simulated in the browser.
 */

type TreasuryTab = 'movements' | 'transfers' | 'accounts' | 'categories';

const MOVEMENT_TONES: Record<string, StatusPillTone> = {
  recorded: 'success',
  voided: 'neutral',
};

const TRANSFER_TONES: Record<string, StatusPillTone> = {
  pending: 'warning',
  posted: 'success',
  cancelled: 'neutral',
};

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function useLocale(): Locale {
  return useUiStore((state) => state.lang) as Locale;
}

function useFail() {
  const { t } = useTranslation();
  return (error: unknown) =>
    toast.error(error instanceof Error ? error.message : t('adminV83.common.saveFailed'));
}

/* ─── Movements tab ────────────────────────────────────────────────────── */

function MovementsTab() {
  const { t } = useTranslation();
  const lang = useLocale();
  const fail = useFail();

  const [direction, setDirection] = useState<'all' | BackendMovementDirection>('all');
  const [status, setStatus] = useState<'all' | 'recorded' | 'voided'>('all');
  const [categoryId, setCategoryId] = useState('');
  const [accountId, setAccountId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [formOpen, setFormOpen] = useState(false);
  const [voiding, setVoiding] = useState<BackendFinancialMovement | null>(null);
  const [voidReason, setVoidReason] = useState('');

  const query = {
    page,
    per_page: 25,
    ...(direction !== 'all' ? { direction } : {}),
    ...(status !== 'all' ? { status } : {}),
    ...(categoryId ? { category_id: Number(categoryId) } : {}),
    ...(accountId ? { account_id: Number(accountId) } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
  };

  const movements = useTreasuryMovements(query);
  const categories = useTreasuryCategories();
  const accounts = useSettlementAccounts();
  const create = useCreateTreasuryMovement();
  const voidMove = useVoidTreasuryMovement();

  const [form, setForm] = useState({
    direction: 'expense' as BackendMovementDirection,
    category_id: '',
    financial_account_id: '',
    amount: '',
    occurred_at: today(),
    counterparty: '',
    notes: '',
  });

  const relevantCategories = (categories.data?.items ?? []).filter(
    (c) => c.kind === form.direction,
  );
  const amountMinor = majorToMinor(form.amount);
  const canSubmit =
    form.category_id !== '' && form.financial_account_id !== '' && amountMinor > 0 && !create.isPending;

  const submitMovement = () => {
    if (!canSubmit) return;
    create.mutate(
      {
        direction: form.direction,
        category_id: Number(form.category_id),
        financial_account_id: Number(form.financial_account_id),
        amount_minor: amountMinor,
        occurred_at: form.occurred_at,
        counterparty: form.counterparty.trim() || null,
        notes: form.notes.trim() || null,
        // A retry of the same dialog submit must not book twice (§2 idempotency).
        idempotency_key: `ui-movement-${form.occurred_at}-${amountMinor}-${form.category_id}-${form.financial_account_id}`,
      },
      {
        onSuccess: (row) => {
          toast.success(t('adminV83.treasury.movementSaved', { number: row.movement_number }));
          setFormOpen(false);
          setForm({ ...form, category_id: '', amount: '', counterparty: '', notes: '' });
        },
        onError: fail,
      },
    );
  };

  const submitVoid = () => {
    if (!voiding || voidReason.trim().length < 3) return;
    voidMove.mutate(
      { id: voiding.id, reason: voidReason.trim() },
      {
        onSuccess: () => {
          toast.success(t('adminV83.treasury.movementVoided'));
          setVoiding(null);
          setVoidReason('');
        },
        onError: fail,
      },
    );
  };

  const columns = useMemo<ColumnDef<BackendFinancialMovement, unknown>[]>(() => [
    { accessorKey: 'movement_number', header: t('adminV83.common.document') },
    { accessorKey: 'occurred_at', header: t('adminV83.common.date') },
    {
      id: 'category',
      header: t('adminV83.treasury.category'),
      cell: ({ row }) => row.original.category?.name_en ?? '—',
    },
    {
      id: 'account',
      header: t('adminV83.treasury.account'),
      cell: ({ row }) => row.original.account?.code ?? '—',
    },
    {
      id: 'counterparty',
      header: t('adminV83.treasury.counterparty'),
      cell: ({ row }) => row.original.counterparty || '—',
    },
    {
      id: 'amount',
      header: t('adminV83.common.amount'),
      cell: ({ row }) => (
        <span className={row.original.direction === 'income' ? 'tabular-nums text-lime-700' : 'tabular-nums text-ink'}>
          {row.original.direction === 'income' ? '+' : '−'}
          {formatMinor(row.original.amount_minor)}
        </span>
      ),
    },
    {
      id: 'status',
      header: t('adminV83.common.status'),
      cell: ({ row }) => (
        <StatusPill tone={MOVEMENT_TONES[row.original.status] ?? 'neutral'} dot>
          {t(`adminV83.treasury.movementStatus.${row.original.status}`)}
        </StatusPill>
      ),
    },
    {
      id: 'actions',
      header: t('adminV83.common.actions'),
      cell: ({ row }) => (
        <Button
          variant="ghost"
          size="sm"
          disabled={row.original.status !== 'recorded' || voidMove.isPending}
          onClick={() => setVoiding(row.original)}
        >
          {t('adminV83.treasury.void')}
        </Button>
      ),
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [t, voidMove.isPending]);

  const total = movements.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / 25));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <FieldWrapper htmlFor="mv-direction" label={t('adminV83.treasury.direction')}>
          <select
            id="mv-direction"
            className={retailSelectClass}
            value={direction}
            onChange={(e) => { setDirection(e.target.value as typeof direction); setPage(1); }}
          >
            <option value="all">{t('adminV83.common.all')}</option>
            <option value="income">{t('adminV83.treasury.income')}</option>
            <option value="expense">{t('adminV83.treasury.expense')}</option>
          </select>
        </FieldWrapper>
        <FieldWrapper htmlFor="mv-status" label={t('adminV83.common.status')}>
          <select
            id="mv-status"
            className={retailSelectClass}
            value={status}
            onChange={(e) => { setStatus(e.target.value as typeof status); setPage(1); }}
          >
            <option value="all">{t('adminV83.common.all')}</option>
            <option value="recorded">{t('adminV83.treasury.movementStatus.recorded')}</option>
            <option value="voided">{t('adminV83.treasury.movementStatus.voided')}</option>
          </select>
        </FieldWrapper>
        <FieldWrapper htmlFor="mv-category" label={t('adminV83.treasury.category')}>
          <select
            id="mv-category"
            className={retailSelectClass}
            value={categoryId}
            onChange={(e) => { setCategoryId(e.target.value); setPage(1); }}
          >
            <option value="">{t('adminV83.common.all')}</option>
            {(categories.data?.items ?? []).map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </FieldWrapper>
        <FieldWrapper htmlFor="mv-account" label={t('adminV83.treasury.account')}>
          <select
            id="mv-account"
            className={retailSelectClass}
            value={accountId}
            onChange={(e) => { setAccountId(e.target.value); setPage(1); }}
          >
            <option value="">{t('adminV83.common.all')}</option>
            {(accounts.data?.items ?? []).map((a) => (
              <option key={a.id} value={a.id}>{a.code} · {a.name ?? '—'}</option>
            ))}
          </select>
        </FieldWrapper>
        <FieldWrapper htmlFor="mv-from" label={t('adminV83.common.from')}>
          <Input id="mv-from" type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }} />
        </FieldWrapper>
        <FieldWrapper htmlFor="mv-to" label={t('adminV83.common.to')}>
          <Input id="mv-to" type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(1); }} />
        </FieldWrapper>
        <Button onClick={() => setFormOpen(true)}>
          <Plus className="size-4" aria-hidden="true" />
          {t('adminV83.treasury.newMovement')}
        </Button>
      </div>

      {movements.isError ? (
        <ErrorState onRetry={() => void movements.refetch()} />
      ) : (
        <DataTable
          data={movements.data?.items ?? []}
          columns={columns}
          getRowId={(row) => String(row.id)}
          isLoading={movements.isLoading}
          isFetching={movements.isFetching}
          density="compact"
          emptyState={
            <EmptyStateAdmin
              title={t('adminV83.treasury.emptyMovements')}
              description={t('adminV83.treasury.emptyMovementsHint')}
            />
          }
        />
      )}

      {pages > 1 && (
        <div className="flex items-center justify-between gap-3">
          <span className="text-caption text-ink-muted">
            {t('adminV83.common.pageOf', { page, pages, total })}
          </span>
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              {t('adminV83.common.prev')}
            </Button>
            <Button variant="secondary" size="sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>
              {t('adminV83.common.next')}
            </Button>
          </div>
        </div>
      )}

      <Dialog open={formOpen} onOpenChange={(value) => { if (!value && !create.isPending) setFormOpen(false); }}>
        <DialogContent width="md" className="lumex-admin-surface" showCloseButton={!create.isPending}>
          <DialogHeader>
            <DialogTitle>{t('adminV83.treasury.newMovement')}</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(event) => { event.preventDefault(); submitMovement(); }}
            className="flex min-h-0 flex-1 flex-col"
          >
            <DialogBody className="pt-0">
              <fieldset disabled={create.isPending} className="space-y-4">
                <FieldWrapper htmlFor="nm-direction" label={t('adminV83.treasury.direction')} required>
                  <select
                    id="nm-direction"
                    className={retailSelectClass}
                    value={form.direction}
                    onChange={(e) => setForm({ ...form, direction: e.target.value as BackendMovementDirection, category_id: '' })}
                  >
                    <option value="income">{t('adminV83.treasury.income')}</option>
                    <option value="expense">{t('adminV83.treasury.expense')}</option>
                  </select>
                </FieldWrapper>
                <FieldWrapper htmlFor="nm-category" label={t('adminV83.treasury.category')} required>
                  <select
                    id="nm-category"
                    className={retailSelectClass}
                    value={form.category_id}
                    onChange={(e) => setForm({ ...form, category_id: e.target.value })}
                  >
                    <option value="">{t('adminV83.common.select')}</option>
                    {relevantCategories.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </FieldWrapper>
                <FieldWrapper htmlFor="nm-account" label={t('adminV83.treasury.account')} required>
                  <select
                    id="nm-account"
                    className={retailSelectClass}
                    value={form.financial_account_id}
                    onChange={(e) => setForm({ ...form, financial_account_id: e.target.value })}
                  >
                    <option value="">{t('adminV83.common.select')}</option>
                    {(accounts.data?.items ?? []).map((a) => (
                      <option key={a.id} value={a.id}>{a.code} · {a.name ?? '—'}</option>
                    ))}
                  </select>
                </FieldWrapper>
                <FieldWrapper htmlFor="nm-amount" label={t('adminV83.common.amount')} required>
                  <Input
                    id="nm-amount"
                    type="number"
                    min={0}
                    step="0.01"
                    inputMode="decimal"
                    value={form.amount}
                    onChange={(e) => setForm({ ...form, amount: e.target.value })}
                  />
                </FieldWrapper>
                <FieldWrapper htmlFor="nm-date" label={t('adminV83.common.date')} required>
                  <Input
                    id="nm-date"
                    type="date"
                    value={form.occurred_at}
                    onChange={(e) => setForm({ ...form, occurred_at: e.target.value })}
                  />
                </FieldWrapper>
                <FieldWrapper htmlFor="nm-counterparty" label={t('adminV83.treasury.counterparty')}>
                  <Input
                    id="nm-counterparty"
                    maxLength={180}
                    value={form.counterparty}
                    onChange={(e) => setForm({ ...form, counterparty: e.target.value })}
                  />
                </FieldWrapper>
                <FieldWrapper htmlFor="nm-notes" label={t('adminV83.common.notes')}>
                  <Input
                    id="nm-notes"
                    maxLength={500}
                    value={form.notes}
                    onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  />
                </FieldWrapper>
                <p className="text-caption text-ink-muted">{t('adminV83.treasury.postingHint')}</p>
              </fieldset>
            </DialogBody>
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setFormOpen(false)} disabled={create.isPending}>
                {t('adminV83.common.cancel')}
              </Button>
              <Button type="submit" loading={create.isPending} disabled={!canSubmit}>
                {t('adminV83.common.save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(voiding)} onOpenChange={(value) => { if (!value && !voidMove.isPending) setVoiding(null); }}>
        <DialogContent width="sm" className="lumex-admin-surface" showCloseButton={!voidMove.isPending}>
          <DialogHeader>
            <DialogTitle>{t('adminV83.treasury.voidTitle')}</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(event) => { event.preventDefault(); submitVoid(); }}
            className="flex min-h-0 flex-1 flex-col"
          >
            <DialogBody className="pt-0">
              <p className="text-small text-ink-muted">
                {voiding ? `${voiding.movement_number} · ${formatMinor(voiding.amount_minor)}` : ''}
              </p>
              <FieldWrapper htmlFor="void-reason" label={t('adminV83.treasury.voidReason')} required>
                <Input
                  id="void-reason"
                  maxLength={500}
                  value={voidReason}
                  onChange={(e) => setVoidReason(e.target.value)}
                />
              </FieldWrapper>
              <p className="text-caption text-ink-muted">{t('adminV83.treasury.voidHint')}</p>
            </DialogBody>
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setVoiding(null)} disabled={voidMove.isPending}>
                {t('adminV83.common.cancel')}
              </Button>
              <Button type="submit" loading={voidMove.isPending} disabled={voidReason.trim().length < 3}>
                {t('adminV83.treasury.void')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/* ─── Transfers tab ────────────────────────────────────────────────────── */

function TransfersTab() {
  const { t } = useTranslation();
  const fail = useFail();
  const [status, setStatus] = useState<'all' | 'pending' | 'posted' | 'cancelled'>('all');
  const [accountId, setAccountId] = useState('');
  const [open, setOpen] = useState(false);

  const transfers = useTreasuryTransfers({
    per_page: 50,
    ...(status !== 'all' ? { status } : {}),
    ...(accountId ? { account_id: Number(accountId) } : {}),
  });
  const accounts = useSettlementAccounts();
  const create = useCreateTreasuryTransfer();
  const post = usePostTreasuryTransfer();
  const cancel = useCancelTreasuryTransfer();

  const [form, setForm] = useState({
    from_account_id: '',
    to_account_id: '',
    amount: '',
    occurred_at: today(),
    notes: '',
    auto_post: false,
  });

  const accountList = accounts.data?.items ?? [];
  const amountMinor = majorToMinor(form.amount);
  const canSubmit =
    form.from_account_id !== ''
    && form.to_account_id !== ''
    && form.from_account_id !== form.to_account_id
    && amountMinor > 0
    && !create.isPending;

  const submit = () => {
    if (!canSubmit) return;
    create.mutate(
      {
        from_account_id: Number(form.from_account_id),
        to_account_id: Number(form.to_account_id),
        amount_minor: amountMinor,
        occurred_at: form.occurred_at,
        notes: form.notes.trim() || null,
        auto_post: form.auto_post,
        idempotency_key: `ui-transfer-${form.occurred_at}-${amountMinor}-${form.from_account_id}-${form.to_account_id}`,
      },
      {
        onSuccess: (row) => {
          toast.success(t('adminV83.treasury.transferSaved', { number: row.transfer_number }));
          setOpen(false);
          setForm({ ...form, amount: '', notes: '', auto_post: false });
        },
        onError: fail,
      },
    );
  };

  const act = (kind: 'post' | 'cancel', id: number) => {
    const mutation = kind === 'post' ? post : cancel;
    mutation.mutate(id, {
      onSuccess: (row) => toast.success(
        kind === 'post'
          ? t('adminV83.treasury.transferPosted', { number: row.transfer_number })
          : t('adminV83.treasury.transferCancelled', { number: row.transfer_number }),
      ),
      onError: fail,
    });
  };

  const columns = useMemo<ColumnDef<BackendFinancialTransfer, unknown>[]>(() => [
    { accessorKey: 'transfer_number', header: t('adminV83.common.document') },
    { accessorKey: 'occurred_at', header: t('adminV83.common.date') },
    {
      id: 'route',
      header: t('adminV83.treasury.route'),
      cell: ({ row }) => (
        <span className="inline-flex items-center gap-1">
          {row.original.from_account?.code ?? '—'}
          <ArrowRightLeft className="size-3.5 text-ink-muted" aria-hidden="true" />
          {row.original.to_account?.code ?? '—'}
        </span>
      ),
    },
    {
      id: 'amount',
      header: t('adminV83.common.amount'),
      cell: ({ row }) => <span className="tabular-nums">{formatMinor(row.original.amount_minor)}</span>,
    },
    {
      id: 'status',
      header: t('adminV83.common.status'),
      cell: ({ row }) => (
        <StatusPill tone={TRANSFER_TONES[row.original.status] ?? 'neutral'} dot>
          {t(`adminV83.treasury.transferStatus.${row.original.status}`)}
        </StatusPill>
      ),
    },
    {
      id: 'actions',
      header: t('adminV83.common.actions'),
      cell: ({ row }) => (
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={row.original.status !== 'pending' || post.isPending}
            onClick={() => act('post', row.original.id)}
          >
            {t('adminV83.treasury.post')}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={row.original.status !== 'pending' || cancel.isPending}
            onClick={() => act('cancel', row.original.id)}
          >
            {t('adminV83.treasury.cancelTransfer')}
          </Button>
        </div>
      ),
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [t, post.isPending, cancel.isPending]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <FieldWrapper htmlFor="tr-status" label={t('adminV83.common.status')}>
          <select
            id="tr-status"
            className={retailSelectClass}
            value={status}
            onChange={(e) => setStatus(e.target.value as typeof status)}
          >
            <option value="all">{t('adminV83.common.all')}</option>
            <option value="pending">{t('adminV83.treasury.transferStatus.pending')}</option>
            <option value="posted">{t('adminV83.treasury.transferStatus.posted')}</option>
            <option value="cancelled">{t('adminV83.treasury.transferStatus.cancelled')}</option>
          </select>
        </FieldWrapper>
        <FieldWrapper htmlFor="tr-account" label={t('adminV83.treasury.account')}>
          <select id="tr-account" className={retailSelectClass} value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            <option value="">{t('adminV83.common.all')}</option>
            {accountList.map((a) => <option key={a.id} value={a.id}>{a.code}</option>)}
          </select>
        </FieldWrapper>
        <Button onClick={() => setOpen(true)}>
          <Plus className="size-4" aria-hidden="true" />
          {t('adminV83.treasury.newTransfer')}
        </Button>
      </div>

      {transfers.isError ? (
        <ErrorState onRetry={() => void transfers.refetch()} />
      ) : (
        <DataTable
          data={transfers.data?.items ?? []}
          columns={columns}
          getRowId={(row) => String(row.id)}
          isLoading={transfers.isLoading}
          isFetching={transfers.isFetching}
          density="compact"
          emptyState={
            <EmptyStateAdmin
              title={t('adminV83.treasury.emptyTransfers')}
              description={t('adminV83.treasury.emptyTransfersHint')}
            />
          }
        />
      )}

      <Dialog open={open} onOpenChange={(value) => { if (!value && !create.isPending) setOpen(false); }}>
        <DialogContent width="md" className="lumex-admin-surface" showCloseButton={!create.isPending}>
          <DialogHeader>
            <DialogTitle>{t('adminV83.treasury.newTransfer')}</DialogTitle>
          </DialogHeader>
          <form onSubmit={(event) => { event.preventDefault(); submit(); }} className="flex min-h-0 flex-1 flex-col">
            <DialogBody className="pt-0">
              <fieldset disabled={create.isPending} className="space-y-4">
                <FieldWrapper htmlFor="nt-from" label={t('adminV83.treasury.fromAccount')} required>
                  <select
                    id="nt-from"
                    className={retailSelectClass}
                    value={form.from_account_id}
                    onChange={(e) => setForm({ ...form, from_account_id: e.target.value })}
                  >
                    <option value="">{t('adminV83.common.select')}</option>
                    {accountList.map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name ?? '—'}</option>)}
                  </select>
                </FieldWrapper>
                <FieldWrapper htmlFor="nt-to" label={t('adminV83.treasury.toAccount')} required>
                  <select
                    id="nt-to"
                    className={retailSelectClass}
                    value={form.to_account_id}
                    onChange={(e) => setForm({ ...form, to_account_id: e.target.value })}
                  >
                    <option value="">{t('adminV83.common.select')}</option>
                    {accountList.map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name ?? '—'}</option>)}
                  </select>
                </FieldWrapper>
                <FieldWrapper htmlFor="nt-amount" label={t('adminV83.common.amount')} required>
                  <Input
                    id="nt-amount"
                    type="number"
                    min={0}
                    step="0.01"
                    inputMode="decimal"
                    value={form.amount}
                    onChange={(e) => setForm({ ...form, amount: e.target.value })}
                  />
                </FieldWrapper>
                <FieldWrapper htmlFor="nt-date" label={t('adminV83.common.date')} required>
                  <Input
                    id="nt-date"
                    type="date"
                    value={form.occurred_at}
                    onChange={(e) => setForm({ ...form, occurred_at: e.target.value })}
                  />
                </FieldWrapper>
                <FieldWrapper htmlFor="nt-notes" label={t('adminV83.common.notes')}>
                  <Input id="nt-notes" maxLength={500} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
                </FieldWrapper>
                <label htmlFor="nt-auto" className="flex min-h-11 items-center gap-2 text-small text-ink">
                  <input
                    id="nt-auto"
                    type="checkbox"
                    className="size-4 rounded-checkbox accent-lime-700"
                    checked={form.auto_post}
                    onChange={(e) => setForm({ ...form, auto_post: e.target.checked })}
                  />
                  {t('adminV83.treasury.postImmediately')}
                </label>
                <p className="text-caption text-ink-muted">{t('adminV83.treasury.transferHint')}</p>
              </fieldset>
            </DialogBody>
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setOpen(false)} disabled={create.isPending}>
                {t('adminV83.common.cancel')}
              </Button>
              <Button type="submit" loading={create.isPending} disabled={!canSubmit}>
                {t('adminV83.common.save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/* ─── Accounts / position tab ──────────────────────────────────────────── */

function AccountsTab() {
  const { t } = useTranslation();
  const balances = useTreasuryBalances();

  if (balances.isError) return <ErrorState onRetry={() => void balances.refetch()} />;

  const rows = balances.data?.items ?? [];

  return (
    <SectionCard
      title={t('adminV83.treasury.positionTitle')}
      hint={balances.data?.note ?? t('adminV83.treasury.positionHint')}
    >
      {balances.isLoading ? (
        <p className="py-6 text-center text-small text-ink-muted">{t('adminV83.common.loading')}</p>
      ) : rows.length === 0 ? (
        <EmptyStateAdmin
          title={t('adminV83.treasury.noAccounts')}
          description={t('adminV83.treasury.noAccountsHint')}
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse text-small">
            <thead>
              <tr className="border-b border-border-subtle text-left text-caption text-ink-muted">
                <th className="py-2 pr-3 font-semibold">{t('adminV83.treasury.account')}</th>
                <th className="py-2 pr-3 font-semibold">{t('adminV83.common.currency')}</th>
                <th className="py-2 pr-3 text-right font-semibold">{t('adminV83.treasury.income')}</th>
                <th className="py-2 pr-3 text-right font-semibold">{t('adminV83.treasury.expense')}</th>
                <th className="py-2 pr-3 text-right font-semibold">{t('adminV83.treasury.transfersNet')}</th>
                <th className="py-2 text-right font-semibold">{t('adminV83.treasury.position')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.accountId} className="border-b border-border-subtle/60 last:border-0">
                  <td className="py-2 pr-3">
                    <span className="font-semibold text-ink">{row.code}</span>
                    <span className="ml-2 text-caption text-ink-muted">{t(`adminV83.treasury.accountKind.${row.kind}`)}</span>
                  </td>
                  <td className="py-2 pr-3 text-ink-muted">{row.currency}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{formatMinor(row.incomeMinor)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{formatMinor(row.expenseMinor)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">
                    {formatMinor(row.transferInMinor - row.transferOutMinor)}
                  </td>
                  <td className="py-2 text-right font-semibold tabular-nums">{formatMinor(row.positionMinor)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </SectionCard>
  );
}

/* ─── Categories tab ───────────────────────────────────────────────────── */

function CategoriesTab() {
  const { t } = useTranslation();
  const lang = useLocale();
  const fail = useFail();
  const categories = useTreasuryCategories({ include_inactive: true });
  const create = useCreateTreasuryCategory();
  const update = useUpdateTreasuryCategory();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ code: '', kind: 'expense' as 'income' | 'expense', name: '' });

  const canSubmit = form.code.trim().length >= 2 && form.name.trim().length >= 2 && !create.isPending;

  const submit = () => {
    if (!canSubmit) return;
    create.mutate(
      {
        code: form.code.trim().toUpperCase(),
        kind: form.kind,
        name_en: form.name.trim(),
      },
      {
        onSuccess: (row) => {
          toast.success(t('adminV83.treasury.categorySaved', { name: row.name }));
          setOpen(false);
          setForm({ code: '', kind: 'expense', name: '' });
        },
        onError: fail,
      },
    );
  };

  const toggle = (row: BackendFinancialCategory) => {
    update.mutate(
      { id: row.id, payload: { is_active: !row.is_active } },
      {
        onSuccess: () => toast.success(t('adminV83.treasury.categoryUpdated')),
        onError: fail,
      },
    );
  };

  const columns = useMemo<ColumnDef<BackendFinancialCategory, unknown>[]>(() => [
    { accessorKey: 'code', header: t('adminV83.common.code') },
    { accessorKey: 'name', header: t('adminV83.common.name') },
    {
      id: 'kind',
      header: t('adminV83.treasury.direction'),
      cell: ({ row }) => t(row.original.kind === 'income' ? 'adminV83.treasury.income' : 'adminV83.treasury.expense'),
    },
    {
      id: 'system',
      header: t('adminV83.treasury.systemCategory'),
      cell: ({ row }) => (row.original.is_system ? t('adminV83.common.yes') : t('adminV83.common.no')),
    },
    {
      id: 'status',
      header: t('adminV83.common.status'),
      cell: ({ row }) => (
        <StatusPill tone={row.original.is_active ? 'success' : 'neutral'} dot>
          {row.original.is_active
            ? t('adminV83.treasury.activeCategory')
            : t('adminV83.treasury.inactiveCategory')}
        </StatusPill>
      ),
    },
    {
      id: 'actions',
      header: t('adminV83.common.actions'),
      cell: ({ row }) => (
        <Button
          variant="ghost"
          size="sm"
          disabled={update.isPending}
          onClick={() => toggle(row.original)}
        >
          {row.original.is_active ? t('adminV83.treasury.deactivate') : t('adminV83.treasury.activate')}
        </Button>
      ),
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [t, update.isPending]);

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button onClick={() => setOpen(true)}>
          <Plus className="size-4" aria-hidden="true" />
          {t('adminV83.treasury.newCategory')}
        </Button>
      </div>

      {categories.isError ? (
        <ErrorState onRetry={() => void categories.refetch()} />
      ) : (
        <DataTable
          data={categories.data?.items ?? []}
          columns={columns}
          getRowId={(row) => String(row.id)}
          isLoading={categories.isLoading}
          density="compact"
          maxHeightClassName="max-h-[520px]"
          emptyState={<EmptyStateAdmin title={t('adminV83.treasury.noCategories')} />}
        />
      )}

      <Dialog open={open} onOpenChange={(value) => { if (!value && !create.isPending) setOpen(false); }}>
        <DialogContent width="sm" className="lumex-admin-surface" showCloseButton={!create.isPending}>
          <DialogHeader>
            <DialogTitle>{t('adminV83.treasury.newCategory')}</DialogTitle>
          </DialogHeader>
          <form onSubmit={(event) => { event.preventDefault(); submit(); }} className="flex min-h-0 flex-1 flex-col">
            <DialogBody className="pt-0">
              <fieldset disabled={create.isPending} className="space-y-4">
                <FieldWrapper htmlFor="nc-code" label={t('adminV83.common.code')} required>
                  <Input
                    id="nc-code"
                    maxLength={40}
                    value={form.code}
                    onChange={(e) => setForm({ ...form, code: e.target.value })}
                  />
                </FieldWrapper>
                <FieldWrapper htmlFor="nc-kind" label={t('adminV83.treasury.direction')} required>
                  <select
                    id="nc-kind"
                    className={retailSelectClass}
                    value={form.kind}
                    onChange={(e) => setForm({ ...form, kind: e.target.value as 'income' | 'expense' })}
                  >
                    <option value="income">{t('adminV83.treasury.income')}</option>
                    <option value="expense">{t('adminV83.treasury.expense')}</option>
                  </select>
                </FieldWrapper>
                <FieldWrapper htmlFor="nc-name" label={t('adminV83.common.name')} required>
                  <Input
                    id="nc-name"
                    maxLength={120}
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                  />
                </FieldWrapper>
                <p className="text-caption text-ink-muted">{t('adminV83.treasury.categoryNameHint', { locale: lang })}</p>
              </fieldset>
            </DialogBody>
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setOpen(false)} disabled={create.isPending}>
                {t('adminV83.common.cancel')}
              </Button>
              <Button type="submit" loading={create.isPending} disabled={!canSubmit}>
                {t('adminV83.common.save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/* ─── Page ─────────────────────────────────────────────────────────────── */

export function TreasuryPage() {
  const { t } = useTranslation();
  const [tab, setTab] = useState<TreasuryTab>('movements');
  const backend = api.financeV83Api.isBackend();

  if (!backend) {
    return (
      <AdminPage title={t('adminV83.treasury.title')} subtitle={t('adminV83.treasury.subtitle')}>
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
      title={t('adminV83.treasury.title')}
      subtitle={t('adminV83.treasury.subtitle')}
      actions={(
        <span className="inline-flex items-center gap-2 text-caption text-ink-muted">
          <Wallet className="size-4" aria-hidden="true" />
          {t('adminV83.treasury.backendSource')}
        </span>
      )}
    >
      <Segmented
        ariaLabel={t('adminV83.treasury.title')}
        value={tab}
        onChange={setTab}
        options={[
          { value: 'movements', label: t('adminV83.treasury.tabMovements') },
          { value: 'transfers', label: t('adminV83.treasury.tabTransfers') },
          { value: 'accounts', label: t('adminV83.treasury.tabAccounts') },
          { value: 'categories', label: t('adminV83.treasury.tabCategories') },
        ]}
      />
      {tab === 'movements' && <MovementsTab />}
      {tab === 'transfers' && <TransfersTab />}
      {tab === 'accounts' && <AccountsTab />}
      {tab === 'categories' && <CategoriesTab />}
    </AdminPage>
  );
}

export default TreasuryPage;
