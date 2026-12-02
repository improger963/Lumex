import { beforeEach, describe, expect, it } from 'vitest';
import { useAuthStore } from '../../store/authStore';
import { getDb, resetDbInstance } from '../db';
import * as mockApi from '../mockApi';
import { ensureSeeded } from '../seed';

async function loginAsAdmin() {
  const res = await mockApi.login('admin@lumex.am', 'admin123');
  useAuthStore.getState().setAuth(res.user, res.token);
  return res;
}

describe('mockApi functional hardening', () => {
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

  it('seeds 300 LX- products, supports pageSize 300 & 1000, and returns all 150 cart IDs', async () => {
    await ensureSeeded();

    const page300 = await mockApi.getProducts({
      page: 1,
      pageSize: 300,
      activeOnly: false,
    });
    expect(page300.pageSize).toBe(300);
    expect(page300.items).toHaveLength(300);
    expect(page300.total).toBe(300);
    expect(page300.items.every((p) => p.sku.startsWith('LX-'))).toBe(true);
    expect(page300.items.some((p) => p.sku.startsWith('PG-'))).toBe(false);

    await loginAsAdmin();
    const admin1000 = await mockApi.adminGetProducts({ page: 1, pageSize: 1000 });
    expect(admin1000.pageSize).toBe(1000);
    expect(admin1000.items).toHaveLength(300);

    const orders1000 = await mockApi.adminGetOrders({ page: 1, pageSize: 1000 });
    expect(orders1000.pageSize).toBe(1000);
    expect(orders1000.items.length).toBeGreaterThanOrEqual(50);

    const ids150 = page300.items.slice(0, 150).map((p) => p.id);
    const byIds = await mockApi.getProductsByIds(ids150, false);
    expect(byIds).toHaveLength(150);
  });

  it('generates collision-safe monotonic ORD-##### IDs even after deleting the latest order', async () => {
    await ensureSeeded();
    const catalog = await mockApi.getProducts({ page: 1, pageSize: 50, inStock: true });
    const targetProduct = catalog.items[0];
    expect(targetProduct.stock).toBeGreaterThan(2);

    const basePayload = {
      items: [{ productId: targetProduct.id, qty: 1 }],
      customer: { name: 'Արամ', phone: '+37491112233' },
      shipping: {
        region: 'yerevan',
        city: 'Երևան',
        address: 'Կոմիտաս 10',
        method: 'courier' as const,
      },
      payment: 'cash_on_delivery' as const,
    };

    const order1 = await mockApi.createOrder(basePayload);
    expect(order1.id).toBe('ORD-10051');

    // Simulate deletion of the highest-numbered order directly from IndexedDB
    const db = await getDb();
    await db.delete('orders', order1.id);

    const order2 = await mockApi.createOrder(basePayload);
    expect(order2.id).toBe('ORD-10052');
    expect(order2.id).not.toBe(order1.id);
  });

  it('validates coupons against minSubtotal', async () => {
    await ensureSeeded();

    const below = await mockApi.validateCoupon('SAVE5000', 20000);
    expect(below.valid).toBe(false);
    expect(below.reason).toBe('min_subtotal');
    expect(below.minSubtotal).toBe(35000);

    const exact = await mockApi.validateCoupon('SAVE5000', 35000);
    expect(exact.valid).toBe(true);
    expect(exact.discount).toBe(5000);
    expect(exact.minSubtotal).toBe(35000);
  });

  it('migrates v7 seeded DBs to v8 in-place without clearing users, sessions, orders, or carts', async () => {
    await ensureSeeded();
    const { token, user } = await loginAsAdmin();

    // Simulate legacy v7 database state with PG- SKU and missing nextOrderNumber
    const db = await getDb();
    const p1 = await db.get('products', 'prod-1');
    expect(p1).toBeDefined();
    await db.put('products', { ...p1!, sku: 'PG-1001' });
    await db.put('meta', { key: 'seedVersion', value: 7 });
    await db.delete('meta', 'nextOrderNumber');

    // Run ensureSeeded() upgrade
    await ensureSeeded();

    const upgradedP1 = await db.get('products', 'prod-1');
    expect(upgradedP1?.sku).toBe('LX-1001');

    const versionMeta = await db.get('meta', 'seedVersion');
    expect(versionMeta?.value).toBe(8);

    const nextOrderMeta = await db.get('meta', 'nextOrderNumber');
    expect(typeof nextOrderMeta?.value).toBe('number');
    expect(Number(nextOrderMeta?.value)).toBeGreaterThanOrEqual(10051);

    // Session & user must still be intact and me() succeeds
    const storedSession = await db.get('sessions', token);
    expect(storedSession?.userId).toBe(user.id);
    const me = await mockApi.me();
    expect(me?.email).toBe('admin@lumex.am');
  });

  it('returns all 52 orders after creating new orders and runs 25 API calls without transient 503 errors', async () => {
    await ensureSeeded();
    const catalog = await mockApi.getProducts({ page: 1, pageSize: 20, inStock: true });
    const p = catalog.items[0];
    const orderPayload = {
      items: [{ productId: p.id, qty: 1 }],
      customer: { name: 'Թեստ', phone: '+37491998877' },
      shipping: {
        region: 'yerevan',
        city: 'Երևան',
        address: 'Աբովյան 1',
        method: 'courier' as const,
      },
      payment: 'cash_on_delivery' as const,
    };
    await mockApi.createOrder(orderPayload);
    await mockApi.createOrder(orderPayload);

    await loginAsAdmin();
    const allOrders = await mockApi.adminGetOrders({ page: 1, pageSize: 1000 });
    expect(allOrders.total).toBe(52);
    expect(allOrders.items).toHaveLength(52);

    const responses = await Promise.all(
      Array.from({ length: 25 }, () => mockApi.getCategories()),
    );
    expect(responses).toHaveLength(25);
  });
});
