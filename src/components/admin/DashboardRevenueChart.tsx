import { useTranslation } from 'react-i18next';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CHART_COLORS } from '../../lib/chartTheme';
import { formatAmd, formatShortDate } from '../../lib/utils';
import { useUiStore } from '../../store/uiStore';
import { ChartNoAxesCombined } from 'lucide-react';

type DashboardRevenueChartProps = {
  data: { date: string; revenue: number; orders: number }[];
  prefersReducedMotion: boolean;
};

export default function DashboardRevenueChart({
  data,
  prefersReducedMotion,
}: DashboardRevenueChartProps) {
  const { t } = useTranslation();
  const lang = useUiStore((state) => state.lang);

  if (!data.length || data.every((point) => point.orders === 0 && point.revenue === 0)) {
    return <div className="flex h-[280px] flex-col items-center justify-center gap-3 text-small text-ink-muted"><ChartNoAxesCombined className="size-8" strokeWidth={1.5} aria-hidden="true" />{t('admin.common.noResults')}</div>;
  }

  const totalRevenue = data.reduce((sum, pt) => sum + pt.revenue, 0);
  const totalOrders = data.reduce((sum, pt) => sum + pt.orders, 0);

  return (
    <div
      className="space-y-3"
      role="region"
      aria-label={t('admin.dashboard.chartAriaLabel')}
    >
      <div className="flex flex-wrap items-center gap-4 text-caption text-ink-muted">
        <span className="inline-flex items-center gap-2 font-medium text-ink">
          <span className="size-2.5 rounded-full bg-emerald-700" aria-hidden="true" />
          <span>{t('adminWorkspace.revenue')}:</span>
          <span className="font-sans font-semibold tabular-nums">{formatAmd(totalRevenue)}</span>
        </span>
        <span className="inline-flex items-center gap-1.5 tabular-nums">
          <span>{t('adminWorkspace.orders')}:</span>
          <span className="font-semibold text-ink">{totalOrders}</span>
        </span>
      </div>
      <div className="h-[220px] w-full sm:h-[280px] lg:h-[320px]">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart
            data={data}
            accessibilityLayer
            margin={{ top: 10, right: 12, left: 0, bottom: 0 }}
          >
            <defs>
              <linearGradient id="lumexRevenueFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor={CHART_COLORS.emerald600} stopOpacity={0.28} />
                <stop offset="95%" stopColor={CHART_COLORS.emerald600} stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid
              stroke={CHART_COLORS.borderSubtle}
              strokeDasharray="3 3"
              vertical={false}
            />
            <XAxis
              dataKey="date"
              tickFormatter={(val: string) => formatShortDate(val, lang)}
              tick={{ fill: CHART_COLORS.inkMuted, fontSize: 12 }}
              axisLine={{ stroke: CHART_COLORS.borderSubtle }}
              tickLine={false}
              minTickGap={24}
            />
            <YAxis
              domain={[0, 'auto']}
              tickFormatter={(val: number) => new Intl.NumberFormat(lang === 'ru' ? 'ru-RU' : 'hy-AM', { notation: 'compact', maximumFractionDigits: 1 }).format(val)}
              tick={{ fill: CHART_COLORS.inkMuted, fontSize: 12 }}
              axisLine={false}
              tickLine={false}
              width={64}
            />
            <Tooltip
              cursor={{ stroke: CHART_COLORS.emerald600, strokeWidth: 1, strokeDasharray: '3 3' }}
              contentStyle={{
                backgroundColor: CHART_COLORS.surface,
                borderColor: CHART_COLORS.borderSubtle,
                borderRadius: 'var(--radius-control)',
                boxShadow: 'var(--shadow-level-2)',
                fontSize: '12px',
              }}
              formatter={(val, name) => [
                name === 'revenue' ? formatAmd(Number(val ?? 0)) : String(val ?? 0),
                name === 'revenue' ? t('adminWorkspace.revenue') : t('adminWorkspace.orders'),
              ]}
              labelFormatter={(label) => formatShortDate(String(label), lang)}
            />
            <Area
              type="monotone"
              dataKey="revenue"
              stroke={CHART_COLORS.emerald700}
              strokeWidth={2.25}
              fillOpacity={1}
              fill="url(#lumexRevenueFill)"
              activeDot={{ r: 5, fill: CHART_COLORS.emerald700, stroke: CHART_COLORS.surface, strokeWidth: 2 }}
              isAnimationActive={!prefersReducedMotion}
              animationDuration={200}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
