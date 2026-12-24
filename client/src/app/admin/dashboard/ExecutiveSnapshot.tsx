import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Package, TrendingUp, Wallet } from 'lucide-react';
import { ErrorState } from '../../../components/common/ErrorState';
import { Skeleton } from '../../../components/ui/skeleton';
import { useSalesReport } from '../../../features/admin';
import { formatMinor } from '../../../lib/minor';
import { SectionCard } from '../../../components/admin/adminShared';

/**
 * Phase 03 §8 — executive snapshot.
 *
 * Every tile is one metric from the single sales report read for the current
 * month; the snapshot performs no arithmetic beyond formatting minor units.
 * Accounting-derived tiles (receivables, payables, treasury, inventory value)
 * retired with the finance consoles. It renders only in backend transport — in
 * demo mode the existing IndexedDB dashboard keeps its own numbers and this
 * block is absent rather than simulated (§6).
 */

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
  const report = useSalesReport('month');

  if (report.isError) {
    return (
      <SectionCard title={t('adminV83.dashboard.title')} hint={t('adminV83.dashboard.subtitle')}>
        <ErrorState onRetry={() => void report.refetch()} />
      </SectionCard>
    );
  }

  const data = report.data;
  const topSeller = data?.bestSellers[0];
  // Phase 04 §1 — acquisition costs and gross profit are confidential: the
  // server omits the cost/margin blocks for staff without the admin-only
  // `reports.profit` grant, so the tile is not rendered for them at all.
  const cost = data?.cost;
  const margin = data?.margin;
  const confidential = data?.profitVisible === true && cost !== undefined && margin !== undefined;
  /** Unknown acquisition costs are never zeroed (§8), so profit stays unshown. */
  const unknownCost = (cost?.unknownCostLineCount ?? 0) > 0;
  const profitKnown = confidential && margin !== undefined && margin.grossMarginPercent !== null;

  return (
    <section aria-label={t('adminV83.dashboard.title')} className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-heading text-h4 font-bold text-ink">{t('adminV83.dashboard.title')}</h2>
        <p className="text-caption text-ink-muted">
          {data
            ? t('adminV83.dashboard.range', { from: data.from, to: data.to })
            : t('adminV83.dashboard.loadingRange')}
        </p>
      </div>

      {report.isLoading ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((index) => (
            <Skeleton key={index} className="h-24 rounded-card" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Tile
            icon={TrendingUp}
            label={t('adminV83.dashboard.completedSales')}
            value={formatMinor(data?.orders.completedSalesMinor ?? 0)}
            hint={t('adminV83.dashboard.completedSalesHint', {
              orders: data?.orders.count ?? 0,
              cancelled: data?.orders.cancelledCount ?? 0,
            })}
          />
          <Tile
            icon={Wallet}
            label={t('adminV83.dashboard.collectedNet')}
            value={formatMinor(data?.collected.netCollectedMinor ?? 0)}
            hint={t('adminV83.dashboard.collectedNetHint', {
              received: formatMinor(data?.collected.paymentsReceivedMinor ?? 0),
              refunds: formatMinor(data?.collected.refundsMinor ?? 0),
            })}
          />
          {confidential && (
            <Tile
              label={t('adminV83.dashboard.grossProfit')}
              value={
                profitKnown && margin !== undefined
                  ? formatMinor(margin.grossProductProfitMinor)
                  : '—'
              }
              negative={
                profitKnown &&
                margin !== undefined &&
                margin.grossProductProfitMinor < 0
              }
              hint={
                unknownCost
                  ? t('adminV83.dashboard.grossProfitUnknownHint', {
                      count: cost?.unknownCostLineCount ?? 0,
                    })
                  : t('adminV83.dashboard.grossProfitHint', {
                      margin:
                        margin?.grossMarginPercent != null
                          ? `${margin.grossMarginPercent}%`
                          : '—',
                    })
              }
            />
          )}
          <Tile
            icon={Package}
            label={t('adminV83.dashboard.bestSeller')}
            value={topSeller ? topSeller.name : '—'}
            hint={
              topSeller
                ? t('adminV83.dashboard.bestSellerHint', {
                    units: topSeller.unitsSold,
                    revenue: formatMinor(topSeller.revenueMinor),
                  })
                : t('adminV83.dashboard.noSalesYet')
            }
          />
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <Link
          to="/admin/reports/sales"
          className="inline-flex items-center gap-1 text-small font-semibold text-lime-700 underline-offset-2 hover:underline"
        >
          {t('adminV83.dashboard.openSalesReport')}
          <ArrowUpRight className="size-4" aria-hidden="true" />
        </Link>
        {/* Phase 04 §2 — the follow-ups console retired with the advanced CRM;
            the link goes to the customer directory instead. */}
        <Link
          to="/admin/customers"
          className="inline-flex items-center gap-1 text-small font-semibold text-lime-700 underline-offset-2 hover:underline"
        >
          {t('adminV83.dashboard.openCustomers')}
          <ArrowUpRight className="size-4" aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}
