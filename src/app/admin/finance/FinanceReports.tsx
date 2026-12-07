import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Download, Printer } from 'lucide-react';
import { Button } from '../../../components/ui/button';
import { downloadCsvFile } from '../../../lib/csv';
import { cn, formatAmd, formatNumber, getLocalized } from '../../../lib/utils';
import type { FinanceReport, Locale } from '../../../services/types';
import { EmptyMessage, SectionCard, formatPercent } from './shared';

function monthLabel(month: string, locale: Locale): string {
  const [year, monthNumber] = month.split('-').map(Number);
  if (!year || !monthNumber) return month;
  return new Date(Date.UTC(year, monthNumber - 1, 1)).toLocaleDateString(
    locale === 'ru' ? 'ru-RU' : 'hy-AM',
    { month: 'short', year: 'numeric' },
  );
}

function sumBy<T>(rows: T[], pick: (row: T) => number): number {
  return rows.reduce((total, row) => total + pick(row), 0);
}

export function FinanceReports({
  report,
  lang,
}: {
  report: FinanceReport;
  lang: Locale;
}) {
  const { t } = useTranslation();
  const pnl = report.monthlyPnl;
  const totals = {
    revenue: sumBy(pnl, (row) => row.revenue),
    netRevenue: sumBy(pnl, (row) => row.netRevenue),
    cogs: sumBy(pnl, (row) => row.cogs),
    grossMargin: sumBy(pnl, (row) => row.grossMargin),
    variable: sumBy(
      pnl,
      (row) =>
        row.shippingCost +
        row.paymentFees +
        row.packagingCost +
        row.adCost +
        row.returnsProvision,
    ),
    contribution: sumBy(pnl, (row) => row.contribution),
    fixedCosts: sumBy(pnl, (row) => row.fixedCosts),
    netProfit: sumBy(pnl, (row) => row.netProfit),
    orders: sumBy(pnl, (row) => row.orders),
  };

  const exportOrders = () => {
    downloadCsvFile(
      'finance-orders.csv',
      [
        t('admin.orders.columns.id'),
        t('finance.period.label'),
        t('finance.reports.pnl.revenue'),
        t('finance.kpi.netRevenue'),
        t('finance.kpi.vat'),
        t('finance.kpi.cogs'),
        t('finance.kpi.shippingPaid'),
        t('finance.kpi.contribution'),
        t('finance.kpi.netProfit'),
        t('finance.margins.status'),
      ],
      report.orders.map((row) => [
        row.id,
        row.createdAt,
        row.revenue,
        row.netRevenue,
        row.taxAmount,
        row.cogs,
        row.shippingCost,
        row.contribution,
        row.netProfit,
        t(`finance.status.${row.profitStatus}`),
      ]),
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-end gap-2 print:hidden">
        <Button variant="secondary" size="sm" onClick={exportOrders}>
          <Download className="size-4" aria-hidden="true" />
          <span>{t('finance.reports.export')}</span>
        </Button>
        <Button variant="secondary" size="sm" onClick={() => window.print()}>
          <Printer className="size-4" aria-hidden="true" />
          <span>{t('finance.reports.print')}</span>
        </Button>
      </div>

      <SectionCard title={t('finance.reports.pnl.title')} hint={t('finance.reports.pnl.hint')}>
        <div role="region" aria-label={t('adminWorkspace.tableRegion')} tabIndex={0} className="overflow-x-auto overscroll-contain print:overflow-visible">
          <table className="w-full min-w-[860px] border-collapse text-left text-small print:min-w-0 print:text-caption">
            <thead className="border-y border-border-subtle bg-surface-muted text-caption font-semibold text-ink-muted">
              <tr>
                <th scope="col" className="px-3 py-2">{t('finance.reports.pnl.month')}</th>
                <th scope="col" className="px-3 py-2 text-right">{t('finance.reports.pnl.orders')}</th>
                <th scope="col" className="px-3 py-2 text-right">{t('finance.reports.pnl.revenue')}</th>
                <th scope="col" className="px-3 py-2 text-right">{t('finance.reports.pnl.net')}</th>
                <th scope="col" className="px-3 py-2 text-right">{t('finance.reports.pnl.cogs')}</th>
                <th scope="col" className="px-3 py-2 text-right">{t('finance.reports.pnl.grossMargin')}</th>
                <th scope="col" className="px-3 py-2 text-right">{t('finance.reports.pnl.costs')}</th>
                <th scope="col" className="px-3 py-2 text-right">{t('finance.reports.pnl.contribution')}</th>
                <th scope="col" className="px-3 py-2 text-right">{t('finance.reports.pnl.fixed')}</th>
                <th scope="col" className="px-3 py-2 text-right">{t('finance.reports.pnl.netProfit')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {pnl.map((row) => (
                <tr key={row.month}>
                  <td className="px-3 py-2 font-semibold text-ink">
                    {monthLabel(row.month, lang)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-ink-muted">
                    {formatNumber(row.orders)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-ink">
                    {formatAmd(row.revenue)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-ink-muted">
                    {formatAmd(row.netRevenue)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-ink-muted">
                    {formatAmd(row.cogs)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-ink-muted">
                    {formatAmd(row.grossMargin)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-ink-muted">
                    {formatAmd(
                      row.shippingCost +
                        row.paymentFees +
                        row.packagingCost +
                        row.adCost +
                        row.returnsProvision,
                    )}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-ink">
                    {formatAmd(row.contribution)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-ink-muted">
                    {formatAmd(row.fixedCosts)}
                  </td>
                  <td className={cn('px-3 py-2 text-right tabular-nums font-semibold', row.netProfit < 0 ? 'text-lumex-error-text' : 'text-emerald-800')}>
                    {formatAmd(row.netProfit)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-border-strong bg-surface-muted/70 font-semibold">
                <td className="px-3 py-2 text-ink">{t('finance.reports.pnl.total')}</td>
                <td className="px-3 py-2 text-right tabular-nums text-ink">
                  {formatNumber(totals.orders)}
                </td>
                <td className="px-3 py-2 text-right tabular-nums text-ink">{formatAmd(totals.revenue)}</td>
                <td className="px-3 py-2 text-right tabular-nums text-ink">{formatAmd(totals.netRevenue)}</td>
                <td className="px-3 py-2 text-right tabular-nums text-ink">{formatAmd(totals.cogs)}</td>
                <td className="px-3 py-2 text-right tabular-nums text-ink">{formatAmd(totals.grossMargin)}</td>
                <td className="px-3 py-2 text-right tabular-nums text-ink">{formatAmd(totals.variable)}</td>
                <td className="px-3 py-2 text-right tabular-nums text-ink">{formatAmd(totals.contribution)}</td>
                <td className="px-3 py-2 text-right tabular-nums text-ink">{formatAmd(totals.fixedCosts)}</td>
                <td className="px-3 py-2 text-right tabular-nums text-ink">{formatAmd(totals.netProfit)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </SectionCard>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <SectionCard title={t('finance.reports.vat.title')} hint={t('finance.reports.vat.hint')}>
          <dl className="divide-y divide-border-subtle text-small">
            {[
              { label: t('finance.reports.vat.output'), value: report.vat.outputVat },
              {
                label: t('finance.reports.vat.inputEstimate'),
                value: report.vat.inputVatEstimate,
              },
              { label: t('finance.reports.vat.turnover'), value: report.vat.turnoverTax },
              { label: t('finance.reports.vat.net'), value: report.vat.netVat },
            ].map((row) => (
              <div key={row.label} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <dt className="text-ink-muted">{row.label}</dt>
                <dd className="font-sans font-semibold tabular-nums text-ink">
                  {formatAmd(row.value)}
                </dd>
              </div>
            ))}
          </dl>
        </SectionCard>

        <SectionCard title={t('finance.reports.cash.title')} hint={t('finance.reports.cash.hint')}>
          <dl className="divide-y divide-border-subtle text-small">
            {[
              { label: t('finance.reports.cash.moneyIn'), value: report.cash.moneyIn },
              { label: t('finance.reports.cash.moneyOut'), value: report.cash.moneyOut },
              { label: t('finance.reports.cash.net'), value: report.cash.netCash },
            ].map((row) => (
              <div key={row.label} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <dt className="text-ink-muted">{row.label}</dt>
                <dd className="font-sans font-semibold tabular-nums text-ink">
                  {formatAmd(row.value)}
                </dd>
              </div>
            ))}
          </dl>
        </SectionCard>
      </div>

      <SectionCard title={t('finance.reports.inventory.title')}>
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[
              { label: t('finance.reports.inventory.units'), value: formatNumber(report.inventory.units) },
              { label: t('finance.reports.inventory.atCost'), value: formatAmd(report.inventory.valueAtCost) },
              { label: t('finance.reports.inventory.atRetail'), value: formatAmd(report.inventory.valueAtRetail) },
              { label: t('finance.reports.inventory.potentialMargin'), value: formatAmd(report.inventory.potentialMargin) },
            ].map((item) => (
              <div
                key={item.label}
                className="rounded-control border border-border-subtle bg-surface-muted/60 p-3"
              >
                <p className="text-caption text-ink-muted">{item.label}</p>
                <p className="mt-2 break-words font-heading text-metric font-bold tabular-nums text-ink">
                  {item.value}
                </p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {[
              {
                title: t('finance.reports.inventory.days60'),
                rows: report.inventory.deadStock60,
              },
              {
                title: t('finance.reports.inventory.days90'),
                rows: report.inventory.deadStock90,
              },
            ].map((group) => (
              <div key={group.title} className="min-w-0 space-y-2">
                <h4 className="text-small font-bold text-ink">{group.title}</h4>
                {group.rows.length === 0 ? (
                  <EmptyMessage>{t('finance.reports.inventory.empty')}</EmptyMessage>
                ) : (
                  <ul className="divide-y divide-border-subtle rounded-control border border-border-subtle">
                    {group.rows.slice(0, 20).map((row) => (
                      <li
                        key={row.productId}
                        className="flex flex-wrap items-center justify-between gap-2 px-3 py-3"
                      >
                        <Link
                          to={`/admin/products/${row.productId}/edit`}
                          className="min-w-0 break-words text-small text-ink underline-offset-2 hover:text-emerald-800 hover:underline"
                        >
                          {getLocalized(row.name, lang)}
                        </Link>
                        <span className="shrink-0 text-caption tabular-nums text-ink-muted">
                          {t('finance.reports.inventory.stock')}: {formatNumber(row.stock)} ·{' '}
                          {formatAmd(row.valueAtCost)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        </div>
      </SectionCard>

      <SectionCard title={t('finance.reports.suppliers.title')} hint={t('finance.reports.suppliers.hint')}>
        {report.supplierList.length === 0 ? (
          <EmptyMessage>{t('finance.reports.suppliers.empty')}</EmptyMessage>
        ) : (
          <div role="region" aria-label={t('adminWorkspace.tableRegion')} tabIndex={0} className="overflow-x-auto overscroll-contain print:overflow-visible">
            <table className="w-full min-w-[720px] border-collapse text-left text-small print:min-w-0 print:text-caption">
              <thead className="border-y border-border-subtle bg-surface-muted text-caption font-semibold text-ink-muted">
                <tr>
                  <th scope="col" className="px-3 py-2">{t('finance.reports.suppliers.sku')}</th>
                  <th scope="col" className="px-3 py-2">{t('finance.tools.bundles.product')}</th>
                  <th scope="col" className="px-3 py-2 text-right">{t('finance.reports.suppliers.stock')}</th>
                  <th scope="col" className="px-3 py-2 text-right">{t('finance.reports.suppliers.target')}</th>
                  <th scope="col" className="px-3 py-2 text-right">{t('finance.reports.suppliers.qty')}</th>
                  <th scope="col" className="px-3 py-2 text-right">{t('finance.reports.suppliers.unitCost')}</th>
                  <th scope="col" className="px-3 py-2 text-right">{t('finance.reports.suppliers.estimated')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {report.supplierList.map((row) => (
                  <tr key={row.productId}>
                    <td className="px-3 py-2 font-mono text-caption text-ink-muted">{row.sku}</td>
                    <td className="px-3 py-2">
                      <Link
                        to={`/admin/products/${row.productId}/edit`}
                        className="font-semibold text-ink underline-offset-2 hover:text-emerald-800 hover:underline"
                      >
                        {getLocalized(row.name, lang)}
                      </Link>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-ink-muted">
                      {formatNumber(row.stock)}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-ink-muted">
                      {formatNumber(row.targetStock)}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums font-semibold text-ink">
                      {formatNumber(row.suggestedQty)}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-ink-muted">
                      {formatAmd(row.unitCost)}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-ink">
                      {formatAmd(row.estimatedCost)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-border-strong bg-surface-muted/70 font-semibold">
                  <td className="px-3 py-2" colSpan={6}>
                    {t('finance.reports.suppliers.total')}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-ink">
                    {formatAmd(sumBy(report.supplierList, (row) => row.estimatedCost))}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </SectionCard>

      <p className="text-caption text-ink-muted">
        {t('finance.settings.returnsAllowance')}:{' '}
        {formatPercent(report.settings.returnsAllowancePercent)}
      </p>
    </div>
  );
}
