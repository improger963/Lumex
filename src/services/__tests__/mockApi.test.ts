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

  it('migrates legacy seeded DBs in-place without clearing users, sessions, orders, or carts', async () => {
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
    expect(versionMeta?.value).toBe(12);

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

  it('decrements stock atomically on order and restores stock with StockMovement ledger on cancel', async () => {
    await ensureSeeded();
    await loginAsAdmin();

    const catalog = await mockApi.getProducts({ page: 1, pageSize: 20, inStock: true });
    const target = catalog.items.find((p) => p.stock >= 5)!;
    const initialStock = target.stock;

    const order = await mockApi.createOrder({
      items: [{ productId: target.id, qty: 2 }],
      customer: { name: 'Պողոս', phone: '+37491123456' },
      shipping: {
        region: 'yerevan',
        city: 'Երևան',
        address: 'Տիգրան Մեծ 12',
        method: 'yerevan_courier',
      },
      payment: 'cash_on_delivery',
    });

    const db = await getDb();
    const afterOrder = await db.get('products', target.id);
    expect(afterOrder?.stock).toBe(initialStock - 2);

    await mockApi.adminUpdateOrderStatus(order.id, 'cancelled');
    const afterCancel = await db.get('products', target.id);
    expect(afterCancel?.stock).toBe(initialStock);

    const movements = await mockApi.adminGetStockMovements(target.id);
    expect(movements.some((m) => m.reason === 'order' && m.delta === -2 && m.refOrderId === order.id)).toBe(true);
    expect(movements.some((m) => m.reason === 'cancel_restore' && m.delta === 2 && m.refOrderId === order.id)).toBe(true);
  });

  it('validates cart lines against current price, stock, and inactive product state', async () => {
    await ensureSeeded();
    const db = await getDb();
    const all = await db.getAll('products');
    const inStockProd = all.find((p) => p.active && p.stock >= 3)!;
    const zeroStockProd = all.find((p) => p.active && p.stock === 0) ?? all[all.length - 1];
    if (zeroStockProd.stock !== 0 || !zeroStockProd.active) {
      await db.put('products', { ...zeroStockProd, active: true, stock: 0 });
    }
    const inactiveProd = all.find((p) => !p.active)!;
    const storedSettings = await db.get('settings', 'default');
    const storedDelivery = storedSettings?.delivery;
    // Pin the strict branch first: with on-order purchases disabled a shortage
    // must block, which is what the cart page relies on.
    if (storedSettings && storedDelivery) {
      await db.put('settings', {
        ...storedSettings,
        delivery: { ...storedDelivery, allowOnOrderPurchases: false },
      });
    }

    const result = await mockApi.validateCartLines([
      {
        productId: inStockProd.id,
        qty: inStockProd.stock + 5,
        expectedPrice: inStockProd.price + 1000,
      },
      { productId: zeroStockProd.id, qty: 1 },
      { productId: inactiveProd.id, qty: 1 },
    ]);

    expect(result.issues.some((i) => i.productId === inStockProd.id && i.type === 'qty_reduced')).toBe(true);
    expect(result.issues.some((i) => i.productId === inStockProd.id && i.type === 'price_changed')).toBe(true);
    expect(result.issues.some((i) => i.productId === zeroStockProd.id && i.type === 'out_of_stock')).toBe(true);
    expect(result.issues.some((i) => i.productId === inactiveProd.id && i.type === 'unavailable')).toBe(true);

    // Same lines with on-order purchases allowed: the shortage becomes a
    // backorder, so it must not be reported as a blocking stock issue.
    if (storedSettings) {
      await db.put('settings', storedSettings);
      const backorderResult = await mockApi.validateCartLines([
        { productId: inStockProd.id, qty: inStockProd.stock + 5 },
        { productId: zeroStockProd.id, qty: 1 },
      ]);
      const stockIssues = backorderResult.issues.filter(
        (i) =>
          (i.productId === inStockProd.id || i.productId === zeroStockProd.id) &&
          (i.type === 'qty_reduced' || i.type === 'out_of_stock'),
      );
      expect(stockIssues).toEqual([]);
    }
  });

  it('applies brand/category promo rules to public pricing and enforces manager vs admin RBAC', async () => {
    await ensureSeeded();
    const managerRes = await mockApi.login('manager@lumex.am', 'manager123');
    useAuthStore.getState().setAuth(managerRes.user, managerRes.token);

    const brands = await mockApi.getBrands();
    const rule = await mockApi.adminCreatePromoRule({
      targetType: 'brand',
      targetId: brands[0].id,
      discount: { type: 'percent', value: 20, active: true },
    });
    expect(rule.id).toBeTruthy();

    const products = await mockApi.getProducts({ brandId: brands[0].id, pageSize: 5 });
    expect(products.items.some((p) => p.activePromoSource === 'brand' || p.activePromoSource === 'product')).toBe(true);

    // Manager is denied admin-only endpoints (403 FORBIDDEN)
    await expect(mockApi.adminGetAuditLogs()).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    await expect(mockApi.adminGetUsers()).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    await expect(mockApi.adminUpdateUserRole(managerRes.user.id, 'admin')).rejects.toMatchObject({
      status: 403,
      code: 'FORBIDDEN',
    });
    await expect(mockApi.adminToggleUserBlock(managerRes.user.id, true)).rejects.toMatchObject({
      status: 403,
      code: 'FORBIDDEN',
    });
    await expect(mockApi.adminDeleteUser(managerRes.user.id)).rejects.toMatchObject({
      status: 403,
      code: 'FORBIDDEN',
    });
    await expect(mockApi.adminExportDatabase()).rejects.toMatchObject({
      status: 403,
      code: 'FORBIDDEN',
    });

    const settings = await mockApi.adminGetSettings();
    await expect(mockApi.adminUpdateSettings(settings)).rejects.toMatchObject({
      status: 403,
      code: 'FORBIDDEN',
    });
  });

  it('prevents duplicate orders with idempotencyKey and restores variant stock atomically on cancel', async () => {
    await ensureSeeded();
    await loginAsAdmin();

    const db = await getDb();
    const all = await db.getAll('products');
    const baseProd = all.find((p) => p.active)!;
    const withVariant = {
      ...baseProd,
      stock: 5,
      variants: [
        {
          id: 'var-test-1',
          label: { hy: 'Կարմիր', ru: 'Красный' },
          skuSuffix: 'RED',
          stock: 4,
          priceDelta: 500,
        },
      ],
    };
    await db.put('products', withVariant);

    const idemKey = 'idem-checkout-test-1';
    const payload = {
      idempotencyKey: idemKey,
      items: [{ productId: withVariant.id, variantId: 'var-test-1', qty: 2 }],
      customer: { name: 'Անի', phone: '+37491554433' },
      shipping: {
        region: 'yerevan',
        city: 'Երևան',
        address: 'Մաշտոց 5',
        method: 'yerevan_courier' as const,
      },
      payment: 'cash_on_delivery' as const,
    };

    const first = await mockApi.createOrder(payload);
    const second = await mockApi.createOrder(payload);
    expect(second.id).toBe(first.id);

    const afterOrder = await db.get('products', withVariant.id);
    expect(afterOrder?.stock).toBe(3);
    expect(afterOrder?.variants?.[0].stock).toBe(2);

    await mockApi.adminUpdateOrderStatus(first.id, 'cancelled');
    const afterCancel = await db.get('products', withVariant.id);
    expect(afterCancel?.stock).toBe(5);
    expect(afterCancel?.variants?.[0].stock).toBe(4);
  });

  it('accepts a backordered variant line while on-order purchases are allowed', async () => {
    await ensureSeeded();
    await loginAsAdmin();
    const db = await getDb();
    const all = await db.getAll('products');
    const baseProd = all.find((p) => p.active && p.stock >= 2)!;
    const backordered = {
      ...baseProd,
      stock: 2,
      availabilityType: 'in_stock' as const,
      variants: [
        {
          id: 'var-backorder-1',
          label: { hy: 'Կապույտ', ru: 'Синий' },
          skuSuffix: 'BLUE',
          stock: 0,
          priceDelta: 0,
        },
      ],
    };
    await db.put('products', backordered);

    const order = await mockApi.createOrder({
      items: [{ productId: backordered.id, variantId: 'var-backorder-1', qty: 2 }],
      customer: { name: 'Անի', phone: '+37491554433' },
      shipping: {
        region: 'yerevan',
        city: 'Երևան',
        address: 'Մաշտոց 5',
        method: 'yerevan_courier' as const,
      },
      payment: 'cash_on_delivery' as const,
    });
    const afterOrder = await db.get('products', backordered.id);
    expect(afterOrder?.variants?.[0].stock).toBe(0);
    expect(afterOrder?.stock).toBe(2);

    await mockApi.adminUpdateOrderStatus(order.id, 'cancelled');
    const afterCancel = await db.get('products', backordered.id);
    expect(afterCancel?.variants?.[0].stock).toBe(0);
    expect(afterCancel?.stock).toBe(2);
  });

  it('does not invent stock when a backordered order is cancelled', async () => {
    await ensureSeeded();
    await loginAsAdmin();
    const db = await getDb();
    const all = await db.getAll('products');
    const zeroStockProd = all.find((p) => p.active && p.stock === 0)!;
    await db.put('products', {
      ...zeroStockProd,
      stock: 0,
      availabilityType: 'on_order',
    });

    const order = await mockApi.createOrder({
      items: [{ productId: zeroStockProd.id, qty: 3 }],
      customer: { name: 'Պողոս', phone: '+37491123456' },
      shipping: {
        region: 'yerevan',
        city: 'Երևան',
        address: 'Տիգրան Մեծ 12',
        method: 'yerevan_courier' as const,
      },
      payment: 'cash_on_delivery' as const,
    });
    const afterOrder = await db.get('products', zeroStockProd.id);
    expect(afterOrder?.stock).toBe(0);

    await mockApi.adminUpdateOrderStatus(order.id, 'cancelled');
    const afterCancel = await db.get('products', zeroStockProd.id);
    // Backordered units never left stock, so the cancel credits nothing back.
    expect(afterCancel?.stock).toBe(0);
  });

  it('refuses to order a discontinued product and leaves its stock untouched', async () => {
    await ensureSeeded();
    await loginAsAdmin();
    const db = await getDb();
    const all = await db.getAll('products');
    const target = all.find((p) => p.active && p.stock > 1)!;
    await db.put('products', { ...target, availabilityType: 'discontinued' });

    await expect(
      mockApi.createOrder({
        items: [{ productId: target.id, qty: 1 }],
        customer: { name: 'Անի', phone: '+37491554433' },
        shipping: {
          region: 'yerevan',
          city: 'Երևան',
          address: 'Մաշտոց 5',
          method: 'yerevan_courier' as const,
        },
        payment: 'cash_on_delivery' as const,
      }),
    ).rejects.toMatchObject({ status: 400, code: 'PRODUCT_UNAVAILABLE' });

    const after = await db.get('products', target.id);
    expect(after?.stock).toBe(target.stock);
  });

  it('throttles repeated failed login attempts and blocks unauthorized user wishlist access', async () => {
    await ensureSeeded();

    for (let i = 0; i < 5; i += 1) {
      await expect(mockApi.login('customer1@lumex.am', 'wrong-password')).rejects.toMatchObject({
        status: 401,
        code: 'INVALID_CREDENTIALS',
      });
    }
    await expect(mockApi.login('customer1@lumex.am', 'customer123')).rejects.toMatchObject({
      status: 429,
      code: 'RATE_LIMITED',
    });

    await expect(mockApi.getWishlist('user:user-admin')).rejects.toMatchObject({
      status: 401,
    });
  });
});
