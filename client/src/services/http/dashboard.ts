import { salesReport } from './orders';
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
import type { BackendSalesReport } from './orders';

/**
 * Admin dashboard composition (V10 §4/§6, Phase 03 §8) — assembles the
 * AdminStats contract exclusively from authoritative server surfaces:
 *   - the single sales report (order value, daily series, best sellers)
 *   - the admin catalog, users and orders projections
 *   - the immutable audit log (permission-gated; degrades to empty)
 *
 * Fields with no backend counterpart (conversionProxy, review/callback/outbox
 * queues, unread chats, ordersAtRisk, users.newThisMonth, topCategories) are
 * deliberately OMITTED rather than zero-filled: the dashboard UI hides the
 * widget instead of showing fabricated metrics (§6). `topCategories: []`
 * renders the existing honest empty state. An unknown-cost margin window leaves
 * `avgMarginPercent` undefined for the same reason — the server reports null,
 * and null is never rendered as 0%.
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

/** The server fills quiet days, so the series renders straight through. */
function buildChart(report: BackendSalesReport): AdminStats['chart'] {
  return (report.daily ?? []).map((day) => ({
    date: day.date,
    revenue: minorToMajor(day.completedSalesMinor),
    orders: Number(day.orders) || 0,
  }));
}

export async function fetchAdminStatsHttp(period: AdminStatsPeriod = 30): Promise<AdminStats> {
  const { current, previous } = resolveWindows(period);

  const [sales, prevSales, productPage, userPage, auditPage, newOrdersPage, confirmedOrdersPage] =
    await Promise.all([
      salesReport({ range: 'custom', from: current.from, to: current.to, granularity: 'day' }),
      salesReport({ range: 'custom', from: previous.from, to: previous.to }),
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

  const revenue30d = minorToMajor(sales.orders.valueMinor);
  const revenue30dPrev = minorToMajor(prevSales.orders.valueMinor);
  const orders30d = sales.orders.count;
  const orders30dPrev = prevSales.orders.count;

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

  // Best sellers come from the frozen order-item snapshot; the report has no
  // catalog id, so rows without a resolvable product stay unlinked in the UI.
  const topProducts: AdminStats['topProducts'] = sales.bestSellers
    .sort((a, b) => b.revenueMinor - a.revenueMinor)
    .slice(0, 5)
    .map((item) => ({
      name: { hy: item.name, ru: item.name },
      sku: item.sku ?? '',
      unitsSold: Number(item.unitsSold) || 0,
      revenue: minorToMajor(item.revenueMinor),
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
    // Gross margin is confidential (Phase 04 §1): the server omits the margin
    // block entirely for staff without `reports.profit`, and the percentage is
    // unknown (omitted) while any fulfilled line lacks a cost snapshot — 0
    // would be a fabrication.
    avgMarginPercent: sales.profitVisible ? sales.margin?.grossMarginPercent ?? undefined : undefined,
    chart: buildChart(sales),
    topProducts,
    topCategories: [], // no server-side category aggregation; renders the empty state
    recentPendingOrders,
    recentAuditLogs: auditPage.items,
    lowStockProducts: lowStockList,
  };
}