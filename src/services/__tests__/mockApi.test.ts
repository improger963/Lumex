import { beforeEach, describe, expect, it } from 'vitest';
import { useAuthStore } from '../../store/authStore';
import { getDb, resetDbInstance } from '../db';
import * as mockApi from '../mockApi';
import { CURRENT_SEED_VERSION, ensureSeeded } from '../seed';
import type { ProductOperationRequest } from '../types';

async function loginAsAdmin() {
  const res = await mockApi.login('admin@lumex.am', 'admin123');
  useAuthStore.getState().setAuth(res.user, res.token);
  return res;
}

/** Keys that must never reach a projection for a role without cost/margin rights. */
function hiddenMoneyKeys(row: object): string[] {
  return Object.keys(row).filter((key) => /cost|markup|margin/i.test(key));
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

    // Explicit legacy fixture: a v7 database with a PG- SKU, no nextOrderNumber
    // and administrator-edited records that the in-place upgrade must keep.
    const LEGACY_SEED_VERSION = 7;
    const db = await getDb();
    const p1 = await db.get('products', 'prod-1');
    expect(p1).toBeDefined();
    await db.put('products', {
      ...p1!,
      sku: 'PG-1001',
      description: {
        hy: 'Վարպետի խմբագրած նկարագրություն',
        ru: 'Описание, отредактированное мастером',
      },
    });

    const category = await db.get('categories', p1!.categoryId);
    expect(category).toBeDefined();
    await db.put('categories', {
      ...category!,
      name: { hy: 'Հատուկ վարպետի բաժին', ru: 'Особый раздел мастера' },
    });

    const settings = await db.get('settings', 'default');
    expect(settings).toBeDefined();
    await db.put('settings', {
      ...settings!,
      tagline: { hy: 'Խմբագրված կարգախոս', ru: 'Отредактированный слоган' },
      freeShippingThreshold: 61000,
    });

    const seededOrders = await db.getAll('orders');
    const editedOrder = seededOrders.find((o) => o.status === 'delivered') ?? seededOrders[0];
    await db.put('orders', {
      ...editedOrder,
      status: 'packed',
      paymentStatus: 'paid',
      internalNote: 'admin note',
    });

    await db.put('meta', { key: 'seedVersion', value: LEGACY_SEED_VERSION });
    await db.delete('meta', 'nextOrderNumber');

    // Run ensureSeeded() upgrade
    await ensureSeeded();

    // The fixture really started below the head version, otherwise the upgrade
    // below would prove nothing.
    expect(LEGACY_SEED_VERSION).toBeLessThan(CURRENT_SEED_VERSION);

    const upgradedP1 = await db.get('products', 'prod-1');
    expect(upgradedP1?.sku).toBe('LX-1001');
    // Copy refresh only applies to untouched generated text, never to an edit.
    expect(upgradedP1?.description?.hy).toBe('Վարպետի խմբագրած նկարագրություն');
    expect(upgradedP1?.description?.ru).toBe('Описание, отредактированное мастером');

    const upgradedCategory = await db.get('categories', category!.id);
    expect(upgradedCategory?.name).toEqual({
      hy: 'Հատուկ վարպետի բաժին',
      ru: 'Особый раздел мастера',
    });

    const upgradedSettings = await db.get('settings', 'default');
    expect(upgradedSettings?.tagline).toEqual({
      hy: 'Խմբագրված կարգախոս',
      ru: 'Отредактированный слоган',
    });
    expect(upgradedSettings?.freeShippingThreshold).toBe(61000);

    const upgradedOrder = await db.get('orders', editedOrder.id);
    expect(upgradedOrder?.status).toBe('packed');
    expect(upgradedOrder?.paymentStatus).toBe('paid');
    expect(upgradedOrder?.internalNote).toBe('admin note');

    const versionMeta = await db.get('meta', 'seedVersion');
    expect(versionMeta?.value).toBe(CURRENT_SEED_VERSION);

    const nextOrderMeta = await db.get('meta', 'nextOrderNumber');
    expect(typeof nextOrderMeta?.value).toBe('number');
    expect(Number(nextOrderMeta?.value)).toBeGreaterThanOrEqual(10051);

    // Re-running the guard must stay a no-op on the already-migrated database.
    await ensureSeeded();
    expect((await db.get('products', 'prod-1'))?.description?.hy).toBe(
      'Վարպետի խմբագրած նկարագրություն',
    );
    expect((await db.get('meta', 'seedVersion'))?.value).toBe(CURRENT_SEED_VERSION);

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

    await mockApi.adminUpdateOrderStatus(order.id, 'cancelled', undefined, { reason: 'Test cancellation' });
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

    await mockApi.adminUpdateOrderStatus(first.id, 'cancelled', undefined, { reason: 'Test cancellation' });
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

    await mockApi.adminUpdateOrderStatus(order.id, 'cancelled', undefined, { reason: 'Test cancellation' });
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

    await mockApi.adminUpdateOrderStatus(order.id, 'cancelled', undefined, { reason: 'Test cancellation' });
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

  it('Run A: previews without writes and replays stock commits without duplicate ledger entries', async () => {
    await ensureSeeded();
    await loginAsAdmin();
    const db = await getDb();
    const product = (await db.getAll('products'))[0];
    const request: ProductOperationRequest = {
      operationId: 'run-a-stock-replay', ids: [product.id],
      operation: { kind: 'update', patch: { stock: product.stock + 3 } },
      expectedVersions: { [product.id]: product.version ?? 1 },
    };
    const movementCount = await db.count('stockMovements');
    const auditCount = await db.count('auditLogs');
    const preview = await mockApi.adminRunProductOperation(request);
    expect(preview[0].after?.stock).toBe(product.stock + 3);
    expect(await db.get('products', product.id)).toEqual(product);
    expect(await db.count('stockMovements')).toBe(movementCount);
    expect(await db.count('auditLogs')).toBe(auditCount);

    const [first, second] = await Promise.all([
      mockApi.adminRunProductOperation(request, false),
      mockApi.adminRunProductOperation(request, false),
    ]);
    expect([first[0], second[0]].filter((row) => row.replayed)).toHaveLength(1);
    expect((await db.get('products', product.id))?.stock).toBe(product.stock + 3);
    expect(await db.count('stockMovements')).toBe(movementCount + 1);
    expect(await db.count('auditLogs')).toBe(auditCount + 1);
    expect((await mockApi.adminRunProductOperation({ ...request, operation: { kind: 'update', patch: { stock: 0 } } }, false))[0].errorCode).toBe('OPERATION_REUSED');
  });

  it('Run A: rejects stale rows while committing valid rows and requires versions', async () => {
    await ensureSeeded();
    await loginAsAdmin();
    const db = await getDb();
    const [first, second] = await db.getAll('products');
    const request: ProductOperationRequest = {
      operationId: 'run-a-stale-rows', ids: [first.id, second.id],
      operation: { kind: 'update', patch: { stock: 7 } },
      expectedVersions: { [first.id]: first.version ?? 1, [second.id]: second.version ?? 1 },
    };
    const concurrent = { ...first, stock: 99, version: (first.version ?? 1) + 1 };
    await db.put('products', concurrent);
    const result = await mockApi.adminRunProductOperation(request, false);
    expect(result[0].errorCode).toBe('VERSION_CONFLICT');
    expect(result[1].errorCode).toBeUndefined();
    expect(await db.get('products', first.id)).toEqual(concurrent);
    expect((await db.get('products', second.id))?.stock).toBe(7);
    const missingVersion = await mockApi.adminRunProductOperation({ ...request, operationId: 'run-a-no-version', expectedVersions: undefined }, false);
    expect(missingVersion.every((row) => row.errorCode === 'VERSION_CONFLICT')).toBe(true);
  });

  it('Run A: duplicates to unique draft identities with zero product and variant stock', async () => {
    await ensureSeeded();
    await loginAsAdmin();
    const db = await getDb();
    const product = (await db.getAll('products'))[0];
    await db.put('products', { ...product, variants: [{ id: 'original-variant', label: { hy: 'Սև', ru: 'Чёрный' }, stock: 4 }] });
    const request: ProductOperationRequest = {
      operationId: 'run_a_duplicate', ids: [product.id], operation: { kind: 'duplicate' },
      expectedVersions: { [product.id]: product.version ?? 1 },
    };
    const count = await db.count('products');
    const preview = await mockApi.adminRunProductOperation(request);
    expect(await db.count('products')).toBe(count);
    const [row] = await mockApi.adminRunProductOperation(request, false);
    expect(row.errorCode).toBeUndefined();
    expect(row.after).toMatchObject({ active: false, stock: 0, version: 1 });
    expect(row.after?.id).not.toBe(product.id);
    expect(row.after?.sku).not.toBe(product.sku);
    expect(row.after?.slug).toMatch(/^[a-z0-9-]+$/);
    expect(row.after?.internalCode).toBe(preview[0].after?.internalCode);
    expect(row.after?.variants?.[0].stock).toBe(0);
    expect(row.after?.variants?.[0].id).not.toBe('original-variant');
    expect((await mockApi.adminRunProductOperation(request, false))[0].after?.id).toBe(row.after?.id);
    expect(await db.count('products')).toBe(count + 1);
  });

  it('Run A: archives and restores historical products without altering orders or stock', async () => {
    await ensureSeeded();
    await loginAsAdmin();
    const db = await getDb();
    const orders = await db.getAll('orders');
    const product = (await db.get('products', orders[0].items[0].productId))!;
    const request: ProductOperationRequest = {
      operationId: 'run-a-history-delete', ids: [product.id], operation: { kind: 'delete' },
      expectedVersions: { [product.id]: product.version ?? 1 },
    };
    expect((await mockApi.adminRunProductOperation(request, false))[0].errorCode).toBe('PRODUCT_HAS_ORDERS');
    await expect(mockApi.adminDeleteProduct(product.id)).rejects.toMatchObject({ code: 'PRODUCT_HAS_ORDERS' });
    const [archived] = await mockApi.adminRunProductOperation({ ...request, operationId: 'run-a-archive', operation: { kind: 'update', patch: { archived: true } } }, false);
    expect(archived.after?.archivedAt).toBeTruthy();
    expect(archived.after?.active).toBe(false);
    const [restored] = await mockApi.adminRunProductOperation({ ...request, operationId: 'run-a-restore', expectedVersions: { [product.id]: archived.after!.version! }, operation: { kind: 'update', patch: { archived: false } } }, false);
    expect(restored.after?.archivedAt).toBeUndefined();
    expect(restored.after?.active).toBe(false);
    expect(restored.after?.stock).toBe(product.stock);
    expect(await db.getAll('orders')).toEqual(orders);
  });

  it('Run A: refuses incomplete publication and out-of-range handling overrides', async () => {
    await ensureSeeded();
    await loginAsAdmin();
    const db = await getDb();
    const product = (await db.getAll('products'))[0];
    await db.put('products', { ...product, active: false, images: [] });
    const request: ProductOperationRequest = {
      operationId: 'run-a-publication', ids: [product.id],
      operation: { kind: 'update', patch: { active: true } },
      expectedVersions: { [product.id]: product.version ?? 1 },
    };
    expect((await mockApi.adminRunProductOperation(request, false))[0].errorCode).toBe('PRODUCT_INCOMPLETE');
    expect((await db.get('products', product.id))?.active).toBe(false);
    expect((await mockApi.adminRunProductOperation({ ...request, operation: { kind: 'update', patch: { handlingDays: 61 } } }))[0].errorCode).toBe('INVALID_DELIVERY');
  });

  it('Run A: concurrent form saves conflict instead of overwriting stock', async () => {
    await ensureSeeded();
    await loginAsAdmin();
    const db = await getDb();
    const product = (await db.getAll('products'))[0];
    const outcomes = await Promise.allSettled([
      mockApi.adminUpdateProduct(product.id, { active: false, stock: 6, expectedVersion: product.version ?? 1 }),
      mockApi.adminUpdateProduct(product.id, { active: false, stock: 9, expectedVersion: product.version ?? 1 }),
    ]);
    expect(outcomes.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const rejected = outcomes.find((result) => result.status === 'rejected');
    expect(rejected?.status === 'rejected' && rejected.reason).toMatchObject({ code: 'VERSION_CONFLICT' });
    expect((await db.get('products', product.id))?.version).toBe((product.version ?? 1) + 1);
  });

  it('Run A: manager previews and conflict responses do not expose costs or audit snapshots', async () => {
    await ensureSeeded();
    const db = await getDb();
    const product = (await db.getAll('products'))[0];
    const manager = await mockApi.login('manager@lumex.am', 'manager123');
    useAuthStore.getState().setAuth(manager.user, manager.token);
    const request: ProductOperationRequest = {
      operationId: 'run-a-manager', ids: [product.id], operation: { kind: 'update', patch: { stock: 3 } },
    };
    const [preview] = await mockApi.adminRunProductOperation(request);
    // Restricted money fields are absent from the manager projection rather than
    // reported as a real-looking zero.
    expect(preview.before).toBeDefined();
    expect(preview.after).toBeDefined();
    expect(hiddenMoneyKeys(preview.before!)).toEqual([]);
    expect(hiddenMoneyKeys(preview.after!)).toEqual([]);
    expect(preview.before!.price).toBeGreaterThan(0);
    await expect(mockApi.adminRunProductOperation({ ...request, operation: { kind: 'update', patch: { markupPercent: 20 } } })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    const conflict = await mockApi
      .adminUpdateProduct(product.id, { expectedVersion: (product.version ?? 1) + 1 })
      .catch((error: unknown) => error);
    expect(conflict).toMatchObject({ code: 'VERSION_CONFLICT' });
    const latest = (conflict as { details: { latest: Record<string, unknown> } }).details.latest;
    expect(hiddenMoneyKeys(latest)).toEqual([]);
    expect(latest.id).toBe(product.id);
    expect((await db.get('products', product.id))?.cost).toBeGreaterThan(0);
    expect((await mockApi.adminGetStats('today')).recentAuditLogs).toEqual([]);
  });

  it('Run A: manager deletion undo restores private stored fields and replay cannot overwrite later edits', async () => {
    await ensureSeeded();
    const db = await getDb();
    const used = new Set((await db.getAll('orders')).flatMap((order) => order.items.map((item) => item.productId)));
    const original = (await db.getAll('products')).find((product) => !used.has(product.id))!;
    const manager = await mockApi.login('manager@lumex.am', 'manager123');
    useAuthStore.getState().setAuth(manager.user, manager.token);
    const snapshot = await mockApi.adminGetProduct(original.id);
    expect(hiddenMoneyKeys(snapshot)).toEqual([]);
    await mockApi.adminDeleteProduct(original.id);
    const auditCount = await db.count('auditLogs');
    const [restored] = await mockApi.adminRestoreProducts([{ ...snapshot, stock: 999, price: 10, cost: 0 }]);
    expect(hiddenMoneyKeys(restored)).toEqual([]);
    expect(await db.get('products', original.id)).toEqual({ ...original, version: (original.version ?? 1) + 1 });
    expect(await db.count('auditLogs')).toBe(auditCount + 1);
    const later = { ...original, stock: 98, version: (original.version ?? 1) + 2 };
    await db.put('products', later);
    expect(await mockApi.adminRestoreProducts([snapshot])).toEqual([]);
    expect(await db.get('products', original.id)).toEqual(later);
    expect(await db.count('auditLogs')).toBe(auditCount + 1);
  });

  it('Run A: deletion undo rejects identity collisions and rolls back other rows', async () => {
    await ensureSeeded();
    await loginAsAdmin();
    const db = await getDb();
    const used = new Set((await db.getAll('orders')).flatMap((order) => order.items.map((item) => item.productId)));
    const originals = (await db.getAll('products')).filter((product) => !used.has(product.id)).slice(0, 2);
    await mockApi.adminBulkDeleteProducts(originals.map((product) => product.id));
    const collision = { ...originals[1], id: 'run-a-collision', slug: 'run-a-collision', internalCode: 99999 };
    await db.put('products', collision);
    const auditCount = await db.count('auditLogs');
    await expect(mockApi.adminRestoreProducts(originals)).rejects.toMatchObject({ code: 'SKU_TAKEN' });
    expect(await db.get('products', originals[0].id)).toBeUndefined();
    expect(await db.get('products', originals[1].id)).toBeUndefined();
    expect(await db.get('products', collision.id)).toEqual(collision);
    expect(await db.count('auditLogs')).toBe(auditCount);
    await db.delete('products', collision.id);
    expect(await mockApi.adminRestoreProducts(originals)).toHaveLength(2);
  });

  it('Run A: deletion undo cannot insert arbitrary snapshots or replay an older deletion', async () => {
    await ensureSeeded();
    await loginAsAdmin();
    const db = await getDb();
    const used = new Set((await db.getAll('orders')).flatMap((order) => order.items.map((item) => item.productId)));
    const original = (await db.getAll('products')).find((product) => !used.has(product.id))!;
    await expect(mockApi.adminRestoreProducts([{ ...original, id: 'run-a-forged' }])).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(await db.get('products', 'run-a-forged')).toBeUndefined();
    await mockApi.adminDeleteProduct(original.id);
    const [firstRestore] = await mockApi.adminRestoreProducts([original]);
    await mockApi.adminDeleteProduct(original.id);
    await expect(mockApi.adminRestoreProducts([original])).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
    expect(await db.get('products', original.id)).toBeUndefined();
    expect(await mockApi.adminRestoreProducts([firstRestore])).toHaveLength(1);
    expect((await db.get('products', original.id))?.cost).toBe(original.cost);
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
