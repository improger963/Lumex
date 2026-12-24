/**
 * Action Center rules.
 *
 * Operational priorities used to live inside the dashboard as one hand-written
 * link array plus a per-card query component. Two surfaces reading the same data
 * meant two chances to disagree about what "needs attention", what it links to
 * and who is allowed to see it.
 *
 * This module is the single definition list. It holds no data access and no
 * translations: callers pass the counts they already fetched from authoritative
 * queries (stats, order/product/return lists, promo rules) and receive an
 * ordered, permission-filtered action list. `useActionCenter` owns the queries,
 * the dashboard renders the top slice and the Action Center page renders all of
 * it.
 */

export type ActionSeverity = 'critical' | 'warning' | 'info';

/** Counts keyed by the operational check they came from. `undefined` = not measured. */
export type ActionSignals = {
  lateOrders?: number;
  outOfStock?: number;
  failedOutbox?: number;
  newOrders?: number;
  atRiskOrders?: number;
  pendingReturns?: number;
  lowStock?: number;
  missingPrices?: number;
  missingPhotos?: number;
  profitWarnings?: number;
  pendingReviews?: number;
  pendingCallbacks?: number;
  queuedOutbox?: number;
  unreadChats?: number;
  expiringPromotions?: number;
};

export type ActionItemId = keyof ActionSignals;

type ActionDefinition = {
  severity: ActionSeverity;
  /** Filtered admin destination that resolves the item. */
  to: string;
  /** Cost/margin signals are admin-only (see canViewCostPrice). */
  requiresCostView?: boolean;
};

/**
 * Priority order, highest first. Items are grouped by severity and ordered by
 * operational urgency inside each group, so the same data always produces the
 * same list — the dashboard slice stays stable between renders.
 */
const PRIORITY: readonly ActionItemId[] = [
  'lateOrders',
  'outOfStock',
  'failedOutbox',
  'newOrders',
  'atRiskOrders',
  'pendingReturns',
  'lowStock',
  'missingPrices',
  'missingPhotos',
  'profitWarnings',
  'pendingReviews',
  'pendingCallbacks',
  'queuedOutbox',
  'unreadChats',
  'expiringPromotions',
];

const DEFINITIONS: Record<ActionItemId, ActionDefinition> = {
  lateOrders: { severity: 'critical', to: '/admin/orders?late=1' },
  outOfStock: { severity: 'critical', to: '/admin/products?stock=out' },
  failedOutbox: { severity: 'critical', to: '/admin/communication?tab=history' },
  newOrders: { severity: 'warning', to: '/admin/orders?status=new' },
  atRiskOrders: { severity: 'warning', to: '/admin/orders?atRisk=1' },
  // Phase 03 §4 — the returns console retired; pending RMAs surface through the
  // orders list "Returned" projection, which links to each order detail.
  pendingReturns: { severity: 'warning', to: '/admin/orders?status=returned' },
  lowStock: { severity: 'warning', to: '/admin/products?stock=low' },
  missingPrices: { severity: 'warning', to: '/admin/products?health=missingPrices' },
  missingPhotos: { severity: 'warning', to: '/admin/products?health=missingPhotos' },
  profitWarnings: {
    severity: 'warning',
    to: '/admin/products?health=profitWarnings',
    requiresCostView: true,
  },
  pendingReviews: { severity: 'warning', to: '/admin/communication?tab=reviews&pending=1' },
  pendingCallbacks: { severity: 'warning', to: '/admin/communication?tab=callbacks&pending=1' },
  queuedOutbox: { severity: 'warning', to: '/admin/communication?tab=history' },
  unreadChats: { severity: 'info', to: '/admin/communication?tab=chat&unread=1' },
  expiringPromotions: { severity: 'info', to: '/admin/marketing?view=promotions&tab=active' },
};

export const ACTION_SEVERITIES: readonly ActionSeverity[] = ['critical', 'warning', 'info'];

export type ActionItem = {
  id: ActionItemId;
  severity: ActionSeverity;
  count: number;
  to: string;
};

export type ActionCenterOptions = {
  /** Managers cannot see cost price, margin warnings or supplier economics. */
  canViewCostPrice?: boolean;
};

/**
 * Builds the ordered action list. A signal only becomes an item when it has a
 * positive, finite count — an empty queue is not an action, and an unmeasured
 * queue (`undefined`) is never reported as zero.
 */
export function buildActionCenter(
  signals: ActionSignals,
  options: ActionCenterOptions = {},
): ActionItem[] {
  const items: ActionItem[] = [];
  for (const id of PRIORITY) {
    const raw = signals[id];
    if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) continue;
    const definition = DEFINITIONS[id];
    if (definition.requiresCostView && !options.canViewCostPrice) continue;
    items.push({
      id,
      severity: definition.severity,
      count: Math.floor(raw),
      to: definition.to,
    });
  }
  return items;
}

export type ActionCenterSummary = {
  /** Total open items across every area. */
  total: number;
  /** Number of areas with at least one open item. */
  areas: number;
  critical: number;
  warning: number;
  info: number;
};

export function summarizeActionCenter(items: readonly ActionItem[]): ActionCenterSummary {
  const summary: ActionCenterSummary = {
    total: 0,
    areas: items.length,
    critical: 0,
    warning: 0,
    info: 0,
  };
  for (const item of items) {
    summary.total += item.count;
    summary[item.severity] += 1;
  }
  return summary;
}

export function groupActionItems(
  items: readonly ActionItem[],
): Record<ActionSeverity, ActionItem[]> {
  const groups: Record<ActionSeverity, ActionItem[]> = {
    critical: [],
    warning: [],
    info: [],
  };
  for (const item of items) {
    groups[item.severity].push(item);
  }
  return groups;
}
