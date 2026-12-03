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
import { formatAmd } from '../../lib/utils';

type DashboardRevenueChartProps = {
  data: { date: string; revenue: number; orders: number }[];
  prefersReducedMotion: boolean;
};

export default function DashboardRevenueChart({
  data,
  prefersReducedMotion,
}: DashboardRevenueChartProps) {
  const { t } = useTranslation();

  return (
    <div
      className="h-[220px] w-full sm:h-[280px] lg:h-[320px]"
      role="region"
      aria-label={t('admin.dashboard.chartAriaLabel')}
    >
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart
          data={data}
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
            tickFormatter={(val: string) => val.slice(5)}
            tick={{ fill: CHART_COLORS.inkMuted, fontSize: 11 }}
            axisLine={{ stroke: CHART_COLORS.borderSubtle }}
            tickLine={false}
            minTickGap={24}
          />
          <YAxis
            tickFormatter={(val: number) =>
              val >= 1000 ? `${Math.round(val / 1000)}k` : String(val)
            }
            tick={{ fill: CHART_COLORS.inkMuted, fontSize: 11 }}
            axisLine={false}
            tickLine={false}
            width={44}
          />
          <Tooltip
            contentStyle={{
              backgroundColor: CHART_COLORS.surface,
              borderColor: CHART_COLORS.borderSubtle,
              borderRadius: 'var(--radius-control)',
              boxShadow: 'var(--shadow-level-2)',
              fontSize: '12px',
            }}
            formatter={(val) => [
              formatAmd(Number(val ?? 0)),
              t('admin.dashboard.stats.revenue30d'),
            ]}
            labelFormatter={(label) => String(label)}
          />
          <Area
            type="monotone"
            dataKey="revenue"
            stroke={CHART_COLORS.emerald700}
            strokeWidth={2.25}
            fillOpacity={1}
            fill="url(#lumexRevenueFill)"
            isAnimationActive={!prefersReducedMotion}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
