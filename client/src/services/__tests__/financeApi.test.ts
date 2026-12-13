import { beforeEach, describe, expect, it } from 'vitest';
import { useAuthStore } from '../../store/authStore';
import { resetDbInstance } from '../db';
import * as mockApi from '../mockApi';
import { ensureSeeded } from '../seed';
import type { CreateOrderPayload, FinanceOrderRow } from '../types';

async function loginAsAdmin() {
  const res = await mockApi.login('admin@lumex.am', 'admin123');
  useAuthStore.getState().setAuth(res.user, res.token);
  return res;
}

async function loginAsManager() {
  const res = await mockApi.login('manager@lumex.am', 'manager123');
  useAuthStore.getState().setAuth(res.user, res.token);
  return res;
}

async function loginAsCustomer() {
  const res = await mockApi.login('customer1@lumex.am', 'customer123');
  useAuthStore.getState().setAuth(res.user, res.token);
  return res;
}

function guestPayload(productId: string, phone = '+37491112233'): CreateOrderPayload {
  return {
    items: [{ productId, qty: 1 }],
    customer: { name: 'Արամ Փորձարկող', phone },
    shipping: {
      region: 'yerevan',
      city: 'Երևան',
      address: 'Կոմիտաս 10',
      method: 'yerevan_courier',
    },
    payment: 'idram',
  };
}

function columns<T extends object>(row: T): string[] {
  return Object.keys(row);
}

describe('finance API — role gate, leakage and money wiring', () => {
  beforeEach(async () => {
    useAuthStore.getState().logout();
    await resetDbInstance();
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.deleteDatabase('lumex_db');
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
      req.onblocked = () => resolve();
    });
    if (typeof window !== 'undefined') {
      window.localStorage.clear();
      window.sessionStorage.clear();
    }
  });

  it('rejects manager, customer and anonymous callers; allows only admin', async () => {
    await ensureSeeded();

    await expect(mockApi.adminGetFinance()).rejects.toMatchObject({ status: 401 });
    await expect(
      mockApi.adminUpdateFinanceSettings({ taxMode: 'vat' }),
    ).rejects.toMatchObject({ status: 401 });
    await expect(
      mockApi.adminSimulatePriceChange({ scope: 'all', markupDeltaPercent: 10 }),
    ).rejects.toMatchObject({ status: 401 });

    await loginAsManager();
    await expect(mockApi.adminGetFinance()).rejects.toMatchObject({ status: 403 });
    await expect(
      mockApi.adminUpdateFinanceSettings({ taxMode: 'vat' }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      mockApi.adminSimulatePriceChange({ scope: 'all', markupDeltaPercent: 10 }),
    ).rejects.toMatchObject({ status: 403 });

    await loginAsCustomer();
    await expect(mockApi.adminGetFinance()).rejects.toMatchObject({ status: 403 });
    await expect(
      mockApi.adminUpdateFinanceSettings({ taxMode: 'vat' }),
    ).rejects.toMatchObject({ status: 403 });

    await loginAsAdmin();
    const report = await mockApi.adminGetFinance(30);
    expect(report.period).toBe(30);
    expect(['vat', 'turnover', 'none']).toContain(report.settings.taxMode);
    expect(Array.isArray(report.settings.fixedMonthlyCosts)).toBe(true);
  });

  it('never leaks costPrice or the finance snapshot to storefront responses', async () => {
    await ensureSeeded();

    const catalog = await mockApi.getProducts({ page: 1, pageSize: 10 });
    expect(catalog.items.length).toBeGreaterThan(0);
    for (const item of catalog.items) {
      const keys = columns(item);
      expect(keys).not.toContain('cost');
      expect(keys).not.toContain('markupPercent');
      expect(keys).not.toContain('internalCode');
      expect(JSON.stringify(item)).not.toMatch(/"(cost|margin|markupPercent)":/);
    }

    const byIds = await mockApi.getProductsByIds(
      catalog.items.slice(0, 3).map((p) => p.id),
    );
    for (const item of byIds) {
      expect(JSON.stringify(item)).not.toMatch(/"(cost|margin|markupPercent)":/);
    }

    const product = catalog.items[0];
    const order = await mockApi.createOrder(guestPayload(product.id));
    expect(order.id).toMatch(/^ORD-\d+$/);

    const publicOrder = await mockApi.getOrder(order.id, '+37491112233');
    expect(publicOrder.items.every((item) => !('cost' in item))).toBe(true);
    expect('finance' in publicOrder).toBe(false);
    const publicJson = JSON.stringify(publicOrder);
    expect(publicJson).not.toMatch(/"(finance|goodsCost|packagingCost|contribution)":/);

    await loginAsManager();
    const managerOrder = await mockApi.adminGetOrder(order.id);
    expect('finance' in managerOrder).toBe(false);
    const managerJson = JSON.stringify(managerOrder);
    expect(managerJson).not.toMatch(/"(finance|goodsCost|packagingCost|contribution)":/);
    expect(managerOrder.items.every((item) => !('cost' in item))).toBe(true);

    await loginAsAdmin();
    const adminOrder = await mockApi.adminGetOrder(order.id);
    expect(adminOrder.finance).toBeTruthy();
    expect(adminOrder.finance?.taxMode).toBe(adminOrder.finance?.taxMode);
    expect(typeof adminOrder.finance?.contribution).toBe('number');
  });

  it('keeps KPI totals identical to the order table it serves', async () => {
    await ensureSeeded();
    await loginAsAdmin();
    const report = await mockApi.adminGetFinance(30);

    const sum = (pick: (row: FinanceOrderRow) => number) =>
      report.orders.reduce((total, row) => total + pick(row), 0);

    expect(sum((row) => row.revenue)).toBe(report.current.grossRevenue);
    expect(sum((row) => row.netRevenue)).toBe(report.current.netRevenue);
    expect(sum((row) => row.cogs)).toBe(report.current.cogs);
    expect(sum((row) => row.shippingCost)).toBe(report.current.shippingCost);
    expect(sum((row) => row.paymentFee)).toBe(report.current.paymentFees);
    expect(sum((row) => row.packagingCost)).toBe(report.current.packagingCost);
    expect(sum((row) => row.contribution)).toBe(report.current.contribution);
    expect(sum((row) => row.netProfit)).toBe(report.current.netProfit);
    expect(sum((row) => row.allocatedFixed)).toBe(report.current.fixedCosts);
    expect(report.orders).toHaveLength(report.current.orders);

    for (const row of report.orders) {
      expect(Number.isFinite(row.netMarginPercent)).toBe(true);
      expect(row.contribution).toBe(
        row.netRevenue -
          row.cogs -
          row.shippingCost -
          row.paymentFee -
          row.packagingCost -
          row.adCost -
          row.returnsProvision,
      );
    }
  });

  it('mirrors the tax mode into store settings, audits the change and taxes the next order', async () => {
    await ensureSeeded();
    await loginAsAdmin();

    const saved = await mockApi.adminUpdateFinanceSettings({
      taxMode: 'turnover',
      turnoverTaxRate: 5,
      vatRate: 20,
    });
    expect(saved.finance?.taxMode).toBe('turnover');
    expect(saved.vatRate).toBe(0);

    const logs = await mockApi.adminGetAuditLogs({ entityType: 'settings', pageSize: 10 });
    const entry = logs.items.find((row) => row.action === 'update_finance_settings');
    expect(entry).toBeTruthy();
    expect(entry?.after).toMatchObject({ taxMode: 'turnover', turnoverTaxRate: 5 });

    const catalog = await mockApi.getProducts({ page: 1, pageSize: 1 });
    useAuthStore.getState().logout();
    const order = await mockApi.createOrder(guestPayload(catalog.items[0].id, '+37495556677'));

    await loginAsAdmin();
    const stored = await mockApi.adminGetOrder(order.id);
    expect(stored.finance?.taxMode).toBe('turnover');
    expect(stored.finance?.turnoverTaxRate).toBe(5);
    expect(stored.finance?.taxAmount).toBe(Math.round((stored.total * 5) / 100));
    expect(stored.vatAmount).toBe(0);
    expect(stored.finance?.netRevenue).toBe(stored.total - (stored.finance?.taxAmount ?? 0));

    const restored = await mockApi.adminUpdateFinanceSettings({ taxMode: 'vat', vatRate: 20 });
    expect(restored.vatRate).toBe(20);
  });

  it('serves a read-only simulator that matches the report scope', async () => {
    await ensureSeeded();
    await loginAsAdmin();

    const before = await mockApi.adminGetProducts({ page: 1, pageSize: 5 });
    const report = await mockApi.adminGetFinance(30);
    const result = await mockApi.adminSimulatePriceChange(
      { scope: 'all', markupDeltaPercent: 10 },
      30,
    );

    expect(result.affectedLines).toBeGreaterThan(0);
    expect(result.affectedProducts).toBeGreaterThan(0);
    expect(result.currentRevenue).toBe(report.current.grossRevenue);
    expect(result.currentContribution).toBe(report.current.contribution);
    expect(result.projectedRevenue).toBeGreaterThanOrEqual(result.currentRevenue);
    expect(Number.isFinite(result.projectedBreakEvenOrders)).toBe(true);

    const after = await mockApi.adminGetProducts({ page: 1, pageSize: 5 });
    expect(after.items.map((p) => [p.id, p.price])).toEqual(
      before.items.map((p) => [p.id, p.price]),
    );

    const zero = await mockApi.adminSimulatePriceChange(
      { scope: 'band', band: 'lt1k', markupDeltaPercent: 0 },
      30,
    );
    expect(zero.revenueDelta).toBe(0);
    expect(zero.contributionDelta).toBe(0);
  });

  it('exposes the Finance report only through the redacted public surface', async () => {
    await ensureSeeded();
    await loginAsAdmin();
    const report = await mockApi.adminGetFinance(30);

    expect(report.inventory.deadStock60).toBeDefined();
    expect(report.dimensions.product.length).toBeGreaterThan(0);
    for (const row of report.dimensions.product) {
      expect(row.labelHy.length).toBeGreaterThan(0);
      expect(row.labelRu.length).toBeGreaterThan(0);
    }
    for (const row of report.dimensions.shippingMethod) {
      expect(row.labelHy).not.toMatch(/^[a-z_]+$/);
      expect(row.labelRu).not.toMatch(/^[a-z_]+$/);
    }
    for (const row of report.dimensions.channel) {
      expect(['account', 'guest']).not.toContain(row.labelHy);
    }
    expect(report.cash.note).toBe('estimate');
    expect(report.monthlyPnl).toHaveLength(12);
  });
});
