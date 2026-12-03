import { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { useTranslation } from 'react-i18next';
import { AdminPageHeader } from '../../components/admin/AdminPageHeader';
import { DataTable } from '../../components/admin/DataTable';
import { EmptyStateAdmin } from '../../components/admin/EmptyStateAdmin';
import { TablePagination } from '../../components/admin/TablePagination';
import { ErrorState } from '../../components/common/ErrorState';
import { Badge } from '../../components/ui/badge';
import { useAdminAuditLogs } from '../../features/admin';
import { formatDateTime } from '../../lib/utils';
import type { AuditLogEntry, Locale } from '../../services/types';
import { useUiStore } from '../../store/uiStore';

const ENTITY_TYPES = [
  'product',
  'order',
  'category',
  'brand',
  'coupon',
  'promoRule',
  'review',
  'callback',
  'backInStock',
  'user',
  'settings',
  'system',
] as const;

export function AuditLogPage() {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const [entityType, setEntityType] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);

  const logsQuery = useAdminAuditLogs({
    entityType: entityType || undefined,
    page,
    pageSize,
  });

  const columns = useMemo<ColumnDef<AuditLogEntry, unknown>[]>(
    () => [
      {
        id: 'date',
        header: t('adminExtra.auditDate'),
        cell: ({ row }) => (
          <span className="font-mono text-caption text-ink-muted whitespace-nowrap">
            {formatDateTime(row.original.createdAt, lang)}
          </span>
        ),
      },
      {
        id: 'actor',
        header: t('adminExtra.auditActor'),
        cell: ({ row }) => (
          <div className="min-w-[140px]">
            <p className="font-medium text-ink">{row.original.actorName}</p>
            <Badge variant="outline" className="text-[10px] uppercase">
              {row.original.actorRole}
            </Badge>
          </div>
        ),
      },
      {
        id: 'action',
        header: t('adminExtra.auditAction'),
        cell: ({ row }) => (
          <span className="font-mono text-caption text-emerald-700">
            {row.original.action}
          </span>
        ),
      },
      {
        id: 'entity',
        header: t('adminExtra.auditEntity'),
        cell: ({ row }) => (
          <span className="font-mono text-caption text-ink-muted">
            {row.original.entityType}:{row.original.entityId}
          </span>
        ),
      },
      {
        id: 'summary',
        header: t('adminExtra.auditSummary'),
        cell: ({ row }) => (
          <span className="text-small text-ink">{row.original.summary}</span>
        ),
      },
    ],
    [lang, t],
  );

  if (logsQuery.isError) {
    return <ErrorState onRetry={() => void logsQuery.refetch()} />;
  }

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title={t('adminExtra.auditTitle')}
        actions={
          <select
            value={entityType}
            onChange={(e) => {
              setEntityType(e.target.value);
              setPage(1);
            }}
            aria-label={t('adminExtra.auditEntityFilter')}
            className="h-10 rounded-control border border-border-subtle bg-surface px-3 text-small text-ink transition-colors focus-visible:border-emerald-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/20"
          >
            <option value="">{t('adminExtra.auditFilterAll')}</option>
            {ENTITY_TYPES.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
        }
      />

      <DataTable
        data={logsQuery.data?.items ?? []}
        columns={columns}
        getRowId={(r) => r.id}
        isLoading={logsQuery.isLoading}
        emptyState={<EmptyStateAdmin title={t('adminExtra.auditEmpty')} />}
      />

      {logsQuery.data && (
        <TablePagination
          page={logsQuery.data.page}
          pageSize={logsQuery.data.pageSize}
          total={logsQuery.data.total}
          totalPages={logsQuery.data.totalPages}
          pageSizeOptions={[20, 50]}
          onPageChange={setPage}
          onPageSizeChange={(ps) => {
            setPageSize(ps);
            setPage(1);
          }}
        />
      )}
    </div>
  );
}
