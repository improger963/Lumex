import { useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Database, RefreshCw } from 'lucide-react';
import { AdminPage } from '../../components/admin/AdminPage';
import { EmptyStateAdmin } from '../../components/admin/EmptyStateAdmin';
import { StatusPill, type StatusPillTone } from '../../components/admin/StatusPill';
import { SectionCard, Segmented } from './finance/shared';
import { ErrorState } from '../../components/common/ErrorState';
import { FieldWrapper } from '../../components/common/FieldWrapper';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import {
  useBestSellersReport,
  useCashFlowReport,
  useCustomerDebtsReport,
  useCustomerStatsReport,
  useInventoryValueReport,
  useProductProfitabilityReport,
  useProfitReport,
  useSalesReport,
  useSupplierDebtsReport,
} from '../../features/admin';
import { asInt, formatMinor, ratioPercent } from '../../lib/minor';
import { formatNumber, getLocalized } from '../../lib/utils';
import { api } from '../../services/apiClient';
import { useUiStore } from '../../store/uiStore';
import type { Locale } from '../../services/types';

/**
 * V8.3.3 §5 — the §4 reporting console.
 *
 * Every tile is a passthrough of one authoritative server aggregation; the page
 * owns no arithmetic of its own beyond formatting minor units. Uncosted rows stay
 * uncosted (margin renders as "—"), empty ranges render as empty tables and a
 * failed transport renders as an error state — never as a demo figure (§6).
 */

type ReportsTab =
  | 'sales'
  | 'profit'
  | 'cashflow'
  | 'receivables'
  | 'payables'
  | 'inventory'
  | 'products'
  | 'customers';

const DEBT_TONES: Record<string, StatusPillTone> = {
  open: 'warning',
  partially_settled: 'info',
  partially_paid: 'info',
  settled: 'success',
  void: 'neutral',
  cancelled: 'neutral',
};

function isoDay(offsetDays: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}

function monthStart(): string {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10);
}

type Preset = 'month' | '30' | '90' | 'custom';

function useLocale(): Locale {
  return useUiStore((state) => state.lang) as Locale;
}

/* ─── shared renderers ─────────────────────────────────────────────────── */

function MetricTile({ label, value, hint, negative }: { label: string; value: string; hint?: string; negative?: boolean }) {
  return (
    <div className="min-w-0 rounded-card border border-border-subtle bg-surface p-4">
      <p className="text-small text-ink-muted">{label}</p>
      <p
        className={
          negative
            ? 'mt-2 break-words font-heading text-metric font-bold tabular-nums text-lumex-error-text'
            : 'mt-2 break-words font-heading text-metric font-bold tabular-nums text-ink'
        }
      >
        {value}
      </p>
      {hint && <p className="mt-2 text-caption text-ink-muted">{hint}</p>}
    </div>
  );
}

type ColumnDef<TRow> = {
  id: string;
  header: string;
  align?: 'right';
  cell: (row: TRow) => ReactNode;
};

function ReportTable<TRow extends object>({
  rows,
  columns,
  rowKey,
  emptyTitle,
  emptyHint,
}: {
  rows: TRow[];
  columns: Array<ColumnDef<TRow>>;
  rowKey: (row: TRow, index: number) => string;
  emptyTitle: string;
  emptyHint?: string;
}) {
  if (rows.length === 0) {
    return <EmptyStateAdmin title={emptyTitle} description={emptyHint} />;
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[620px] border-collapse text-small">
        <thead>
          <tr className="border-b border-border-subtle text-left text-caption text-ink-muted">
            {columns.map((column) => (
              <th
                key={column.id}
                className={column.align === 'right' ? 'py-2 pl-3 text-right font-semibold' : 'py-2 pr-3 font-semibold'}
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={rowKey(row, index)} className="border-b border-border-subtle/60 last:border-0">
              {columns.map((column) => (
                <td
                  key={column.id}
                  className={column.align === 'right' ? 'py-2.5 pl-3 text-right tabular-nums' : 'py-2.5 pr-3'}
                >
                  {column.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DebtPill({ status }: { status: string }) {
  const { t } = useTranslation();
  return (
    <StatusPill tone={DEBT_TONES[status] ?? 'neutral'} dot>
      {t(`adminV83.reports.debtStatus.${status}`, { defaultValue: status })}
    </StatusPill>
  );
}

/** Loading / error guards shared by every report panel. */
function ReportState({
  query,
  children,
}: {
  query: { isLoading: boolean; isError: boolean; refetch: () => unknown };
  children: ReactNode;
}) {
  const { t } = useTranslation();

  if (query.isError) return <ErrorState onRetry={() => void query.refetch()} />;
  if (query.isLoading) {
    return <p className="py-6 text-center text-small text-ink-muted">{t('adminV83.common.loading')}</p>;
  }
  return <>{children}</>;
}

/* ─── range bar ────────────────────────────────────────────────────────── */

function RangeBar({
  from,
  to,
  preset,
  onPreset,
  onFrom,
  onTo,
}: {
  from: string;
  to: string;
  preset: Preset;
  onPreset: (preset: Preset) => void;
  onFrom: (value: string) => void;
  onTo: (value: string) => void;
}) {
  const { t } = useTranslation();

  return (
    <div className="flex flex-wrap items-end gap-3">
      <Segmented
        ariaLabel={t('adminV83.reports.rangeLabel')}
        value={preset}
        onChange={(next) => {
          onPreset(next);
          if (next === 'month') {
            onFrom(monthStart());
            onTo(isoDay(0));
          } else if (next === '30') {
            onFrom(isoDay(-29));
            onTo(isoDay(0));
          } else if (next === '90') {
            onFrom(isoDay(-89));
            onTo(isoDay(0));
          }
        }}
        options={[
          { value: 'month', label: t('adminV83.reports.presetMonth') },
          { value: '30', label: t('adminV83.reports.preset30') },
          { value: '90', label: t('adminV83.reports.preset90') },
          { value: 'custom', label: t('adminV83.reports.presetCustom') },
        ]}
      />
      <FieldWrapper htmlFor="rp-from" label={t('adminV83.common.from')}>
        <Input
          id="rp-from"
          type="date"
          value={from}
          max={to}
          onChange={(event) => {
            onFrom(event.target.value);
            onPreset('custom');
          }}
        />
      </FieldWrapper>
      <FieldWrapper htmlFor="rp-to" label={t('adminV83.common.to')}>
        <Input
          id="rp-to"
          type="date"
          value={to}
          min={from}
          onChange={(event) => {
            onTo(event.target.value);
            onPreset('custom');
          }}
        />
      </FieldWrapper>
    </div>
  );
}

/* ─── §4.1 sales ───────────────────────────────────────────────────────── */

function SalesPanel({ from, to }: { from: string; to: string }) {
  const { t } = useTranslation();
  const [granularity, setGranularity] = useState<'day' | 'month'>('day');
  const report = useSalesReport({ from, to }, granularity);
  const rows = report.data?.items ?? [];
  const totalRevenue = rows.reduce((sum, row) => sum + asInt(row.revenue_minor), 0);
  const totalOrders = rows.reduce((sum, row) => sum + asInt(row.orders), 0);

  const columns = useMemo<Array<ColumnDef<(typeof rows)[number]>>>(() => [
    { id: 'bucket', header: granularity === 'month' ? t('adminV83.reports.month') : t('adminV83.reports.day'), cell: (row) => row.bucket },
    { id: 'orders', header: t('adminV83.reports.orders'), align: 'right', cell: (row) => formatNumber(asInt(row.orders)) },
    { id: 'revenue', header: t('adminV83.common.amount'), align: 'right', cell: (row) => formatMinor(asInt(row.revenue_minor)) },
    {
      id: 'avg',
      header: t('adminV83.reports.avgOrder'),
      align: 'right',
      cell: (row) => (asInt(row.orders) > 0 ? formatMinor(Math.round(asInt(row.revenue_minor) / asInt(row.orders))) : '—'),
    },
  ], [granularity, t]);

  return (
    <SectionCard
      title={t('adminV83.reports.salesTitle')}
      hint={t('adminV83.reports.salesHint')}
      actions={(
        <Segmented
          ariaLabel={t('adminV83.reports.granularity')}
          value={granularity}
          onChange={setGranularity}
          options={[
            { value: 'day', label: t('adminV83.reports.day') },
            { value: 'month', label: t('adminV83.reports.month') },
          ]}
        />
      )}
    >
      <ReportState query={report}>
        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <MetricTile label={t('adminV83.reports.revenue')} value={formatMinor(totalRevenue)} />
          <MetricTile label={t('adminV83.reports.orders')} value={formatNumber(totalOrders)} />
          <MetricTile
            label={t('adminV83.reports.avgOrder')}
            value={totalOrders > 0 ? formatMinor(Math.round(totalRevenue / totalOrders)) : '—'}
          />
        </div>
        <ReportTable
          rows={rows}
          columns={columns}
          rowKey={(row) => row.bucket}
          emptyTitle={t('adminV83.reports.noRows')}
          emptyHint={t('adminV83.reports.noRowsHint')}
        />
      </ReportState>
    </SectionCard>
  );
}

/* ─── §4.2 profit ──────────────────────────────────────────────────────── */

function ProfitPanel({ from, to }: { from: string; to: string }) {
  const { t } = useTranslation();
  const report = useProfitReport({ from, to });

  return (
    <SectionCard title={t('adminV83.reports.profitTitle')} hint={t('adminV83.reports.profitHint')}>
      <ReportState query={report}>
        {report.data && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <MetricTile label={t('adminV83.reports.revenue')} value={formatMinor(report.data.revenue_minor)} />
            <MetricTile label={t('adminV83.reports.tax')} value={formatMinor(report.data.tax_minor)} />
            <MetricTile label={t('adminV83.reports.cogs')} value={formatMinor(report.data.cogs_minor)} />
            <MetricTile label={t('adminV83.reports.grossProfit')} value={formatMinor(report.data.gross_profit_minor)} />
            <MetricTile label={t('adminV83.reports.recordedExpenses')} value={formatMinor(report.data.recorded_expenses_minor)} />
            <MetricTile label={t('adminV83.reports.recordedIncome')} value={formatMinor(report.data.recorded_other_income_minor)} />
            <MetricTile
              label={t('adminV83.reports.netOperating')}
              value={formatMinor(report.data.net_operating_profit_minor)}
              negative={report.data.net_operating_profit_minor < 0}
              hint={t('adminV83.reports.netOperatingHint')}
            />
            <MetricTile
              label={t('adminV83.reports.margin')}
              value={(() => {
                const pct = ratioPercent(report.data.gross_profit_minor, report.data.revenue_minor);
                return pct === null ? '—' : `${Math.round(pct * 10) / 10}%`;
              })()}
            />
          </div>
        )}
      </ReportState>
    </SectionCard>
  );
}

/* ─── §4.3 cash flow ───────────────────────────────────────────────────── */

function CashFlowPanel({ from, to }: { from: string; to: string }) {
  const { t } = useTranslation();
  const report = useCashFlowReport({ from, to });
  const rows = report.data?.items ?? [];

  const columns = useMemo<Array<ColumnDef<(typeof rows)[number]>>>(() => [
    { id: 'day', header: t('adminV83.common.date'), cell: (row) => row.day },
    { id: 'income', header: t('adminV83.treasury.income'), align: 'right', cell: (row) => formatMinor(row.income_minor) },
    { id: 'expense', header: t('adminV83.treasury.expense'), align: 'right', cell: (row) => formatMinor(row.expense_minor) },
    {
      id: 'net',
      header: t('adminV83.reports.net'),
      align: 'right',
      cell: (row) => formatMinor(row.income_minor - row.expense_minor),
    },
  ], [t]);

  return (
    <SectionCard title={t('adminV83.reports.cashFlowTitle')} hint={t('adminV83.reports.cashFlowHint')}>
      <ReportState query={report}>
        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <MetricTile label={t('adminV83.treasury.income')} value={formatMinor(report.data?.income_minor ?? 0)} />
          <MetricTile label={t('adminV83.treasury.expense')} value={formatMinor(report.data?.expense_minor ?? 0)} />
          <MetricTile
            label={t('adminV83.reports.net')}
            value={formatMinor(report.data?.net_minor ?? 0)}
            negative={(report.data?.net_minor ?? 0) < 0}
          />
        </div>
        <ReportTable
          rows={rows}
          columns={columns}
          rowKey={(row) => row.day}
          emptyTitle={t('adminV83.reports.noCash')}
          emptyHint={t('adminV83.reports.noCashHint')}
        />
      </ReportState>
    </SectionCard>
  );
}

/* ─── §4.4 / §4.5 debts ────────────────────────────────────────────────── */

function CustomerDebtsPanel({ from, to }: { from: string; to: string }) {
  const { t } = useTranslation();
  const report = useCustomerDebtsReport({ from, to });
  const rows = report.data?.items ?? [];

  const columns = useMemo<Array<ColumnDef<(typeof rows)[number]>>>(() => [
    { id: 'order', header: t('adminV83.common.document'), cell: (row) => row.order_number ?? '—' },
    { id: 'customer', header: t('adminV83.reports.customer'), cell: (row) => row.customer?.name ?? t('adminV83.reports.guest') },
    { id: 'recognized', header: t('adminV83.reports.recognized'), align: 'right', cell: (row) => formatMinor(row.recognized_minor ?? 0) },
    { id: 'collected', header: t('adminV83.reports.collected'), align: 'right', cell: (row) => formatMinor(row.collected_minor ?? 0) },
    {
      id: 'outstanding',
      header: t('adminV83.reports.outstanding'),
      align: 'right',
      cell: (row) => (
        <span className={row.outstanding_minor > 0 ? 'font-semibold text-lumex-error-text' : undefined}>
          {formatMinor(row.outstanding_minor)}
        </span>
      ),
    },
    { id: 'status', header: t('adminV83.common.status'), cell: (row) => <DebtPill status={row.status} /> },
  ], [t]);

  return (
    <SectionCard title={t('adminV83.reports.receivablesTitle')} hint={t('adminV83.reports.receivablesHint')}>
      <ReportState query={report}>
        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <MetricTile label={t('adminV83.reports.totalOutstanding')} value={formatMinor(report.data?.total_outstanding_minor ?? 0)} />
          <MetricTile label={t('adminV83.reports.openOrders')} value={formatNumber(rows.filter((row) => row.outstanding_minor > 0).length)} />
        </div>
        <ReportTable
          rows={rows}
          columns={columns}
          rowKey={(row) => String(row.order_id ?? row.order_number)}
          emptyTitle={t('adminV83.reports.noDebts')}
          emptyHint={t('adminV83.reports.noDebtsHint')}
        />
      </ReportState>
    </SectionCard>
  );
}

function SupplierDebtsPanel({ from, to }: { from: string; to: string }) {
  const { t } = useTranslation();
  const report = useSupplierDebtsReport({ from, to });
  const rows = report.data?.items ?? [];

  const columns = useMemo<Array<ColumnDef<(typeof rows)[number]>>>(() => [
    { id: 'supplier', header: t('adminV83.reports.supplier'), cell: (row) => row.supplier?.name ?? '—' },
    { id: 'obligated', header: t('adminV83.reports.obligated'), align: 'right', cell: (row) => formatMinor(row.obligated_minor ?? 0) },
    { id: 'settled', header: t('adminV83.reports.settled'), align: 'right', cell: (row) => formatMinor(row.settled_minor ?? 0) },
    {
      id: 'outstanding',
      header: t('adminV83.reports.outstanding'),
      align: 'right',
      cell: (row) => (
        <span className={row.outstanding_minor > 0 ? 'font-semibold text-lumex-error-text' : undefined}>
          {formatMinor(row.outstanding_minor)}
        </span>
      ),
    },
    { id: 'due', header: t('adminV83.reports.dueDate'), cell: (row) => row.due_date ?? '—' },
    { id: 'status', header: t('adminV83.common.status'), cell: (row) => <DebtPill status={row.status} /> },
  ], [t]);

  return (
    <SectionCard title={t('adminV83.reports.payablesTitle')} hint={t('adminV83.reports.payablesHint')}>
      <ReportState query={report}>
        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <MetricTile label={t('adminV83.reports.totalOutstanding')} value={formatMinor(report.data?.total_outstanding_minor ?? 0)} />
          <MetricTile label={t('adminV83.reports.openInvoices')} value={formatNumber(rows.filter((row) => row.outstanding_minor > 0).length)} />
        </div>
        <ReportTable
          rows={rows}
          columns={columns}
          rowKey={(row, index) => `${row.supplier?.id ?? 'x'}-${index}`}
          emptyTitle={t('adminV83.reports.noDebts')}
          emptyHint={t('adminV83.reports.noDebtsHint')}
        />
      </ReportState>
    </SectionCard>
  );
}

/* ─── §4.6 inventory valuation ─────────────────────────────────────────── */

function InventoryPanel() {
  const { t } = useTranslation();
  const report = useInventoryValueReport();
  const rows = report.data?.items ?? [];

  const columns = useMemo<Array<ColumnDef<(typeof rows)[number]>>>(() => [
    { id: 'type', header: t('adminV83.reports.sku'), cell: (row) => `${row.sellable_type} #${row.sellable_id}` },
    { id: 'qty', header: t('adminV83.reports.qty'), align: 'right', cell: (row) => formatNumber(asInt(row.qty)) },
    { id: 'value', header: t('adminV83.reports.value'), align: 'right', cell: (row) => formatMinor(asInt(row.value_minor)) },
  ], [t]);

  return (
    <SectionCard title={t('adminV83.reports.inventoryTitle')} hint={report.data?.note ?? t('adminV83.reports.inventoryHint')}>
      <ReportState query={report}>
        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <MetricTile label={t('adminV83.reports.totalValue')} value={formatMinor(report.data?.total_value_minor ?? 0)} />
          <MetricTile label={t('adminV83.reports.skuCount')} value={formatNumber(rows.length)} />
        </div>
        <ReportTable
          rows={rows}
          columns={columns}
          rowKey={(row) => `${row.sellable_type}-${row.sellable_id}`}
          emptyTitle={t('adminV83.reports.noStock')}
          emptyHint={t('adminV83.reports.noStockHint')}
        />
      </ReportState>
    </SectionCard>
  );
}

/* ─── §4.7 + §4.8 products ─────────────────────────────────────────────── */

function ProductsPanel({ from, to }: { from: string; to: string }) {
  const { t } = useTranslation();
  const lang = useLocale();
  const best = useBestSellersReport({ from, to });
  const margin = useProductProfitabilityReport({ from, to });
  const [view, setView] = useState<'best' | 'margin'>('best');

  const bestRows = best.data?.items ?? [];
  const marginRows = margin.data?.items ?? [];
  const uncosted = marginRows.filter((row) => !row.costed).length;

  const bestColumns = useMemo<Array<ColumnDef<(typeof bestRows)[number]>>>(() => [
    { id: 'sku', header: t('adminV83.reports.sku'), cell: (row) => row.sku ?? '—' },
    {
      id: 'name',
      header: t('adminV83.common.name'),
      cell: (row) => getLocalized({ hy: row.name_hy ?? '', ru: row.name_ru ?? row.name_hy ?? '' }, lang),
    },
    { id: 'units', header: t('adminV83.reports.qty'), align: 'right', cell: (row) => formatNumber(asInt(row.units_sold)) },
    { id: 'revenue', header: t('adminV83.reports.revenue'), align: 'right', cell: (row) => formatMinor(asInt(row.revenue_minor)) },
  ], [lang, t]);

  const marginColumns = useMemo<Array<ColumnDef<(typeof marginRows)[number]>>>(() => [
    { id: 'sku', header: t('adminV83.reports.sku'), cell: (row) => row.sku ?? '—' },
    { id: 'revenue', header: t('adminV83.reports.revenue'), align: 'right', cell: (row) => formatMinor(row.revenue_minor) },
    { id: 'cost', header: t('adminV83.reports.cost'), align: 'right', cell: (row) => (row.costed ? formatMinor(row.cost_minor) : '—') },
    { id: 'margin', header: t('adminV83.reports.marginAmount'), align: 'right', cell: (row) => (row.costed ? formatMinor(row.margin_minor) : '—') },
    {
      id: 'rate',
      header: t('adminV83.reports.marginRate'),
      align: 'right',
      cell: (row) => {
        if (!row.costed || row.revenue_minor === 0) return '—';
        const pct = ratioPercent(row.margin_minor, row.revenue_minor);
        return pct === null ? '—' : `${Math.round(pct * 10) / 10}%`;
      },
    },
    {
      id: 'costed',
      header: t('adminV83.common.status'),
      cell: (row) => (
        <StatusPill tone={row.costed ? 'success' : 'warning'} dot>
          {row.costed ? t('adminV83.reports.costed') : t('adminV83.reports.uncosted')}
        </StatusPill>
      ),
    },
  ], [t]);

  const query = view === 'best' ? best : margin;

  return (
    <SectionCard
      title={t('adminV83.reports.productsTitle')}
      hint={t('adminV83.reports.productsHint')}
      actions={(
        <Segmented
          ariaLabel={t('adminV83.reports.productsTitle')}
          value={view}
          onChange={setView}
          options={[
            { value: 'best', label: t('adminV83.reports.bestSellers') },
            { value: 'margin', label: t('adminV83.reports.productProfitability') },
          ]}
        />
      )}
    >
      <ReportState query={query}>
        {view === 'margin' && uncosted > 0 && (
          <p className="mb-3 text-caption text-ink-muted">{t('adminV83.reports.uncostedNote', { count: uncosted })}</p>
        )}
        {view === 'best' ? (
          <ReportTable
            rows={bestRows}
            columns={bestColumns}
            rowKey={(row) => String(row.product_id)}
            emptyTitle={t('adminV83.reports.noSales')}
            emptyHint={t('adminV83.reports.noSalesHint')}
          />
        ) : (
          <ReportTable
            rows={marginRows}
            columns={marginColumns}
            rowKey={(row) => String(row.product_id)}
            emptyTitle={t('adminV83.reports.noSales')}
            emptyHint={t('adminV83.reports.noSalesHint')}
          />
        )}
      </ReportState>
    </SectionCard>
  );
}

/* ─── §4.9 customers ───────────────────────────────────────────────────── */

function CustomersPanel({ from, to }: { from: string; to: string }) {
  const { t } = useTranslation();
  const report = useCustomerStatsReport({ from, to });
  const rows = report.data?.items ?? [];
  const totalRevenue = rows.reduce((sum, row) => sum + asInt(row.revenue_minor), 0);

  const columns = useMemo<Array<ColumnDef<(typeof rows)[number]>>>(() => [
    { id: 'customer', header: t('adminV83.reports.customer'), cell: (row) => `#${row.user_id}` },
    { id: 'orders', header: t('adminV83.reports.orders'), align: 'right', cell: (row) => formatNumber(asInt(row.orders)) },
    { id: 'revenue', header: t('adminV83.reports.revenue'), align: 'right', cell: (row) => formatMinor(asInt(row.revenue_minor)) },
    {
      id: 'share',
      header: t('adminV83.reports.share'),
      align: 'right',
      cell: (row) => {
        const pct = ratioPercent(asInt(row.revenue_minor), totalRevenue);
        return pct === null ? '—' : `${Math.round(pct * 10) / 10}%`;
      },
    },
  ], [t, totalRevenue]);

  return (
    <SectionCard title={t('adminV83.reports.customersTitle')} hint={t('adminV83.reports.customersHint')}>
      <ReportState query={report}>
        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <MetricTile label={t('adminV83.reports.buyers')} value={formatNumber(report.data?.customers.total ?? 0)} />
          <MetricTile
            label={t('adminV83.reports.segmented')}
            value={formatNumber(report.data?.customers.with_segment ?? 0)}
            hint={t('adminV83.reports.segmentedHint')}
          />
          <MetricTile label={t('adminV83.reports.revenue')} value={formatMinor(totalRevenue)} />
        </div>
        <ReportTable
          rows={rows}
          columns={columns}
          rowKey={(row) => String(row.user_id)}
          emptyTitle={t('adminV83.reports.noBuyers')}
          emptyHint={t('adminV83.reports.noBuyersHint')}
        />
      </ReportState>
    </SectionCard>
  );
}

/* ─── page ─────────────────────────────────────────────────────────────── */

export default function FinanceReportsPage() {
  const { t } = useTranslation();
  const [tab, setTab] = useState<ReportsTab>('sales');
  const [preset, setPreset] = useState<Preset>('month');
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(isoDay(0));

  if (!api.financeV83Api.isBackend()) {
    return (
      <AdminPage title={t('adminV83.reports.title')} subtitle={t('adminV83.reports.subtitle')}>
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
      title={t('adminV83.reports.title')}
      subtitle={t('adminV83.reports.subtitle')}
      actions={(
        <span className="inline-flex items-center gap-2 text-caption text-ink-muted">
          <Database className="size-4" aria-hidden="true" />
          {t('adminV83.reports.backendSource')}
          <Button variant="ghost" size="sm" onClick={() => window.location.reload()}>
            <RefreshCw className="size-4" aria-hidden="true" />
            {t('adminV83.reports.reload')}
          </Button>
        </span>
      )}
    >
      <div className="space-y-5">
        <RangeBar
          from={from}
          to={to}
          preset={preset}
          onPreset={setPreset}
          onFrom={setFrom}
          onTo={setTo}
        />

        <Segmented
          ariaLabel={t('adminV83.reports.title')}
          value={tab}
          onChange={setTab}
          className="w-full"
          options={[
            { value: 'sales', label: t('adminV83.reports.tabSales') },
            { value: 'profit', label: t('adminV83.reports.tabProfit') },
            { value: 'cashflow', label: t('adminV83.reports.tabCashFlow') },
            { value: 'receivables', label: t('adminV83.reports.tabReceivables') },
            { value: 'payables', label: t('adminV83.reports.tabPayables') },
            { value: 'inventory', label: t('adminV83.reports.tabInventory') },
            { value: 'products', label: t('adminV83.reports.tabProducts') },
            { value: 'customers', label: t('adminV83.reports.tabCustomers') },
          ]}
        />

        {from > to ? (
          <EmptyStateAdmin title={t('adminV83.reports.badRange')} description={t('adminV83.reports.badRangeHint')} />
        ) : (
          <>
            {tab === 'sales' && <SalesPanel from={from} to={to} />}
            {tab === 'profit' && <ProfitPanel from={from} to={to} />}
            {tab === 'cashflow' && <CashFlowPanel from={from} to={to} />}
            {tab === 'receivables' && <CustomerDebtsPanel from={from} to={to} />}
            {tab === 'payables' && <SupplierDebtsPanel from={from} to={to} />}
            {tab === 'inventory' && <InventoryPanel />}
            {tab === 'products' && <ProductsPanel from={from} to={to} />}
            {tab === 'customers' && <CustomersPanel from={from} to={to} />}
          </>
        )}
      </div>
    </AdminPage>
  );
}
