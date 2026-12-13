import { describe, expect, it } from 'vitest';
import type {
  FinanceSettings,
  Order,
  OrderItem,
  Product,
  StoreSettings,
} from '../../services/types';
import {
  DEFAULT_FINANCE_SETTINGS,
  aggregateFinance,
  buildFinanceReport,
  buildVatSummary,
  computeOrderFinanceSnapshot,
  computeOrderProfit,
  evaluatePriceWarning,
  normalizeFinanceSettings,
  priceBandOf,
  recommendFreeShipping,
  resolveFinancePeriod,
  simulateMarkupChange,
} from '../finance';

function makeSettings(overrides: Partial<StoreSettings> = {}): StoreSettings {
  return {
    storeName: { hy: 'LUMEX', ru: 'LUMEX' },
    tagline: { hy: '', ru: '' },
    contactPhone: '+37410554433',
    contactEmail: 'info@lumex.am',
    address: { hy: 'Երևան', ru: 'Ереван' },
    workingHours: { hy: '', ru: '' },
    regions: [],
    socialLinks: {},
    freeShippingThreshold: 50000,
    vatRate: 20,
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeFinance(overrides: Partial<FinanceSettings> = {}): FinanceSettings {
  return normalizeFinanceSettings({
    ...DEFAULT_FINANCE_SETTINGS,
    shippingCostToUs: {
      yerevan_courier: 1000,
      regions_courier: 1500,
      pickup: 0,
      courier: 1000,
    },
    packagingCostPerOrder: 100,
    paymentFeePercent: {
      cash_on_delivery: 0,
      card_on_delivery: 0,
      bank_transfer: 0,
      idram: 2,
      telcell: 2,
      arca_online: 2,
    },
    acquisitionCostMode: 'per_order',
    acquisitionCostPerOrder: 100,
    fixedMonthlyCosts: [{ id: 'rent', name: { hy: 'Վարձ', ru: 'Аренда' }, amount: 30000 }],
    returnsAllowancePercent: 0,
    targetMarginPercent: 25,
    minProductMarginPercent: 10,
    ...overrides,
  });
}

function makeProduct(id: string, cost: number, price: number, extra: Partial<Product> = {}): Product {
  return {
    id,
    slug: id,
    sku: `LX-${id}`,
    name: { hy: `Ապրանք ${id}`, ru: `Товар ${id}` },
    description: { hy: '', ru: '' },
    categoryId: 'cat-1',
    brandId: 'brand-1',
    price,
    originalPrice: price,
    cost,
    markupPercent: 50,
    internalCode: 1000,
    stock: 10,
    active: true,
    images: [],
    specs: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    ...extra,
  };
}

function makeOrder(params: {
  id: string;
  createdAt: string;
  items: OrderItem[];
  total: number;
  shippingCost: number;
  method?: Order['shipping']['method'];
  payment?: Order['payment'];
  vatAmount?: number;
  subtotal?: number;
  discount?: number;
  status?: Order['status'];
  paymentStatus?: Order['paymentStatus'];
  couponCode?: string;
  userId?: string;
  snapshotFinance?: FinanceSettings;
}): Order {
  const subtotal =
    params.subtotal ??
    params.items.reduce((sum, item) => sum + item.price * item.qty, 0);
  const finance =
    params.snapshotFinance ??
    makeFinance({
      shippingCostToUs: {
        yerevan_courier: 1000,
        regions_courier: 1500,
        pickup: 0,
        courier: 1000,
      },
    });
  const snapshot = computeOrderFinanceSnapshot({
    items: params.items,
    total: params.total,
    shippingMethod: params.method ?? 'yerevan_courier',
    payment: params.payment ?? 'cash_on_delivery',
    vatAmount: params.vatAmount ?? 0,
    finance,
    nowMs: Date.parse(params.createdAt),
  });
  return {
    id: params.id,
    ...(params.userId ? { userId: params.userId } : {}),
    items: params.items,
    customer: { name: 'Թեստ', phone: '+37491111222' },
    shipping: {
      region: 'yerevan',
      city: 'Երևան',
      address: 'Աբովյան 1',
      method: params.method ?? 'yerevan_courier',
      cost: params.shippingCost,
    },
    payment: params.payment ?? 'cash_on_delivery',
    paymentStatus: params.paymentStatus ?? 'paid',
    subtotal,
    discount: params.discount ?? 0,
    total: params.total,
    vatRate: 20,
    vatAmount: params.vatAmount ?? 0,
    ...(params.couponCode ? { couponCode: params.couponCode } : {}),
    status: params.status ?? 'delivered',
    statusHistory: [],
    createdAt: params.createdAt,
    finance: snapshot,
  };
}

const NOW = Date.parse('2026-03-15T10:00:00.000Z');
const DAY = 86_400_000;

function fixtureOrders(finance: FinanceSettings): Order[] {
  return [
    makeOrder({
      id: 'ORD-20001',
      createdAt: '2026-03-10T08:00:00.000Z',
      items: [{ productId: 'p1', name: { hy: 'A', ru: 'A' }, price: 10000, qty: 1, cost: 4000 }],
      subtotal: 10000,
      total: 12000,
      shippingCost: 2000,
      vatAmount: 2000,
      snapshotFinance: finance,
      userId: 'u1',
      couponCode: 'WELCOME',
    }),
    makeOrder({
      id: 'ORD-20002',
      createdAt: '2026-03-11T08:00:00.000Z',
      items: [{ productId: 'p2', name: { hy: 'B', ru: 'B' }, price: 5000, qty: 1, cost: 2000 }],
      subtotal: 5000,
      total: 6000,
      shippingCost: 1000,
      vatAmount: 1000,
      method: 'pickup',
      snapshotFinance: finance,
    }),
  ];
}

describe('finance engine — snapshots & tax', () => {
  it('computes a frozen snapshot with VAT, fees, packaging and contribution', () => {
    const finance = makeFinance();
    const snapshot = computeOrderFinanceSnapshot({
      items: [{ price: 12000, qty: 1, cost: 4000 }],
      total: 12000,
      shippingMethod: 'yerevan_courier',
      payment: 'idram',
      vatAmount: 2000,
      finance,
      nowMs: NOW,
    });
    expect(snapshot.goodsCost).toBe(4000);
    expect(snapshot.shippingCostToUs).toBe(1000);
    expect(snapshot.packagingCost).toBe(100);
    expect(snapshot.paymentFee).toBe(240);
    expect(snapshot.adCost).toBe(100);
    expect(snapshot.taxAmount).toBe(2000);
    expect(snapshot.netRevenue).toBe(10000);
    expect(snapshot.contribution).toBe(10000 - 4000 - 1000 - 240 - 100 - 100);
  });

  it('never rewrites an old order when product cost or finance settings change', () => {
    const finance = makeFinance();
    const order = fixtureOrders(finance)[0];
    const before = computeOrderProfit(order, new Map(), finance);
    const changedFinance = makeFinance({ acquisitionCostPerOrder: 9999, packagingCostPerOrder: 5000 });
    const product = makeProduct('p1', 99_000, 10_000);
    const after = computeOrderProfit(order, new Map([[product.id, product]]), changedFinance);
    expect(after.cogs).toBe(before.cogs);
    expect(after.contribution).toBe(before.contribution);
    expect(after.netProfit).toBe(before.netProfit);
  });

  it('handles turnover tax and no-tax modes', () => {
    const finance = makeFinance({ taxMode: 'turnover', turnoverTaxRate: 5 });
    const snapshot = computeOrderFinanceSnapshot({
      items: [{ price: 10000, qty: 1, cost: 4000 }],
      total: 10000,
      shippingMethod: 'pickup',
      payment: 'cash_on_delivery',
      finance,
      nowMs: NOW,
    });
    expect(snapshot.taxAmount).toBe(500);
    expect(snapshot.netRevenue).toBe(9500);
    expect(snapshot.turnoverTaxRate).toBe(5);
  });

  it('derives figures for legacy orders without a snapshot and flags estimated costs', () => {
    const finance = makeFinance();
    const legacy: Order = {
      ...fixtureOrders(finance)[0],
      finance: undefined,
      items: [{ productId: 'p1', name: { hy: 'A', ru: 'A' }, price: 10000, qty: 1 }],
    };
    const row = computeOrderProfit(legacy, new Map(), finance);
    expect(row.costEstimated).toBe(true);
    expect(row.cogs).toBe(0);
    expect(row.netRevenue).toBe(10000);
  });
});

describe('finance engine — period aggregation', () => {
  it('matches hand-computed KPIs for a scripted fixture', () => {
    const finance = makeFinance();
    const orders = fixtureOrders(finance);
    const result = aggregateFinance(orders, new Map(), finance, 30, 31);
    const k = result.kpis;
    expect(k.orders).toBe(2);
    expect(k.grossRevenue).toBe(18000);
    expect(k.netRevenue).toBe(15000);
    expect(k.taxAmount).toBe(3000);
    expect(k.cogs).toBe(6000);
    expect(k.grossMargin).toBe(9000);
    expect(k.shippingRevenue).toBe(3000);
    expect(k.shippingCost).toBe(1000);
    expect(k.paymentFees).toBe(0);
    expect(k.packagingCost).toBe(200);
    expect(k.adCost).toBe(200);
    expect(k.contribution).toBe(15000 - 6000 - 1000 - 200 - 200);
    expect(k.fixedCosts).toBe(30000);
    expect(k.netProfit).toBe(-22400);
    expect(k.aov).toBe(9000);
    expect(k.costPerOrder).toBe(700);
    expect(k.avgContributionPerOrder).toBe(3800);
    expect(k.breakEvenOrders).toBe(8);
    expect(k.cancellationRate).toBe(0);
  });

  it('allocates fixed costs so per-order rows always add up to the period KPIs', () => {
    const finance = makeFinance();
    const result = aggregateFinance(fixtureOrders(finance), new Map(), finance, 30, 31);
    const sum = (pick: (row: (typeof result.rows)[number]) => number) =>
      result.rows.reduce((acc, row) => acc + pick(row), 0);
    expect(sum((row) => row.netRevenue)).toBe(result.kpis.netRevenue);
    expect(sum((row) => row.contribution)).toBe(result.kpis.contribution);
    expect(sum((row) => row.allocatedFixed)).toBe(result.kpis.fixedCosts);
    expect(sum((row) => row.netProfit)).toBe(result.kpis.netProfit);
    expect(result.rows.every((row) => row.netRevenue >= 0)).toBe(true);
  });

  it('keeps product/category/brand breakdowns equal to the KPIs', () => {
    const finance = makeFinance();
    const products = [makeProduct('p1', 4000, 10000), makeProduct('p2', 2000, 5000)];
    const report = buildFinanceReport({
      orders: fixtureOrders(finance),
      products,
      categories: [
        { id: 'cat-1', slug: 'cat-1', name: { hy: 'Կատ', ru: 'Кат' }, parentId: null },
      ],
      brands: [{ id: 'brand-1', slug: 'brand-1', name: 'Brand' }],
      settings: makeSettings({ finance }),
      period: { from: '2026-03-01', to: '2026-03-31' },
      nowMs: NOW,
    });
    expect(report.current.netRevenue).toBe(15000);
    for (const kind of ['product', 'category', 'brand'] as const) {
      const rows = report.dimensions[kind];
      expect(rows.reduce((acc, row) => acc + row.netRevenue, 0)).toBe(report.current.netRevenue);
      expect(rows.reduce((acc, row) => acc + row.contribution, 0)).toBe(
        report.current.contribution,
      );
    }
  });

  it('excludes cancelled, returned and refunded orders from revenue but counts them', () => {
    const finance = makeFinance();
    const base = fixtureOrders(finance);
    const cancelled = {
      ...base[0],
      id: 'ORD-20003',
      status: 'cancelled' as const,
      finance: undefined,
    };
    const returned = { ...base[1], id: 'ORD-20004', status: 'returned' as const };
    const result = aggregateFinance([...base, cancelled, returned], new Map(), finance, 30, 31);
    expect(result.kpis.orders).toBe(2);
    expect(result.kpis.cancelledOrders).toBe(1);
    expect(result.kpis.refundedOrders).toBe(1);
    expect(result.kpis.refunds).toBe(6000);
    expect(result.kpis.cancellationRate).toBe(33.3);
  });

  it('is deterministic and never yields NaN for random carts', () => {
    const finance = makeFinance({ fixedMonthlyCosts: [], acquisitionCostPerOrder: 0 });
    let seed = 42;
    const random = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const products = Array.from({ length: 30 }, (_, index) =>
      makeProduct(`p${index}`, Math.round(random() * 50000), Math.round(random() * 80000) + 100),
    );
    const productsById = new Map(products.map((product) => [product.id, product]));
    const orders: Order[] = Array.from({ length: 60 }, (_, index) => {
      const itemCount = 1 + Math.floor(random() * 4);
      const items: OrderItem[] = Array.from({ length: itemCount }, () => {
        const product = products[Math.floor(random() * products.length)];
        const qty = 1 + Math.floor(random() * 3);
        return {
          productId: product.id,
          name: product.name,
          price: product.price,
          qty,
          cost: product.cost,
        };
      });
      const subtotal = items.reduce((sum, item) => sum + item.price * item.qty, 0);
      const method = random() > 0.5 ? 'yerevan_courier' : 'pickup';
      const shipping = method === 'pickup' ? 0 : 1000;
      const total = subtotal + shipping;
      return makeOrder({
        id: `ORD-3${String(index).padStart(4, '0')}`,
        createdAt: new Date(Date.parse('2026-03-01T00:00:00Z') + index * 60_000).toISOString(),
        items,
        subtotal,
        total,
        shippingCost: shipping,
        method,
        vatAmount: Math.round((total * 20) / 120),
        snapshotFinance: finance,
      });
    });
    const result = aggregateFinance(orders, productsById, finance, 30, 31);
    const values = Object.values(result.kpis);
    expect(values.every((value) => typeof value === 'number' && Number.isFinite(value))).toBe(true);
    expect(result.kpis.netRevenue).toBeGreaterThanOrEqual(0);
    expect(result.rows.reduce((acc, row) => acc + row.netRevenue, 0)).toBe(result.kpis.netRevenue);
    expect(result.rows.reduce((acc, row) => acc + row.netProfit, 0)).toBe(result.kpis.netProfit);
  });
});

describe('finance engine — periods, tools and warnings', () => {
  it('resolves today/week/month/custom ranges with a previous window', () => {
    const today = resolveFinancePeriod('today', NOW, makeSettings());
    expect(today.days).toBe(1);
    const week = resolveFinancePeriod(7, NOW, makeSettings());
    expect(week.days).toBe(7);
    expect(week.prevToMs).toBeLessThan(week.fromMs);
    const custom = resolveFinancePeriod({ from: '2026-03-01', to: '2026-03-31' }, NOW, makeSettings());
    expect(custom.days).toBe(31);
    const swapped = resolveFinancePeriod({ from: '2026-03-31', to: '2026-03-01' }, NOW, makeSettings());
    expect(swapped.days).toBe(31);
  });

  it('simulates a markup change and projects margin and break-even', () => {
    const finance = makeFinance();
    const products = [makeProduct('p1', 4000, 10000), makeProduct('p2', 2000, 5000)];
    const productsById = new Map(products.map((product) => [product.id, product]));
    const result = aggregateFinance(fixtureOrders(finance), productsById, finance, 30, 31);
    const projected = simulateMarkupChange({
      orders: fixtureOrders(finance),
      productsById,
      finance,
      current: result.kpis,
      input: { scope: 'all', markupDeltaPercent: 10 },
    });
    expect(projected.affectedLines).toBe(2);
    expect(projected.revenueDelta).toBe(1500);
    expect(projected.projectedRevenue).toBe(result.kpis.grossRevenue + 1500);
    expect(projected.projectedContribution).toBeGreaterThan(result.kpis.contribution);
    expect(projected.projectedBreakEvenOrders).toBeLessThanOrEqual(
      result.kpis.breakEvenOrders === 0 ? 99999 : result.kpis.breakEvenOrders,
    );
  });

  it('builds a free-shipping curve and recommends a threshold from real data', () => {
    const finance = makeFinance();
    const result = aggregateFinance(fixtureOrders(finance), new Map(), finance, 30, 31);
    const recommendation = recommendFreeShipping({
      orders: fixtureOrders(finance),
      kpis: result.kpis,
      finance,
      currentThreshold: 50000,
    });
    expect(recommendation.curve.length).toBeGreaterThan(10);
    expect(recommendation.curve.some((point) => point.threshold === 50000)).toBe(true);
    const zero = recommendation.curve.find((point) => point.threshold === 0);
    // Pickup orders are never affected by a free-shipping threshold.
    expect(zero?.affectedOrders).toBe(1);
    expect(zero?.lostShippingRevenue).toBe(2000);
    expect(recommendation.recommendedThreshold).toBeGreaterThanOrEqual(0);
  });

  it('warns when a retail price cannot absorb shipping, fees and packaging', () => {
    const finance = makeFinance();
    const warning = evaluatePriceWarning({ price: 500, cost: 400, finance });
    expect(warning.level).toBe('loss');
    expect(warning.netContribution).toBeLessThan(0);
    const healthy = evaluatePriceWarning({ price: 20000, cost: 4000, finance });
    expect(healthy.level).toBe('ok');
  });

  it('computes VAT summary with an input VAT estimate', () => {
    const finance = makeFinance();
    const result = aggregateFinance(fixtureOrders(finance), new Map(), finance, 30, 31);
    const summary = buildVatSummary(result.kpis, finance);
    expect(summary.outputVat).toBe(3000);
    expect(summary.inputVatEstimate).toBe(1000);
    expect(summary.netVat).toBe(2000);
  });

  it('classifies price bands at the documented boundaries', () => {
    expect(priceBandOf(999)).toBe('lt1k');
    expect(priceBandOf(1000)).toBe('1to5k');
    expect(priceBandOf(4999)).toBe('1to5k');
    expect(priceBandOf(5000)).toBe('5to10k');
    expect(priceBandOf(10000)).toBe('10to20k');
    expect(priceBandOf(20000)).toBe('20to50k');
    expect(priceBandOf(50000)).toBe('gt50k');
  });

  it('generates twelve monthly P&L rows and an inventory valuation', () => {
    const finance = makeFinance();
    const products = [makeProduct('p1', 4000, 10000), makeProduct('p2', 2000, 5000)];
    const report = buildFinanceReport({
      orders: fixtureOrders(finance),
      products,
      categories: [],
      brands: [],
      settings: makeSettings({ finance }),
      period: 30,
      nowMs: NOW,
    });
    expect(report.monthlyPnl).toHaveLength(12);
    expect(report.monthlyPnl[report.monthlyPnl.length - 1].month).toBe('2026-03');
    expect(report.inventory.valueAtCost).toBeGreaterThan(0);
    expect(report.supplierList.length).toBeGreaterThanOrEqual(0);
    expect(report.cash.note).toBe('estimate');
    const dayCount = report.chart.length;
    expect(dayCount).toBe(report.range.days);
    expect(report.chart.reduce((acc, point) => acc + point.revenue, 0)).toBe(
      report.current.grossRevenue,
    );
    expect(DAY).toBe(86_400_000);
  });
});
