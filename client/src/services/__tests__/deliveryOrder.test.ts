import { beforeEach, describe, expect, it } from 'vitest';
import { addDaysToKey, estimateCartDelivery, estimateDelivery, formatPromiseRangeNeutral, getStoreDateKey } from '../../lib/delivery';
import { useAuthStore } from '../../store/authStore';
import { getDb, resetDbInstance } from '../db';
import * as mockApi from '../mockApi';
import { ensureSeeded } from '../seed';
import type { CreateOrderPayload, DeliverySettings, StoreSettings } from '../types';

async function loginAsAdmin() {
  const res = await mockApi.login('admin@lumex.am', 'admin123');
  useAuthStore.getState().setAuth(res.user, res.token);
  return res;
}

async function resetDatabase() {
  useAuthStore.getState().logout();
  await resetDbInstance();
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase('lumex_db');
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => resolve();
  });
  if (typeof window !== 'undefined') {
    window.localStorage.clear();
    window.sessionStorage.clear();
  }
}

/** Deterministic shipping rules: every day is a working day, zero transit. */
function deliverySettingsWith(
  base: StoreSettings,
  cutoffTime: string,
): DeliverySettings {
  return {
    ...base.delivery,
    timezone: 'Asia/Yerevan',
    cutoffTime,
    workingDays: [0, 1, 2, 3, 4, 5, 6],
    holidays: [],
    handlingDaysInStock: { min: 0, max: 0 },
    defaultSupplierLeadTime: base.delivery?.defaultSupplierLeadTime ?? { min: 5, max: 7 },
    pickupReadyDays: { min: 0, max: 0 },
    allowOnOrderPurchases: true,
    splitShipments: false,
  };
}

describe('delivery promise lifecycle', () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  it('freezes the promise at placement and notifies the customer when an admin moves it', async () => {
    await ensureSeeded();
    await loginAsAdmin();

    const seeded = await mockApi.adminGetSettings();
    const zeroTransit = (seeded.shippingMethods ?? []).map((method) => ({
      ...method,
      transitDays: { min: 0, max: 0 },
      // Let the global cutoff rule decide; otherwise a per-method cutoff wins.
      cutoffTime: undefined,
    }));

    // Cutoff still ahead -> the promise can start today.
    const beforeCutoff = await mockApi.adminUpdateSettings({
      ...seeded,
      shippingMethods: zeroTransit,
      delivery: deliverySettingsWith(seeded, '23:59'),
    });

    const catalog = await mockApi.getProducts({ page: 1, pageSize: 20, inStock: true });
    const product = catalog.items[0];
    expect(product).toBeDefined();

    const payload: CreateOrderPayload = {
      items: [{ productId: product.id, qty: 1 }],
      customer: { name: 'Անի', phone: '+37491111222' },
      shipping: { region: 'yerevan', city: 'Երևան', address: 'Կոմիտաս 10', method: 'yerevan_courier' },
      payment: 'cash_on_delivery',
    };

    const order = await mockApi.createOrder(payload);
    const today = getStoreDateKey(new Date(), beforeCutoff);
    expect(order.promisedMinDate).toBe(today);
    expect(order.promisedMaxDate).toBe(today);
    expect(order.promisedMode).toBe('in_stock');
    // The confirmation / tracking timeline starts with the promise entry.
    expect(order.statusHistory.some((entry) => entry.kind === 'delivery')).toBe(true);

    // The cart and checkout show this exact window before placement — same
    // calculation, same dates, so nothing can drift between screen and record.
    const cartWindow = estimateCartDelivery(
      [{ product, quantity: 1 }],
      'yerevan_courier',
      'yerevan',
      new Date(order.createdAt),
      beforeCutoff,
    );
    expect(cartWindow).not.toBeNull();
    expect(cartWindow?.minDate).toBe(order.promisedMinDate);
    expect(cartWindow?.maxDate).toBe(order.promisedMaxDate);

    // Shipment rules change afterwards: the live estimate moves, the order must not.
    const afterCutoff = await mockApi.adminUpdateSettings({
      ...beforeCutoff,
      delivery: deliverySettingsWith(beforeCutoff, '00:00'),
    });
    const tomorrow = addDaysToKey(today, 1);
    const liveEstimate = estimateDelivery(
      product,
      1,
      'yerevan_courier',
      'yerevan',
      new Date(),
      afterCutoff,
    );
    expect(liveEstimate.cutoffPassed).toBe(true);
    expect(liveEstimate.minDate).toBe(tomorrow);

    const db = await getDb();
    const stored = await db.get('orders', order.id);
    expect(stored?.promisedMinDate).toBe(today);
    expect(stored?.promisedMaxDate).toBe(today);

    // Every read surface serves the frozen window: guest tracking (TrackOrder),
    // the signed-in order page and the admin order detail.
    const guestView = await mockApi.getOrder(order.id, '+37491111222');
    expect(guestView.promisedMinDate).toBe(today);
    expect(guestView.promisedMaxDate).toBe(today);

    const adminView = await mockApi.adminGetOrder(order.id);
    expect(adminView.promisedMinDate).toBe(today);
    expect(adminView.promisedMaxDate).toBe(today);

    // Admin moves the promise with a reason.
    const historyLength = stored?.statusHistory.length ?? 0;
    const adjusted = await mockApi.adminAdjustOrderPromise(
      order.id,
      { minDate: tomorrow, maxDate: addDaysToKey(today, 3), reason: 'Supplier delay' },
      { expectedVersion: stored?.version },
    );

    expect(adjusted).toMatchObject({
      promisedMinDate: tomorrow,
      promisedMaxDate: addDaysToKey(today, 3),
      promisedAdjustmentReason: 'Supplier delay',
    });
    expect(adjusted.promisedAdjustedAt).toBeTruthy();
    expect(adjusted.statusHistory).toHaveLength(historyLength + 1);
    const entry = adjusted.statusHistory[adjusted.statusHistory.length - 1];
    expect(entry).toMatchObject({ kind: 'delivery', changedByRole: 'admin' });
    expect(entry.note).toContain('.');

    // Customer notification is queued through the outbox.
    const outbox = await db.getAll('outbox');
    const notification = outbox.find(
      (message) =>
        message.templateKey === 'order_delivery_updated' &&
        message.relatedEntityId === order.id,
    );
    expect(notification).toBeDefined();
    // The guest left no email address, so the SMS carries the new window.
    expect(notification?.body).toContain(
      formatPromiseRangeNeutral(tomorrow, addDaysToKey(today, 3)),
    );

    // Audit trail records the adjustment and its reason.
    const auditLogs = await db.getAll('auditLogs');
    const auditEntry = auditLogs.find(
      (log) => log.action === 'adjust_order_promise' && log.entityId === order.id,
    );
    expect(auditEntry).toBeDefined();
    expect(JSON.stringify(auditEntry)).toContain('Supplier delay');

    // Invalid input is rejected before anything is written.
    await expect(
      mockApi.adminAdjustOrderPromise(order.id, {
        minDate: addDaysToKey(today, 4),
        maxDate: tomorrow,
        reason: 'Backwards window',
      }),
    ).rejects.toMatchObject({ status: 400, code: 'INVALID_DATE' });

    await expect(
      mockApi.adminAdjustOrderPromise(order.id, {
        minDate: tomorrow,
        maxDate: tomorrow,
        reason: '   ',
      }),
    ).rejects.toMatchObject({ status: 400, code: 'REASON_REQUIRED' });
  });
});
