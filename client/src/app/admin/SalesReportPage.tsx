import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { AdminPage } from '../../components/admin/AdminPage';
import { ErrorState } from '../../components/common/ErrorState';
import { EmptyMessage, SectionCard, Segmented } from '../../components/admin/adminShared';
import { Card, CardContent } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { Skeleton } from '../../components/ui/skeleton';
import { useSalesReport, type SalesReportRange } from '../../features/admin';
import { formatMinor } from '../../lib/minor';
import { useUiStore } from '../../store/uiStore';
import type { Locale } from '../../services/types';

/**
 * Phase 03 §8 — the single Sales Reports page. Every figure is the server's
 * projection (AdminSalesReportController): order value, completed sales and
 * collected money are three different truths and are never merged; COGS comes
 * from the frozen per-line acquisition-cost snapshots; lines without a cost
 * snapshot make the affected profit UNKNOWN — rendered as a dash and reported
 * separately, never priced at zero.
 */

const RANGES: readonly SalesReportRange[] = ['today', 'week', 'month', 'custom'];
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function isoDay(offsetDays: number): string {
  return new Date(Date.now() - offsetDays * 86_400_000).toISOString().slice(0, 10);
}

function Metric({
  label,
  value,
  hint,
  emphasis,
}: {
  label: string;
  value: string;
  hint?: string;
  emphasis?: boolean;
}) {
  return (
    <div className="min-w-0 rounded-card border border-border-subtle bg-surface p-4">
      <p className="text-small text-ink-muted">{label}</p>
      <p
        className={
          emphasis
            ? 'mt-2 break-words font-heading text-metric font-bold tabular-nums text-lime-700'
            : 'mt-2 break-words font-heading text-metric font-bold tabular-nums text-ink'
        }
      >
        {value}
      </p>
      {hint && <p className="mt-2 text-caption text-ink-muted">{hint}</p>}
    </div>
  );
}

export function SalesReportPage() {
  const { t } = useTranslation();
  const lang = useUiStore((s) => s.lang) as Locale;
  const [searchParams, setSearchParams] = useSearchParams();

  const rawRange = searchParams.get('range') ?? 'month';
  const range: SalesReportRange = RANGES.includes(rawRange as SalesReportRange)
    ? (rawRange as SalesReportRange)
    : 'month';
  // Custom bounds live in the URL so a window is shareable; invalid values
  // fall back to the trailing 30 days rather than sending the server garbage.
  const from = searchParams.get('from');
  const to = searchParams.get('to');
  const customFrom = from && DATE_PATTERN.test(from) ? from : isoDay(30);
  const customTo = to && DATE_PATTERN.test(to) ? to : isoDay(0);

  const report = useSalesReport(range, { from: customFrom, to: customTo });

  const rangeOptions = useMemo(
    () => RANGES.map((value) => ({ value, label: t(`admin.sales.ranges.${value}`) })),
    [t],
  );

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams);
    next.set(key, value);
    setSearchParams(next);
  };

  if (report.isError) {
    return (
      <AdminPage title={t('admin.sales.title')} subtitle={t('admin.sales.subtitle')}>
        <ErrorState onRetry={() => void report.refetch()} />
      </AdminPage>
    );
  }

  const data = report.data;
  // Phase 04 §1 — the confidential cost/margin blocks exist only when the
  // server reports `profitVisible` (admin-only `reports.profit` grant); they
  // are structurally absent otherwise and never rendered as zeros.
  const cost = data?.cost;
  const margin = data?.margin;
  const confidential = data?.profitVisible === true && cost !== undefined && margin !== undefined;
  // Gross product profit needs a fully-costed window; the server returns a
  // null margin percentage when it cannot be established honestly.
  const profitKnown = confidential && margin !== undefined && margin.grossMarginPercent !== null;
  const unknownCount = cost?.unknownCostLineCount ?? 0;

  return (
    <AdminPage title={t('admin.sales.title')} subtitle={t('admin.sales.subtitle')}>
      <div className="flex flex-wrap items-center gap-3">
        <Segmented
          value={range}
          options={rangeOptions}
          onChange={(value) => setParam('range', value)}
          ariaLabel={t('admin.sales.rangeLabel')}
        />
        {range === 'custom' && (
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-small text-ink-muted">
              {t('admin.sales.from')}
              <Input
                type="date"
                value={customFrom}
                max={customTo}
                onChange={(event) => setParam('from', event.target.value)}
                className="h-11 w-44 font-sans tabular-nums"
                aria-label={t('admin.sales.from')}
              />
            </label>
            <label className="flex items-center gap-2 text-small text-ink-muted">
              {t('admin.sales.to')}
              <Input
                type="date"
                value={customTo}
                min={customFrom}
                onChange={(event) => setParam('to', event.target.value)}
                className="h-11 w-44 font-sans tabular-nums"
                aria-label={t('admin.sales.to')}
              />
            </label>
          </div>
        )}
        {data && (
          <p className="text-caption text-ink-muted">
            {t('admin.sales.window', { from: data.from, to: data.to })}
          </p>
        )}
      </div>

      {report.isLoading || !data ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3, 4, 5, 6, 7].map((index) => (
            <Skeleton key={index} className="h-28 rounded-card" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Metric
            label={t('admin.sales.ordersTitle')}
            value={String(data.orders.count)}
            hint={t('admin.sales.ordersValue', { value: formatMinor(data.orders.valueMinor) })}
          />
          <Metric
            label={t('admin.sales.completedTitle')}
            value={formatMinor(data.orders.completedSalesMinor)}
            hint={t('admin.sales.completedCount', { count: data.orders.completedCount })}
          />
          <Metric
            label={t('admin.sales.cancelledTitle')}
            value={String(data.orders.cancelledCount)}
            hint={t('admin.sales.cancelledValue', { value: formatMinor(data.orders.cancelledValueMinor) })}
          />
          <Metric
            label={t('admin.sales.receivedTitle')}
            value={formatMinor(data.collected.paymentsReceivedMinor)}
            hint={t('admin.sales.receivedCount', { count: data.collected.paymentsCount })}
          />
          <Metric
            label={t('admin.sales.refundsTitle')}
            value={formatMinor(data.collected.refundsMinor)}
            hint={t('admin.sales.refundsCount', { count: data.collected.refundsCount })}
          />
          <Metric
            label={t('admin.sales.netCollectedTitle')}
            value={formatMinor(data.collected.netCollectedMinor)}
            emphasis
            hint={t('admin.sales.netCollectedHint')}
          />
          {confidential && cost !== undefined && (
            <Metric
              label={t('admin.sales.cogsTitle')}
              value={formatMinor(cost.cogsMinor)}
              hint={
                unknownCount > 0
                  ? t('admin.sales.unknownLines', { count: unknownCount })
                  : t('admin.sales.cogsHint')
              }
            />
          )}
          {confidential && margin !== undefined && (
            <Metric
              label={t('admin.sales.grossProfitTitle')}
              value={profitKnown ? formatMinor(margin.grossProductProfitMinor) : '—'}
              hint={
                profitKnown
                  ? t('admin.sales.marginPercent', { margin: margin.grossMarginPercent ?? 0 })
                  : unknownCount > 0
                    ? t('admin.sales.unknownProfit', { count: unknownCount })
                    : t('admin.sales.noCostBasis')
              }
            />
          )}
        </div>
      )}

      {data && !data.profitVisible && (
        <p className="text-caption text-ink-muted">{t('admin.sales.profitRestricted')}</p>
      )}

      {confidential && cost !== undefined && cost.unknownCostSalesMinor > 0 && (
        <p className="text-caption text-ink-muted">
          {t('admin.sales.unknownSales', { value: formatMinor(cost.unknownCostSalesMinor) })}
        </p>
      )}

      <SectionCard title={t('admin.sales.bestSellersTitle')} hint={t('admin.sales.bestSellersHint')}>
        {!data ? (
          <Skeleton className="h-40 rounded-card" />
        ) : data.bestSellers.length === 0 ? (
          <EmptyMessage>{t('admin.sales.noOrders')}</EmptyMessage>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[36rem] border-collapse text-small">
              <thead>
                <tr className="border-b border-border-subtle text-left text-caption text-ink-muted">
                  <th className="px-3 py-2 font-medium">{t('admin.sales.colProduct')}</th>
                  <th className="px-3 py-2 font-medium">{t('admin.orders.columns.sku')}</th>
                  <th className="px-3 py-2 text-right font-medium">{t('admin.sales.colUnits')}</th>
                  <th className="px-3 py-2 text-right font-medium">{t('admin.sales.colRevenue')}</th>
                </tr>
              </thead>
              <tbody>
                {data.bestSellers.map((row) => (
                  <tr key={row.sku} className="border-b border-border-subtle last:border-0">
                    <td className="px-3 py-2 font-semibold text-ink">{row.name}</td>
                    <td className="px-3 py-2 font-mono text-caption text-ink-muted">{row.sku}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-ink">
                      {row.unitsSold.toLocaleString(lang)}
                    </td>
                    <td className="px-3 py-2 text-right font-sans font-semibold tabular-nums text-ink">
                      {formatMinor(row.revenueMinor)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      <Card className="rounded-card border-border-subtle bg-surface-soft shadow-none">
        <CardContent className="space-y-1 p-4 text-caption text-ink-muted">
          {confidential && <p>{t('admin.sales.marginBasis')}</p>}
          <p>{t('admin.sales.disclaimer')}</p>
        </CardContent>
      </Card>
    </AdminPage>
  );
}
