import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Info } from 'lucide-react';
import { Bar, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { CHART_COLORS, CHART_TOOLTIP_STYLE } from '../../lib/chartTheme';
import { AdminPage } from '../../components/admin/AdminPage';
import { CollapseRegion, InlineProgressTrack } from '../../components/common/MotionPrimitives';
import { ErrorState } from '../../components/common/ErrorState';
import { Button } from '../../components/ui/button';
import { Skeleton } from '../../components/ui/skeleton';
import { useAdminFinance } from '../../features/admin';
import { financeDimensionsForDisplay } from '../../lib/finance';
import { useLumexReducedMotion } from '../../lib/motion';
import { cn, formatAmd, formatNumber, formatShortDate } from '../../lib/utils';
import type {
  AdminStatsPeriod,
  FinanceDailyPoint,
  FinanceDimensionKind,
  FinanceReport,
  Locale,
} from '../../services/types';
import { useUiStore } from '../../store/uiStore';
import { FinanceReports } from './finance/FinanceReports';
import { FinanceSettingsPanel } from './finance/FinanceSettingsPanel';
import { FinanceTools } from './finance/FinanceTools';
import {
  DeltaTag,
  EmptyMessage,
  ProfitPill,
  SectionCard,
  Segmented,
  dimensionLabel,
  formatPercent,
  percentDelta,
} from './finance/shared';

type FinanceTab = 'overview' | 'margins' | 'tools' | 'reports' | 'settings';
type DrillTarget = 'all' | 'loss' | 'refunded' | 'cancelled';

const PERIOD_OPTIONS: Array<{ value: string; labelKey: string }> = [
  { value: 'today', labelKey: 'finance.period.today' },
  { value: '7', labelKey: 'finance.period.days7' },
  { value: '30', labelKey: 'finance.period.days30' },
  { value: '90', labelKey: 'finance.period.days90' },
];

type KpiCard = {
  label: string;
  value: string;
  delta: number | null;
  drill: DrillTarget;
  hint?: string;
  primary?: boolean;
  negative?: boolean;
};

function KpiGrid({ cards, onDrill }: { cards: KpiCard[]; onDrill: (target: DrillTarget) => void }) {
  const { t } = useTranslation();
  const renderCard = (card: KpiCard) => (
    <button key={card.label} type="button" onClick={() => onDrill(card.drill)}
      className="min-w-0 rounded-card border border-border-subtle bg-surface p-4 text-left shadow-1 transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-(--motion-button) hover:-translate-y-0.5 hover:border-emerald-600/50 hover:shadow-2 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 motion-reduce:transition-none motion-reduce:hover:translate-y-0">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <span className="text-small text-ink-muted">{card.label}</span>
        <DeltaTag value={card.delta} />
      </div>
      <p className={cn('mt-3 break-words font-heading text-metric font-bold tabular-nums', card.negative ? 'text-lumex-error-text' : 'text-ink')}>{card.value}</p>
      {card.hint && <p className="mt-2 text-caption text-ink-muted">{card.hint}</p>}
    </button>
  );
  return (
    <div className="space-y-5">
      <section aria-label={t('adminWorkspace.financialSummary')} className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {cards.filter((card) => card.primary).map(renderCard)}
      </section>
      <details className="group rounded-card border border-border-subtle bg-surface p-4">
        <summary className="min-h-11 cursor-pointer content-center text-small font-semibold text-ink">{t('adminWorkspace.financialDetails')}</summary>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {cards.filter((card) => !card.primary).map(renderCard)}
        </div>
      </details>
    </div>
  );
}

function DailyChart({ points }: { points: FinanceDailyPoint[] }) {
  const { t } = useTranslation();
  const lang = useUiStore((state) => state.lang) as Locale;
  const reducedMotion = useLumexReducedMotion();
  if (!points.length || points.every((point) => point.revenue === 0 && point.contribution === 0)) {
    return <EmptyMessage>{t('finance.orders.empty')}</EmptyMessage>;
  }
  return (
    <div className="min-w-0 space-y-3">
      <div className="h-72 w-full" role="img" aria-label={t('finance.chart.title')}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={points} accessibilityLayer margin={{ top: 12, right: 12, bottom: 8, left: 0 }}>
            <CartesianGrid vertical={false} stroke={CHART_COLORS.borderSubtle} strokeDasharray="3 3" />
            <XAxis dataKey="date" tickFormatter={(value: string) => formatShortDate(value, lang)} tick={{ fill: CHART_COLORS.inkMuted, fontSize: 12 }} tickLine={false} axisLine={false} minTickGap={32} />
            <YAxis width={66} domain={[(min: number) => Math.min(0, min), (max: number) => Math.max(0, max)]} tickFormatter={(value: number) => new Intl.NumberFormat(lang === 'ru' ? 'ru-RU' : 'hy-AM', { notation: 'compact' }).format(value)} tick={{ fill: CHART_COLORS.inkMuted, fontSize: 12 }} tickLine={false} axisLine={false} />
            <ReferenceLine y={0} stroke={CHART_COLORS.inkMuted} />
            <Tooltip labelFormatter={(value) => formatShortDate(String(value), lang)} formatter={(value) => formatAmd(Number(value))} contentStyle={CHART_TOOLTIP_STYLE} />
            <Bar dataKey="revenue" name={t('finance.chart.revenue')} fill={CHART_COLORS.emerald100} maxBarSize={28} isAnimationActive={!reducedMotion} animationDuration={200} />
            <Line dataKey="contribution" name={t('finance.chart.contribution')} stroke={CHART_COLORS.emerald700} strokeWidth={2} dot={points.length === 1} isAnimationActive={!reducedMotion} animationDuration={200} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <div className="flex flex-wrap items-center gap-4 text-caption text-ink-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-full bg-emerald-200" aria-hidden="true" />
          {t('finance.chart.revenue')}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-4 rounded-full bg-emerald-700" aria-hidden="true" />
          {t('finance.chart.contribution')}
        </span>
      </div>
    </div>
  );
}

function AlertList({
  title,
  rows,
  lang,
  emptyText,
  hrefKind,
}: {
  title: string;
  rows: FinanceReport['alerts']['lossProducts'];
  lang: Locale;
  emptyText: string;
  hrefKind: 'product' | 'order';
}) {
  return (
    <div className="min-w-0 space-y-2">
      <h4 className="text-small font-bold text-ink">{title}</h4>
      {rows.length === 0 ? (
        <p className="text-caption text-ink-muted">{emptyText}</p>
      ) : (
        <ul className="divide-y divide-border-subtle rounded-control border border-border-subtle">
          {rows.slice(0, 6).map((row) => {
            const href =
              hrefKind === 'product' && row.productId
                ? `/admin/products/${row.productId}/edit`
                : hrefKind === 'order'
                  ? `/admin/orders/${row.key}`
                  : null;
            const label =
              hrefKind === 'order' ? row.key : dimensionLabel(row, lang);
            return (
              <li key={row.key} className="flex items-center justify-between gap-3 px-3 py-2">
                {href ? (
                  <Link
                    to={href}
                    className="min-w-0 truncate text-small text-ink underline-offset-2 hover:text-emerald-800 hover:underline"
                  >
                    {label}
                  </Link>
                ) : (
                  <span className="min-w-0 truncate text-small text-ink">{label}</span>
                )}
                <span className="shrink-0 text-caption font-semibold tabular-nums text-ink-muted">
                  {formatAmd(row.contribution)}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function OrdersTable({
  report,
  lang,
  filter,
  onFilterChange,
}: {
  report: FinanceReport;
  lang: Locale;
  filter: 'all' | 'loss';
  onFilterChange: (next: 'all' | 'loss') => void;
}) {
  const { t } = useTranslation();
  const rows = useMemo(
    () => (filter === 'loss' ? report.orders.filter((row) => row.profitStatus === 'loss') : report.orders),
    [report.orders, filter],
  );
  const total = (pick: (row: FinanceReport['orders'][number]) => number) =>
    rows.reduce((sum, row) => sum + pick(row), 0);

  return (
    <SectionCard
      id="finance-orders"
      title={t('finance.orders.title')}
      hint={t('finance.orders.drillHint')}
      actions={
        <Segmented
          ariaLabel={t('finance.orders.title')}
          value={filter}
          onChange={(next) => onFilterChange(next)}
          options={[
            { value: 'all', label: t('finance.orders.all') },
            { value: 'loss', label: t('finance.orders.loss') },
          ]}
        />
      }
    >
      {rows.length === 0 ? (
        <EmptyMessage>{t('finance.orders.empty')}</EmptyMessage>
      ) : (
        <>
          <div className="space-y-2 lg:hidden">
            {rows.map((row) => (
              <Link
                key={row.id}
                to={`/admin/orders/${row.id}`}
                className="block rounded-control border border-border-subtle bg-surface p-3 transition-colors hover:border-emerald-600/50"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-caption font-semibold text-ink">{row.id}</span>
                  <ProfitPill status={row.profitStatus} />
                </div>
                <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-caption">
                  <span className="text-ink-muted">{t('finance.reports.pnl.revenue')}</span>
                  <span className="text-right tabular-nums text-ink">{formatAmd(row.revenue)}</span>
                  <span className="text-ink-muted">{t('finance.kpi.contribution')}</span>
                  <span className="text-right tabular-nums text-ink">{formatAmd(row.contribution)}</span>
                  <span className="text-ink-muted">{t('finance.kpi.netProfit')}</span>
                  <span className="text-right tabular-nums font-semibold text-ink">
                    {formatAmd(row.netProfit)}
                  </span>
                </div>
                <p className="mt-1 text-micro text-ink-muted">
                  {formatShortDate(row.createdAt, lang)}
                </p>
              </Link>
            ))}
          </div>

          <div className="hidden overflow-x-auto lg:block">
            <table className="w-full min-w-[900px] border-collapse text-left text-small">
              <thead className="border-y border-border-subtle bg-surface-muted text-caption font-semibold text-ink-muted">
                <tr>
                  <th scope="col" className="px-3 py-2">{t('admin.orders.columns.id')}</th>
                  <th scope="col" className="px-3 py-2">{t('finance.margins.status')}</th>
                  <th scope="col" className="px-3 py-2 text-right">{t('finance.reports.pnl.revenue')}</th>
                  <th scope="col" className="px-3 py-2 text-right">{t('finance.reports.pnl.cogs')}</th>
                  <th scope="col" className="px-3 py-2 text-right">{t('finance.kpi.shippingPaid')}</th>
                  <th scope="col" className="px-3 py-2 text-right">{t('finance.kpi.contribution')}</th>
                  <th scope="col" className="px-3 py-2 text-right">{t('finance.kpi.netProfit')}</th>
                  <th scope="col" className="px-3 py-2 text-right">{t('finance.margins.contribution')}</th>
                  <th scope="col" className="px-3 py-2 text-right">{t('finance.orders.open')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {rows.map((row) => (
                  <tr key={row.id} className="transition-colors hover:bg-emerald-50/45">
                    <td className="px-3 py-2">
                      <Link
                        to={`/admin/orders/${row.id}`}
                        className="font-mono text-caption font-semibold text-ink underline-offset-2 hover:text-emerald-800 hover:underline"
                      >
                        {row.id}
                      </Link>
                      <p className="text-micro text-ink-muted">
                        {formatShortDate(row.createdAt, lang)}
                      </p>
                    </td>
                    <td className="px-3 py-2">
                      <ProfitPill status={row.profitStatus} />
                      {row.costEstimated && (
                        <p className="mt-1 text-micro text-ink-muted">{t('finance.estimated')}</p>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-ink">{formatAmd(row.revenue)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-ink-muted">{formatAmd(row.cogs)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-ink-muted">{formatAmd(row.shippingCost)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-ink">{formatAmd(row.contribution)}</td>
                    <td className="px-3 py-2 text-right tabular-nums font-semibold text-ink">{formatAmd(row.netProfit)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-ink-muted">
                      {formatPercent(row.contributionPercent)}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <Link
                        to={`/admin/orders/${row.id}`}
                        className="text-caption font-semibold text-emerald-800 hover:underline"
                      >
                        {t('finance.orders.open')}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-border-strong bg-surface-muted/70 font-semibold">
                  <td className="px-3 py-2 text-ink" colSpan={2}>
                    {t('finance.reports.pnl.total')}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-ink">{formatAmd(total((row) => row.revenue))}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-ink">{formatAmd(total((row) => row.cogs))}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-ink">{formatAmd(total((row) => row.shippingCost))}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-ink">{formatAmd(total((row) => row.contribution))}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-ink">{formatAmd(total((row) => row.netProfit))}</td>
                  <td className="px-3 py-2" colSpan={2} />
                </tr>
              </tfoot>
            </table>
          </div>
        </>
      )}
    </SectionCard>
  );
}

function DimensionPanel({ report, lang }: { report: FinanceReport; lang: Locale }) {
  const { t } = useTranslation();
  const [kind, setKind] = useState<FinanceDimensionKind>('product');
  const options = financeDimensionsForDisplay();
  const rows = report.dimensions[kind] ?? [];
  return (
    <SectionCard
      title={t('finance.margins.title')}
      hint={t('finance.margins.hint')}
      actions={
        <Segmented
          ariaLabel={t('finance.margins.title')}
          value={kind}
          onChange={(next) => setKind(next)}
          options={options.map((option) => ({
            value: option.kind,
            label: t(option.labelKey),
          }))}
        />
      }
    >
      {rows.length === 0 ? (
        <EmptyMessage>{t('finance.margins.empty')}</EmptyMessage>
      ) : (
        <div role="region" aria-label={t('adminWorkspace.tableRegion')} tabIndex={0} className="overflow-x-auto overscroll-contain">
          <table className="w-full min-w-[720px] border-collapse text-left text-small">
            <thead className="border-y border-border-subtle bg-surface-muted text-caption font-semibold text-ink-muted">
              <tr>
                <th scope="col" className="px-3 py-2">{t('finance.margins.label')}</th>
                <th scope="col" className="px-3 py-2 text-right">{t('finance.margins.orders')}</th>
                <th scope="col" className="px-3 py-2 text-right">{t('finance.margins.units')}</th>
                <th scope="col" className="px-3 py-2 text-right">{t('finance.margins.revenue')}</th>
                <th scope="col" className="px-3 py-2 text-right">{t('finance.margins.grossMargin')}</th>
                <th scope="col" className="px-3 py-2 text-right">{t('finance.margins.contribution')}</th>
                <th scope="col" className="px-3 py-2">{t('finance.margins.status')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {rows.map((row) => (
                <tr key={row.key}>
                  <td className="px-3 py-2">
                    {row.productId ? (
                      <Link
                        to={`/admin/products/${row.productId}/edit`}
                        className="font-semibold text-ink underline-offset-2 hover:text-emerald-800 hover:underline"
                      >
                        {dimensionLabel(row, lang)}
                      </Link>
                    ) : (
                      <span className="font-semibold text-ink">{dimensionLabel(row, lang)}</span>
                    )}
                    {row.cogs === 0 && (
                      <p className="text-micro text-ink-muted">{t('finance.margins.noCost')}</p>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-ink-muted">{formatNumber(row.orders)}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-ink-muted">{formatNumber(row.units)}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-ink">{formatAmd(row.revenue)}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-ink-muted">
                    {formatPercent(row.grossMarginPercent)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-ink">{formatAmd(row.contribution)}</td>
                  <td className="px-3 py-2">
                    <ProfitPill status={row.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </SectionCard>
  );
}

export function FinancePage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const lang = useUiStore((state) => state.lang) as Locale;
  const prefersReduced = useLumexReducedMotion();
  const [period, setPeriod] = useState<AdminStatsPeriod>(30);
  const [customOpen, setCustomOpen] = useState(false);
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [searchParams] = useSearchParams();
  const [tab, setTab] = useState<FinanceTab>(() => {
    const raw = searchParams.get('tab');
    return raw === 'margins' || raw === 'tools' || raw === 'reports' || raw === 'settings'
      ? raw
      : 'overview';
  });
  const [orderFilter, setOrderFilter] = useState<'all' | 'loss'>('all');
  const financeQuery = useAdminFinance(period);

  const report = financeQuery.data;
  const periodMode = typeof period === 'object' ? 'custom' : String(period);

  const drill = (target: DrillTarget) => {
    if (target === 'refunded') {
      navigate('/admin/orders?status=returned');
      return;
    }
    if (target === 'cancelled') {
      navigate('/admin/orders?status=cancelled');
      return;
    }
    setTab('overview');
    setOrderFilter(target === 'loss' ? 'loss' : 'all');
    window.requestAnimationFrame(() => {
      document
        .getElementById('finance-orders')
        ?.scrollIntoView({ behavior: prefersReduced ? 'auto' : 'smooth', block: 'start' });
    });
  };

  const applyCustom = () => {
    if (!customFrom || !customTo) return;
    setPeriod({ from: customFrom, to: customTo });
    setCustomOpen(false);
  };

  const headerActions = (
    <div className="flex flex-col items-stretch gap-2 sm:items-end">
      <div className="flex flex-wrap items-center gap-2">
        <Segmented
          ariaLabel={t('finance.period.label')}
          value={periodMode}
          onChange={(next) => {
            if (next === 'today') setPeriod('today');
            else setPeriod(Number(next) as 7 | 30 | 90);
          }}
          options={PERIOD_OPTIONS.map((option) => ({
            value: option.value,
            label: t(option.labelKey),
          }))}
        />
        <Button
          variant={customOpen ? 'default' : 'secondary'}
          size="sm"
          onClick={() => setCustomOpen((open) => !open)}
        >
          {t('finance.period.custom')}
        </Button>
      </div>
      <CollapseRegion open={customOpen}>
        <div className="flex flex-wrap items-end gap-2 rounded-control border border-border-subtle bg-surface p-2 shadow-1">
          <div className="space-y-1">
            <label htmlFor="finance-from" className="block text-micro text-ink-muted">
              {t('finance.period.from')}
            </label>
            <input
              id="finance-from"
              type="date"
              value={customFrom}
              onChange={(event) => setCustomFrom(event.target.value)}
              className="h-11 min-h-11 rounded-control border border-border-strong bg-surface px-2 text-base text-ink md:text-small"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="finance-to" className="block text-micro text-ink-muted">
              {t('finance.period.to')}
            </label>
            <input
              id="finance-to"
              type="date"
              value={customTo}
              onChange={(event) => setCustomTo(event.target.value)}
              className="h-11 min-h-11 rounded-control border border-border-strong bg-surface px-2 text-base text-ink md:text-small"
            />
          </div>
          <Button size="sm" onClick={applyCustom} disabled={!customFrom || !customTo}>
            {t('finance.period.apply')}
          </Button>
        </div>
      </CollapseRegion>
    </div>
  );

  const body = financeQuery.isError ? (
    <ErrorState
      title={t('finance.common.error')}
      onRetry={() => void financeQuery.refetch()}
    />
  ) : financeQuery.isLoading || !report ? (
    <div className="space-y-4">
      <Skeleton className="h-20 rounded-card" />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 8 }).map((_, index) => (
          <Skeleton key={index} className="h-24 rounded-card" />
        ))}
      </div>
      <Skeleton className="h-72 rounded-card" />
    </div>
  ) : (
    <div className={cn('space-y-6 transition-opacity duration-(--motion-standard) motion-reduce:transition-none', financeQuery.isFetching && 'opacity-75')}>
      <InlineProgressTrack active={Boolean(financeQuery.isFetching && !financeQuery.isLoading)} />
      <div className="flex items-start gap-3 rounded-card border border-border-subtle bg-surface-muted/60 p-4">
        <Info className="mt-0.5 size-5 shrink-0 text-emerald-700" aria-hidden="true" />
        <div className="min-w-0 space-y-1">
          <p className="text-small font-bold text-ink">{t('finance.disclaimer.title')}</p>
          <p className="text-caption text-ink-muted">{t('finance.disclaimer.body')}</p>
          <p className="text-caption text-ink-muted">{t('finance.disclaimer.tax')}</p>
        </div>
      </div>

      <Segmented
        ariaLabel={t('finance.title')}
        value={tab}
        onChange={(next) => setTab(next)}
        options={[
          { value: 'overview', label: t('finance.tabs.overview') },
          { value: 'margins', label: t('finance.tabs.margins') },
          { value: 'tools', label: t('finance.tabs.tools') },
          { value: 'reports', label: t('finance.tabs.reports') },
          { value: 'settings', label: t('finance.tabs.settings') },
        ]}
      />

      {tab === 'overview' && (
        <div className="space-y-6">
          <KpiGrid onDrill={drill} cards={[
              {
                label: t('finance.kpi.grossRevenue'),
                value: formatAmd(report.current.grossRevenue),
                delta: percentDelta(report.current.grossRevenue, report.previous.grossRevenue),
                drill: 'all' as DrillTarget,
                hint: undefined,
              },
              {
                primary: true,
                label: t('finance.kpi.netRevenue'),
                value: formatAmd(report.current.netRevenue),
                delta: percentDelta(report.current.netRevenue, report.previous.netRevenue),
                drill: 'all' as DrillTarget,
                hint: undefined,
              },
              {
                label: t('finance.kpi.vat'),
                value: formatAmd(report.current.taxAmount),
                delta: null,
                drill: 'all' as DrillTarget,
                hint: undefined,
              },
              {
                primary: true,
                label: t('finance.kpi.cogs'),
                value: formatAmd(report.current.cogs),
                delta: percentDelta(report.current.cogs, report.previous.cogs),
                drill: 'all' as DrillTarget,
                hint: undefined,
              },
              {
                label: t('finance.kpi.grossMargin'),
                value: formatPercent(report.current.grossMarginPercent),
                delta: null,
                drill: 'all' as DrillTarget,
                hint: formatAmd(report.current.grossMargin),
              },
              {
                primary: true,
                negative: report.current.contribution < 0,
                label: t('finance.kpi.contribution'),
                value: formatAmd(report.current.contribution),
                delta: percentDelta(report.current.contribution, report.previous.contribution),
                drill: 'all' as DrillTarget,
                hint: formatPercent(report.current.contributionMarginPercent),
              },
              {
                primary: true,
                negative: report.current.netProfit < 0,
                label: t('finance.kpi.netProfit'),
                value: formatAmd(report.current.netProfit),
                delta: percentDelta(report.current.netProfit, report.previous.netProfit),
                drill: 'all' as DrillTarget,
                hint: formatPercent(report.current.netMarginPercent),
              },
              {
                label: t('finance.kpi.orders'),
                value: formatNumber(report.current.orders),
                delta: percentDelta(report.current.orders, report.previous.orders),
                drill: 'all' as DrillTarget,
                hint: undefined,
              },
              {
                label: t('finance.kpi.aov'),
                value: formatAmd(report.current.aov),
                delta: percentDelta(report.current.aov, report.previous.aov),
                drill: 'all' as DrillTarget,
                hint: undefined,
              },
              {
                label: t('finance.kpi.costPerOrder'),
                value: formatAmd(report.current.costPerOrder),
                delta: null,
                drill: 'all' as DrillTarget,
                hint: undefined,
              },
              {
                label: t('finance.kpi.refunds'),
                value: formatAmd(report.current.refunds),
                delta: null,
                drill: 'refunded' as DrillTarget,
                hint: `${report.current.refundedOrders} ${t('finance.ordersCount')}`,
              },
              {
                label: t('finance.kpi.cancellationRate'),
                value: formatPercent(report.current.cancellationRate),
                delta: null,
                drill: 'cancelled' as DrillTarget,
                hint: `${report.current.cancelledOrders} ${t('finance.ordersCount')}`,
              },
              {
                label: t('finance.kpi.breakEven'),
                value: formatNumber(report.current.breakEvenOrders),
                delta: null,
                drill: 'all' as DrillTarget,
                hint: t('finance.kpi.breakEvenHint'),
              },
              {
                label: t('finance.kpi.runRate'),
                value: formatAmd(report.current.runRateRevenue),
                delta: null,
                drill: 'all' as DrillTarget,
                hint: t('finance.kpi.runRateHint'),
              },
              {
                label: t('finance.kpi.fixedCosts'),
                value: formatAmd(report.current.fixedCosts),
                delta: null,
                drill: 'all' as DrillTarget,
                hint: formatAmd(report.current.fixedCostsMonthly),
              },
              {
                label: t('finance.kpi.ads'),
                value: formatAmd(report.current.adCost),
                delta: null,
                drill: 'all' as DrillTarget,
                hint: undefined,
              },
            ]} />

          <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
            <SectionCard
              className="xl:col-span-2"
              title={t('finance.chart.title')}
              hint={t('finance.chart.hint')}
            >
              {report.chart.length === 0 ? (
                <EmptyMessage>{t('finance.orders.empty')}</EmptyMessage>
              ) : (
                <DailyChart points={report.chart} />
              )}
            </SectionCard>
            <SectionCard title={t('finance.alerts.lossOrders')}>
              <ul className="divide-y divide-border-subtle">
                {report.alerts.lossOrders.length === 0 ? (
                  <li className="py-4 text-center text-small text-ink-muted">
                    {t('finance.alerts.empty')}
                  </li>
                ) : (
                  report.alerts.lossOrders.slice(0, 6).map((row) => (
                    <li key={row.key} className="flex items-center justify-between gap-3 py-2">
                      <Link
                        to={`/admin/orders/${row.key}`}
                        className="min-w-0 truncate font-mono text-caption font-semibold text-ink hover:text-emerald-800 hover:underline"
                      >
                        {row.key}
                      </Link>
                      <span className="shrink-0 text-caption font-semibold tabular-nums text-lumex-error-text">
                        {formatAmd(row.value)}
                      </span>
                    </li>
                  ))
                )}
              </ul>
            </SectionCard>
          </div>

          <OrdersTable
            report={report}
            lang={lang}
            filter={orderFilter}
            onFilterChange={setOrderFilter}
          />
        </div>
      )}

      {tab === 'margins' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <AlertList
              title={t('finance.alerts.lossProducts')}
              rows={report.alerts.lossProducts}
              lang={lang}
              emptyText={t('finance.alerts.empty')}
              hrefKind="product"
            />
            <AlertList
              title={t('finance.alerts.belowTarget')}
              rows={report.alerts.belowTargetProducts}
              lang={lang}
              emptyText={t('finance.alerts.empty')}
              hrefKind="product"
            />
            <AlertList
              title={t('finance.alerts.shippingOverGross')}
              rows={report.alerts.shippingOverGross}
              lang={lang}
              emptyText={t('finance.alerts.empty')}
              hrefKind="product"
            />
            <AlertList
              title={t('finance.alerts.bestContribution')}
              rows={report.alerts.bestContributionProducts}
              lang={lang}
              emptyText={t('finance.alerts.empty')}
              hrefKind="product"
            />
          </div>
          <DimensionPanel report={report} lang={lang} />
        </div>
      )}

      {tab === 'tools' && <FinanceTools report={report} period={period} />}
      {tab === 'reports' && <FinanceReports report={report} lang={lang} />}
      {tab === 'settings' && <FinanceSettingsPanel settings={report.settings} lang={lang} />}
    </div>
  );

  return (
    <AdminPage
      title={t('finance.title')}
      subtitle={t('finance.subtitle')}
      actions={headerActions}
    >
      {body}
    </AdminPage>
  );
}
