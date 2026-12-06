import type { IDBPDatabase } from 'idb';
import { DEFAULT_BRAND_NAME } from '../lib/brand';
import {
  checkChatRateLimit,
  isWithinWorkingHours,
  renderNotificationTemplate,
  sanitizePlainText,
  type TemplateRenderVariables,
} from '../lib/notifications';
import { useAuthStore } from '../store/authStore';
import { useUiStore } from '../store/uiStore';
import { generateSalt } from './crypto';
import { getDb, type LumexDB } from './db';
import {
  assertExpectedVersion,
  nextVersion,
  normalizePhoneDigits,
  paginate,
  recordAuditLog,
  requireAuthorizedSession,
  requireSession,
  simulateNetwork,
} from './mockApiCore';
import { buildDefaultNotificationTemplates } from './seed';
import {
  ApiError,
  type AdminChatsParams,
  type BackInStockSubscription,
  type ChatConversation,
  type ChatMessage,
  type InAppNotification,
  type Locale,
  type NotificationEventGroup,
  type NotificationPreferences,
  type NotificationTemplate,
  type NotificationTemplateKey,
  type Order,
  type OutboxMessage,
  type OutboxQueryParams,
  type Paginated,
  type Product,
  type StoreSettings,
  type UpdateNotificationPreferencesPayload,
  type User,
} from './types';

const DEFAULT_CHANNEL_PREFS = {
  orders: { email: true, sms: true },
  payments: { email: true, sms: true },
  backInStock: { email: true, sms: true },
  callbacks: { email: true, sms: true },
  security: { email: true, sms: true },
};

function resolveActiveLocale(preferred?: Locale): Locale {
  if (preferred === 'hy' || preferred === 'ru') return preferred;
  try {
    return useUiStore.getState().lang ?? 'hy';
  } catch {
    return 'hy';
  }
}

function getBaseOrigin(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin;
  }
  return 'https://lumex.am';
}

export async function getStoreSettingsSnapshot(
  db: IDBPDatabase<LumexDB>,
): Promise<StoreSettings> {
  const stored = await db.get('settings', 'default');
  if (stored) {
    const { id: _id, ...rest } = stored;
    return rest;
  }
  const { buildDefaultStoreSettings } = await import('./seed');
  return buildDefaultStoreSettings();
}

async function getTemplateOrDefault(
  db: IDBPDatabase<LumexDB>,
  key: NotificationTemplateKey,
): Promise<NotificationTemplate> {
  try {
    const existing = await db.get('notificationTemplates', key);
    if (existing) return existing;
  } catch {
    // ignore if store unavailable
  }
  const defaults = buildDefaultNotificationTemplates();
  const found = defaults.find((t) => t.key === key) ?? defaults[0];
  try {
    await db.put('notificationTemplates', found);
  } catch {
    // ignore write failure
  }
  return found;
}

export async function resolveCustomerPreferences(
  db: IDBPDatabase<LumexDB>,
  identity: { userId?: string; email?: string; phone?: string },
): Promise<NotificationPreferences> {
  const nowIso = new Date().toISOString();
  const fallback: NotificationPreferences = {
    id: identity.userId ? `pref-${identity.userId}` : 'pref-guest',
    userId: identity.userId,
    email: identity.email?.trim().toLowerCase(),
    phone: identity.phone?.trim(),
    ...DEFAULT_CHANNEL_PREFS,
    updatedAt: nowIso,
  };

  try {
    if (identity.userId) {
      const byUser = await db.getAllFromIndex(
        'notificationPreferences',
        'by-user',
        identity.userId,
      );
      if (byUser[0]) return byUser[0];
    }
    const cleanEmail = identity.email?.trim().toLowerCase();
    if (cleanEmail) {
      const byEmail = await db.getAllFromIndex(
        'notificationPreferences',
        'by-email',
        cleanEmail,
      );
      if (byEmail[0]) return byEmail[0];
    }
    const phoneDigits = identity.phone ? normalizePhoneDigits(identity.phone) : '';
    if (phoneDigits) {
      const all = await db.getAll('notificationPreferences');
      const matched = all.find(
        (p) => p.phone && normalizePhoneDigits(p.phone) === phoneDigits,
      );
      if (matched) return matched;
    }
  } catch {
    // fallback safely
  }
  return fallback;
}

function scheduleSimulatedDelivery(messageId: string): void {
  setTimeout(() => {
    void (async () => {
      try {
        const db = await getDb();
        const existing = await db.get('outbox', messageId);
        if (!existing || existing.status !== 'queued') return;
        await db.put('outbox', {
          ...existing,
          status: 'sent',
          sentAt: new Date().toISOString(),
        });
      } catch {
        // Ignore cleanup/teardown errors in tests
      }
    })();
  }, 40);
}

export async function enqueueOutboxNotifications(
  db: IDBPDatabase<LumexDB>,
  params: {
    templateKey: NotificationTemplateKey;
    locale?: Locale;
    userId?: string;
    email?: string;
    phone?: string;
    relatedEntityType?: OutboxMessage['relatedEntityType'];
    relatedEntityId?: string;
    vars: TemplateRenderVariables;
    immediateSent?: boolean;
  },
): Promise<OutboxMessage[]> {
  const locale = resolveActiveLocale(params.locale);
  const template = await getTemplateOrDefault(db, params.templateKey);
  const prefs = await resolveCustomerPreferences(db, {
    userId: params.userId,
    email: params.email,
    phone: params.phone,
  });
  const group: NotificationEventGroup = template.eventGroup;
  const channelPref = prefs[group] ?? { email: true, sms: true };
  const created: OutboxMessage[] = [];
  const nowIso = new Date().toISOString();

  const cleanEmail = params.email?.trim().toLowerCase();
  if (cleanEmail && channelPref.email) {
    const rendered = renderNotificationTemplate(
      template,
      'email',
      locale,
      params.vars,
    );
    const msg: OutboxMessage = {
      id: `out-${Date.now().toString(36)}-${generateSalt().slice(0, 6)}`,
      channel: 'email',
      recipient: cleanEmail,
      ...(params.userId ? { userId: params.userId } : {}),
      templateKey: params.templateKey,
      locale,
      subject: rendered.subject,
      body: rendered.body,
      status: params.immediateSent ? 'sent' : 'queued',
      relatedEntityType: params.relatedEntityType,
      relatedEntityId: params.relatedEntityId,
      createdAt: nowIso,
      ...(params.immediateSent ? { sentAt: nowIso } : {}),
    };
    await db.put('outbox', msg);
    created.push(msg);
    if (!params.immediateSent) {
      scheduleSimulatedDelivery(msg.id);
    }
  }

  const cleanPhone = params.phone?.trim();
  if (cleanPhone && channelPref.sms) {
    const rendered = renderNotificationTemplate(
      template,
      'sms',
      locale,
      params.vars,
    );
    const msg: OutboxMessage = {
      id: `out-${Date.now().toString(36)}-${generateSalt().slice(0, 6)}`,
      channel: 'sms',
      recipient: cleanPhone,
      ...(params.userId ? { userId: params.userId } : {}),
      templateKey: params.templateKey,
      locale,
      body: rendered.body,
      status: params.immediateSent ? 'sent' : 'queued',
      relatedEntityType: params.relatedEntityType,
      relatedEntityId: params.relatedEntityId,
      createdAt: nowIso,
      ...(params.immediateSent ? { sentAt: nowIso } : {}),
    };
    await db.put('outbox', msg);
    created.push(msg);
    if (!params.immediateSent) {
      scheduleSimulatedDelivery(msg.id);
    }
  }

  return created;
}

export type InAppNotificationListener = (notification: InAppNotification) => void;
let inAppNotificationListener: InAppNotificationListener | null = null;

export function registerInAppNotificationListener(
  listener: InAppNotificationListener | null,
): void {
  inAppNotificationListener = listener;
}

export async function createInAppNotification(
  db: IDBPDatabase<LumexDB>,
  entry: Omit<InAppNotification, 'id' | 'createdAt' | 'read'> & {
    read?: boolean;
    createdAt?: string;
  },
): Promise<InAppNotification> {
  const notification: InAppNotification = {
    id: `notif-${Date.now().toString(36)}-${generateSalt().slice(0, 6)}`,
    read: entry.read ?? false,
    createdAt: entry.createdAt ?? new Date().toISOString(),
    ...entry,
  };
  await db.put('inAppNotifications', notification);
  try {
    inAppNotificationListener?.(notification);
  } catch {
    // notification hook must never break transaction
  }
  return notification;
}

export async function emitOrderOutboxAndNotification(
  db: IDBPDatabase<LumexDB>,
  order: Order,
  templateKey: NotificationTemplateKey,
  options?: {
    locale?: Locale;
    includeInApp?: boolean;
    /** Extra template variables (e.g. promisedRange / reason). */
    extraVars?: Partial<TemplateRenderVariables>;
  },
): Promise<void> {
  const locale = resolveActiveLocale(options?.locale);
  const trackingUrl = `${getBaseOrigin()}/track-order?orderId=${encodeURIComponent(order.id)}`;
  await enqueueOutboxNotifications(db, {
    templateKey,
    locale,
    userId: order.userId,
    email: order.customer.email,
    phone: order.customer.phone,
    relatedEntityType: 'order',
    relatedEntityId: order.id,
    vars: {
      customerName: order.customer.name,
      orderId: order.id,
      total: order.total,
      orderStatus: order.status,
      trackingUrl,
      ...options?.extraVars,
    },
  });

  if (options?.includeInApp !== false && (order.userId || order.customer.email)) {
    const isPayment =
      templateKey === 'payment_received' || templateKey === 'payment_refunded';
    const isDelivery = templateKey === 'order_delivery_updated';
    const promisedRange = options?.extraVars?.promisedRange ?? '';
    const linkUrl = order.userId
      ? `/account/orders/${order.id}`
      : `/track-order?orderId=${encodeURIComponent(order.id)}`;
    await createInAppNotification(db, {
      userId: order.userId,
      recipientEmail: order.customer.email?.trim().toLowerCase(),
      type: isPayment ? 'payment_status' : 'order_status',
      title: {
        hy: isPayment
          ? `Վճարման թարմացում · ${order.id}`
          : isDelivery
            ? `Առաքման ժամկետ · ${order.id}`
            : `Պատվերի կարգավիճակ · ${order.id}`,
        ru: isPayment
          ? `Обновление оплаты · ${order.id}`
          : isDelivery
            ? `Срок доставки · ${order.id}`
            : `Статус заказа · ${order.id}`,
      },
      body: {
        hy:
          templateKey === 'payment_received'
            ? `${order.id} պատվերի վճարումը ստացված է։`
            : templateKey === 'payment_refunded'
              ? `${order.id} պատվերի գումարը վերադարձված է։`
              : isDelivery
                ? `${order.id} պատվերի առաքման նոր ժամկետն է՝ ${promisedRange}։`
                : `${order.id} պատվերի կարգավիճակը թարմացվել է։`,
        ru:
          templateKey === 'payment_received'
            ? `Оплата по заказу ${order.id} получена.`
            : templateKey === 'payment_refunded'
              ? `Возврат средств по заказу ${order.id} выполнен.`
              : isDelivery
                ? `Новый срок доставки по заказу ${order.id}: ${promisedRange}.`
                : `Статус заказа ${order.id} обновлён.`,
      },
      linkUrl,
      relatedEntityId: order.id,
    });
  }
}

export async function processBackInStockRestock(
  db: IDBPDatabase<LumexDB>,
  product: Product,
  previousStock: number,
  nextStock: number,
  actor?: Pick<User, 'id' | 'name' | 'role'>,
): Promise<number> {
  if (!(previousStock <= 0 && nextStock > 0)) {
    return 0;
  }

  const allSubs = await db.getAll('backInStock');
  const pending: BackInStockSubscription[] = allSubs.filter(
    (s) =>
      !s.notified &&
      (s.productId === product.id ||
        s.sku.trim().toLowerCase() === product.sku.trim().toLowerCase()),
  );

  if (pending.length === 0) {
    return 0;
  }

  const nowIso = new Date().toISOString();
  const productUrl = `${getBaseOrigin()}/product/${product.slug}`;

  for (const sub of pending) {
    const locale = resolveActiveLocale(sub.locale);
    const productName =
      product.name[locale] || product.name.hy || product.name.ru;
    const customerName = sub.email.split('@')[0] || sub.email;

    await enqueueOutboxNotifications(db, {
      templateKey: 'back_in_stock',
      locale,
      userId: sub.userId,
      email: sub.email,
      phone: sub.phone,
      relatedEntityType: 'product',
      relatedEntityId: product.id,
      vars: {
        customerName,
        productName,
        sku: product.sku,
        productUrl,
      },
    });

    await createInAppNotification(db, {
      userId: sub.userId,
      recipientEmail: sub.email.trim().toLowerCase(),
      visitorId: sub.visitorId,
      type: 'back_in_stock',
      title: {
        hy: 'Ապրանքը կրկին առկա է',
        ru: 'Товар снова в наличии',
      },
      body: {
        hy: `«${product.name.hy}» (${product.sku}) կրկին առկա է պահեստում`,
        ru: `«${product.name.ru}» (${product.sku}) снова в наличии`,
      },
      linkUrl: `/product/${product.slug}`,
      relatedEntityId: product.id,
      createdAt: nowIso,
    });

    await db.put('backInStock', {
      ...sub,
      notified: true,
      fulfilledAt: nowIso,
    });
  }

  if (actor) {
    await recordAuditLog(db, {
      actor,
      action: 'auto_fulfill_back_in_stock',
      entityType: 'product',
      entityId: product.id,
      summary: `Auto-notified ${pending.length} subscriber(s) for restocked ${product.sku}`,
    });
  }

  return pending.length;
}

// ---------------- CUSTOMER PREFERENCES & MESSAGE HISTORY ----------------

export async function getMyNotificationPreferences(): Promise<NotificationPreferences> {
  await simulateNetwork(false);
  const { db, user } = await requireSession();
  return resolveCustomerPreferences(db, {
    userId: user.id,
    email: user.email,
    phone: user.phone,
  });
}

export async function updateMyNotificationPreferences(
  payload: UpdateNotificationPreferencesPayload,
): Promise<NotificationPreferences> {
  await simulateNetwork(false);
  const { db, user } = await requireSession();
  const next: NotificationPreferences = {
    id: `pref-${user.id}`,
    userId: user.id,
    email: user.email.trim().toLowerCase(),
    phone: user.phone.trim(),
    orders: {
      email: Boolean(payload.orders.email),
      sms: Boolean(payload.orders.sms),
    },
    payments: {
      email: Boolean(payload.payments.email),
      sms: Boolean(payload.payments.sms),
    },
    backInStock: {
      email: Boolean(payload.backInStock.email),
      sms: Boolean(payload.backInStock.sms),
    },
    callbacks: {
      email: Boolean(payload.callbacks.email),
      sms: Boolean(payload.callbacks.sms),
    },
    security: {
      email: Boolean(payload.security.email),
      sms: Boolean(payload.security.sms),
    },
    updatedAt: new Date().toISOString(),
  };
  await db.put('notificationPreferences', next);
  return next;
}

export async function getMyMessageHistory(): Promise<OutboxMessage[]> {
  await simulateNetwork(false);
  const { db, user } = await requireSession();
  const all = await db.getAll('outbox');
  const userEmail = user.email.trim().toLowerCase();
  const userPhoneDigits = normalizePhoneDigits(user.phone);
  return all
    .filter((msg) => {
      if (msg.userId && msg.userId === user.id) return true;
      if (msg.channel === 'email' && msg.recipient.trim().toLowerCase() === userEmail) {
        return true;
      }
      if (
        msg.channel === 'sms' &&
        userPhoneDigits &&
        normalizePhoneDigits(msg.recipient) === userPhoneDigits
      ) {
        return true;
      }
      return false;
    })
    .sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
}

// ---------------- IN-APP NOTIFICATION CENTER ----------------

async function resolveOptionalCurrentUser(
  db: IDBPDatabase<LumexDB>,
): Promise<User | null> {
  const { token, user } = useAuthStore.getState();
  if (user) return user;
  if (!token) return null;
  try {
    const session = await db.get('sessions', token);
    if (!session || new Date(session.expiresAt).getTime() <= Date.now()) {
      return null;
    }
    const stored = await db.get('users', session.userId);
    if (!stored || stored.blocked) return null;
    return stored;
  } catch {
    return null;
  }
}

function matchesNotificationOwner(
  notif: InAppNotification,
  identity: { userId?: string; email?: string; visitorId?: string },
): boolean {
  if (identity.userId && notif.userId && notif.userId === identity.userId) {
    return true;
  }
  const emailLower = identity.email?.trim().toLowerCase();
  if (
    emailLower &&
    notif.recipientEmail &&
    notif.recipientEmail.trim().toLowerCase() === emailLower
  ) {
    return true;
  }
  if (
    identity.visitorId &&
    notif.visitorId &&
    notif.visitorId === identity.visitorId
  ) {
    return true;
  }
  return false;
}

export async function getInAppNotifications(params?: {
  email?: string;
  visitorId?: string;
}): Promise<InAppNotification[]> {
  await simulateNetwork(false);
  const db = await getDb();
  const currentUser = await resolveOptionalCurrentUser(db);
  const identity = {
    userId: currentUser?.id,
    email: currentUser?.email ?? params?.email,
    visitorId: params?.visitorId,
  };
  if (!identity.userId && !identity.email && !identity.visitorId) {
    return [];
  }
  const all = await db.getAll('inAppNotifications');
  return all
    .filter((n) => matchesNotificationOwner(n, identity))
    .sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
}

export async function markInAppNotificationRead(
  id: string,
  params?: { email?: string; visitorId?: string },
): Promise<InAppNotification> {
  await simulateNetwork(false);
  const db = await getDb();
  const existing = await db.get('inAppNotifications', id);
  if (!existing) {
    throw new ApiError(404, 'NOT_FOUND', 'Notification not found');
  }
  const currentUser = await resolveOptionalCurrentUser(db);
  const identity = {
    userId: currentUser?.id,
    email: currentUser?.email ?? params?.email,
    visitorId: params?.visitorId,
  };
  if (!matchesNotificationOwner(existing, identity)) {
    throw new ApiError(403, 'FORBIDDEN', 'Notification access denied');
  }
  const updated: InAppNotification = { ...existing, read: true };
  await db.put('inAppNotifications', updated);
  return updated;
}

export async function markAllInAppNotificationsRead(params?: {
  email?: string;
  visitorId?: string;
}): Promise<{ ok: true; count: number }> {
  await simulateNetwork(false);
  const db = await getDb();
  const currentUser = await resolveOptionalCurrentUser(db);
  const identity = {
    userId: currentUser?.id,
    email: currentUser?.email ?? params?.email,
    visitorId: params?.visitorId,
  };
  if (!identity.userId && !identity.email && !identity.visitorId) {
    return { ok: true, count: 0 };
  }
  const all = await db.getAll('inAppNotifications');
  const unread = all.filter(
    (n) => !n.read && matchesNotificationOwner(n, identity),
  );
  if (unread.length === 0) return { ok: true, count: 0 };
  const tx = db.transaction('inAppNotifications', 'readwrite');
  for (const item of unread) {
    await tx.store.put({ ...item, read: true });
  }
  await tx.done;
  return { ok: true, count: unread.length };
}

// ---------------- ADMIN OUTBOX & TEMPLATES ----------------

function filterOutboxRows(
  all: OutboxMessage[],
  params: OutboxQueryParams = {},
): OutboxMessage[] {
  const q = params.q?.trim().toLowerCase();
  const fromMs = params.from ? new Date(params.from).getTime() : null;
  const toMs = params.to
    ? new Date(`${params.to.slice(0, 10)}T23:59:59.999Z`).getTime()
    : null;

  return all
    .filter((m) => {
      if (params.channel && params.channel !== 'all' && m.channel !== params.channel) {
        return false;
      }
      if (params.status && params.status !== 'all' && m.status !== params.status) {
        return false;
      }
      if (
        params.templateKey &&
        params.templateKey !== 'all' &&
        m.templateKey !== params.templateKey
      ) {
        return false;
      }
      const createdMs = new Date(m.createdAt).getTime();
      if (fromMs !== null && !Number.isNaN(fromMs) && createdMs < fromMs) {
        return false;
      }
      if (toMs !== null && !Number.isNaN(toMs) && createdMs > toMs) {
        return false;
      }
      if (q) {
        const hay = [
          m.id,
          m.recipient,
          m.subject ?? '',
          m.body,
          m.templateKey,
          m.relatedEntityId ?? '',
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
}

export async function adminGetOutbox(
  params: OutboxQueryParams = {},
): Promise<Paginated<OutboxMessage>> {
  await simulateNetwork(false);
  await requireAuthorizedSession(['admin', 'manager']);
  const db = await getDb();
  const all = await db.getAll('outbox');
  const filtered = filterOutboxRows(all, params);
  return paginate(filtered, params.page ?? 1, params.pageSize ?? 25);
}

export async function adminExportOutbox(
  params: OutboxQueryParams = {},
): Promise<OutboxMessage[]> {
  await simulateNetwork(false);
  await requireAuthorizedSession(['admin', 'manager']);
  const db = await getDb();
  const all = await db.getAll('outbox');
  return filterOutboxRows(all, params);
}

export async function adminResendOutboxMessage(
  id: string,
): Promise<OutboxMessage> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const existing = await db.get('outbox', id);
  if (!existing) {
    throw new ApiError(404, 'NOT_FOUND', 'Outbox message not found');
  }
  const nowIso = new Date().toISOString();
  const resent: OutboxMessage = {
    ...existing,
    id: `out-${Date.now().toString(36)}-${generateSalt().slice(0, 6)}`,
    status: 'queued',
    resentCount: (existing.resentCount ?? 0) + 1,
    createdAt: nowIso,
    sentAt: undefined,
  };
  await db.put('outbox', resent);
  scheduleSimulatedDelivery(resent.id);

  await recordAuditLog(db, {
    actor: user,
    action: 'resend_outbox_message',
    entityType: 'outbox',
    entityId: resent.id,
    summary: `Resent ${existing.channel} (${existing.templateKey}) to ${existing.recipient}`,
    before: { originalId: existing.id },
    after: { resentId: resent.id },
  });
  return resent;
}

export async function adminGetNotificationTemplates(): Promise<
  NotificationTemplate[]
> {
  await simulateNetwork(false);
  await requireAuthorizedSession(['admin', 'manager']);
  const db = await getDb();
  const stored = await db.getAll('notificationTemplates');
  const defaults = buildDefaultNotificationTemplates();
  const byKey = new Map(stored.map((t) => [t.key, t]));
  return defaults.map((d) => byKey.get(d.key) ?? d);
}

export async function adminUpdateNotificationTemplate(
  key: NotificationTemplateKey,
  payload: {
    emailSubject: { hy: string; ru: string };
    emailBody: { hy: string; ru: string };
    smsBody: { hy: string; ru: string };
    expectedVersion?: number;
  },
): Promise<NotificationTemplate> {
  await simulateNetwork(false);
  // Strictly admin-only: managers cannot edit notification templates
  const { db, user } = await requireAuthorizedSession(['admin']);
  const existing = await getTemplateOrDefault(db, key);
  assertExpectedVersion(existing, payload.expectedVersion);
  const updated: NotificationTemplate = {
    ...existing,
    emailSubject: {
      hy: payload.emailSubject.hy.trim(),
      ru: payload.emailSubject.ru.trim(),
    },
    emailBody: {
      hy: payload.emailBody.hy.trim(),
      ru: payload.emailBody.ru.trim(),
    },
    smsBody: {
      hy: payload.smsBody.hy.trim(),
      ru: payload.smsBody.ru.trim(),
    },
    version: nextVersion(existing.version),
    updatedAt: new Date().toISOString(),
    updatedBy: user.name,
  };
  await db.put('notificationTemplates', updated);
  await recordAuditLog(db, {
    actor: user,
    action: 'update_notification_template',
    entityType: 'notificationTemplate',
    entityId: key,
    summary: `Updated notification template ${key}`,
    before: {
      emailSubject: existing.emailSubject,
      smsBody: existing.smsBody,
    },
    after: {
      emailSubject: updated.emailSubject,
      smsBody: updated.smsBody,
    },
  });
  return updated;
}

// ---------------- LIVE CHAT (VISITOR & ADMIN/MANAGER) ----------------

function buildAutoReplyText(withinHours: boolean, locale: Locale): string {
  if (withinHours) {
    return locale === 'ru'
      ? 'Спасибо за обращение! Оператор ответит вам в ближайшее время.'
      : 'Շնորհակալություն դիմելու համար։ Օպերատորը կպատասխանի Ձեզ ամենակարճ ժամկետում։';
  }
  return locale === 'ru'
    ? 'Сейчас нерабочее время. Мы ответим вам на следующий рабочий день, либо вы можете написать нам в Telegram / Viber / WhatsApp.'
    : 'Այժմ ոչ աշխատանքային ժամ է։ Կպատասխանենք հաջորդ աշխատանքային օրը, կամ կարող եք գրել մեզ Telegram / Viber / WhatsApp-ով։';
}

async function getChatMessagesSorted(
  db: IDBPDatabase<LumexDB>,
  conversationId: string,
): Promise<ChatMessage[]> {
  const rows = await db.getAllFromIndex(
    'chatMessages',
    'by-conversation',
    conversationId,
  );
  return rows.sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
  );
}

export async function getVisitorChatConversation(visitorId: string): Promise<{
  conversation: ChatConversation | null;
  messages: ChatMessage[];
  withinWorkingHours: boolean;
}> {
  await simulateNetwork(false);
  const db = await getDb();
  const settings = await getStoreSettingsSnapshot(db);
  const withinWorkingHours = isWithinWorkingHours(settings);
  const convs = await db.getAllFromIndex(
    'chatConversations',
    'by-visitor',
    visitorId,
  );
  if (convs.length === 0) {
    return { conversation: null, messages: [], withinWorkingHours };
  }
  const latest = convs.sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
  )[0];
  const messages = await getChatMessagesSorted(db, latest.id);
  return { conversation: latest, messages, withinWorkingHours };
}

export async function startOrUpdateVisitorChat(payload: {
  visitorId: string;
  name: string;
  contact: string;
  locale?: Locale;
}): Promise<{
  conversation: ChatConversation;
  messages: ChatMessage[];
  withinWorkingHours: boolean;
}> {
  await simulateNetwork(false);
  const db = await getDb();
  const currentUser = await resolveOptionalCurrentUser(db);
  const settings = await getStoreSettingsSnapshot(db);
  const withinWorkingHours = isWithinWorkingHours(settings);
  const cleanName = sanitizePlainText(payload.name, 80);
  const cleanContact = sanitizePlainText(payload.contact, 120);
  if (cleanName.length < 2 || cleanContact.length < 4) {
    throw new ApiError(400, 'INVALID_CHAT_PROFILE', 'Name and contact are required');
  }

  const existingList = await db.getAllFromIndex(
    'chatConversations',
    'by-visitor',
    payload.visitorId,
  );
  const nowIso = new Date().toISOString();

  let conversation: ChatConversation;
  if (existingList.length > 0) {
    const latest = existingList.sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
    )[0];
    conversation = {
      ...latest,
      visitorName: cleanName,
      visitorContact: cleanContact,
      ...(currentUser ? { userId: currentUser.id } : {}),
      updatedAt: nowIso,
    };
    await db.put('chatConversations', conversation);
  } else {
    conversation = {
      id: `chat-${Date.now().toString(36)}-${generateSalt().slice(0, 6)}`,
      visitorId: payload.visitorId,
      visitorName: cleanName,
      visitorContact: cleanContact,
      ...(currentUser ? { userId: currentUser.id } : {}),
      status: 'open',
      unreadByAdmin: 0,
      unreadByVisitor: 0,
      lastMessageAt: nowIso,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    await db.put('chatConversations', conversation);
  }

  const messages = await getChatMessagesSorted(db, conversation.id);
  return { conversation, messages, withinWorkingHours };
}

export async function sendVisitorChatMessage(payload: {
  visitorId: string;
  name?: string;
  contact?: string;
  text: string;
  locale?: Locale;
}): Promise<{
  conversation: ChatConversation;
  messages: ChatMessage[];
  withinWorkingHours: boolean;
}> {
  await simulateNetwork(false);
  const rawTrimmed = payload.text.trim();
  if (!rawTrimmed) {
    throw new ApiError(400, 'EMPTY_MESSAGE', 'Message text cannot be empty');
  }
  if (rawTrimmed.length > 2000) {
    throw new ApiError(
      400,
      'MESSAGE_TOO_LONG',
      'Message cannot exceed 2000 characters',
    );
  }
  const cleanText = sanitizePlainText(rawTrimmed, 2000);
  if (!cleanText) {
    throw new ApiError(400, 'EMPTY_MESSAGE', 'Message text cannot be empty');
  }

  const db = await getDb();
  const rateKey = `chatRate:${payload.visitorId}`;
  const rateMeta = await db.get('meta', rateKey);
  let prevTimestamps: number[] = [];
  if (typeof rateMeta?.value === 'string') {
    try {
      const parsed = JSON.parse(rateMeta.value) as unknown;
      if (Array.isArray(parsed)) {
        prevTimestamps = parsed.filter((n): n is number => typeof n === 'number');
      }
    } catch {
      prevTimestamps = [];
    }
  }
  const rateCheck = checkChatRateLimit(prevTimestamps, Date.now(), 10, 60_000);
  if (!rateCheck.allowed) {
    throw new ApiError(
      429,
      'RATE_LIMITED',
      `Rate limit exceeded. Try again in ${rateCheck.retryAfterSeconds}s`,
      { retryAfterSeconds: rateCheck.retryAfterSeconds },
    );
  }
  await db.put('meta', {
    key: rateKey,
    value: JSON.stringify(rateCheck.recentTimestamps),
  });

  const currentUser = await resolveOptionalCurrentUser(db);
  const settings = await getStoreSettingsSnapshot(db);
  const withinWorkingHours = isWithinWorkingHours(settings);
  const locale = resolveActiveLocale(payload.locale);

  const existingList = await db.getAllFromIndex(
    'chatConversations',
    'by-visitor',
    payload.visitorId,
  );
  let conversation =
    existingList.length > 0
      ? existingList.sort(
          (a, b) =>
            new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
        )[0]
      : null;

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  if (!conversation) {
    const cleanName = sanitizePlainText(payload.name ?? '', 80);
    const cleanContact = sanitizePlainText(payload.contact ?? '', 120);
    if (cleanName.length < 2 || cleanContact.length < 4) {
      throw new ApiError(
        400,
        'CHAT_PROFILE_REQUIRED',
        'Please enter your name and contact first',
      );
    }
    conversation = {
      id: `chat-${nowMs.toString(36)}-${generateSalt().slice(0, 6)}`,
      visitorId: payload.visitorId,
      visitorName: cleanName,
      visitorContact: cleanContact,
      ...(currentUser ? { userId: currentUser.id } : {}),
      status: 'open',
      unreadByAdmin: 0,
      unreadByVisitor: 0,
      lastMessageAt: nowIso,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  }

  const existingMsgs = await getChatMessagesSorted(db, conversation.id);
  const wasClosed = conversation.status === 'closed';
  const lastSystemMsg = [...existingMsgs]
    .reverse()
    .find((m) => m.senderRole === 'system');
  const needsAutoReply =
    existingMsgs.length === 0 ||
    wasClosed ||
    !lastSystemMsg ||
    nowMs - new Date(lastSystemMsg.createdAt).getTime() > 30 * 60 * 1000;

  const visitorMsg: ChatMessage = {
    id: `cmsg-${nowMs.toString(36)}-${generateSalt().slice(0, 6)}`,
    conversationId: conversation.id,
    senderRole: 'visitor',
    senderName: conversation.visitorName,
    text: cleanText,
    createdAt: nowIso,
  };
  await db.put('chatMessages', visitorMsg);

  let autoReplyMsg: ChatMessage | null = null;
  if (needsAutoReply) {
    const storeName =
      settings?.storeName?.[locale]?.trim() ||
      settings?.storeName?.[locale === 'ru' ? 'hy' : 'ru']?.trim() ||
      DEFAULT_BRAND_NAME;
    autoReplyMsg = {
      id: `cmsg-${(nowMs + 1).toString(36)}-${generateSalt().slice(0, 6)}`,
      conversationId: conversation.id,
      senderRole: 'system',
      senderName: storeName,
      text: buildAutoReplyText(withinWorkingHours, locale),
      createdAt: new Date(nowMs + 5).toISOString(),
    };
    await db.put('chatMessages', autoReplyMsg);
  }

  const updatedConversation: ChatConversation = {
    ...conversation,
    status: 'open',
    unreadByAdmin: conversation.unreadByAdmin + 1,
    unreadByVisitor: autoReplyMsg
      ? conversation.unreadByVisitor + 1
      : conversation.unreadByVisitor,
    lastMessagePreview: cleanText.slice(0, 120),
    lastMessageAt: visitorMsg.createdAt,
    updatedAt: visitorMsg.createdAt,
  };
  await db.put('chatConversations', updatedConversation);

  const messages = await getChatMessagesSorted(db, updatedConversation.id);
  return {
    conversation: updatedConversation,
    messages,
    withinWorkingHours,
  };
}

export async function markVisitorChatRead(visitorId: string): Promise<void> {
  await simulateNetwork(false);
  const db = await getDb();
  const convs = await db.getAllFromIndex(
    'chatConversations',
    'by-visitor',
    visitorId,
  );
  for (const conv of convs) {
    if (conv.unreadByVisitor > 0) {
      await db.put('chatConversations', { ...conv, unreadByVisitor: 0 });
    }
  }
}

export async function adminGetChatConversations(
  params: AdminChatsParams = {},
): Promise<ChatConversation[]> {
  await simulateNetwork(false);
  await requireAuthorizedSession(['admin', 'manager']);
  const db = await getDb();
  const all = await db.getAll('chatConversations');
  const q = params.q?.trim().toLowerCase();
  return all
    .filter((c) => {
      if (params.status && params.status !== 'all' && c.status !== params.status) {
        return false;
      }
      if (
        params.assignedManagerId &&
        c.assignedManagerId !== params.assignedManagerId
      ) {
        return false;
      }
      if (q) {
        const hay = [
          c.visitorName,
          c.visitorContact,
          c.lastMessagePreview ?? '',
          c.internalNotes ?? '',
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort(
      (a, b) =>
        new Date(b.lastMessageAt).getTime() -
        new Date(a.lastMessageAt).getTime(),
    );
}

export async function adminGetChatMessages(
  conversationId: string,
): Promise<{ conversation: ChatConversation; messages: ChatMessage[] }> {
  await simulateNetwork(false);
  await requireAuthorizedSession(['admin', 'manager']);
  const db = await getDb();
  const conv = await db.get('chatConversations', conversationId);
  if (!conv) {
    throw new ApiError(404, 'NOT_FOUND', 'Conversation not found');
  }
  const updatedConv: ChatConversation =
    conv.unreadByAdmin > 0 ? { ...conv, unreadByAdmin: 0 } : conv;
  if (conv.unreadByAdmin > 0) {
    await db.put('chatConversations', updatedConv);
  }
  const messages = await getChatMessagesSorted(db, conversationId);
  return { conversation: updatedConv, messages };
}

export async function adminReplyChatMessage(
  conversationId: string,
  text: string,
): Promise<{ conversation: ChatConversation; message: ChatMessage }> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const conv = await db.get('chatConversations', conversationId);
  if (!conv) {
    throw new ApiError(404, 'NOT_FOUND', 'Conversation not found');
  }
  const cleanText = sanitizePlainText(text, 2000);
  if (!cleanText) {
    throw new ApiError(400, 'EMPTY_MESSAGE', 'Reply text cannot be empty');
  }
  const nowIso = new Date().toISOString();
  const message: ChatMessage = {
    id: `cmsg-${Date.now().toString(36)}-${generateSalt().slice(0, 6)}`,
    conversationId,
    senderRole: 'admin',
    senderName: user.name,
    text: cleanText,
    createdAt: nowIso,
  };
  await db.put('chatMessages', message);

  const updated: ChatConversation = {
    ...conv,
    status: 'open',
    unreadByAdmin: 0,
    unreadByVisitor: conv.unreadByVisitor + 1,
    lastMessagePreview: cleanText.slice(0, 120),
    lastMessageAt: nowIso,
    updatedAt: nowIso,
  };
  await db.put('chatConversations', updated);

  await createInAppNotification(db, {
    userId: conv.userId,
    visitorId: conv.visitorId,
    type: 'chat_reply',
    title: {
      hy: `Պատասխան չատում · ${user.name}`,
      ru: `Ответ в чате · ${user.name}`,
    },
    body: {
      hy: cleanText.slice(0, 120),
      ru: cleanText.slice(0, 120),
    },
    linkUrl: '#open-chat',
    relatedEntityId: conversationId,
    createdAt: nowIso,
  });

  await recordAuditLog(db, {
    actor: user,
    action: 'reply_chat',
    entityType: 'chat',
    entityId: conversationId,
    summary: `Replied to visitor chat ${conv.visitorName}`,
  });

  return { conversation: updated, message };
}

export async function adminUpdateChatConversation(
  conversationId: string,
  patch: {
    status?: ChatConversation['status'];
    assignedManagerId?: string | null;
    internalNotes?: string;
  },
): Promise<ChatConversation> {
  await simulateNetwork(false);
  const { db, user } = await requireAuthorizedSession(['admin', 'manager']);
  const conv = await db.get('chatConversations', conversationId);
  if (!conv) {
    throw new ApiError(404, 'NOT_FOUND', 'Conversation not found');
  }

  let assignedManagerId = conv.assignedManagerId;
  let assignedManagerName = conv.assignedManagerName;

  if (patch.assignedManagerId === null || patch.assignedManagerId === '') {
    assignedManagerId = undefined;
    assignedManagerName = undefined;
  } else if (patch.assignedManagerId) {
    const manager = await db.get('users', patch.assignedManagerId);
    if (!manager || (manager.role !== 'admin' && manager.role !== 'manager')) {
      throw new ApiError(400, 'INVALID_MANAGER', 'Selected assignee is not staff');
    }
    assignedManagerId = manager.id;
    assignedManagerName = manager.name;
  }

  const updated: ChatConversation = {
    ...conv,
    status: patch.status ?? conv.status,
    assignedManagerId,
    assignedManagerName,
    internalNotes:
      patch.internalNotes !== undefined
        ? sanitizePlainText(patch.internalNotes, 2000) || undefined
        : conv.internalNotes,
    updatedAt: new Date().toISOString(),
  };
  await db.put('chatConversations', updated);

  await recordAuditLog(db, {
    actor: user,
    action: 'update_chat_conversation',
    entityType: 'chat',
    entityId: conversationId,
    summary: `Updated chat ${conv.visitorName} (status=${updated.status})`,
    before: {
      status: conv.status,
      assignedManagerId: conv.assignedManagerId,
    },
    after: {
      status: updated.status,
      assignedManagerId: updated.assignedManagerId,
    },
  });

  return updated;
}

export async function adminGetStaffUsers(): Promise<
  { id: string; name: string; role: 'admin' | 'manager' }[]
> {
  await simulateNetwork(false);
  await requireAuthorizedSession(['admin', 'manager']);
  const db = await getDb();
  const users = await db.getAll('users');
  return users
    .filter(
      (u) => !u.blocked && (u.role === 'admin' || u.role === 'manager'),
    )
    .map((u) => ({
      id: u.id,
      name: u.name,
      role: u.role as 'admin' | 'manager',
    }));
}
