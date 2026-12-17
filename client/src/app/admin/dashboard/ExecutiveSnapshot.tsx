import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Landmark, TrendingUp, Users, Wallet } from 'lucide-react';
import { ErrorState } from '../../../components/common/ErrorState';
import { Skeleton } from '../../../components/ui/skeleton';
import {
  useCashFlowReport,
  useCustomerDebtsReport,
  useCustomerStatsReport,
  useInventoryValueReport,
  useProfitReport,
  useSupplierDebtsReport,
  currentReportRange,
} from '../../../features/admin';
import { formatMinor } from '../../../lib/minor';
import { api } from '../../../services/apiClient';
import { SectionCard } from '../finance/shared';
import type { UseQueryResult } from '@tanstack/react-query';

/**
 * V8.3.3 §5 — executive dashboard.
 *
 * Every tile is one §4 report endpoint read once for the current month; the
 * snapshot performs no arithmetic beyond formatting minor units. It renders only
 * in backend transport — in demo mode the existing IndexedDB dashboard keeps its
 * own numbers and this block is absent rather than simulated (§6).
 */

type AnyQuery = Pick<UseQueryResult<unknown>, 'isLoading' | 'isError' | 'refetch'>;

function Tile({
  label,
  value,
  hint,
  negative,
  icon: Icon,
}: {
  label: string;
  value: string;
  hint?: string;
  negative?: boolean;
  icon?: typeof Wallet;
}) {
  return (
    <div className="min-w-0 rounded-card border border-border-subtle bg-surface p-4">
      <p className="flex items-center gap-1.5 text-small text-ink-muted">
        {Icon && <Icon className="size-4" aria-hidden="true" />}
        {label}
      </p>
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

export function ExecutiveSnapshot() {
  const { t } = useTranslation();
  const range = currentReportRange();

  const profit = useProfitReport(range);
  const cash = useCashFlowReport(range);
  const receivables = useCustomerDebtsReport(range);
  const payables = useSupplierDebtsReport(range);
  const inventory = useInventoryValueReport();
  const customers = useCustomerStatsReport(range);

  const queries: Array<[string, AnyQuery]> = [
    ['profit', profit],
    ['cash', cash],
    ['receivables', receivables],
    ['payables', payables],
    ['inventory', inventory],
    ['customers', customers],
  ];

  if (!api.financeV83Api.isBackend()) return null;

  const failed = queries.filter(([, query]) => query.isError);
  if (failed.length > 0 && queries.every(([, query]) => query.isError)) {
    return (
      <SectionCard title={t('adminV83.dashboard.title')} hint={t('adminV83.dashboard.subtitle')}>
        <ErrorState onRetry={() => failed.forEach(([, query]) => void query.refetch())} />
      </SectionCard>
    );
  }

  const loading = queries.some(([, query]) => query.isLoading);
  const revenue = profit.data?.revenue_minor ?? 0;
  const gross = profit.data?.gross_profit_minor ?? 0;
  const margin = revenue > 0 ? Math.round((gross / revenue) * 1000) / 10 : null;
  const topCustomer = (customers.data?.items ?? [])[0];

  return (
    <section aria-label={t('adminV83.dashboard.title')} className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-heading text-h4 font-bold text-ink">{t('adminV83.dashboard.title')}</h2>
        <p className="text-caption text-ink-muted">
          {t('adminV83.dashboard.range', { from: range.from, to: range.to })}
        </p>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((index) => (
            <Skeleton key={index} className="h-24 rounded-card" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Tile
            icon={TrendingUp}
            label={t('adminV83.dashboard.revenue')}
            value={formatMinor(revenue)}
            hint={profit.data ? t('adminV83.dashboard.marginHint', { margin: margin === null ? '—' : `${margin}%` }) : undefined}
          />
          <Tile
            label={t('adminV83.dashboard.netOperating')}
            value={formatMinor(profit.data?.net_operating_profit_minor ?? 0)}
            negative={(profit.data?.net_operating_profit_minor ?? 0) < 0}
            hint={t('adminV83.dashboard.netOperatingHint')}
          />
          <Tile
            icon={Wallet}
            label={t('adminV83.dashboard.cashNet')}
            value={formatMinor(cash.data?.net_minor ?? 0)}
            negative={(cash.data?.net_minor ?? 0) < 0}
            hint={t('adminV83.dashboard.cashNetHint')}
          />
          <Tile
            icon={Landmark}
            label={t('adminV83.dashboard.inventory')}
            value={formatMinor(inventory.data?.total_value_minor ?? 0)}
            hint={t('adminV83.dashboard.inventoryHint')}
          />
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Tile
          label={t('adminV83.dashboard.receivables')}
          value={formatMinor(receivables.data?.total_outstanding_minor ?? 0)}
          hint={t('adminV83.dashboard.receivablesHint')}
        />
        <Tile
          label={t('adminV83.dashboard.payables')}
          value={formatMinor(payables.data?.total_outstanding_minor ?? 0)}
          hint={t('adminV83.dashboard.payablesHint')}
        />
        <Tile
          icon={Users}
          label={t('adminV83.dashboard.buyers')}
          value={String(customers.data?.customers.total ?? 0)}
          hint={t('adminV83.dashboard.buyersHint')}
        />
        <Tile
          label={t('adminV83.dashboard.topCustomer')}
          value={topCustomer ? formatMinor(Number(topCustomer.revenue_minor)) : '—'}
          hint={topCustomer ? t('adminV83.dashboard.topCustomerHint', { id: topCustomer.user_id }) : t('adminV83.dashboard.noSalesYet')}
        />
      </div>

      <div className="flex flex-wrap gap-2">
        <Link
          to="/admin/finance/reports"
          className="inline-flex items-center gap-1 text-small font-semibold text-lime-700 underline-offset-2 hover:underline"
        >
          {t('adminV83.dashboard.openReports')}
          <ArrowUpRight className="size-4" aria-hidden="true" />
        </Link>
        <Link
          to="/admin/finance/treasury"
          className="inline-flex items-center gap-1 text-small font-semibold text-lime-700 underline-offset-2 hover:underline"
        >
          {t('adminV83.dashboard.openTreasury')}
          <ArrowUpRight className="size-4" aria-hidden="true" />
        </Link>
        <Link
          to="/admin/crm/followups"
          className="inline-flex items-center gap-1 text-small font-semibold text-lime-700 underline-offset-2 hover:underline"
        >
          {t('adminV83.dashboard.openFollowups')}
          <ArrowUpRight className="size-4" aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}
