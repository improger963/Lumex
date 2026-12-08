import type {
  AdminStatsPeriod,
  Brand,
  Category,
  FinanceBundleSuggestion,
  FinanceDailyPoint,
  FinanceDimensionKind,
  FinanceDimensionRow,
  FinanceFreeShippingPoint,
  FinanceFreeShippingRecommendation,
  FinanceInventoryRow,
  FinanceInventorySummary,
  FinanceKpis,
  FinanceMonthlyPnlRow,
  FinanceOrderRow,
  FinanceOrderStatus,
  FinancePeriodRange,
  FinancePriceBandKey,
  FinancePriceWarning,
  FinanceReport,
  FinanceSettings,
  FinanceSimulatorInput,
  FinanceSimulatorResult,
  FinanceSupplierRow,
  FinanceTaxMode,
  FinanceVatSummary,
  Order,
  OrderFinanceSnapshot,
  PaymentMethod,
  Product,
  ShippingMethod,
  StoreSettings,
} from '../services/types';
import { addDaysToKey, dateKeyToUtcMs, diffDaysKeys, getStoreDateKey, isValidDateKey } from './delivery';
import { computeIncludedVat, roundToNearest10 } from './pricing';
import { REGIONS, SHIPPING_METHODS } from './constants';

const DAY_MS = 86_400_000;

const BAND_LABELS: Record<FinancePriceBandKey, { hy: string; ru: string }> = {
  lt1k: { hy: 'Մինչև 1 000 ֏', ru: 'До 1 000 ֏' },
  '1to5k': { hy: '1 000–5 000 ֏', ru: '1 000–5 000 ֏' },
  '5to10k': { hy: '5 000–10 000 ֏', ru: '5 000–10 000 ֏' },
  '10to20k': { hy: '10 000–20 000 ֏', ru: '10 000–20 000 ֏' },
  '20to50k': { hy: '20 000–50 000 ֏', ru: '20 000–50 000 ֏' },
  gt50k: { hy: '50 000 ֏ և ավելի', ru: '50 000 ֏ и выше' },
};

const CHANNEL_LABELS: Record<'account' | 'guest', { hy: string; ru: string }> = {
  account: { hy: 'Գրանցված հաճախորդ', ru: 'Зарегистрированный клиент' },
  guest: { hy: 'Հյուր', ru: 'Гость' },
};

function shippingMethodLabels(method: ShippingMethod): { hy: string; ru: string } {
  const match = SHIPPING_METHODS.find((entry) => entry.id === method);
  return match ? { hy: match.label.hy, ru: match.label.ru } : { hy: method, ru: method };
}

function regionLabels(regionId: string): { hy: string; ru: string } {
  const match = REGIONS.find((entry) => entry.id === regionId);
  return match ? { hy: match.name.hy, ru: match.name.ru } : { hy: regionId, ru: regionId };
}

export const DEFAULT_FINANCE_SETTINGS: FinanceSettings = {
  taxMode: 'vat',
  vatRate: 20,
  turnoverTaxRate: 5,
  shippingCostToUs: {
    yerevan_courier: 1000,
    regions_courier: 1500,
    pickup: 0,
    // Legacy alias used by older orders: treated as Yerevan courier.
    courier: 1000,
  },
  packagingCostPerOrder: 100,
  paymentFeePercent: {
    cash_on_delivery: 0,
    card_on_delivery: 0,
    bank_transfer: 0,
    idram: 1.5,
    telcell: 1.5,
    arca_online: 1.5,
  },
  acquisitionCostMode: 'per_order',
  acquisitionCostPerOrder: 0,
  monthlyAdSpend: 0,
  fixedMonthlyCosts: [],
  targetMarginPercent: 25,
  minProductMarginPercent: 10,
  returnsAllowancePercent: 2,
};

const TAX_MODES: readonly FinanceTaxMode[] = ['vat', 'turnover', 'none'];

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function round1(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 10) / 10;
}

function percent(part: number, base: number): number {
  if (!Number.isFinite(part) || !Number.isFinite(base) || base <= 0) return 0;
  return round1((part / base) * 100);
}

/**
 * Normalizes owner input into a complete, safe FinanceSettings object. Every
 * consumer uses this so a partially filled record can never produce NaN money.
 */
export function normalizeFinanceSettings(
  input?: Partial<FinanceSettings> | null,
  legacyVatRate?: number,
): FinanceSettings {
  const fallbackVat =
    typeof legacyVatRate === 'number' && Number.isFinite(legacyVatRate)
      ? legacyVatRate
      : DEFAULT_FINANCE_SETTINGS.vatRate;
  const shipping: Record<ShippingMethod, number> = {
    ...DEFAULT_FINANCE_SETTINGS.shippingCostToUs,
  };
  const payment: Record<PaymentMethod, number> = {
    ...DEFAULT_FINANCE_SETTINGS.paymentFeePercent,
  };
  if (input?.shippingCostToUs) {
    for (const key of Object.keys(shipping) as ShippingMethod[]) {
      shipping[key] = clampNumber(input.shippingCostToUs[key], 0, 1_000_000, shipping[key]);
    }
  }
  if (input?.paymentFeePercent) {
    for (const key of Object.keys(payment) as PaymentMethod[]) {
      payment[key] = clampNumber(input.paymentFeePercent[key], 0, 100, payment[key]);
    }
  }
  const fixed = Array.isArray(input?.fixedMonthlyCosts)
    ? input.fixedMonthlyCosts
        .filter((row) => row && typeof row.id === 'string')
        .map((row) => ({
          id: row.id,
          name: {
            hy: String(row.name?.hy ?? ''),
            ru: String(row.name?.ru ?? ''),
          },
          amount: clampNumber(row.amount, 0, 100_000_000, 0),
        }))
    : [];

  return {
    taxMode: TAX_MODES.includes(input?.taxMode as FinanceTaxMode)
      ? (input!.taxMode as FinanceTaxMode)
      : 'vat',
    vatRate: clampNumber(input?.vatRate, 0, 100, fallbackVat),
    turnoverTaxRate: clampNumber(input?.turnoverTaxRate, 0, 100, DEFAULT_FINANCE_SETTINGS.turnoverTaxRate),
    shippingCostToUs: shipping,
    packagingCostPerOrder: clampNumber(
      input?.packagingCostPerOrder,
      0,
      1_000_000,
      DEFAULT_FINANCE_SETTINGS.packagingCostPerOrder,
    ),
    paymentFeePercent: payment,
    acquisitionCostMode: input?.acquisitionCostMode === 'monthly' ? 'monthly' : 'per_order',
    acquisitionCostPerOrder: clampNumber(
      input?.acquisitionCostPerOrder,
      0,
      10_000_000,
      DEFAULT_FINANCE_SETTINGS.acquisitionCostPerOrder,
    ),
    monthlyAdSpend: clampNumber(input?.monthlyAdSpend, 0, 1_000_000_000, 0),
    fixedMonthlyCosts: fixed,
    targetMarginPercent: clampNumber(
      input?.targetMarginPercent,
      0,
      100,
      DEFAULT_FINANCE_SETTINGS.targetMarginPercent,
    ),
    minProductMarginPercent: clampNumber(
      input?.minProductMarginPercent,
      0,
      100,
      DEFAULT_FINANCE_SETTINGS.minProductMarginPercent,
    ),
    returnsAllowancePercent: clampNumber(
      input?.returnsAllowancePercent,
      0,
      100,
      DEFAULT_FINANCE_SETTINGS.returnsAllowancePercent,
    ),
    ...(input?.updatedAt ? { updatedAt: input.updatedAt } : {}),
  };
}

export function resolveFinanceSettings(settings: StoreSettings | null | undefined): FinanceSettings {
  return normalizeFinanceSettings(settings?.finance, settings?.vatRate ?? 20);
}

export function fixedCostsMonthly(finance: FinanceSettings): number {
  return Math.round(
    finance.fixedMonthlyCosts.reduce((sum, row) => sum + Math.max(0, row.amount), 0),
  );
}

export function taxAmountForTotal(
  total: number,
  finance: FinanceSettings,
  snapshotVat?: number,
): number {
  if (!Number.isFinite(total) || total <= 0) return 0;
  if (finance.taxMode === 'vat') {
    if (typeof snapshotVat === 'number' && Number.isFinite(snapshotVat)) {
      return Math.max(0, Math.round(snapshotVat));
    }
    return computeIncludedVat(total, finance.vatRate);
  }
  if (finance.taxMode === 'turnover') {
    return Math.round((total * finance.turnoverTaxRate) / 100);
  }
  return 0;
}

export function paymentFeeFor(
  total: number,
  payment: PaymentMethod,
  finance: FinanceSettings,
): { rate: number; fee: number } {
  const rate = finance.paymentFeePercent[payment] ?? 0;
  if (!Number.isFinite(total) || total <= 0 || rate <= 0) return { rate, fee: 0 };
  return { rate, fee: Math.round((total * rate) / 100) };
}

/**
 * Builds the immutable finance snapshot stored on an order at placement.
 */
export function computeOrderFinanceSnapshot(params: {
  items: { price: number; qty: number; cost?: number }[];
  total: number;
  shippingMethod: ShippingMethod;
  payment: PaymentMethod;
  vatAmount?: number;
  finance: FinanceSettings;
  nowMs: number;
  /** Run C: the wholesale tier applied to this order's line prices, if any.
   *  Run D: `mode` records how the tier prices were derived (percent/volume/override/mixed). */
  wholesale?: { group: 'wholesale' | 'vip'; percent: number; mode?: 'percent' | 'volume' | 'override' | 'mixed' };
}): OrderFinanceSnapshot {
  const { items, total, shippingMethod, payment, finance, nowMs } = params;
  let goodsCost = 0;
  let costEstimated = false;
  for (const item of items) {
    if (typeof item.cost === 'number' && Number.isFinite(item.cost) && item.cost >= 0) {
      goodsCost += Math.round(item.cost) * Math.max(0, Math.round(item.qty));
    } else {
      costEstimated = true;
    }
  }
  const shippingCostToUs = finance.shippingCostToUs[shippingMethod] ?? 0;
  const packagingCost = finance.packagingCostPerOrder;
  const { rate: paymentFeeRate, fee: paymentFee } = paymentFeeFor(total, payment, finance);
  const taxAmount = taxAmountForTotal(total, finance, params.vatAmount);
  const netRevenue = Math.max(0, total - taxAmount);
  const adCost = finance.acquisitionCostMode === 'per_order' ? finance.acquisitionCostPerOrder : 0;
  const returnsProvision = Math.round((netRevenue * finance.returnsAllowancePercent) / 100);
  const contribution =
    netRevenue -
    goodsCost -
    shippingCostToUs -
    paymentFee -
    packagingCost -
    adCost -
    returnsProvision;

  return {
    goodsCost,
    shippingCostToUs,
    packagingCost,
    paymentFeeRate,
    paymentFee,
    adCost,
    taxMode: finance.taxMode,
    vatRate: finance.vatRate,
    turnoverTaxRate: finance.turnoverTaxRate,
    netRevenue,
    taxAmount,
    returnsProvision,
    contribution,
    ...(costEstimated ? { costEstimated: true } : {}),
    ...(params.wholesale
      ? {
          wholesaleGroup: params.wholesale.group,
          wholesaleDiscountPercent: params.wholesale.percent,
          ...(params.wholesale.mode
            ? { wholesalePricingMode: params.wholesale.mode }
            : {}),
        }
      : {}),
    capturedAt: new Date(nowMs).toISOString(),
  };
}

type OrderAmounts = {
  revenue: number;
  netRevenue: number;
  taxAmount: number;
  cogs: number;
  shippingCost: number;
  paymentFee: number;
  packagingCost: number;
  adCost: number;
  returnsProvision: number;
  contribution: number;
  costEstimated: boolean;
};

function productCost(product: Product | undefined): number | null {
  if (!product) return null;
  const cost = product.cost;
  return typeof cost === 'number' && Number.isFinite(cost) && cost >= 0
    ? Math.round(cost)
    : null;
}

/**
 * Resolves the money amounts of one order. The stored snapshot always wins so
 * later cost/settings changes never rewrite history; orders without a snapshot
 * are derived from current data and flagged as estimated.
 */
export function orderAmounts(
  order: Order,
  productsById: Map<string, Product>,
  finance: FinanceSettings,
): OrderAmounts {
  let cogs = 0;
  let costEstimated = false;
  for (const item of order.items) {
    const cost =
      typeof item.cost === 'number' && Number.isFinite(item.cost)
        ? Math.round(item.cost)
        : productCost(productsById.get(item.productId));
    if (cost === null) {
      costEstimated = true;
    } else {
      cogs += cost * Math.max(0, Math.round(item.qty));
    }
  }

  if (order.finance) {
    const snap = order.finance;
    return {
      revenue: order.total,
      netRevenue: snap.netRevenue,
      taxAmount: snap.taxAmount,
      cogs: snap.goodsCost,
      shippingCost: snap.shippingCostToUs,
      paymentFee: snap.paymentFee,
      packagingCost: snap.packagingCost,
      adCost: snap.adCost,
      returnsProvision: snap.returnsProvision,
      contribution:
        snap.netRevenue -
        snap.goodsCost -
        snap.shippingCostToUs -
        snap.paymentFee -
        snap.packagingCost -
        snap.adCost -
        snap.returnsProvision,
      costEstimated: Boolean(snap.costEstimated),
    };
  }

  const total = Math.max(0, order.total);
  const taxAmount = taxAmountForTotal(total, finance, order.vatAmount);
  const netRevenue = Math.max(0, total - taxAmount);
  const shippingCost = finance.shippingCostToUs[order.shipping.method] ?? 0;
  const { fee: paymentFee } = paymentFeeFor(total, order.payment, finance);
  const packagingCost = finance.packagingCostPerOrder;
  const adCost = finance.acquisitionCostMode === 'per_order' ? finance.acquisitionCostPerOrder : 0;
  const returnsProvision = Math.round((netRevenue * finance.returnsAllowancePercent) / 100);
  return {
    revenue: total,
    netRevenue,
    taxAmount,
    cogs,
    shippingCost,
    paymentFee,
    packagingCost,
    adCost,
    returnsProvision,
    contribution:
      netRevenue - cogs - shippingCost - paymentFee - packagingCost - adCost - returnsProvision,
    costEstimated,
  };
}

export function isRecognizedOrder(order: Order): boolean {
  return (
    order.status !== 'cancelled' &&
    order.status !== 'returned' &&
    order.paymentStatus !== 'refunded'
  );
}

function allocateInteger(total: number, weights: number[]): number[] {
  const safeTotal = Math.round(total);
  if (weights.length === 0) return [];
  if (safeTotal === 0 || weights.length === 1) {
    return weights.map((_, index) => (index === 0 ? safeTotal : 0));
  }
  const positive = weights.map((w) => (Number.isFinite(w) && w > 0 ? w : 0));
  const sum = positive.reduce((acc, w) => acc + w, 0);
  if (sum <= 0) {
    const base = Math.floor(safeTotal / weights.length);
    const result = weights.map(() => base);
    result[0] += safeTotal - base * weights.length;
    return result;
  }
  const raw = positive.map((w) => (safeTotal * w) / sum);
  const floors = raw.map((value) => Math.floor(value));
  let remainder = safeTotal - floors.reduce((acc, value) => acc + value, 0);
  const order = raw
    .map((value, index) => ({ index, fraction: value - floors[index] }))
    .sort((a, b) => b.fraction - a.fraction || a.index - b.index);
  let cursor = 0;
  while (remainder > 0 && order.length > 0) {
    floors[order[cursor % order.length].index] += 1;
    remainder -= 1;
    cursor += 1;
  }
  return floors;
}

export function priceBandOf(price: number): FinancePriceBandKey {
  const value = Math.max(0, price);
  if (value < 1000) return 'lt1k';
  if (value < 5000) return '1to5k';
  if (value < 10000) return '5to10k';
  if (value < 20000) return '10to20k';
  if (value < 50000) return '20to50k';
  return 'gt50k';
}

function profitStatus(
  netProfit: number,
  netMarginPercent: number,
  finance: FinanceSettings,
): FinanceOrderStatus {
  if (netProfit <= 0) return 'loss';
  if (netMarginPercent < finance.targetMarginPercent) return 'low';
  return 'healthy';
}

type LineAllocation = {
  order: Order;
  product: Product | undefined;
  productId: string;
  qty: number;
  unitPrice: number;
  gross: number;
  netRevenue: number;
  cogs: number;
  shippingCost: number;
  paymentFee: number;
  packagingCost: number;
  adCost: number;
  returnsProvision: number;
  contribution: number;
};

function allocateOrderLines(
  order: Order,
  amounts: OrderAmounts,
  productsById: Map<string, Product>,
): LineAllocation[] {
  const grossByLine = order.items.map((item) => Math.max(0, item.price * item.qty));
  const netRevenue = allocateInteger(amounts.netRevenue, grossByLine);
  const shipping = allocateInteger(amounts.shippingCost, grossByLine);
  const fees = allocateInteger(amounts.paymentFee, grossByLine);
  const packaging = allocateInteger(amounts.packagingCost, grossByLine);
  const ads = allocateInteger(amounts.adCost, grossByLine);
  const returns = allocateInteger(amounts.returnsProvision, grossByLine);

  return order.items.map((item, index) => {
    const product = productsById.get(item.productId);
    const cost =
      typeof item.cost === 'number' && Number.isFinite(item.cost)
        ? Math.round(item.cost)
        : productCost(product);
    const cogs = (cost ?? 0) * Math.max(0, Math.round(item.qty));
    const contribution =
      netRevenue[index] -
      cogs -
      shipping[index] -
      fees[index] -
      packaging[index] -
      ads[index] -
      returns[index];
    return {
      order,
      product,
      productId: item.productId,
      qty: item.qty,
      unitPrice: item.price,
      gross: item.price * item.qty,
      netRevenue: netRevenue[index],
      cogs,
      shippingCost: shipping[index],
      paymentFee: fees[index],
      packagingCost: packaging[index],
      adCost: ads[index],
      returnsProvision: returns[index],
      contribution,
    };
  });
}

type AggregateResult = {
  rows: FinanceOrderRow[];
  kpis: FinanceKpis;
  recognized: Order[];
  amountsById: Map<string, OrderAmounts>;
  fixedCosts: number;
};

function emptyKpis(days: number, fixed: number): FinanceKpis {
  return {
    grossRevenue: 0,
    netRevenue: 0,
    taxAmount: 0,
    vatAmount: 0,
    turnoverTax: 0,
    cogs: 0,
    grossMargin: 0,
    grossMarginPercent: 0,
    shippingRevenue: 0,
    shippingCost: 0,
    paymentFees: 0,
    packagingCost: 0,
    adCost: 0,
    returnsProvision: 0,
    contribution: 0,
    contributionMarginPercent: 0,
    fixedCosts: fixed,
    netProfit: 0,
    netMarginPercent: 0,
    orders: 0,
    aov: 0,
    costPerOrder: 0,
    refunds: 0,
    refundedOrders: 0,
    cancelledOrders: 0,
    cancellationRate: 0,
    avgContributionPerOrder: 0,
    breakEvenOrders: 0,
    avgNetProfitPerOrder: 0,
    runRateRevenue: 0,
    runRateNetProfit: 0,
    periodDays: days,
    fixedCostsMonthly: fixed,
    units: 0,
  };
}

/**
 * Aggregates a set of orders into per-order rows, KPIs and the amount map used
 * by every breakdown. Fixed costs and a monthly ad budget are allocated across
 * the recognized orders pro-rata by net revenue, so per-order rows always add
 * up to the period totals.
 */
export function aggregateFinance(
  scopeOrders: Order[],
  productsById: Map<string, Product>,
  finance: FinanceSettings,
  days: number,
  daysInMonth = 30,
): AggregateResult {
  const safeDays = Math.max(1, days);
  const fixed = Math.round((fixedCostsMonthly(finance) * safeDays) / 30);
  const recognized = scopeOrders.filter(isRecognizedOrder);
  const amountsById = new Map<string, OrderAmounts>();
  const baseRows = recognized.map((order) => {
    const amounts = orderAmounts(order, productsById, finance);
    amountsById.set(order.id, amounts);
    return { order, amounts };
  });

  const monthlyAd =
    finance.acquisitionCostMode === 'monthly'
      ? Math.round((finance.monthlyAdSpend * safeDays) / 30)
      : 0;
  if (monthlyAd > 0 && baseRows.length > 0) {
    const pool = allocateInteger(
      monthlyAd,
      baseRows.map((row) => Math.max(1, row.amounts.netRevenue)),
    );
    baseRows.forEach((row, index) => {
      row.amounts.adCost += pool[index];
      row.amounts.contribution -= pool[index];
    });
  }

  const fixedAlloc =
    fixed > 0 && baseRows.length > 0
      ? allocateInteger(
          fixed,
          baseRows.map((row) => Math.max(1, row.amounts.netRevenue)),
        )
      : baseRows.map(() => 0);

  const rows: FinanceOrderRow[] = baseRows.map((row, index) => {
    const amounts = row.amounts;
    const netProfit = amounts.contribution - fixedAlloc[index];
    const netMarginPercent = percent(netProfit, amounts.netRevenue);
    return {
      id: row.order.id,
      createdAt: row.order.createdAt,
      orderStatus: row.order.status,
      paymentStatus: row.order.paymentStatus,
      revenue: amounts.revenue,
      netRevenue: amounts.netRevenue,
      taxAmount: amounts.taxAmount,
      cogs: amounts.cogs,
      shippingCharged: row.order.shipping.cost,
      shippingCost: amounts.shippingCost,
      paymentFee: amounts.paymentFee,
      packagingCost: amounts.packagingCost,
      adCost: amounts.adCost,
      returnsProvision: amounts.returnsProvision,
      contribution: amounts.contribution,
      allocatedFixed: fixedAlloc[index],
      netProfit,
      netMarginPercent,
      contributionPercent: percent(amounts.contribution, amounts.netRevenue),
      profitStatus: profitStatus(netProfit, netMarginPercent, finance),
      costEstimated: amounts.costEstimated,
    };
  });

  const sum = (pick: (row: FinanceOrderRow) => number) =>
    rows.reduce((acc, row) => acc + pick(row), 0);

  const kpis: FinanceKpis = {
    ...emptyKpis(safeDays, fixed),
    grossRevenue: sum((row) => row.revenue),
    netRevenue: sum((row) => row.netRevenue),
    taxAmount: sum((row) => row.taxAmount),
    cogs: sum((row) => row.cogs),
    shippingRevenue: sum((row) => row.shippingCharged),
    shippingCost: sum((row) => row.shippingCost),
    paymentFees: sum((row) => row.paymentFee),
    packagingCost: sum((row) => row.packagingCost),
    adCost: sum((row) => row.adCost),
    returnsProvision: sum((row) => row.returnsProvision),
    contribution: sum((row) => row.contribution),
    fixedCosts: fixed,
    orders: rows.length,
    units: recognized.reduce(
      (acc, order) => acc + order.items.reduce((qty, item) => qty + Math.max(0, item.qty), 0),
      0,
    ),
  };

  kpis.grossMargin = kpis.netRevenue - kpis.cogs;
  kpis.grossMarginPercent = percent(kpis.grossMargin, kpis.netRevenue);
  kpis.contributionMarginPercent = percent(kpis.contribution, kpis.netRevenue);
  kpis.netProfit = kpis.contribution - fixed;
  kpis.netMarginPercent = percent(kpis.netProfit, kpis.netRevenue);
  kpis.aov = kpis.orders > 0 ? Math.round(kpis.grossRevenue / kpis.orders) : 0;
  kpis.costPerOrder =
    kpis.orders > 0
      ? Math.round(
          (kpis.shippingCost + kpis.paymentFees + kpis.packagingCost + kpis.adCost) /
            kpis.orders,
        )
      : 0;
  kpis.avgContributionPerOrder =
    kpis.orders > 0 ? Math.round(kpis.contribution / kpis.orders) : 0;
  kpis.avgNetProfitPerOrder = kpis.orders > 0 ? Math.round(kpis.netProfit / kpis.orders) : 0;
  kpis.breakEvenOrders =
    fixed > 0 && kpis.avgContributionPerOrder > 0
      ? Math.ceil(fixed / kpis.avgContributionPerOrder)
      : 0;
  kpis.runRateRevenue = Math.round((kpis.grossRevenue / safeDays) * daysInMonth);
  kpis.runRateNetProfit = Math.round((kpis.netProfit / safeDays) * daysInMonth);

  let refunds = 0;
  let refundedOrders = 0;
  let cancelledOrders = 0;
  for (const order of scopeOrders) {
    const refunded = order.paymentStatus === 'refunded' || order.status === 'returned';
    if (refunded) {
      refunds += Math.max(0, order.total);
      refundedOrders += 1;
    }
    if (order.status === 'cancelled') cancelledOrders += 1;
  }
  const totalOrders = rows.length + cancelledOrders;
  kpis.refunds = refunds;
  kpis.refundedOrders = refundedOrders;
  kpis.cancelledOrders = cancelledOrders;
  kpis.cancellationRate = percent(cancelledOrders, totalOrders);
  kpis.vatAmount = finance.taxMode === 'vat' ? kpis.taxAmount : 0;
  kpis.turnoverTax = finance.taxMode === 'turnover' ? kpis.taxAmount : 0;

  return { rows, kpis, recognized, amountsById, fixedCosts: fixed };
}

// ---------------- PERIODS ----------------

export function resolveFinancePeriod(
  period: AdminStatsPeriod,
  nowMs: number,
  settings?: StoreSettings | null,
): FinancePeriodRange {
  const todayKey = getStoreDateKey(new Date(nowMs), settings);
  let fromKey = todayKey;
  let toKey = todayKey;
  if (typeof period === 'number') {
    const days = Math.max(1, Math.min(3660, Math.round(period)));
    fromKey = addDaysToKey(todayKey, -(days - 1));
  } else if (period !== 'today') {
    const from = isValidDateKey(period.from) ? period.from : todayKey;
    const to = isValidDateKey(period.to) ? period.to : todayKey;
    fromKey = from <= to ? from : to;
    toKey = from <= to ? to : from;
  }
  const days = Math.max(1, diffDaysKeys(fromKey, toKey) + 1);
  const prevToKey = addDaysToKey(fromKey, -1);
  const prevFromKey = addDaysToKey(prevToKey, -(days - 1));
  return {
    fromMs: dateKeyToUtcMs(fromKey),
    toMs: dateKeyToUtcMs(toKey) + DAY_MS - 1,
    days,
    prevFromMs: dateKeyToUtcMs(prevFromKey),
    prevToMs: dateKeyToUtcMs(prevToKey) + DAY_MS - 1,
  };
}

function keyInRange(key: string, fromKey: string, toKey: string): boolean {
  return key >= fromKey && key <= toKey;
}

function rangeKeys(range: FinancePeriodRange): { fromKey: string; toKey: string } {
  return {
    fromKey: new Date(range.fromMs).toISOString().slice(0, 10),
    toKey: new Date(range.toMs).toISOString().slice(0, 10),
  };
}

// ---------------- DIMENSIONS ----------------

type MutableDimension = {
  key: string;
  productId?: string;
  labelHy: string;
  labelRu: string;
  orders: Set<string>;
  units: number;
  revenue: number;
  netRevenue: number;
  cogs: number;
  shippingCost: number;
  paymentFee: number;
  adCost: number;
  contribution: number;
  shippingExceedsGross: boolean;
};

function toDimensionRow(
  value: MutableDimension,
  finance: FinanceSettings,
): FinanceDimensionRow {
  const grossMargin = value.netRevenue - value.cogs;
  const contributionPercent = percent(value.contribution, value.netRevenue);
  const status: FinanceOrderStatus =
    value.contribution <= 0
      ? 'loss'
      : contributionPercent < finance.minProductMarginPercent
        ? 'low'
        : 'healthy';
  return {
    key: value.key,
    ...(value.productId ? { productId: value.productId } : {}),
    labelHy: value.labelHy,
    labelRu: value.labelRu,
    orders: value.orders.size,
    units: value.units,
    revenue: value.revenue,
    netRevenue: value.netRevenue,
    cogs: value.cogs,
    shippingCost: value.shippingCost,
    paymentFee: value.paymentFee,
    adCost: value.adCost,
    contribution: value.contribution,
    grossMarginPercent: percent(grossMargin, value.netRevenue),
    contributionPercent,
    status,
    ...(value.shippingExceedsGross ? { shippingExceedsGross: true } : {}),
  };
}

type DimensionBucket = 'product' | 'category' | 'brand' | 'priceBand' | 'shippingMethod' | 'region' | 'coupon' | 'channel';

function createMutable(
  bucket: DimensionBucket,
  line: LineAllocation,
  productsById: Map<string, Product>,
  categoriesById: Map<string, Category>,
  brands: Map<string, Brand>,
): MutableDimension {
  const product = line.product;
  if (bucket === 'product') {
    return {
      key: line.productId,
      productId: line.productId,
      labelHy: product?.name.hy ?? '',
      labelRu: product?.name.ru ?? '',
      orders: new Set(),
      units: 0,
      revenue: 0,
      netRevenue: 0,
      cogs: 0,
      shippingCost: 0,
      paymentFee: 0,
      adCost: 0,
      contribution: 0,
      shippingExceedsGross: false,
    };
  }
  if (bucket === 'category') {
    const category = product ? categoriesById.get(product.categoryId) : undefined;
    return {
      key: category?.id ?? 'uncategorized',
      labelHy: category?.name.hy ?? '',
      labelRu: category?.name.ru ?? '',
      orders: new Set(),
      units: 0,
      revenue: 0,
      netRevenue: 0,
      cogs: 0,
      shippingCost: 0,
      paymentFee: 0,
      adCost: 0,
      contribution: 0,
      shippingExceedsGross: false,
    };
  }
  if (bucket === 'brand') {
    const brand = product ? brands.get(product.brandId) : undefined;
    return {
      key: brand?.id ?? 'nobrand',
      labelHy: brand?.name ?? '',
      labelRu: brand?.name ?? '',
      orders: new Set(),
      units: 0,
      revenue: 0,
      netRevenue: 0,
      cogs: 0,
      shippingCost: 0,
      paymentFee: 0,
      adCost: 0,
      contribution: 0,
      shippingExceedsGross: false,
    };
  }
  if (bucket === 'priceBand') {
    const band = priceBandOf(line.unitPrice);
    const label = BAND_LABELS[band];
    return {
      key: band,
      labelHy: label.hy,
      labelRu: label.ru,
      orders: new Set(),
      units: 0,
      revenue: 0,
      netRevenue: 0,
      cogs: 0,
      shippingCost: 0,
      paymentFee: 0,
      adCost: 0,
      contribution: 0,
      shippingExceedsGross: false,
    };
  }
  if (bucket === 'shippingMethod') {
    const label = shippingMethodLabels(line.order.shipping.method);
    return {
      key: line.order.shipping.method,
      labelHy: label.hy,
      labelRu: label.ru,
      orders: new Set(),
      units: 0,
      revenue: 0,
      netRevenue: 0,
      cogs: 0,
      shippingCost: 0,
      paymentFee: 0,
      adCost: 0,
      contribution: 0,
      shippingExceedsGross: false,
    };
  }
  if (bucket === 'region') {
    const label = regionLabels(line.order.shipping.region);
    return {
      key: line.order.shipping.region,
      labelHy: label.hy,
      labelRu: label.ru,
      orders: new Set(),
      units: 0,
      revenue: 0,
      netRevenue: 0,
      cogs: 0,
      shippingCost: 0,
      paymentFee: 0,
      adCost: 0,
      contribution: 0,
      shippingExceedsGross: false,
    };
  }
  if (bucket === 'coupon') {
    const code = line.order.couponCode ?? '';
    return {
      key: code || 'none',
      labelHy: code || '—',
      labelRu: code || '—',
      orders: new Set(),
      units: 0,
      revenue: 0,
      netRevenue: 0,
      cogs: 0,
      shippingCost: 0,
      paymentFee: 0,
      adCost: 0,
      contribution: 0,
      shippingExceedsGross: false,
    };
  }
  const channel = line.order.userId ? 'account' : 'guest';
  return {
    key: channel,
    labelHy: CHANNEL_LABELS[channel].hy,
    labelRu: CHANNEL_LABELS[channel].ru,
    orders: new Set(),
    units: 0,
    revenue: 0,
    netRevenue: 0,
    cogs: 0,
    shippingCost: 0,
    paymentFee: 0,
    adCost: 0,
    contribution: 0,
    shippingExceedsGross: false,
  };
}

export function buildDimensions(
  recognized: Order[],
  productsById: Map<string, Product>,
  categories: Category[],
  brands: Brand[],
  finance: FinanceSettings,
  amountsById: Map<string, OrderAmounts>,
): Record<FinanceDimensionKind, FinanceDimensionRow[]> {
  const categoriesById = new Map(categories.map((category) => [category.id, category]));
  const brandsMap = new Map(brands.map((brand) => [brand.id, brand]));
  const buckets: DimensionBucket[] = [
    'product',
    'category',
    'brand',
    'priceBand',
    'shippingMethod',
    'region',
    'coupon',
    'channel',
  ];
  const maps = new Map<DimensionBucket, Map<string, MutableDimension>>();
  for (const bucket of buckets) maps.set(bucket, new Map());

  for (const order of recognized) {
    const amounts = amountsById.get(order.id);
    if (!amounts) continue;
    for (const line of allocateOrderLines(order, amounts, productsById)) {
      for (const bucket of buckets) {
        const map = maps.get(bucket)!;
        const seed = createMutable(bucket, line, productsById, categoriesById, brandsMap);
        const current = map.get(seed.key) ?? seed;
        current.orders.add(order.id);
        current.units += line.qty;
        current.revenue += line.gross;
        current.netRevenue += line.netRevenue;
        current.cogs += line.cogs;
        current.shippingCost += line.shippingCost;
        current.paymentFee += line.paymentFee;
        current.adCost += line.adCost;
        current.contribution += line.contribution;
        if (line.shippingCost > line.netRevenue - line.cogs) {
          current.shippingExceedsGross = true;
        }
        map.set(seed.key, current);
      }
    }
  }

  const result = {} as Record<FinanceDimensionKind, FinanceDimensionRow[]>;
  for (const bucket of buckets) {
    const list = Array.from(maps.get(bucket)!.values()).map((value) =>
      toDimensionRow(value, finance),
    );
    list.sort((a, b) => b.contribution - a.contribution || b.revenue - a.revenue);
    result[bucket] = list;
  }
  return result;
}

// ---------------- INVENTORY, SUPPLIERS, BUNDLES, CASH ----------------

function lastSaleMap(orders: Order[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const order of orders) {
    if (!isRecognizedOrder(order)) continue;
    for (const item of order.items) {
      const previous = map.get(item.productId);
      if (!previous || order.createdAt > previous) {
        map.set(item.productId, order.createdAt);
      }
    }
  }
  return map;
}

export function buildInventory(
  products: Product[],
  orders: Order[],
  settings: StoreSettings,
  nowMs: number,
): FinanceInventorySummary {
  const sales = lastSaleMap(orders);
  const rows: FinanceInventoryRow[] = products.map((product) => {
    const lastSoldAt = sales.get(product.id);
    const daysSinceLastSale = lastSoldAt
      ? Math.floor((nowMs - Date.parse(lastSoldAt)) / DAY_MS)
      : null;
    return {
      productId: product.id,
      name: product.name,
      sku: product.sku,
      stock: Math.max(0, product.stock),
      cost: Math.max(0, product.cost),
      price: Math.max(0, product.price),
      valueAtCost: Math.max(0, product.stock) * Math.max(0, product.cost),
      valueAtRetail: Math.max(0, product.stock) * Math.max(0, product.price),
      ...(lastSoldAt ? { lastSoldAt } : {}),
      daysSinceLastSale,
    };
  });
  const dead = (days: number) =>
    rows
      .filter(
        (row) =>
          row.stock > 0 &&
          (row.daysSinceLastSale === null || row.daysSinceLastSale > days),
      )
      .sort((a, b) => b.valueAtCost - a.valueAtCost)
      .slice(0, 50);
  const valueAtCost = rows.reduce((acc, row) => acc + row.valueAtCost, 0);
  const valueAtRetail = rows.reduce((acc, row) => acc + row.valueAtRetail, 0);
  void settings;
  return {
    units: rows.reduce((acc, row) => acc + row.stock, 0),
    valueAtCost,
    valueAtRetail,
    potentialMargin: valueAtRetail - valueAtCost,
    deadStock60: dead(60),
    deadStock90: dead(90),
  };
}

export function buildSupplierList(
  products: Product[],
  settings: StoreSettings,
  limit = 100,
): FinanceSupplierRow[] {
  const fallback = settings.defaultLowStockThreshold ?? 3;
  return products
    .filter((product) => product.active)
    .map((product) => {
      const threshold = product.lowStockThreshold ?? fallback;
      const targetStock = Math.max(5, (threshold + 1) * 2);
      const suggestedQty = Math.max(0, targetStock - product.stock);
      return {
        productId: product.id,
        name: product.name,
        sku: product.sku,
        stock: product.stock,
        targetStock,
        suggestedQty,
        unitCost: Math.max(0, product.cost),
        estimatedCost: suggestedQty * Math.max(0, product.cost),
      };
    })
    .filter((row) => row.suggestedQty > 0)
    .sort((a, b) => b.estimatedCost - a.estimatedCost)
    .slice(0, limit);
}

export function buildBundles(
  recognized: Order[],
  productsById: Map<string, Product>,
  limit = 8,
): FinanceBundleSuggestion[] {
  const cheap = new Map<string, { units: number; product?: Product }>();
  const pairs = new Map<string, Map<string, number>>();
  for (const order of recognized) {
    const productIds = order.items.map((item) => item.productId);
    for (const item of order.items) {
      const product = productsById.get(item.productId);
      if (!product || product.price >= 1000) continue;
      const entry = cheap.get(item.productId) ?? { units: 0, product };
      entry.units += item.qty;
      cheap.set(item.productId, entry);
      const bucket = pairs.get(item.productId) ?? new Map<string, number>();
      for (const otherId of productIds) {
        if (otherId === item.productId) continue;
        bucket.set(otherId, (bucket.get(otherId) ?? 0) + 1);
      }
      pairs.set(item.productId, bucket);
    }
  }
  const ordersCount = Math.max(1, recognized.length);
  return Array.from(cheap.entries())
    .filter(([, value]) => value.units > 0)
    .sort((a, b) => b[1].units - a[1].units)
    .slice(0, limit)
    .map(([productId, value]) => {
      const product = value.product!;
      const pairMap = pairs.get(productId);
      let pairedId: string | undefined;
      let pairCount = 0;
      if (pairMap) {
        for (const [id, count] of pairMap.entries()) {
          if (count > pairCount) {
            pairCount = count;
            pairedId = id;
          }
        }
      }
      const pairedProduct = pairedId ? productsById.get(pairedId) : undefined;
      const suggestedDiscountPercent = 5;
      const projectedAovLift = Math.round(
        ((product.price * suggestedDiscountPercent) / 100) * (value.units / ordersCount),
      );
      return {
        productId,
        name: product.name,
        price: product.price,
        units: value.units,
        ...(pairedId ? { pairedProductId: pairedId } : {}),
        ...(pairedProduct ? { pairedName: pairedProduct.name } : {}),
        pairCount,
        suggestedTier: 2,
        suggestedDiscountPercent,
        projectedAovLift,
      };
    });
}

export function buildCashView(kpis: FinanceKpis, recognized: Order[]): {
  moneyIn: number;
  moneyOut: number;
  netCash: number;
  note: 'estimate';
} {
  const moneyIn = recognized
    .filter((order) => order.paymentStatus === 'paid')
    .reduce((acc, order) => acc + Math.max(0, order.total), 0);
  const moneyOut =
    kpis.cogs +
    kpis.shippingCost +
    kpis.paymentFees +
    kpis.packagingCost +
    kpis.adCost +
    kpis.fixedCosts;
  return { moneyIn, moneyOut, netCash: moneyIn - moneyOut, note: 'estimate' };
}

// ---------------- REPORTS ----------------

function monthlyRanges(nowMs: number, settings: StoreSettings, months = 12): { key: string; fromKey: string; toKey: string; days: number; complete: boolean }[] {
  const todayKey = getStoreDateKey(new Date(nowMs), settings);
  const [year, month] = todayKey.split('-').map(Number);
  const result: { key: string; fromKey: string; toKey: string; days: number; complete: boolean }[] = [];
  for (let offset = months - 1; offset >= 0; offset -= 1) {
    const date = new Date(Date.UTC(year, month - 1 - offset, 1));
    const y = date.getUTCFullYear();
    const m = date.getUTCMonth() + 1;
    const key = `${y}-${String(m).padStart(2, '0')}`;
    const fromKey = `${key}-01`;
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const fullToKey = `${key}-${String(lastDay).padStart(2, '0')}`;
    const complete = fullToKey < todayKey;
    const toKey = complete ? fullToKey : todayKey;
    const days = Math.max(1, diffDaysKeys(fromKey, toKey) + 1);
    result.push({ key, fromKey, toKey, days, complete });
  }
  return result;
}

export function buildMonthlyPnl(
  orders: Order[],
  productsById: Map<string, Product>,
  finance: FinanceSettings,
  nowMs: number,
  settings: StoreSettings,
): FinanceMonthlyPnlRow[] {
  return monthlyRanges(nowMs, settings).map((range) => {
    const scope = orders.filter((order) => {
      const key = getStoreDateKey(new Date(Date.parse(order.createdAt)), settings);
      return keyInRange(key, range.fromKey, range.toKey);
    });
    const daysInMonth = new Date(
      Date.UTC(Number(range.key.slice(0, 4)), Number(range.key.slice(5, 7)), 0),
    ).getUTCDate();
    const aggregate = aggregateFinance(scope, productsById, finance, range.days, daysInMonth);
    const k = aggregate.kpis;
    return {
      month: range.key,
      revenue: k.grossRevenue,
      netRevenue: k.netRevenue,
      cogs: k.cogs,
      grossMargin: k.grossMargin,
      shippingCost: k.shippingCost,
      paymentFees: k.paymentFees,
      packagingCost: k.packagingCost,
      adCost: k.adCost,
      returnsProvision: k.returnsProvision,
      contribution: k.contribution,
      fixedCosts: k.fixedCosts,
      netProfit: k.netProfit,
      orders: k.orders,
    };
  });
}

export function buildVatSummary(kpis: FinanceKpis, finance: FinanceSettings): FinanceVatSummary {
  const outputVat = finance.taxMode === 'vat' ? kpis.vatAmount : 0;
  const turnoverTax = finance.taxMode === 'turnover' ? kpis.turnoverTax : 0;
  const inputVatEstimate =
    finance.taxMode === 'vat' && finance.vatRate > 0
      ? Math.round((kpis.cogs * finance.vatRate) / (100 + finance.vatRate))
      : 0;
  return {
    taxMode: finance.taxMode,
    vatRate: finance.vatRate,
    turnoverTaxRate: finance.turnoverTaxRate,
    outputVat,
    inputVatEstimate,
    turnoverTax,
    netVat: outputVat - inputVatEstimate + turnoverTax,
  };
}

export function buildDailyChart(
  recognized: Order[],
  amountsById: Map<string, OrderAmounts>,
  range: FinancePeriodRange,
  settings: StoreSettings,
): FinanceDailyPoint[] {
  const { fromKey, toKey } = rangeKeys(range);
  const points = new Map<string, FinanceDailyPoint>();
  let cursor = fromKey;
  let guard = 0;
  while (cursor <= toKey && guard < 4000) {
    points.set(cursor, { date: cursor, revenue: 0, netRevenue: 0, contribution: 0, orders: 0 });
    cursor = addDaysToKey(cursor, 1);
    guard += 1;
  }
  for (const order of recognized) {
    const key = getStoreDateKey(new Date(Date.parse(order.createdAt)), settings);
    const point = points.get(key);
    const amounts = amountsById.get(order.id);
    if (!point || !amounts) continue;
    point.revenue += amounts.revenue;
    point.netRevenue += amounts.netRevenue;
    point.contribution += amounts.contribution;
    point.orders += 1;
  }
  return Array.from(points.values());
}

// ---------------- DECISION TOOLS ----------------

export function evaluatePriceWarning(params: {
  price: number;
  cost: number;
  finance: FinanceSettings;
  paymentMethod?: PaymentMethod;
  shippingMethod?: ShippingMethod;
}): FinancePriceWarning {
  const { price, cost, finance } = params;
  const shippingMethod = params.shippingMethod ?? 'yerevan_courier';
  const typicalShipping = finance.shippingCostToUs[shippingMethod] ?? 0;
  const feeRate = finance.paymentFeePercent[params.paymentMethod ?? 'cash_on_delivery'] ?? 0;
  const typicalFee = Math.round((price * feeRate) / 100);
  const packaging = finance.packagingCostPerOrder;
  const grossProfit = price - cost;
  const netContribution = grossProfit - typicalShipping - typicalFee - packaging;
  const netMarginPercent = percent(netContribution, price);
  const level: FinancePriceWarning['level'] =
    netContribution <= 0
      ? 'loss'
      : netMarginPercent < finance.minProductMarginPercent
        ? 'low'
        : 'ok';
  return {
    level,
    price,
    cost,
    grossProfit,
    typicalShipping,
    typicalFee,
    packaging,
    netContribution,
    netMarginPercent,
  };
}

export function simulateMarkupChange(params: {
  orders: Order[];
  productsById: Map<string, Product>;
  finance: FinanceSettings;
  current: FinanceKpis;
  input: FinanceSimulatorInput;
}): FinanceSimulatorResult {
  const { orders, productsById, current, input } = params;
  const delta = Number.isFinite(input.markupDeltaPercent) ? input.markupDeltaPercent : 0;
  let deltaGross = 0;
  let affectedLines = 0;
  const affectedProducts = new Set<string>();

  for (const order of orders) {
    if (!isRecognizedOrder(order)) continue;
    for (const item of order.items) {
      const product = productsById.get(item.productId);
      const inScope =
        input.scope === 'all' ||
        (input.scope === 'category' && product?.categoryId === input.categoryId) ||
        (input.scope === 'band' && priceBandOf(item.price) === input.band);
      if (!inScope) continue;
      const nextPrice =
        item.price > 0 ? Math.max(10, roundToNearest10(item.price * (1 + delta / 100))) : item.price;
      deltaGross += (nextPrice - item.price) * item.qty;
      affectedLines += 1;
      affectedProducts.add(item.productId);
    }
  }

  const taxRate = current.grossRevenue > 0 ? current.taxAmount / current.grossRevenue : 0;
  const feeRate = current.grossRevenue > 0 ? current.paymentFees / current.grossRevenue : 0;
  const netDelta = Math.round(deltaGross * (1 - taxRate));
  const feeDelta = Math.round(deltaGross * feeRate);
  const projectedRevenue = current.grossRevenue + deltaGross;
  const projectedNetRevenue = current.netRevenue + netDelta;
  const projectedContribution = current.contribution + netDelta - feeDelta;
  const projectedNetProfit = projectedContribution - current.fixedCosts;
  const projectedAvg = current.orders > 0 ? projectedContribution / current.orders : 0;
  const projectedBreakEven =
    current.fixedCosts > 0 && projectedAvg > 0
      ? Math.ceil(current.fixedCosts / projectedAvg)
      : 0;
  return {
    affectedLines,
    affectedProducts: affectedProducts.size,
    currentRevenue: current.grossRevenue,
    projectedRevenue: Math.round(projectedRevenue),
    revenueDelta: Math.round(deltaGross),
    currentContribution: current.contribution,
    projectedContribution: Math.round(projectedContribution),
    contributionDelta: Math.round(projectedContribution - current.contribution),
    currentBreakEvenOrders: current.breakEvenOrders,
    projectedBreakEvenOrders: projectedBreakEven,
    currentNetMarginPercent: current.netMarginPercent,
    projectedNetMarginPercent: percent(projectedNetProfit, projectedNetRevenue),
  };
}

export function recommendFreeShipping(params: {
  orders: Order[];
  kpis: FinanceKpis;
  finance: FinanceSettings;
  currentThreshold: number;
}): FinanceFreeShippingRecommendation {
  const { orders, kpis, currentThreshold } = params;
  const recognized = orders.filter(isRecognizedOrder);
  const thresholds = new Set<number>([0, currentThreshold]);
  for (let threshold = 5000; threshold <= 100000; threshold += 5000) {
    thresholds.add(threshold);
  }
  const avgContribution = kpis.avgContributionPerOrder;
  const curve: FinanceFreeShippingPoint[] = Array.from(thresholds)
    .sort((a, b) => a - b)
    .map((threshold) => {
      let affectedOrders = 0;
      let lostShippingRevenue = 0;
      for (const order of recognized) {
        if (order.shipping.method === 'pickup') continue;
        if (order.subtotal >= threshold) {
          affectedOrders += 1;
          lostShippingRevenue += Math.max(0, order.shipping.cost);
        }
      }
      const projectedContribution = kpis.contribution - lostShippingRevenue;
      const breakEvenExtraOrders =
        lostShippingRevenue > 0 && avgContribution > 0
          ? Math.ceil(lostShippingRevenue / avgContribution)
          : 0;
      return {
        threshold,
        affectedOrders,
        affectedShare: percent(affectedOrders, recognized.length),
        lostShippingRevenue,
        projectedContribution,
        breakEvenExtraOrders,
        requiredUpliftPercent: percent(breakEvenExtraOrders, kpis.orders),
      };
    });

  const candidates = curve.filter(
    (point) => point.affectedShare >= 10 && point.affectedShare <= 80,
  );
  const recommended =
    candidates.length > 0
      ? candidates.reduce((best, point) =>
          point.requiredUpliftPercent < best.requiredUpliftPercent ? point : best,
        )
      : undefined;
  return {
    currentThreshold,
    recommendedThreshold: recommended?.threshold ?? currentThreshold,
    curve,
  };
}

// ---------------- MAIN REPORT ----------------

export type FinanceReportInput = {
  orders: Order[];
  products: Product[];
  categories: Category[];
  brands: Brand[];
  settings: StoreSettings;
  period: AdminStatsPeriod;
  nowMs: number;
};

/**
 * Resolves a period and the orders inside it using store-timezone date keys.
 * Shared by the report and the price simulator so both see the same scope.
 */
export function financeScopeForPeriod(
  orders: Order[],
  settings: StoreSettings,
  period: AdminStatsPeriod,
  nowMs: number,
): { range: FinancePeriodRange; scope: Order[]; daysInMonth: number } {
  const range = resolveFinancePeriod(period, nowMs, settings);
  const { fromKey, toKey } = rangeKeys(range);
  const dateKeyOf = (order: Order) =>
    getStoreDateKey(new Date(Date.parse(order.createdAt)), settings);
  return {
    range,
    scope: orders.filter((order) => keyInRange(dateKeyOf(order), fromKey, toKey)),
    daysInMonth: daysInMonthFor(nowMs, settings),
  };
}

function daysInMonthFor(nowMs: number, settings: StoreSettings): number {
  const todayKey = getStoreDateKey(new Date(nowMs), settings);
  return new Date(
    Date.UTC(Number(todayKey.slice(0, 4)), Number(todayKey.slice(5, 7)), 0),
  ).getUTCDate();
}

export function buildFinanceReport(input: FinanceReportInput): FinanceReport {
  const { orders, products, categories, brands, settings, period, nowMs } = input;
  const finance = resolveFinanceSettings(settings);
  const { range, scope, daysInMonth } = financeScopeForPeriod(
    orders,
    settings,
    period,
    nowMs,
  );
  const prevFromKey = new Date(range.prevFromMs).toISOString().slice(0, 10);
  const prevToKey = new Date(range.prevToMs).toISOString().slice(0, 10);
  const productsById = new Map(products.map((product) => [product.id, product]));
  const dateKeyOf = (order: Order) =>
    getStoreDateKey(new Date(Date.parse(order.createdAt)), settings);

  const prevScope = orders.filter((order) =>
    keyInRange(dateKeyOf(order), prevFromKey, prevToKey),
  );

  const currentAggregate = aggregateFinance(
    scope,
    productsById,
    finance,
    range.days,
    daysInMonth,
  );
  const previousAggregate = aggregateFinance(
    prevScope,
    productsById,
    finance,
    range.days,
    daysInMonth,
  );

  const dimensions = buildDimensions(
    currentAggregate.recognized,
    productsById,
    categories,
    brands,
    finance,
    currentAggregate.amountsById,
  );

  const lossOrders = currentAggregate.rows
    .filter((row) => row.profitStatus === 'loss')
    .sort((a, b) => a.netProfit - b.netProfit)
    .slice(0, 20)
    .map((row) => ({
      key: row.id,
      labelHy: row.id,
      labelRu: row.id,
      value: row.netProfit,
      secondary: row.revenue,
      orderId: row.id,
    }));

  const productsDimension = dimensions.product;
  const lossProducts = productsDimension.filter((row) => row.status === 'loss').slice(0, 20);
  const belowTargetProducts = productsDimension
    .filter(
      (row) => row.status !== 'loss' && row.contributionPercent < finance.targetMarginPercent,
    )
    .slice(0, 20);
  const bestContributionProducts = productsDimension.slice(0, 10);
  const shippingOverGross = productsDimension
    .filter((row) => row.shippingExceedsGross)
    .slice(0, 20);

  const inventory = buildInventory(products, orders, settings, nowMs);
  const supplierList = buildSupplierList(products, settings);

  return {
    period,
    range,
    current: currentAggregate.kpis,
    previous: previousAggregate.kpis,
    orders: currentAggregate.rows,
    chart: buildDailyChart(
      currentAggregate.recognized,
      currentAggregate.amountsById,
      range,
      settings,
    ),
    dimensions,
    alerts: {
      lossOrders,
      lossProducts,
      belowTargetProducts,
      bestContributionProducts,
      shippingOverGross,
    },
    monthlyPnl: buildMonthlyPnl(orders, productsById, finance, nowMs, settings),
    vat: buildVatSummary(currentAggregate.kpis, finance),
    inventory,
    supplierList,
    cash: buildCashView(currentAggregate.kpis, currentAggregate.recognized),
    freeShipping: recommendFreeShipping({
      orders: scope,
      kpis: currentAggregate.kpis,
      finance,
      currentThreshold: settings.freeShippingThreshold ?? 50000,
    }),
    bundles: buildBundles(currentAggregate.recognized, productsById),
    settings: finance,
    generatedAt: new Date(nowMs).toISOString(),
  };
}

/**
 * Per-order profit used by tests and the order page (variable costs included,
 * fixed costs excluded). Snapshot-first so history is immutable.
 */
export function computeOrderProfit(
  order: Order,
  productsById: Map<string, Product>,
  finance: FinanceSettings,
): FinanceOrderRow {
  const amounts = orderAmounts(order, productsById, finance);
  const netMarginPercent = percent(amounts.contribution, amounts.netRevenue);
  return {
    id: order.id,
    createdAt: order.createdAt,
    orderStatus: order.status,
    paymentStatus: order.paymentStatus,
    revenue: amounts.revenue,
    netRevenue: amounts.netRevenue,
    taxAmount: amounts.taxAmount,
    cogs: amounts.cogs,
    shippingCharged: order.shipping.cost,
    shippingCost: amounts.shippingCost,
    paymentFee: amounts.paymentFee,
    packagingCost: amounts.packagingCost,
    adCost: amounts.adCost,
    returnsProvision: amounts.returnsProvision,
    contribution: amounts.contribution,
    allocatedFixed: 0,
    netProfit: amounts.contribution,
    netMarginPercent,
    contributionPercent: percent(amounts.contribution, amounts.netRevenue),
    profitStatus: profitStatus(amounts.contribution, netMarginPercent, finance),
    costEstimated: amounts.costEstimated,
  };
}

export function financeDimensionsForDisplay(): { kind: FinanceDimensionKind; labelKey: string }[] {
  return [
    { kind: 'product', labelKey: 'finance.dimension.product' },
    { kind: 'category', labelKey: 'finance.dimension.category' },
    { kind: 'brand', labelKey: 'finance.dimension.brand' },
    { kind: 'priceBand', labelKey: 'finance.dimension.priceBand' },
    { kind: 'shippingMethod', labelKey: 'finance.dimension.shippingMethod' },
    { kind: 'region', labelKey: 'finance.dimension.region' },
    { kind: 'coupon', labelKey: 'finance.dimension.coupon' },
    { kind: 'channel', labelKey: 'finance.dimension.channel' },
  ];
}
