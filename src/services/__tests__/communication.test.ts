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

describe('communication pack mockApi', () => {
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

  it('generates outbox records on order creation/status/payment and respects customer opt-out preferences', async () => {
    await ensureSeeded();
    const { user } = await loginAsCustomer();

    // Verify customer opt-out suppresses SMS while keeping Email
    await mockApi.updateMyNotificationPreferences({
      orders: { email: true, sms: false },
      payments: { email: true, sms: false },
      backInStock: { email: true, sms: false },
      callbacks: { email: true, sms: true },
      security: { email: true, sms: false },
    });

    const catalog = await mockApi.getProducts({ page: 1, pageSize: 10, inStock: true });
    const product = catalog.items[0];
    const order = await mockApi.createOrder({
      items: [{ productId: product.id, qty: 1 }],
      customer: {
        name: user.name,
        phone: user.phone,
        email: user.email,
      },
      shipping: {
        region: 'yerevan',
        city: 'Երևան',
        address: 'Աբովյան 10',
        method: 'yerevan_courier',
      },
      payment: 'idram',
    });

    const history = await mockApi.getMyMessageHistory();
    const orderMsgs = history.filter((m) => m.relatedEntityId === order.id);
    expect(orderMsgs.some((m) => m.channel === 'email' && m.templateKey === 'order_new')).toBe(true);
    expect(orderMsgs.some((m) => m.channel === 'sms' && m.templateKey === 'order_new')).toBe(false);

    // Simulate payment & admin order status transition
    await mockApi.simulateOrderPayment(order.id, 'paid', user.phone);
    await loginAsAdmin();
    await mockApi.adminUpdateOrderStatus(order.id, 'confirmed');

    const adminOutbox = await mockApi.adminGetOutbox({ q: order.id });
    expect(adminOutbox.items.some((m) => m.templateKey === 'payment_received')).toBe(true);
    expect(adminOutbox.items.some((m) => m.templateKey === 'order_confirmed')).toBe(true);

    const exported = await mockApi.adminExportOutbox({ q: order.id });
    expect(exported.length).toBeGreaterThanOrEqual(2);
  });

  it('auto-fulfills back-in-stock subscriptions on restock and notifies visitor in-app + outbox', async () => {
    await ensureSeeded();
    await loginAsAdmin();

    const db = await getDb();
    const products = await db.getAll('products');
    const target = products.find((p) => p.active && p.stock > 2 && !p.variants?.some((variant) => typeof variant.stock === 'number'))!;

    // Force stock to 0
    await mockApi.adminAdjustStock({
      productId: target.id,
      delta: -target.stock,
      reason: 'correction',
      note: 'Set test stock to zero',
      operationId: 'communication-zero-stock',
      expectedVersion: target.version ?? 1,
    });

    useAuthStore.getState().logout();
    window.localStorage.setItem('lumex_visitor_id', 'vis-restock-1');
    await mockApi.subscribeBackInStock({
      productId: target.id,
      email: 'notify.test@lumex.am',
      phone: '+37499887766',
    });

    // Restock as admin
    await loginAsAdmin();
    await mockApi.adminAdjustStock({
      productId: target.id,
      delta: 5,
      reason: 'restock',
      note: 'Receive test stock',
      operationId: 'communication-restock',
      expectedVersion: (await db.get('products', target.id))?.version,
    });

    const subs = await mockApi.adminGetBackInStock();
    const sub = subs.find(
      (s) => s.productId === target.id && s.email === 'notify.test@lumex.am',
    );
    expect(sub?.notified).toBe(true);
    expect(sub?.fulfilledAt).toBeTruthy();

    const outbox = await mockApi.adminGetOutbox({
      templateKey: 'back_in_stock',
      q: 'notify.test@lumex.am',
    });
    expect(outbox.items.length).toBeGreaterThanOrEqual(1);

    // Visitor sees InAppNotification
    useAuthStore.getState().logout();
    const notifs = await mockApi.getInAppNotifications({ visitorId: 'vis-restock-1' });
    expect(notifs.some((n) => n.type === 'back_in_stock')).toBe(true);
  });

  it('persists live chat, auto-replies, enforces 10/min rate limit, and supports admin reply', async () => {
    await ensureSeeded();
    const visitorId = 'vis-chat-test';

    const conv = await mockApi.startOrUpdateVisitorChat({
      visitorId,
      name: 'Անի Սարգսյան',
      contact: '+37491334455',
      locale: 'hy',
    });
    expect(conv.conversation.id).toBeTruthy();

    // Send 10 visitor messages (1st triggers system auto-reply too)
    for (let i = 1; i <= 10; i++) {
      const res = await mockApi.sendVisitorChatMessage({
        visitorId,
        text: `Message #${i}`,
        locale: 'hy',
      });
      if (i === 1) {
        expect(res.messages.some((m) => m.senderRole === 'system')).toBe(true);
      }
    }

    // 11th message within 60 seconds hits 429 RATE_LIMITED
    await expect(
      mockApi.sendVisitorChatMessage({
        visitorId,
        text: 'Message #11',
        locale: 'hy',
      }),
    ).rejects.toMatchObject({ status: 429, code: 'RATE_LIMITED' });

    // Manager replies & updates status/notes
    await loginAsManager();
    const adminConvs = await mockApi.adminGetChatConversations({ status: 'open' });
    const targetConv = adminConvs.find((c) => c.visitorId === visitorId);
    expect(targetConv).toBeDefined();

    await mockApi.adminReplyChatMessage(targetConv!.id, 'Կապ կհաստատենք 5 րոպեից');
    await mockApi.adminUpdateChatConversation(targetConv!.id, {
      status: 'closed',
      internalNotes: 'VIP client note',
    });

    useAuthStore.getState().logout();
    const reloaded = await mockApi.getVisitorChatConversation(visitorId);
    expect(reloaded.conversation?.status).toBe('closed');
    expect(reloaded.conversation?.unreadByVisitor).toBe(2);
    expect(
      reloaded.messages.some(
        (m) => m.senderRole === 'admin' && m.text.includes('5 րոպեից'),
      ),
    ).toBe(true);

    await mockApi.markVisitorChatRead(visitorId);
    const afterRead = await mockApi.getVisitorChatConversation(visitorId);
    expect(afterRead.conversation?.unreadByVisitor).toBe(0);
  });

  it('enforces manager vs admin RBAC on templates/settings and logs audit entries', async () => {
    await ensureSeeded();
    await loginAsManager();

    // Manager CAN view outbox & templates
    const outbox = await mockApi.adminGetOutbox();
    expect(Array.isArray(outbox.items)).toBe(true);
    const templates = await mockApi.adminGetNotificationTemplates();
    expect(templates).toHaveLength(13);
    expect(templates.map((template) => template.key)).toContain('order_delivery_updated');

    // Manager CANNOT edit notification templates or settings (403)
    await expect(
      mockApi.adminUpdateNotificationTemplate('order_new', {
        emailSubject: { hy: 'Hack', ru: 'Hack' },
        emailBody: { hy: 'Hack body', ru: 'Hack body' },
        smsBody: { hy: 'Hack sms', ru: 'Hack sms' },
      }),
    ).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });

    const currentSettings = await mockApi.adminGetSettings();
    await expect(
      mockApi.adminUpdateSettings(currentSettings),
    ).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });

    // Admin CAN update template & writes audit log
    await loginAsAdmin();
    const orig = templates.find((t) => t.key === 'callback_received')!;
    const updated = await mockApi.adminUpdateNotificationTemplate('callback_received', {
      emailSubject: { hy: 'Թարմացված {{customerName}}', ru: 'Обновлено {{customerName}}' },
      emailBody: orig.emailBody,
      smsBody: orig.smsBody,
    });
    expect(updated.emailSubject.hy).toContain('Թարմացված');

    const audit = await mockApi.adminGetAuditLogs({ entityType: 'notificationTemplate' });
    expect(audit.items.some((a) => a.action === 'update_notification_template')).toBe(true);
  });
});
