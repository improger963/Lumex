import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import type { ColumnDef } from '@tanstack/react-table';
import { Ban, Check, ListChecks, Plus, Trash2 } from 'lucide-react';
import { AdminPage } from '../../components/admin/AdminPage';
import { DataTable } from '../../components/admin/DataTable';
import { EmptyStateAdmin } from '../../components/admin/EmptyStateAdmin';
import { retailSelectClass } from '../../components/admin/RetailFormGuard';
import { ErrorState } from '../../components/common/ErrorState';
import { FieldWrapper } from '../../components/common/FieldWrapper';
import { Button } from '../../components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import { Input } from '../../components/ui/input';
import { Textarea } from '../../components/ui/textarea';
import {
  useCreateFollowup,
  useCrmCustomerLookup,
  useDeleteFollowup,
  useFollowups,
  useUpdateFollowup,
} from '../../features/admin';
import { FollowupStatusPill } from './crm/CustomerCrmPanels';
import { api } from '../../services/apiClient';
import type { BackendCustomerFollowup, BackendFollowupKind } from '../../services/http/crm';

/**
 * V8.3.3 §5 — the follow-up queue over the §3 CRM endpoints.
 *
 * Backend-only (§6): the IndexedDB demo has no follow-up table, so in demo
 * transport the page explains where the queue lives instead of inventing rows.
 * Overdue is server-derived (`due_at < now` on an open item), never recomputed
 * against the browser clock.
 */

const KINDS: BackendFollowupKind[] = ['call', 'email', 'visit', 'quote', 'task'];

type StatusFilter = 'all' | 'open' | 'in_progress' | 'completed' | 'cancelled';

function useFail() {
  const { t } = useTranslation();
  return (error: unknown) =>
    toast.error(error instanceof Error ? error.message : t('adminV83.common.saveFailed'));
}

function defaultDue(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setMinutes(0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function FollowUpsPage() {
  const { t } = useTranslation();
  const fail = useFail();

  const [status, setStatus] = useState<StatusFilter>('open');
  const [overdue, setOverdue] = useState(false);
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState('');
  const [picked, setPicked] = useState<{ id: number; name: string } | null>(null);

  const query = {
    page,
    per_page: 25,
    ...(status !== 'all' ? { status } : {}),
    ...(overdue ? { overdue: 1 as const } : {}),
  };

  const followups = useFollowups(query);
  const lookup = useCrmCustomerLookup(term);
  const create = useCreateFollowup();
  const update = useUpdateFollowup();
  const remove = useDeleteFollowup();

  // The picker is the server's own customer directory: a follow-up is keyed to
  // `users.id`, so a demo customer row would be an id that exists nowhere.
  const assignable = useMemo(() => {
    const rows = (lookup.data?.items ?? []).map((row) => ({ id: row.id, name: row.name }));
    if (picked && !rows.some((row) => row.id === picked.id)) return [picked, ...rows];
    return rows;
  }, [lookup.data, picked]);

  const [form, setForm] = useState({
    customer_id: '',
    kind: 'call' as BackendFollowupKind,
    subject: '',
    due_at: defaultDue(),
    priority: '2',
    notes: '',
  });

  const canSubmit =
    form.customer_id !== '' && form.subject.trim().length >= 2 && !create.isPending;

  const submit = () => {
    if (!canSubmit) return;
    create.mutate(
      {
        customer_id: Number(form.customer_id),
        kind: form.kind,
        subject: form.subject.trim(),
        due_at: form.due_at || null,
        priority: Number(form.priority),
        notes: form.notes.trim() || null,
      },
      {
        onSuccess: (row) => {
          toast.success(t('adminV83.crm.followupSaved', { subject: row.subject }));
          setOpen(false);
          setPicked(null);
          setTerm('');
          setForm({ ...form, customer_id: '', subject: '', notes: '' });
        },
        onError: fail,
      },
    );
  };

  const advance = (row: BackendCustomerFollowup, next: 'in_progress' | 'completed' | 'cancelled') => {
    update.mutate(
      { id: row.id, payload: { status: next } },
      {
        onSuccess: () => toast.success(t(`adminV83.crm.followup${next === 'in_progress' ? 'Started' : next === 'completed' ? 'Completed' : 'Cancelled'}`)),
        onError: fail,
      },
    );
  };

  const columns = useMemo<ColumnDef<BackendCustomerFollowup, unknown>[]>(() => [
    {
      accessorKey: 'subject',
      header: t('adminV83.crm.subject'),
      cell: ({ row }) => (
        <div className="min-w-0">
          <p className="break-words font-semibold text-ink">{row.original.subject}</p>
          {row.original.notes && <p className="line-clamp-2 text-caption text-ink-muted">{row.original.notes}</p>}
        </div>
      ),
    },
    {
      id: 'customer',
      header: t('adminV83.crm.customer'),
      cell: ({ row }) => (
        <Link
          to={`/admin/customers/${row.original.user_id}`}
          className="text-lime-700 underline underline-offset-2"
        >
          {row.original.customer_name ?? `#${row.original.user_id}`}
        </Link>
      ),
    },
    {
      id: 'kind',
      header: t('adminV83.crm.followupKind'),
      cell: ({ row }) => t(`adminV83.crm.followupKindMap.${row.original.kind}`),
    },
    {
      accessorKey: 'due_at',
      header: t('adminV83.crm.due'),
      cell: ({ row }) => (
        <span className={row.original.is_overdue ? 'font-semibold text-lumex-error-text' : undefined}>
          {row.original.due_at ? row.original.due_at.replace('T', ' ').slice(0, 16) : '—'}
        </span>
      ),
    },
    {
      id: 'assignee',
      header: t('adminV83.crm.assignee'),
      cell: ({ row }) => row.original.assignee_name ?? '—',
    },
    {
      accessorKey: 'priority',
      header: t('adminV83.crm.priority'),
      cell: ({ row }) => t(`adminV83.crm.priorityMap.${row.original.priority}`),
    },
    {
      accessorKey: 'status',
      header: t('adminV83.common.status'),
      cell: ({ row }) => <FollowupStatusPill status={row.original.status} />,
    },
    {
      id: 'actions',
      header: t('adminV83.common.actions'),
      cell: ({ row }) => {
        const row_ = row.original;
        const settled = row_.status === 'completed' || row_.status === 'cancelled';
        return (
          <div className="flex flex-wrap items-center gap-1">
            {!settled && row_.status === 'open' && (
              <Button variant="ghost" size="sm" onClick={() => advance(row_, 'in_progress')} disabled={update.isPending}>
                {t('adminV83.crm.start')}
              </Button>
            )}
            {!settled && (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => advance(row_, 'completed')}
                  disabled={update.isPending}
                  aria-label={t('adminV83.crm.markCompleted')}
                >
                  <Check className="size-4" aria-hidden="true" />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => advance(row_, 'cancelled')}
                  disabled={update.isPending}
                  aria-label={t('adminV83.crm.markCancelled')}
                >
                  <Ban className="size-4" aria-hidden="true" />
                </Button>
              </>
            )}
            <Button
              variant="ghost"
              size="sm"
              onClick={() => remove.mutate(row_.id, {
                onSuccess: () => toast.success(t('adminV83.crm.followupDeleted')),
                onError: fail,
              })}
              disabled={remove.isPending}
              aria-label={t('adminV83.crm.deleteFollowup')}
            >
              <Trash2 className="size-4" aria-hidden="true" />
            </Button>
          </div>
        );
      },
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [t, update.isPending, remove.isPending]);

  if (!api.crmApi.isBackend()) {
    return (
      <AdminPage title={t('adminV83.crm.followupsTitle')} subtitle={t('adminV83.crm.followupsSubtitle')}>
        <EmptyStateAdmin
          title={t('adminV83.demoNoticeTitle')}
          description={t('adminV83.demoNoticeBody')}
          action={<span className="text-caption text-ink-muted">{t('adminV83.demoNoticeHint')}</span>}
        />
      </AdminPage>
    );
  }

  const total = followups.data?.total ?? 0;
  const pages = followups.data?.totalPages ?? 1;

  return (
    <AdminPage
      title={t('adminV83.crm.followupsTitle')}
      subtitle={t('adminV83.crm.followupsSubtitle')}
      actions={(
        <Button onClick={() => setOpen(true)}>
          <Plus className="size-4" aria-hidden="true" />
          {t('adminV83.crm.newFollowup')}
        </Button>
      )}
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          <FieldWrapper htmlFor="fu-status" label={t('adminV83.common.status')}>
            <select
              id="fu-status"
              className={retailSelectClass}
              value={status}
              onChange={(event) => {
                setStatus(event.target.value as StatusFilter);
                setPage(1);
              }}
            >
              <option value="all">{t('adminV83.common.all')}</option>
              <option value="open">{t('adminV83.crm.followupStatus.open')}</option>
              <option value="in_progress">{t('adminV83.crm.followupStatus.in_progress')}</option>
              <option value="completed">{t('adminV83.crm.followupStatus.completed')}</option>
              <option value="cancelled">{t('adminV83.crm.followupStatus.cancelled')}</option>
            </select>
          </FieldWrapper>
          <Button
            variant={overdue ? 'default' : 'secondary'}
            size="sm"
            onClick={() => {
              setOverdue((value) => !value);
              setPage(1);
            }}
          >
            <ListChecks className="size-4" aria-hidden="true" />
            {t('adminV83.crm.overdueOnly')}
          </Button>
          <span className="pb-2 text-caption text-ink-muted">
            {t('adminV83.common.pageOf', { page, pages, total })}
          </span>
          <span className="pb-2 flex gap-1">
            <Button variant="ghost" size="sm" disabled={page <= 1 || followups.isFetching} onClick={() => setPage((p) => p - 1)}>
              {t('adminV83.common.prev')}
            </Button>
            <Button variant="ghost" size="sm" disabled={page >= pages || followups.isFetching} onClick={() => setPage((p) => p + 1)}>
              {t('adminV83.common.next')}
            </Button>
          </span>
        </div>

        {followups.isError ? (
          <ErrorState onRetry={() => void followups.refetch()} />
        ) : (
          <DataTable
            data={followups.data?.items ?? []}
            columns={columns}
            getRowId={(row) => String(row.id)}
            isLoading={followups.isLoading}
            isFetching={followups.isFetching && !followups.isLoading}
            density="compact"
            emptyState={(
              <EmptyStateAdmin
                title={t('adminV83.crm.noFollowups')}
                description={t('adminV83.crm.noFollowupsHint')}
              />
            )}
          />
        )}
      </div>

      <Dialog open={open} onOpenChange={(value) => { if (!value && !create.isPending) setOpen(false); }}>
        <DialogContent width="md" className="lumex-admin-surface" showCloseButton={!create.isPending}>
          <DialogHeader>
            <DialogTitle>{t('adminV83.crm.newFollowup')}</DialogTitle>
          </DialogHeader>
          <form onSubmit={(event) => { event.preventDefault(); submit(); }} className="flex min-h-0 flex-1 flex-col">
            <DialogBody className="pt-0">
              <fieldset disabled={create.isPending} className="space-y-4">
                <FieldWrapper htmlFor="fu-customer" label={t('adminV83.crm.customer')} required>
                  <Input
                    id="fu-customer-search"
                    type="search"
                    autoComplete="off"
                    aria-label={t('adminV83.crm.searchCustomer')}
                    placeholder={t('adminV83.crm.searchCustomer')}
                    value={term}
                    onChange={(event) => setTerm(event.target.value)}
                  />
                  <select
                    id="fu-customer"
                    className={`${retailSelectClass} mt-2`}
                    value={form.customer_id}
                    onChange={(event) => {
                      const value = event.target.value;
                      const next = assignable.find((customer) => String(customer.id) === value) ?? null;
                      setPicked(next);
                      setForm({ ...form, customer_id: value });
                    }}
                  >
                    <option value="">{t('adminV83.common.select')}</option>
                    {assignable.map((customer) => (
                      <option key={customer.id} value={String(customer.id)}>{customer.name}</option>
                    ))}
                  </select>
                </FieldWrapper>
                {lookup.isLoading && term.trim() !== '' && (
                  <p className="text-caption text-ink-muted">{t('adminV83.common.loading')}</p>
                )}
                {lookup.isError && (
                  <p className="text-caption text-lumex-error-text">{t('adminV83.common.error')}</p>
                )}
                {!lookup.isLoading && !lookup.isError && assignable.length === 0 && (
                  <p className="text-caption text-ink-muted">{t('adminV83.crm.noAssignableCustomers')}</p>
                )}
                <FieldWrapper htmlFor="fu-subject" label={t('adminV83.crm.subject')} required>
                  <Input
                    id="fu-subject"
                    maxLength={200}
                    value={form.subject}
                    onChange={(event) => setForm({ ...form, subject: event.target.value })}
                  />
                </FieldWrapper>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <FieldWrapper htmlFor="fu-kind" label={t('adminV83.crm.followupKind')} required>
                    <select
                      id="fu-kind"
                      className={retailSelectClass}
                      value={form.kind}
                      onChange={(event) => setForm({ ...form, kind: event.target.value as BackendFollowupKind })}
                    >
                      {KINDS.map((option) => (
                        <option key={option} value={option}>{t(`adminV83.crm.followupKindMap.${option}`)}</option>
                      ))}
                    </select>
                  </FieldWrapper>
                  <FieldWrapper htmlFor="fu-priority" label={t('adminV83.crm.priority')}>
                    <select
                      id="fu-priority"
                      className={retailSelectClass}
                      value={form.priority}
                      onChange={(event) => setForm({ ...form, priority: event.target.value })}
                    >
                      <option value="1">{t('adminV83.crm.priorityMap.1')}</option>
                      <option value="2">{t('adminV83.crm.priorityMap.2')}</option>
                      <option value="3">{t('adminV83.crm.priorityMap.3')}</option>
                    </select>
                  </FieldWrapper>
                </div>
                <FieldWrapper htmlFor="fu-due" label={t('adminV83.crm.due')}>
                  <Input
                    id="fu-due"
                    type="datetime-local"
                    value={form.due_at}
                    onChange={(event) => setForm({ ...form, due_at: event.target.value })}
                  />
                </FieldWrapper>
                <FieldWrapper htmlFor="fu-notes" label={t('adminV83.common.notes')}>
                  <Textarea
                    id="fu-notes"
                    rows={3}
                    maxLength={2000}
                    value={form.notes}
                    onChange={(event) => setForm({ ...form, notes: event.target.value })}
                  />
                </FieldWrapper>
                <p className="text-caption text-ink-muted">{t('adminV83.crm.followupHint')}</p>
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
    </AdminPage>
  );
}
