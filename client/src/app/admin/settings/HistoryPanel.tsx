import { useEffect, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { useTranslation } from 'react-i18next';
import { Download, Search } from 'lucide-react';
import { toast } from 'sonner';
import { DataTable } from '../../../components/admin/DataTable';
import { EmptyStateAdmin } from '../../../components/admin/EmptyStateAdmin';
import { TablePagination } from '../../../components/admin/TablePagination';
import { ErrorState } from '../../../components/common/ErrorState';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import { useAdminAuditLogs } from '../../../features/admin';
import { downloadCsvFile } from '../../../lib/csv';
import { formatDateTime } from '../../../lib/utils';
import { api } from '../../../services/apiClient';
import type { AuditLogEntry, Locale } from '../../../services/types';
import { useUiStore } from '../../../store/uiStore';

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

/**
 * Phase 05 §8 — the activity-history tab: the retired `/admin/audit` screen
 * moved verbatim. It reads its own audit endpoint and exports CSV, so it never
 * writes the settings document (SETTINGS_TAB_FIELDS.history is empty).
 */
export function HistoryPanel() {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const [entityType, setEntityType] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [exporting, setExporting] = useState(false);

  // Debounce so typing does not fire a query per keystroke.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const logsQuery = useAdminAuditLogs({
    entityType: entityType || undefined,
    search: search || undefined,
    page,
    pageSize,
  });

  const handleExport = async () => {
    setExporting(true);
    try {
      const all = await api.adminGetAuditLogs({
        entityType: entityType || undefined,
        search: search || undefined,
        page: 1,
        pageSize: 10000,
      });
      if (all.items.length === 0) {
        toast.info(t('adminExtra.auditExportEmpty'));
        return;
      }
      const headers = [
        t('adminExtra.auditDate'),
        t('adminExtra.auditActor'),
        t('adminExtra.auditAction'),
        t('adminExtra.auditEntity'),
        t('adminExtra.auditSummary'),
      ];
      const rows = all.items.map((entry) => [
        entry.createdAt,
        entry.actorName,
        entry.action,
        `${entry.entityType}:${entry.entityId}`,
        entry.summary,
      ]);
      downloadCsvFile(`lumex-audit-log-${new Date().toISOString().slice(0, 10)}.csv`, headers, rows);
    } catch {
      toast.error(t('common.errorDescription'));
    } finally {
      setExporting(false);
    }
  };

  const columns = useMemo<ColumnDef<AuditLogEntry, unknown>[]>(
    () => [
      {
        id: 'date',
        header: t('adminExtra.auditDate'),
        cell: ({ row }) => (
          <span className="text-caption text-ink-muted tabular-nums">
            {formatDateTime(row.original.createdAt, lang)}
          </span>
        ),
      },
      {
        id: 'actor',
        header: t('adminExtra.auditActor'),
        cell: ({ row }) => (
          <div className="min-w-[140px]">
            <p className="break-words font-medium text-ink">{row.original.actorName}</p>
            {/* The server log stores no role snapshot; render nothing rather
                than an empty badge when the role is unknown (§6). */}
            {row.original.actorRole ? (
              <p className="text-caption text-ink-muted">
                {row.original.actorRole === 'admin'
                  ? t('admin.roleAdmin')
                  : row.original.actorRole === 'manager'
                    ? t('admin.roleManager')
                    : row.original.actorRole === 'customer'
                      ? t('admin.roleCustomer')
                      : row.original.actorRole}
              </p>
            ) : null}
          </div>
        ),
      },
      {
        id: 'action',
        header: t('adminExtra.auditAction'),
        cell: ({ row }) => (
          <span className="break-words font-mono text-caption text-lime-700">
            {row.original.action}
          </span>
        ),
      },
      {
        id: 'entity',
        header: t('adminExtra.auditEntity'),
        cell: ({ row }) => (
          <span className="break-all font-mono text-caption text-ink-muted">
            {row.original.entityType}:{row.original.entityId}
          </span>
        ),
      },
      {
        id: 'summary',
        header: t('adminExtra.auditSummary'),
        cell: ({ row }) => (
          <span className="whitespace-pre-wrap break-words text-small text-ink">{row.original.summary}</span>
        ),
      },
    ],
    [lang, t],
  );

  if (logsQuery.isError) {
    return <ErrorState onRetry={() => void logsQuery.refetch()} />;
  }

  return (
    // The workspace tab names this area, so the retired page heading is gone;
    // the filter toolbar keeps its place above the table.
    <section aria-label={t('adminExtra.auditTitle')} className="min-w-0 space-y-4">
      <div className="flex w-full min-w-0 flex-wrap items-center gap-3">
        <div className="relative min-w-0 flex-1 basis-64">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-subtle"
            aria-hidden="true"
          />
          <Input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder={t('adminExtra.auditSearch')}
            aria-label={t('adminExtra.auditSearchLabel')}
            type="search"
            className="h-11 pl-9 text-base sm:h-10 sm:text-small"
          />
        </div>
        <select
          value={entityType}
          onChange={(e) => {
            setEntityType(e.target.value);
            setPage(1);
          }}
          aria-label={t('adminExtra.auditEntityFilter')}
          className="h-11 min-w-0 max-w-full rounded-control border border-border-subtle bg-surface px-3 text-base text-ink transition-colors focus-visible:border-lime-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-700/20"
        >
          <option value="">{t('adminExtra.auditFilterAll')}</option>
          {ENTITY_TYPES.map((type) => (
            <option key={type} value={type}>
              {type}
            </option>
          ))}
        </select>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="h-11 shrink-0 sm:h-10"
          onClick={() => void handleExport()}
          loading={exporting}
        >
          {!exporting && <Download className="size-4" aria-hidden="true" />}
          <span>{t('adminExtra.auditExport')}</span>
        </Button>
      </div>

      <DataTable
        data={logsQuery.data?.items ?? []}
        columns={columns}
        getRowId={(r) => r.id}
        isLoading={logsQuery.isLoading}
        isFetching={logsQuery.isFetching}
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
    </section>
  );
}
