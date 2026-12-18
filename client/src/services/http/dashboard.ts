import { reportSales, reportProfit, reportBestSellers } from './finance';
import { fetchUsers } from './adminUsers';
import { catalogTransport } from './catalogTransport';
import { ordersTransport } from './ordersTransport';
import { fetchAuditLogs } from './audit';
import { minorToMajor } from '../../lib/minor';
import type {
  AdminProduct,
  AdminStats,
  AdminStatsPeriod,
  AuditLogEntry,
  Order,
  Paginated,
} from '../types';

/**
 * Admin dashboard composition (V10 §4/§6) — assembles the AdminStats contract
 * exclusively from authoritative server surfaces:
 *   - finance reports (sales buckets, profit, best sellers)
 *   - the admin catalog, users and orders projections
 *   - the immutable audit log (permission-gated; degrades to empty)
 *
 * Fields with no backend counterpart (conversionProxy, review/callback/outbox
 * queues, unread chats, ordersAtRisk, users.newThisMonth, topCategories) are
 * deliberately OMITTED rather than zero-filled: the dashboard UI hides the
 * widget instead of showing fabricated metrics (§6). `topCategories: []`
 * renders the existing honest empty state.
 *
 * Known approximation: product counters (total/active/inactive/lowStock) are
 * computed over the first 100 catalog rows — the server page-size ceiling.
 * The demo store is far below that; a larger catalog would need a dedicated
 * aggregate endpoint.
 */

const DAY_MS = 86_400_000;
/** Mirrors the demo default; settings have no backend home yet (documented gap). */
const DEFAULT_LOW_STOCK_THRESHOLD = 3;
/** Server `lumex.pagination.max_per_page` for the admin product list. */
const PRODUCT_WINDOW = 100;
/** The server sales report caps at 400 buckets; gap-filling beyond that is skipped. */
const MAX_CHART_DAYS = 400;

type Window = { from: string; to: string; days: number };

function isoDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/**
 * Resolves the requested period into inclusive ISO day windows for the current
 * and the immediately preceding equal-length window (the demo comparison).
 */
function resolveWindows(period: AdminStatsPeriod): { current: Window; previous: Window } {
  const now = Date.now();
  let fromMs: number;
  let toMs: number;
  if (period === 'today') {
    fromMs = now;
    toMs = now;
  } else if (typeof period === 'object') {
    fromMs = new Date(period.from).getTime();
    toMs = new Date(period.to).getTime();
  } else {
    toMs = now;
    fromMs = toMs - (period - 1) * DAY_MS;
  }
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || toMs < fromMs) {
    [fromMs, toMs] = [toMs, fromMs];
  }
  const days = Math.max(1, Math.round((toMs - fromMs) / DAY_MS) + 1);
  const prevToMs = fromMs - DAY_MS;
  const prevFromMs = prevToMs - (days - 1) * DAY_MS;
  return {
    current: { from: isoDate(fromMs), to: isoDate(toMs), days },
    previous: { from: isoDate(prevFromMs), to: isoDate(prevToMs), days },
  };
}

function sumRevenueMinor(items: Array<{ revenue_minor: number }>): number {
  return items.reduce((sum, item) => sum + (Number(item.revenue_minor) || 0), 0);
}

function sumOrders(items: Array<{ orders: number }>): number {
  return items.reduce((sum, item) => sum + (Number(item.orders) || 0), 0);
}

/** Fills quiet days with factual zeros so the chart stays continuous. */
function buildChart(
  items: Array<{ bucket: string; orders: number; revenue_minor: number }>,
  window: Window,
): AdminStats['chart'] {
  if (window.days > MAX_CHART_DAYS) {
    return items.map((item) => ({
      date: item.bucket,
      revenue: minorToMajor(item.revenue_minor),
      orders: Number(item.orders) || 0,
    }));
  }
  const byBucket = new Map(items.map((item) => [item.bucket, item]));
  const points: AdminStats['chart'] = [];
  for (let ms = new Date(`${window.from}T00:00:00Z`).getTime(); ms <= new Date(`${window.to}T00:00:00Z`).getTime(); ms += DAY_MS) {
    const day = isoDate(ms);
    const hit = byBucket.get(day);
    points.push({
      date: day,
      revenue: hit ? minorToMajor(hit.revenue_minor) : 0,
      orders: hit ? Number(hit.orders) || 0 : 0,
    });
  }
  return points;
}

export async function fetchAdminStatsHttp(period: AdminStatsPeriod = 30): Promise<AdminStats> {
  const { current, previous } = resolveWindows(period);

  const [sales, prevSales, profit, bestSellers, productPage, userPage, auditPage, newOrdersPage, confirmedOrdersPage] =
    await Promise.all([
      reportSales({ from: current.from, to: current.to, granularity: 'day' }),
      reportSales({ from: previous.from, to: previous.to, granularity: 'day' }),
      reportProfit({ from: current.from, to: current.to }),
      reportBestSellers({ from: current.from, to: current.to }),
      catalogTransport.adminGetProducts({ page: 1, pageSize: PRODUCT_WINDOW }),
      fetchUsers({}),
      // The audit log is permission-gated on the server; staff without the
      // audit grant still get the rest of the dashboard.
      fetchAuditLogs({ pageSize: 8 }).catch(
        (): Paginated<AuditLogEntry> => ({ items: [], total: 0, page: 1, pageSize: 8, totalPages: 0 }),
      ),
      ordersTransport.adminGetOrders({ status: 'new', sort: 'createdAt_desc', pageSize: 5 }),
      ordersTransport.adminGetOrders({ status: 'confirmed', sort: 'createdAt_desc', pageSize: 5 }),
    ]);

  const revenue30d = minorToMajor(sumRevenueMinor(sales.items));
  const revenue30dPrev = minorToMajor(sumRevenueMinor(prevSales.items));
  const orders30d = sumOrders(sales.items);
  const orders30dPrev = sumOrders(prevSales.items);

  const productItems = productPage.items;
  const activeCount = productItems.filter((p) => p.active && !p.archivedAt).length;
  const lowStockList = productItems
    .filter(
      (p: AdminProduct) =>
        !p.archivedAt && p.stock <= (p.lowStockThreshold ?? DEFAULT_LOW_STOCK_THRESHOLD),
    )
    .sort((a, b) => a.stock - b.stock);

  const recentPendingOrders: Order[] = [...newOrdersPage.items, ...confirmedOrdersPage.items]
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 5);

  const topProducts = [...bestSellers.items]
    .sort((a, b) => Number(b.revenue_minor) - Number(a.revenue_minor))
    .slice(0, 5)
    .map((item) => ({
      productId: String(item.product_id),
      name: { hy: item.name_hy ?? '', ru: item.name_ru ?? '' },
      sku: item.sku ?? '',
      unitsSold: Number(item.units_sold) || 0,
      revenue: minorToMajor(item.revenue_minor),
    }));

  return {
    periodDays: period,
    revenue30d,
    revenue30dPrev,
    orders30d,
    orders30dPrev,
    aov: orders30d > 0 ? Math.round(revenue30d / orders30d) : 0,
    aovPrev: orders30dPrev > 0 ? Math.round(revenue30dPrev / orders30dPrev) : 0,
    // conversionProxy / pendingReviews / pendingCallbacks / ordersAtRisk /
    // unreadChats / queuedOutbox / failedOutbox omitted — no backend source (§6).
    products: {
      total: productPage.total,
      active: activeCount,
      inactive: productItems.length - activeCount,
      lowStock: lowStockList.length,
    },
    // users.newThisMonth omitted — the users projection exposes no creation window.
    users: { total: userPage.total },
    avgMarginPercent:
      profit.revenue_minor > 0
        ? Math.round((profit.gross_profit_minor / profit.revenue_minor) * 1000) / 10
        : 0,
    chart: buildChart(sales.items, current),
    topProducts,
    topCategories: [], // no server-side category aggregation; renders the empty state
    recentPendingOrders,
    recentAuditLogs: auditPage.items,
    lowStockProducts: lowStockList,
  };
}