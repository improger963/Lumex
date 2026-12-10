import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import type { ColumnDef } from '@tanstack/react-table';
import { ArrowLeft, Plus } from 'lucide-react';
import { AdminPage } from '../../components/admin/AdminPage';
import { DataTable } from '../../components/admin/DataTable';
import { ErrorState } from '../../components/common/ErrorState';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { useAdminCustomers } from '../../features/admin';
import { formatShortDate } from '../../lib/utils';
import { useUiStore } from '../../store/uiStore';
import type { CustomerGroup, Locale } from '../../services/types';
import type { CustomerListItem } from '../../services/apiClient';

const GROUP_KEYS: CustomerGroup[] = ['new', 'returning', 'wholesale', 'vip'];
const SOURCE_KEYS = ['crm', 'account', 'guest'] as const;

export function CustomersPage() {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const [searchParams, setSearchParams] = useSearchParams();
  const groupFilter = (searchParams.get('group') as CustomerGroup | null) ?? undefined;
  const [q, setQ] = useState('');

  const query = useAdminCustomers({ q: q.trim() || undefined, group: groupFilter });

  const columns = useMemo<ColumnDef<CustomerListItem>[]>(() => [
    {
      accessorKey: 'name',
      header: t('crm.name'),
      cell: ({ row }) => (
        <div className="min-w-0">
          <Link to={`/admin/customers/${row.original.id}`} className="block truncate font-medium text-emerald-700 underline">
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
      cell: ({ row }) => row.original.group ? t(`crm.groupMap.${row.original.group}`) : '—',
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
          onChange={(e) => setQ(e.target.value)}
          placeholder={t('crm.searchPlaceholder')}
          className="h-9 w-full max-w-xs"
        />
        <div className="ml-auto flex flex-wrap gap-1">
          <Button
            variant={!groupFilter ? 'default' : 'ghost'}
            size="sm"
            onClick={() => setSearchParams((prev) => { prev.delete('group'); return prev; })}
          >
            {t('retail.allStatuses')}
          </Button>
          {GROUP_KEYS.map((g) => (
            <Button
              key={g}
              variant={groupFilter === g ? 'default' : 'ghost'}
              size="sm"
              onClick={() => setSearchParams((prev) => { prev.set('group', g); return prev; })}
            >
              {t(`crm.groupMap.${g}`)}
            </Button>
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
        data={query.data ?? []}
        columns={columns}
        isLoading={query.isLoading}
      />

      <div className="mt-4 flex justify-end">
        <Button nativeButton={false} render={<Link to="/admin/customers/new" />} size="sm">
          <Plus className="size-4 mr-1" />
          {t('crm.createCustomer')}
        </Button>
      </div>
    </AdminPage>
  );
}
