import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import type { ColumnDef } from '@tanstack/react-table';
import { ArrowLeft, Plus } from 'lucide-react';
import { AdminPage } from '../../components/admin/AdminPage';
import { DataTable } from '../../components/admin/DataTable';
import { ErrorState } from '../../components/common/ErrorState';
import { Pagination } from '../../components/common/Pagination';
import { SelectionIndicator } from '../../components/common/MotionPrimitives';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { useAdminCustomers } from '../../features/admin';
import { formatShortDate } from '../../lib/utils';
import { can } from '../../lib/permissions';
import { useAuthStore } from '../../store/authStore';
import { useUiStore } from '../../store/uiStore';
import type { CustomerGroup, Locale } from '../../services/types';
import type { CustomerListItem } from '../../services/apiClient';

// Phase 04 §4 — the simple pricing-group model: Regular (no live tier),
// Wholesale and VIP. `new`/`returning` are history-derived labels for Regular.
const GROUP_FILTERS = ['regular', 'wholesale', 'vip'] as const;
// The only two identities the server can actually show: a `users` row with the customer
// role, and a guest order contact keyed by its shipping phone.
const SOURCE_KEYS = ['account', 'guest'] as const;

/** Display label for a directory group: the two no-tier labels read as "Regular". */
function groupLabelKey(group?: CustomerGroup): string {
  if (!group) return '';
  return group === 'new' || group === 'returning' ? 'crm.groupMap.regular' : `crm.groupMap.${group}`;
}

export function CustomersPage() {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const role = useAuthStore((s) => s.role);
  const [searchParams, setSearchParams] = useSearchParams();
  const groupFilter = (searchParams.get('group') as (typeof GROUP_FILTERS)[number] | null) ?? undefined;
  const [q, setQ] = useState('');
  // Audit F32: the directory endpoint paginates server-side, so the console
  // keeps the page in the URL instead of loading every contact at once.
  const page = Math.max(1, Number(searchParams.get('page') ?? 1) || 1);

  const query = useAdminCustomers({
    q: q.trim() || undefined,
    group: groupFilter,
    page,
    pageSize: 25,
  });

  const columns = useMemo<ColumnDef<CustomerListItem>[]>(() => [
    {
      accessorKey: 'name',
      header: t('crm.name'),
      cell: ({ row }) => (
        <div className="min-w-0">
          <Link to={`/admin/customers/${row.original.id}`} className="block truncate font-medium text-lime-700 underline">
            {row.original.name}
          </Link>
          <span className="text-micro text-ink-muted">{row.original.phone}</span>
        </div>
      ),
    },
    { accessorKey: 'email', header: t('crm.email'), cell: ({ row }) => row.original.email ?? '—' },
    {
      accessorKey: 'source',
      header: t('crm.source'),
      cell: ({ row }) => t(`crm.sourceMap.${row.original.source}`),
    },
    {
      accessorKey: 'group',
      header: t('crm.group'),
      cell: ({ row }) => {
        const key = groupLabelKey(row.original.group);
        return key ? t(key) : '—';
      },
    },
    {
      // Phase 04 §3 — account status is a directory fact; guest identities have
      // no account and render an em dash, never an invented status.
      accessorKey: 'accountStatus',
      header: t('adminV83.crm.accountStatus'),
      cell: ({ row }) => row.original.accountStatus
        ? t(`adminV83.crm.accountStatusMap.${row.original.accountStatus}`)
        : '—',
    },
    { accessorKey: 'orderCount', header: t('crm.orderCount') },
    {
      accessorKey: 'lastOrderAt',
      header: t('crm.lastOrder'),
      cell: ({ row }) => row.original.lastOrderAt ? formatShortDate(row.original.lastOrderAt, lang) : '—',
    },
    {
      id: 'actions',
      header: '',
      cell: ({ row }) => (
        <Button variant="secondary" size="sm" nativeButton={false} render={<Link to={`/admin/customers/${row.original.id}`} />}>
          {t('admin.common.view')}
        </Button>
      ),
    },
  ], [t, lang]);

  if (query.isError) return <ErrorState onRetry={() => void query.refetch()} />;

  return (
    <AdminPage title={t('crm.title')} subtitle={t('crm.hint')}>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button variant="secondary" nativeButton={false} render={<Link to="/admin/orders" />} size="sm">
          <ArrowLeft className="size-4 mr-1" />{t('retail.backToOrders')}
        </Button>
        <Input
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            // A new search always starts from page one.
            setSearchParams((prev) => { prev.delete('page'); return prev; }, { replace: true });
          }}
          placeholder={t('crm.searchPlaceholder')}
          className="h-9 w-full max-w-xs"
        />
        <div className="ml-auto flex flex-wrap gap-1 rounded-control bg-surface-muted p-1">
          <button
            type="button"
            onClick={() => setSearchParams((prev) => { prev.delete('group'); prev.delete('page'); return prev; })}
            className={`relative min-h-9 rounded-control px-3 py-1.5 text-small font-medium transition-colors duration-(--motion-button) active:scale-[0.98] ${!groupFilter ? 'text-graphite-900' : 'text-ink-muted hover:text-ink'}`}
          >
            {!groupFilter && (
              <SelectionIndicator
                layoutId="customers-group-filter"
                className="absolute inset-0 rounded-control bg-lime-400 shadow-1"
              />
            )}
            <span className="relative z-10">{t('retail.allStatuses')}</span>
          </button>
          {GROUP_FILTERS.map((g) => (
            <button
              key={g}
              type="button"
              onClick={() => setSearchParams((prev) => { prev.set('group', g); prev.delete('page'); return prev; })}
              className={`relative min-h-9 rounded-control px-3 py-1.5 text-small font-medium transition-colors duration-(--motion-button) active:scale-[0.98] ${groupFilter === g ? 'text-graphite-900' : 'text-ink-muted hover:text-ink'}`}
            >
              {groupFilter === g && (
                <SelectionIndicator
                  layoutId="customers-group-filter"
                  className="absolute inset-0 rounded-control bg-lime-400 shadow-1"
                />
              )}
              <span className="relative z-10">{t(`crm.groupMap.${g}`)}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="mb-4 flex flex-wrap gap-1 text-micro text-ink-muted">
        {SOURCE_KEYS.map((s) => (
          <span key={s} className="rounded-full border border-border-subtle px-2 py-0.5">
            {t(`crm.sourceMap.${s}`)}
          </span>
        ))}
      </div>

      <DataTable
        data={query.data?.items ?? []}
        columns={columns}
        isLoading={query.isLoading}
        isFetching={query.isFetching}
      />

      <Pagination
        page={query.data?.page ?? page}
        totalPages={query.data?.totalPages ?? 1}
        onPageChange={(next) => setSearchParams((prev) => {
          if (next <= 1) {
            prev.delete('page');
          } else {
            prev.set('page', String(next));
          }
          return prev;
        }, { replace: true })}
        scrollToTop
      />

      {/* A customer is a `users` row, so managing one is the settings staff tab's job (§8). */}
      {can(role, 'users') && (
        <div className="mt-4 flex justify-end">
          <Button nativeButton={false} render={<Link to="/admin/settings?tab=staff" />} size="sm">
            <Plus className="size-4 mr-1" />
            {t('crm.createCustomer')}
          </Button>
        </div>
      )}
    </AdminPage>
  );
}
