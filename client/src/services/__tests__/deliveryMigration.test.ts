import { beforeEach, describe, expect, it } from 'vitest';
import { getDefaultDeliverySettings } from '../../lib/delivery';
import { getDb, resetDbInstance, type StoredSettingsEntry } from '../db';
import { buildDefaultStoreSettings, ensureSeeded } from '../seed';
import type { Order, Product, StoredUser } from '../types';

const CREATED_AT = '2026-01-05T09:00:00.000Z';

function legacyProduct(
  id: string,
  sku: string,
  stock: number,
  overrides: Partial<Product> = {},
): Product {
  return {
    id,
    slug: id,
    name: { hy: `Ապրանք ${id}`, ru: `Товар ${id}` },
    description: { hy: '', ru: '' },
    cost: 1000,
    price: 2000,
    markupPercent: 100,
    categoryId: 'cat-1',
    brandId: 'brand-1',
    images: [],
    specs: [],
    stock,
    sku,
    internalCode: 1000,
    active: true,
    createdAt: CREATED_AT,
    ...overrides,
  };
}

const LEGACY_ORDER: Order = {
  id: 'ORD-10042',
  items: [],
  customer: { name: 'Անի', phone: '+37491111222' },
  shipping: { region: 'yerevan', city: 'Երևան', address: 'Կոմիտաս 1', method: 'yerevan_courier', cost: 0 },
  payment: 'cash_on_delivery',
  paymentStatus: 'paid',
  subtotal: 2000,
  discount: 0,
  total: 2000,
  status: 'shipped',
  statusHistory: [{ status: 'shipped', changedAt: CREATED_AT, changedByRole: 'admin' }],
  promisedMinDate: '2026-01-06',
  promisedMaxDate: '2026-01-07',
  createdAt: CREATED_AT,
};

const LEGACY_USER: StoredUser = {
  id: 'user-1',
  name: 'Անի',
  email: 'ani@example.com',
  phone: '+37491111222',
  role: 'customer',
  createdAt: CREATED_AT,
  passwordHash: 'hash',
  passwordSalt: 'salt',
};

async function resetDatabase() {
  await resetDbInstance();
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase('lumex_db');
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => resolve();
  });
}

describe('delivery migration (seed version bump)', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  it('backfills delivery defaults without touching explicit values or existing records', async () => {
    const db = await getDb();

    // Pre-delivery settings record: no `delivery` block at all, custom vatRate.
    const legacySettings: StoredSettingsEntry = {
      ...buildDefaultStoreSettings('2026-01-01T00:00:00.000Z'),
      id: 'default',
      vatRate: 19,
    };
    await db.put('settings', legacySettings);

    await db.put('products', legacyProduct('p-in', 'LX-0001', 4));
    await db.put('products', legacyProduct('p-out', 'LX-0002', 0));
    await db.put(
      'products',
      legacyProduct('p-explicit', 'LX-0003', 3, {
        availabilityType: 'on_order',
        leadTimeDays: { min: 2, max: 3 },
        handlingDays: 1,
        pickupReady: false,
      }),
    );
    await db.put('products', legacyProduct('p-legacy-sku', 'PG-0004', 0));

    await db.put('orders', LEGACY_ORDER);
    await db.put('users', LEGACY_USER);

    await db.put('meta', { key: 'seeded', value: true });
    await db.put('meta', { key: 'seedVersion', value: 10 });

    await ensureSeeded();

    const products = await db.getAll('products');
    expect(products).toHaveLength(4);

    const byId = new Map(products.map((product) => [product.id, product]));

    expect(byId.get('p-in')).toMatchObject({
      availabilityType: 'in_stock',
      pickupReady: true,
    });
    expect(byId.get('p-in')?.leadTimeDays).toBeUndefined();

    expect(byId.get('p-out')).toMatchObject({
      availabilityType: 'on_order',
      leadTimeDays: { min: 5, max: 7 },
      pickupReady: true,
    });

    // An already-configured product must survive untouched.
    expect(byId.get('p-explicit')).toMatchObject({
      availabilityType: 'on_order',
      leadTimeDays: { min: 2, max: 3 },
      handlingDays: 1,
      pickupReady: false,
    });

    // Legacy PG- rows become LX- and keep the out-of-stock lead time.
    expect(byId.get('p-legacy-sku')).toMatchObject({
      sku: 'LX-0004',
      availabilityType: 'on_order',
      leadTimeDays: { min: 5, max: 7 },
    });

    const settings = await db.get('settings', 'default');
    expect(settings?.delivery).toEqual(getDefaultDeliverySettings());
    expect(settings?.vatRate).toBe(19);

    // Existing commerce data is preserved by the upgrade.
    const order = await db.get('orders', 'ORD-10042');
    expect(order).toMatchObject({
      promisedMinDate: '2026-01-06',
      promisedMaxDate: '2026-01-07',
      status: 'shipped',
    });
    const user = await db.get('users', 'user-1');
    expect(user).toMatchObject({ email: 'ani@example.com', role: 'customer' });

    const version = await db.get('meta', 'seedVersion');
    expect(typeof version?.value === 'number' && version.value > 10).toBe(true);
  });
});
