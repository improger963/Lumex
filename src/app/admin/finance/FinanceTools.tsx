import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ErrorState } from '../../../components/common/ErrorState';
import { CHART_COLORS } from '../../../lib/chartTheme';
import { useLumexReducedMotion } from '../../../lib/motion';
import { useCategories } from '../../../hooks/useCategories';
import { useFinanceSimulator } from '../../../features/admin';
import { cn, formatAmd, formatNumber, getLocalized } from '../../../lib/utils';
import { useUiStore } from '../../../store/uiStore';
import type {
  AdminStatsPeriod,
  FinancePriceBandKey,
  FinanceReport,
  Locale,
} from '../../../services/types';
import {
  EmptyMessage,
  FormField,
  NumberField,
  SectionCard,
  Segmented,
  formatPercent,
} from './shared';

const BANDS: FinancePriceBandKey[] = ['lt1k', '1to5k', '5to10k', '10to20k', '20to50k', 'gt50k'];

function SimulatorPanel({ period }: { period: AdminStatsPeriod }) {
  const { t } = useTranslation();
  const lang = useUiStore((state) => state.lang) as Locale;
  const [scope, setScope] = useState<'all' | 'category' | 'band'>('all');
  const [categoryId, setCategoryId] = useState('');
  const [band, setBand] = useState<FinancePriceBandKey>('lt1k');
  const [delta, setDelta] = useState(10);
  const categoriesQuery = useCategories();
  const categories = categoriesQuery.data ?? [];
  const input = {
    scope,
    markupDeltaPercent: delta,
    ...(scope === 'category' && categoryId ? { categoryId } : {}),
    ...(scope === 'band' ? { band } : {}),
  };
  const enabled =
    delta !== 0 && (scope !== 'category' || categoryId.length > 0);
  const simulationQuery = useFinanceSimulator(period, input);
  const result = simulationQuery.data;

  return (
    <SectionCard
      title={t('finance.tools.simulator.title')}
      hint={t('finance.tools.simulator.hint')}
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-end gap-4">
          <FormField label={t('finance.tools.simulator.scope')}>
            <Segmented
              ariaLabel={t('finance.tools.simulator.scope')}
              value={scope}
              onChange={(next) => setScope(next)}
              options={[
                { value: 'all', label: t('finance.tools.simulator.scopeAll') },
                { value: 'category', label: t('finance.tools.simulator.scopeCategory') },
                { value: 'band', label: t('finance.tools.simulator.scopeBand') },
              ]}
            />
          </FormField>
          {scope === 'category' && (
            <FormField id="finance-sim-category" label={t('finance.tools.simulator.category')}>
              <select
                id="finance-sim-category"
                value={categoryId}
                onChange={(event) => setCategoryId(event.target.value)}
                className="h-11 min-h-11 w-full min-w-40 rounded-control border border-border-strong bg-surface px-3 text-base text-ink shadow-1 focus-visible:border-emerald-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/25 md:text-small"
              >
                <option value="">{t('finance.common.none')}</option>
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {getLocalized(category.name, lang)}
                  </option>
                ))}
              </select>
            </FormField>
          )}
          {scope === 'band' && (
            <FormField id="finance-sim-band" label={t('finance.tools.simulator.band')}>
              <select
                id="finance-sim-band"
                value={band}
                onChange={(event) => setBand(event.target.value as FinancePriceBandKey)}
                className="h-11 min-h-11 w-full min-w-40 rounded-control border border-border-strong bg-surface px-3 text-base text-ink shadow-1 focus-visible:border-emerald-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/25 md:text-small"
              >
                {BANDS.map((key) => (
                  <option key={key} value={key}>
                    {t(`finance.band.${key}`)}
                  </option>
                ))}
              </select>
            </FormField>
          )}
          <div className="w-full max-w-44">
            <NumberField
              id="finance-sim-delta"
              label={t('finance.tools.simulator.delta')}
              value={delta}
              min={-90}
              max={200}
              step={5}
              suffix="%"
              onChange={setDelta}
            />
          </div>
        </div>

        {!enabled ? (
          <EmptyMessage>{t('finance.tools.simulator.hint')}</EmptyMessage>
        ) : simulationQuery.isError ? (
          <ErrorState onRetry={() => void simulationQuery.refetch()} />
        ) : simulationQuery.isFetching ? (
          <p className="py-6 text-center text-small text-ink-muted">
            {t('finance.common.loading')}
          </p>
        ) : !result ? (
          <EmptyMessage>{t('finance.common.noData')}</EmptyMessage>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[
              {
                label: t('finance.tools.simulator.affectedProducts'),
                value: formatNumber(result.affectedProducts),
              },
              {
                label: t('finance.tools.simulator.affectedLines'),
                value: formatNumber(result.affectedLines),
              },
              {
                label: t('finance.tools.simulator.projectedRevenue'),
                value: formatAmd(result.projectedRevenue),
              },
              {
                label: t('finance.tools.simulator.revenueDelta'),
                value: formatAmd(result.revenueDelta),
              },
              {
                label: t('finance.tools.simulator.projectedContribution'),
                value: formatAmd(result.projectedContribution),
              },
              {
                label: t('finance.tools.simulator.contributionDelta'),
                value: formatAmd(result.contributionDelta),
              },
              {
                label: t('finance.tools.simulator.currentMargin'),
                value: formatPercent(result.currentNetMarginPercent),
              },
              {
                label: t('finance.tools.simulator.projectedMargin'),
                value: formatPercent(result.projectedNetMarginPercent),
              },
              {
                label: t('finance.tools.simulator.breakEvenBefore'),
                value: formatNumber(result.currentBreakEvenOrders),
              },
              {
                label: t('finance.tools.simulator.breakEvenAfter'),
                value: formatNumber(result.projectedBreakEvenOrders),
              },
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
        )}
      </div>
    </SectionCard>
  );
}

function FreeShippingPanel({ report }: { report: FinanceReport }) {
  const { t } = useTranslation();
  const curve = report.freeShipping.curve;
  const reducedMotion = useLumexReducedMotion();
  return (
    <SectionCard
      title={t('finance.tools.freeShipping.title')}
      hint={t('finance.tools.freeShipping.hint')}
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-control border border-border-subtle bg-surface-muted/60 p-3">
            <p className="text-caption text-ink-muted">{t('finance.tools.freeShipping.current')}</p>
            <p className="mt-2 break-words font-heading text-metric font-bold tabular-nums text-ink">
              {formatAmd(report.freeShipping.currentThreshold)}
            </p>
          </div>
          <div className="rounded-control border border-emerald-200 bg-emerald-50 p-3">
            <p className="text-caption text-emerald-800">
              {t('finance.tools.freeShipping.recommended')}
            </p>
            <p className="mt-1 font-sans text-small font-bold tabular-nums text-emerald-900">
              {formatAmd(report.freeShipping.recommendedThreshold)}
            </p>
          </div>
        </div>

        {curve.length > 0 ? (
          <div className="h-64 w-full" aria-label={t('finance.tools.freeShipping.title')}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={curve} accessibilityLayer margin={{ top: 12, right: 12, bottom: 8, left: 0 }}>
                <CartesianGrid vertical={false} stroke={CHART_COLORS.borderSubtle} strokeDasharray="3 3" />
                <XAxis dataKey="threshold" tickFormatter={(value: number) => formatAmd(value)} tick={{ fill: CHART_COLORS.inkMuted, fontSize: 12 }} tickLine={false} axisLine={false} minTickGap={36} />
                <YAxis width={56} domain={[0, 'auto']} tickFormatter={(value: number) => formatPercent(value)} tick={{ fill: CHART_COLORS.inkMuted, fontSize: 12 }} tickLine={false} axisLine={false} />
                <Tooltip labelFormatter={(value) => formatAmd(Number(value))} formatter={(value) => formatPercent(Number(value))} contentStyle={{ background: CHART_COLORS.surface, borderColor: CHART_COLORS.borderSubtle, borderRadius: 12 }} />
                <Line dataKey="requiredUpliftPercent" name={t('finance.tools.freeShipping.requiredUplift')} stroke={CHART_COLORS.emerald700} strokeWidth={2} dot={false} isAnimationActive={!reducedMotion} animationDuration={200} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        ) : <EmptyMessage>{t('finance.common.noData')}</EmptyMessage>}

        <div role="region" aria-label={t('adminWorkspace.tableRegion')} tabIndex={0} className="overflow-x-auto overscroll-contain">
          <table className="w-full min-w-[640px] border-collapse text-left text-small">
            <thead className="border-y border-border-subtle bg-surface-muted text-caption font-semibold text-ink-muted">
              <tr>
                <th scope="col" className="px-3 py-2">{t('finance.tools.freeShipping.threshold')}</th>
                <th scope="col" className="px-3 py-2 text-right">{t('finance.tools.freeShipping.affectedOrders')}</th>
                <th scope="col" className="px-3 py-2 text-right">{t('finance.tools.freeShipping.affectedShare')}</th>
                <th scope="col" className="px-3 py-2 text-right">{t('finance.tools.freeShipping.lostRevenue')}</th>
                <th scope="col" className="px-3 py-2 text-right">{t('finance.tools.freeShipping.requiredUplift')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {curve.map((point) => (
                <tr
                  key={point.threshold}
                  className={cn(
                    point.threshold === report.freeShipping.recommendedThreshold &&
                      'bg-emerald-50/70',
                  )}
                >
                  <td className="px-3 py-2 font-semibold tabular-nums text-ink">
                    {formatAmd(point.threshold)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-ink-muted">
                    {formatNumber(point.affectedOrders)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-ink-muted">
                    {formatPercent(point.affectedShare)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-ink-muted">
                    {formatAmd(point.lostShippingRevenue)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-ink">
                    {formatPercent(point.requiredUpliftPercent)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <p className="text-caption text-ink-muted">{t('finance.tools.freeShipping.assumption')}</p>
      </div>
    </SectionCard>
  );
}

function BundlesPanel({ report }: { report: FinanceReport }) {
  const { t } = useTranslation();
  const lang = useUiStore((state) => state.lang) as Locale;
  return (
    <SectionCard
      title={t('finance.tools.bundles.title')}
      hint={t('finance.tools.bundles.hint')}
    >
      {report.bundles.length === 0 ? (
        <EmptyMessage>{t('finance.tools.bundles.empty')}</EmptyMessage>
      ) : (
        <div role="region" aria-label={t('adminWorkspace.tableRegion')} tabIndex={0} className="overflow-x-auto overscroll-contain">
          <table className="w-full min-w-[640px] border-collapse text-left text-small">
            <thead className="border-y border-border-subtle bg-surface-muted text-caption font-semibold text-ink-muted">
              <tr>
                <th scope="col" className="px-3 py-2">{t('finance.tools.bundles.product')}</th>
                <th scope="col" className="px-3 py-2 text-right">{t('finance.tools.bundles.units')}</th>
                <th scope="col" className="px-3 py-2">{t('finance.tools.bundles.paired')}</th>
                <th scope="col" className="px-3 py-2 text-right">{t('finance.tools.bundles.pairCount')}</th>
                <th scope="col" className="px-3 py-2 text-right">{t('finance.tools.bundles.tier')}</th>
                <th scope="col" className="px-3 py-2 text-right">{t('finance.tools.bundles.discount')}</th>
                <th scope="col" className="px-3 py-2 text-right">{t('finance.tools.bundles.aovLift')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {report.bundles.map((bundle) => (
                <tr key={`${bundle.productId}-${bundle.pairedProductId ?? 'solo'}`}>
                  <td className="px-3 py-2">
                    <Link
                      to={`/admin/products/${bundle.productId}/edit`}
                      className="font-semibold text-ink underline-offset-2 hover:text-emerald-800 hover:underline"
                    >
                      {getLocalized(bundle.name, lang)}
                    </Link>
                    <p className="text-caption text-ink-muted tabular-nums">
                      {formatAmd(bundle.price)}
                    </p>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-ink-muted">
                    {formatNumber(bundle.units)}
                  </td>
                  <td className="px-3 py-2 text-ink-muted">
                    {bundle.pairedName ? getLocalized(bundle.pairedName, lang) : '—'}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-ink-muted">
                    {formatNumber(bundle.pairCount)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-ink-muted">
                    ×{bundle.suggestedTier}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-ink-muted">
                    {formatPercent(bundle.suggestedDiscountPercent)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums font-semibold text-emerald-800">
                    {formatAmd(bundle.projectedAovLift)}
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

export function FinanceTools({
  report,
  period,
}: {
  report: FinanceReport;
  period: AdminStatsPeriod;
}) {
  const { t } = useTranslation();
  return (
    <div className="space-y-6">
      <p className="rounded-control border border-emerald-200 bg-emerald-50 px-4 py-3 text-small text-emerald-900">{t('adminWorkspace.estimates')}</p>
      <SimulatorPanel period={period} />
      <FreeShippingPanel report={report} />
      <BundlesPanel report={report} />
    </div>
  );
}
