import { ORDER_STATUSES } from './constants';
import { formatAmd } from './utils';
import type {
  BusinessHoursConfig,
  Locale,
  NotificationChannel,
  NotificationTemplate,
  NotificationTemplateKey,
  OrderStatus,
  StoreSettings,
} from '../services/types';

export const LUMEX_COMM_CHANNEL = 'lumex_comm_channel';
const VISITOR_ID_STORAGE_KEY = 'lumex_visitor_id';
const PUSHED_NOTIF_STORAGE_KEY = 'lumex_pushed_notif_ids';

export type CommBroadcastEvent =
  | { type: 'CHAT_UPDATED'; conversationId?: string; visitorId?: string }
  | { type: 'NOTIFICATION_CREATED'; notificationId?: string; visitorId?: string; userId?: string }
  | { type: 'OUTBOX_CREATED' }
  | { type: 'SETTINGS_UPDATED' };

let fallbackVisitorId: string | null = null;
const fallbackPushedIds = new Set<string>();

export function getOrCreateVisitorId(): string {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const existing = window.localStorage.getItem(VISITOR_ID_STORAGE_KEY);
      if (existing && existing.trim()) {
        return existing.trim();
      }
      const created = `vis-${Date.now().toString(36)}-${Math.random()
        .toString(36)
        .slice(2, 9)}`;
      window.localStorage.setItem(VISITOR_ID_STORAGE_KEY, created);
      return created;
    } catch {
      // ignore storage failure
    }
  }
  if (!fallbackVisitorId) {
    fallbackVisitorId = `vis-${Date.now().toString(36)}-${Math.random()
      .toString(36)
      .slice(2, 9)}`;
  }
  return fallbackVisitorId;
}

export function broadcastCommEvent(event: CommBroadcastEvent): void {
  if (typeof BroadcastChannel === 'undefined') return;
  try {
    const channel = new BroadcastChannel(LUMEX_COMM_CHANNEL);
    channel.postMessage(event);
    channel.close();
  } catch {
    // ignore BroadcastChannel errors in restricted contexts
  }
}

export function subscribeCommEvents(
  handler: (event: CommBroadcastEvent) => void,
): () => void {
  if (typeof BroadcastChannel === 'undefined') {
    return () => {};
  }
  try {
    const channel = new BroadcastChannel(LUMEX_COMM_CHANNEL);
    const onMessage = (msg: MessageEvent<CommBroadcastEvent>) => {
      if (msg.data && typeof msg.data.type === 'string') {
        handler(msg.data);
      }
    };
    channel.addEventListener('message', onMessage);
    return () => {
      channel.removeEventListener('message', onMessage);
      channel.close();
    };
  } catch {
    return () => {};
  }
}

export const TEMPLATE_VARIABLES_BY_KEY: Record<
  NotificationTemplateKey,
  readonly string[]
> = {
  order_new: ['customerName', 'orderId', 'total', 'status', 'trackingUrl'],
  order_confirmed: ['customerName', 'orderId', 'total', 'status', 'trackingUrl'],
  order_packed: ['customerName', 'orderId', 'total', 'status', 'trackingUrl'],
  order_shipped: ['customerName', 'orderId', 'total', 'status', 'trackingUrl'],
  order_delivered: ['customerName', 'orderId', 'total', 'status', 'trackingUrl'],
  order_cancelled: ['customerName', 'orderId', 'total', 'status', 'trackingUrl'],
  order_returned: ['customerName', 'orderId', 'total', 'status', 'trackingUrl'],
  order_delivery_updated: [
    'customerName',
    'orderId',
    'total',
    'status',
    'trackingUrl',
    'promisedRange',
    'reason',
  ],
  payment_received: ['customerName', 'orderId', 'total', 'status', 'trackingUrl'],
  payment_refunded: ['customerName', 'orderId', 'total', 'status', 'trackingUrl'],
  back_in_stock: ['customerName', 'productName', 'sku', 'productUrl'],
  callback_received: ['customerName'],
  password_reset: ['customerName'],
};

export type TemplateRenderVariables = {
  customerName?: string;
  orderId?: string;
  total?: string | number;
  status?: string;
  orderStatus?: OrderStatus;
  trackingUrl?: string;
  productName?: string;
  sku?: string;
  productUrl?: string;
  promisedRange?: string;
  reason?: string;
};

export function renderNotificationTemplateText(
  text: string,
  locale: Locale,
  vars: TemplateRenderVariables,
): string {
  const statusLabel =
    vars.status ??
    (vars.orderStatus ? ORDER_STATUSES[vars.orderStatus]?.label?.[locale] : '') ??
    '';
  const totalFormatted =
    typeof vars.total === 'number'
      ? formatAmd(vars.total)
      : vars.total ?? '';

  const map: Record<string, string> = {
    customerName: vars.customerName ?? '',
    orderId: vars.orderId ?? '',
    total: totalFormatted,
    status: statusLabel,
    trackingUrl: vars.trackingUrl ?? '',
    productName: vars.productName ?? '',
    sku: vars.sku ?? '',
    productUrl: vars.productUrl ?? '',
    promisedRange: vars.promisedRange ?? '',
    reason: vars.reason ?? '',
  };

  return text.replace(/\{\{(\w+)\}\}/g, (_match, key: string) =>
    Object.prototype.hasOwnProperty.call(map, key) ? map[key] : '',
  );
}

export function renderNotificationTemplate(
  template: NotificationTemplate,
  channel: NotificationChannel,
  locale: Locale,
  vars: TemplateRenderVariables,
): { subject?: string; body: string } {
  if (channel === 'sms') {
    return {
      body: renderNotificationTemplateText(
        template.smsBody[locale] || template.smsBody.hy,
        locale,
        vars,
      ),
    };
  }

  return {
    subject: renderNotificationTemplateText(
      template.emailSubject[locale] || template.emailSubject.hy,
      locale,
      vars,
    ),
    body: renderNotificationTemplateText(
      template.emailBody[locale] || template.emailBody.hy,
      locale,
      vars,
    ),
  };
}

export const DEFAULT_BUSINESS_HOURS: BusinessHoursConfig = {
  start: '09:00',
  end: '19:00',
  workDays: [1, 2, 3, 4, 5, 6],
  timezone: 'Asia/Yerevan',
};

function parseMinutes(hhmm: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return null;
  }
  return h * 60 + m;
}

const WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

export function isWithinWorkingHours(
  settings: StoreSettings | undefined,
  date = new Date(),
): boolean {
  const cfg = settings?.communication?.businessHours ?? DEFAULT_BUSINESS_HOURS;
  const startMinutes = parseMinutes(cfg.start) ?? 9 * 60;
  const endMinutes = parseMinutes(cfg.end) ?? 19 * 60;
  const workDays = Array.isArray(cfg.workDays) ? cfg.workDays : [1, 2, 3, 4, 5, 6];
  const tz = cfg.timezone || 'Asia/Yerevan';

  let dayOfWeek: number;
  let currentMinutes: number;

  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const parts = formatter.formatToParts(date);
    const weekdayStr = parts.find((p) => p.type === 'weekday')?.value ?? 'Mon';
    const hourVal = Number(parts.find((p) => p.type === 'hour')?.value ?? '0') % 24;
    const minVal = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
    dayOfWeek = WEEKDAY_MAP[weekdayStr] ?? date.getDay();
    currentMinutes = hourVal * 60 + minVal;
  } catch {
    // Fallback to Yerevan UTC+4
    const yerevanDate = new Date(date.getTime() + 4 * 60 * 60 * 1000);
    dayOfWeek = yerevanDate.getUTCDay();
    currentMinutes =
      yerevanDate.getUTCHours() * 60 + yerevanDate.getUTCMinutes();
  }

  if (!workDays.includes(dayOfWeek)) {
    return false;
  }

  return currentMinutes >= startMinutes && currentMinutes < endMinutes;
}

export function sanitizePlainText(input: string, maxLen = 2000): string {
  // Strip control characters except newline/tab; never parse or emit HTML
  const cleaned = input
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim();
  return cleaned.slice(0, maxLen);
}

export function checkChatRateLimit(
  timestamps: number[],
  nowMs = Date.now(),
  limit = 10,
  windowMs = 60_000,
): {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
  recentTimestamps: number[];
} {
  const recent = timestamps.filter((t) => nowMs - t < windowMs);
  if (recent.length >= limit) {
    const oldestInWindow = Math.min(...recent);
    const retryAfterMs = Math.max(1000, windowMs - (nowMs - oldestInWindow));
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
      recentTimestamps: recent,
    };
  }
  return {
    allowed: true,
    remaining: Math.max(0, limit - recent.length - 1),
    retryAfterSeconds: 0,
    recentTimestamps: [...recent, nowMs],
  };
}

export function isWebPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof Notification !== 'undefined' &&
    typeof Notification.requestPermission === 'function'
  );
}

export function getWebPushPermission(): NotificationPermission | 'unsupported' {
  if (!isWebPushSupported()) return 'unsupported';
  return Notification.permission;
}

export async function requestWebPushPermission(): Promise<
  NotificationPermission | 'unsupported'
> {
  if (!isWebPushSupported()) return 'unsupported';
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export function isNotificationLocallyPushed(id: string): boolean {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const raw = window.localStorage.getItem(PUSHED_NOTIF_STORAGE_KEY);
      if (!raw) return false;
      const list = JSON.parse(raw) as unknown;
      return Array.isArray(list) && list.includes(id);
    } catch {
      return fallbackPushedIds.has(id);
    }
  }
  return fallbackPushedIds.has(id);
}

export function markNotificationLocallyPushed(id: string): void {
  fallbackPushedIds.add(id);
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const raw = window.localStorage.getItem(PUSHED_NOTIF_STORAGE_KEY);
      const list = raw ? ((JSON.parse(raw) as unknown) ?? []) : [];
      const set = new Set<string>(Array.isArray(list) ? (list as string[]) : []);
      set.add(id);
      const next = Array.from(set).slice(-200);
      window.localStorage.setItem(PUSHED_NOTIF_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }
}

export function showLocalWebPushNotification(params: {
  id?: string;
  title: string;
  body: string;
  linkUrl?: string;
}): boolean {
  if (!isWebPushSupported() || Notification.permission !== 'granted') {
    return false;
  }
  if (params.id && isNotificationLocallyPushed(params.id)) {
    return false;
  }
  try {
    const notif = new Notification(params.title, {
      body: params.body,
      tag: params.id ?? 'lumex-notification',
    });
    if (params.linkUrl) {
      notif.onclick = () => {
        try {
          window.focus();
          if (params.linkUrl?.startsWith('/')) {
            window.dispatchEvent(
              new CustomEvent('lumex:navigate', { detail: { to: params.linkUrl } }),
            );
          }
        } catch {
          // ignore navigation errors
        }
      };
    }
    if (params.id) {
      markNotificationLocallyPushed(params.id);
    }
    return true;
  } catch {
    return false;
  }
}
