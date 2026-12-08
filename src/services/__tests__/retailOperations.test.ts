import { beforeEach, describe, expect, it } from 'vitest';
import { useAuthStore } from '../../store/authStore';
import { getDb, resetDbInstance } from '../db';
import { login, adminDeleteProduct } from '../mockApi';
import * as purchases from '../mockApiPurchases';
import { adminCommitInventory } from '../mockApiInventory';
import { adminGetOperationReceipt } from '../operationCore';
import { validateRetailBackup } from '../retailBackup';
import { ensureSeeded } from '../seed';
import type { InventoryChange } from '../mockApiInventory';
import type { Product } from '../types';

const supplier = { name: 'Test supplier', contactPerson: '', phone: '', email: '', address: '', notes: '', active: true };
async function authenticate(role: 'admin' | 'manager' = 'admin') {
  const result = await login(`${role}@lumex.am`, `${role}123`);
  useAuthStore.getState().setAuth(result.user, result.token);
  return result.user;
}
async function setupPurchase(variant = false) {
  await ensureSeeded();
  await authenticate();
  const db = await getDb();
  const original = (await db.getAll('products')).find((product) => product.active && !product.archivedAt)!;
  const product: Product = { ...original, stock: 10, version: 1, variants: variant
    ? [{ id: 'test-variant', label: { hy: 'Test', ru: 'Test' }, stock: 10 }]
    : undefined };
  await db.put('products', product);
  const savedSupplier = await purchases.adminSaveSupplier({ operationId: 'supplier-create-1', supplier });
  const draft = await purchases.adminSavePurchase({ operationId: 'purchase-create-1', purchase: {
    supplierId: savedSupplier.value.id,
    lines: [{ productId: product.id, variantId: variant ? 'test-variant' : undefined, quantity: 5, unitCost: 1234 }],
  } });
  const ordered = await purchases.adminSetPurchaseStatus({ operationId: 'purchase-order-1', id: draft.value.id,
    expectedVersion: draft.value.version, status: 'ordered' });
  return { db, product, purchase: ordered.value, supplier: savedSupplier.value };
}

async function graph() {
  const db = await getDb();
  const stores = ['products', 'orders', 'users', 'suppliers', 'purchases', 'purchaseReceipts', 'returns',
    'customers', 'financialAdjustments', 'stockMovements', 'meta'] as const;
  return Object.fromEntries(await Promise.all(stores.map(async (name) => [name, await db.getAll(name)]))) as Record<string, unknown[]>;
}

describe('Run B purchasing and inventory operations', () => {
  beforeEach(async () => {
    useAuthStore.getState().logout();
    await resetDbInstance();
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase('lumex_db');
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error('Isolated test database is blocked'));
    });
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it('receives variants exactly once and preserves prices, costs, and historical orders', async () => {
    const { db, product, purchase } = await setupPurchase(true);
    const orders = await db.getAll('orders');
    const request = { operationId: 'receipt-first-1', id: purchase.id, expectedVersion: purchase.version,
      lines: [{ lineId: purchase.lines[0].id, quantity: 2 }] };
    const first = await purchases.adminReceivePurchase(request);
    const counts = { receipts: await db.count('purchaseReceipts'), audit: await db.count('auditLogs'), movements: await db.count('stockMovements') };
    const replay = await purchases.adminReceivePurchase(request);
    expect(replay.replayed).toBe(true);
    expect(replay.value).toEqual(first.value);
    expect(first.value.status).toBe('partially_received');
    const updated = await db.get('products', product.id);
    expect(updated?.stock).toBe(12);
    expect(updated?.cost).toBe(product.cost);
    expect(updated?.originalPrice).toBe(product.originalPrice);
    expect(updated?.price).toBe(product.price);
    expect(updated?.variants?.[0].stock).toBe(12);
    expect(await db.getAll('orders')).toEqual(orders);
    expect(await db.count('purchaseReceipts')).toBe(counts.receipts);
    expect(await db.count('auditLogs')).toBe(counts.audit);
    expect(await db.count('stockMovements')).toBe(counts.movements);
    await expect(purchases.adminReceivePurchase({ ...request, lines: [{ ...request.lines[0], quantity: 1 }] }))
      .rejects.toMatchObject({ code: 'OPERATION_REUSED' });
    expect(await adminGetOperationReceipt('purchase_receive', request.operationId)).toEqual({ entityId: purchase.id });
    const finished = await purchases.adminReceivePurchase({ ...request, operationId: 'receipt-final-1',
      expectedVersion: first.value.version, lines: [{ ...request.lines[0], quantity: 3 }] });
    expect(finished.value.status).toBe('received');
    expect((await db.get('products', product.id))?.stock).toBe(15);
  });

  it('serializes concurrent receipts and atomically rejects excessive or fractional quantities', async () => {
    const { db, product, purchase } = await setupPurchase();
    const base = { id: purchase.id, expectedVersion: purchase.version, lines: [{ lineId: purchase.lines[0].id, quantity: 3 }] };
    const results = await Promise.allSettled([
      purchases.adminReceivePurchase({ ...base, operationId: 'receipt-concurrent-1' }),
      purchases.adminReceivePurchase({ ...base, operationId: 'receipt-concurrent-2' }),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find((result) => result.status === 'rejected');
    expect(rejected?.status === 'rejected' && rejected.reason.code).toBe('VERSION_CONFLICT');
    expect((await db.get('products', product.id))?.stock).toBe(13);
    const version = (await db.get('purchases', purchase.id))!.version;
    for (const [quantity, code] of [[3, 'RECEIPT_EXCEEDS_REMAINING'], [0.5, 'INVALID_PAYLOAD']] as const) {
      await expect(purchases.adminReceivePurchase({ ...base, expectedVersion: version, operationId: `invalid-receipt-${quantity}`.replace('.', '_'),
        lines: [{ lineId: purchase.lines[0].id, quantity }] })).rejects.toMatchObject({ code });
    }
    expect(await db.count('purchaseReceipts')).toBe(1);
    expect((await db.get('products', product.id))?.stock).toBe(13);
  });

  it('projects manager reads and replays without costs, and isolates operation lookup by actor', async () => {
    const { db, purchase } = await setupPurchase();
    const request = { id: purchase.id, expectedVersion: purchase.version, operationId: 'receipt-role-switch',
      lines: [{ lineId: purchase.lines[0].id, quantity: 1 }] };
    await purchases.adminReceivePurchase(request);
    const actor = useAuthStore.getState().user!;
    const storedActor = (await db.get('users', actor.id))!;
    await db.put('users', { ...storedActor, role: 'manager' });
    const replay = await purchases.adminReceivePurchase(request);
    expect(replay.replayed).toBe(true);
    expect(replay.value.lines[0]).not.toHaveProperty('unitCost');
    const detail = await purchases.adminGetPurchase(purchase.id);
    expect(detail.purchase.lines[0]).not.toHaveProperty('unitCost');
    expect(detail.receipts[0].lines[0]).not.toHaveProperty('unitCost');
    await expect(purchases.adminApplyPurchaseCost({ operationId: 'manager-cost-denied', receiptId: detail.receipts[0].id,
      lineId: purchase.lines[0].id, expectedVersion: 2 })).rejects.toMatchObject({ status: 403 });
    await authenticate('manager');
    expect(await adminGetOperationReceipt('purchase_receive', request.operationId)).toBeNull();
  });

  it('applies received cost only on separate versioned admin confirmation and preserves receipts', async () => {
    const { db, product, purchase } = await setupPurchase();
    await purchases.adminReceivePurchase({ id: purchase.id, expectedVersion: purchase.version, operationId: 'receipt-for-cost',
      lines: [{ lineId: purchase.lines[0].id, quantity: 1 }] });
    const receipt = (await db.getAll('purchaseReceipts'))[0];
    const before = (await db.get('products', product.id))!;
    const request = { operationId: 'cost-apply-confirmed', receiptId: receipt.id, lineId: receipt.lines[0].lineId, expectedVersion: before.version };
    const applied = await purchases.adminApplyPurchaseCost(request);
    expect(applied.value.cost).toBe(1234);
    expect((await db.get('products', product.id))?.originalPrice).toBe(product.originalPrice);
    expect((await purchases.adminApplyPurchaseCost(request)).replayed).toBe(true);
    await expect(purchases.adminApplyPurchaseCost({ ...request, operationId: 'cost-stale-confirmation' })).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
    expect(await db.get('purchaseReceipts', receipt.id)).toEqual(receipt);
    await expect(adminDeleteProduct(product.id)).rejects.toMatchObject({ code: 'PRODUCT_RETAIL_HISTORY' });
  });

  it('rejects invalid inventory inputs and serializes competing versioned adjustments', async () => {
    const { db, product } = await setupPurchase(true);
    const base = { productId: product.id, expectedVersion: 1 };
    const invalid: InventoryChange[] = [
      { kind: 'threshold', threshold: 1.5 },
      { kind: 'adjust', delta: 1, reason: 'damage', note: 'Damaged goods', variantId: 'test-variant' },
      { kind: 'adjust', delta: -11, reason: 'deduction', note: 'Too many goods', variantId: 'test-variant' },
      { kind: 'adjust', delta: 1, reason: 'restock', note: '' },
      { kind: 'adjust', delta: 1, reason: 'restock', note: 'Missing variant' },
    ];
    for (const [index, change] of invalid.entries()) {
      await expect(adminCommitInventory({ ...base, operationId: `inventory-invalid-${index}`, change })).rejects.toBeDefined();
    }
    expect((await db.get('products', product.id))?.stock).toBe(10);
    const change: InventoryChange = { kind: 'adjust', delta: -2, reason: 'damage', note: 'Confirmed damage', variantId: 'test-variant' };
    const results = await Promise.allSettled([1, 2].map((n) => adminCommitInventory({ ...base, operationId: `inventory-concurrent-${n}`, change })));
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect((await db.get('products', product.id))?.stock).toBe(8);
    expect((await db.get('products', product.id))?.variants?.[0].stock).toBe(8);
  });

  it('validates complete backup graphs and retained history before any replacement', async () => {
    const { db, product, purchase } = await setupPurchase(true);
    await purchases.adminReceivePurchase({ id: purchase.id, expectedVersion: purchase.version, operationId: 'receipt-backup-1',
      lines: [{ lineId: purchase.lines[0].id, quantity: 2 }] });
    const current = await graph();
    expect(() => validateRetailBackup(current, {})).not.toThrow();
    expect(() => validateRetailBackup({ products: current.products, orders: current.orders, users: current.users }, current)).not.toThrow();
    expect(() => validateRetailBackup({ suppliers: [] }, current)).toThrow();
    expect(() => validateRetailBackup({ products: current.products.filter((row) => (row as Product).id !== product.id) }, current)).toThrow();
    expect(() => validateRetailBackup({ stockMovements: [] }, current)).toThrow();
    const receipt = (await db.getAll('purchaseReceipts'))[0];
    expect(() => validateRetailBackup({ ...current, purchaseReceipts: [{ ...receipt, lines: receipt.lines.map((line) => ({ ...line, unitCost: 99 })) }] }, {})).toThrow();
    expect(await graph()).toEqual(current);
  });

  it('requires supplier versions, rejects unsafe purchase totals, and closes only the unreceived remainder', async () => {
    const { db, product, purchase, supplier: savedSupplier } = await setupPurchase();
    await expect(purchases.adminSaveSupplier({ operationId: 'supplier-stale-save', id: savedSupplier.id, expectedVersion: 2, supplier }))
      .rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
    await expect(purchases.adminSavePurchase({ operationId: 'unsafe-purchase-total', purchase: {
      supplierId: savedSupplier.id, lines: Array.from({ length: 10 }, (_, index) => ({ productId: `product-${index}`, quantity: 1_000_000, unitCost: 1_000_000_000 })),
    } })).rejects.toMatchObject({ code: 'INVALID_PAYLOAD' });
    const received = await purchases.adminReceivePurchase({ operationId: 'receipt-before-close', id: purchase.id, expectedVersion: purchase.version,
      lines: [{ lineId: purchase.lines[0].id, quantity: 2 }] });
    await purchases.adminSetPurchaseStatus({ operationId: 'purchase-close-remainder', id: purchase.id, expectedVersion: received.value.version, status: 'cancelled' });
    expect((await db.get('products', product.id))?.stock).toBe(12);
    expect(await db.count('purchaseReceipts')).toBe(1);
    expect((await db.get('purchases', purchase.id))?.lines[0].received).toBe(2);
  });
});
