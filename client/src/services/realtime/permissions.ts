import type { UserRole } from '../types';
import {
  MAX_REALTIME_MESSAGE_BYTES,
  type RealtimeEvent,
  type RealtimeTopic,
} from './types';

export interface RealtimeSessionContext {
  userId?: string | null;
  role?: UserRole | 'visitor' | null;
  visitorId?: string;
}

/**
 * DEV/DEMO ONLY — NOT FOR PRODUCTION.
 * Used solely to sign demo tokens between WebSocketTransport and devtools/dev-relay.mjs.
 * In production, replace with an HTTP-issued JWT/session cookie signed on your real backend.
 */
export const DEV_DEMO_RELAY_SECRET = 'lumex-dev-relay-demo-secret-not-for-prod';

/**
 * Permission rules mirrored on client AND server (`devtools/dev-relay.mjs`):
 * 1. `public`: open to all guests, customers, managers, and admins.
 * 2. `customer:<id>` or `customer:visitor:<visitorId>`: accessible only to the owning customer/visitor or staff (orders/notifications).
 * 3. `chat:<conversationId>`: accessible only to staff (`admin`/`manager`) or the customer/visitor who owns that conversation.
 * 4. `admin`: accessible ONLY to `admin` and `manager`.
 *    - Furthermore, managers NEVER receive admin-only domain events (`user.changed`, admin-secret `settings.changed`, or `audit`/`backup` fields).
 */
export function canSubscribeTopic(
  topic: RealtimeTopic,
  ctx: RealtimeSessionContext,
  ownedChatIds?: ReadonlySet<string>,
): boolean {
  if (topic === 'public') {
    return true;
  }

  const role = ctx.role ?? 'visitor';

  if (topic === 'admin') {
    return role === 'admin' || role === 'manager';
  }

  if (topic.startsWith('customer:')) {
    const target = topic.slice('customer:'.length);
    if (role === 'admin' || role === 'manager') {
      return true;
    }
    if (target.startsWith('visitor:')) {
      const targetVisitorId = target.slice('visitor:'.length);
      return Boolean(ctx.visitorId && ctx.visitorId === targetVisitorId);
    }
    return Boolean(ctx.userId && ctx.userId === target);
  }

  if (topic.startsWith('chat:')) {
    const conversationId = topic.slice('chat:'.length);
    if (role === 'admin' || role === 'manager') {
      return true;
    }
    if (ownedChatIds && ownedChatIds.has(conversationId)) {
      return true;
    }
    // Fallback deterministic match when visitor uses their own visitorId as suffix/topic key
    return Boolean(ctx.visitorId && conversationId === ctx.visitorId);
  }

  return false;
}

const retailTypes = new Set(['supplier.changed', 'purchase.changed', 'return.changed', 'customer.changed']);
function validRetailEvent(event: RealtimeEvent): boolean {
  return event.topic === 'admin' && ['admin', 'manager'].includes(event.actor.role) &&
    'entityIds' in event && Array.isArray(event.entityIds) && event.entityIds.length <= 1000 &&
    event.entityIds.every((id) => typeof id === 'string' && id.length <= 150) &&
    Object.keys(event).every((key) => ['id', 'type', 'topic', 'ts', 'actor', 'seq', 'serverSeq', 'version', 'entityIds'].includes(key));
}

export function canReceiveEvent(
  event: RealtimeEvent,
  ctx: RealtimeSessionContext,
  ownedChatIds?: ReadonlySet<string>,
): boolean {
  if (!canSubscribeTopic(event.topic, ctx, ownedChatIds)) {
    return false;
  }

  const role = ctx.role ?? 'visitor';
  if (retailTypes.has(event.type)) return validRetailEvent(event) && (role === 'admin' || role === 'manager');

  // Presence is strictly staff-only
  if (event.type === 'presence.update') {
    return role === 'admin' || role === 'manager';
  }

  // Admin-only exclusions: managers NEVER receive user management, backup/audit, or admin-secret settings events
  if (event.type === 'user.changed') {
    return role === 'admin';
  }

  if (
    event.topic === 'admin' &&
    'hint' in event &&
    event.hint?.adminOnly === true
  ) {
    return role === 'admin';
  }

  if (
    event.type === 'settings.changed' &&
    event.topic === 'admin' &&
    role !== 'admin'
  ) {
    return false;
  }

  if (
    'changedFields' in event &&
    Array.isArray(event.changedFields) &&
    role !== 'admin'
  ) {
    const restricted = event.changedFields.some(
      (f) =>
        f === 'audit' ||
        f === 'backup' ||
        f === 'secrets' ||
        f === 'defaultMarkupPercent',
    );
    if (restricted) {
      return false;
    }
  }

  return true;
}

export function canPublishEvent(
  event: RealtimeEvent,
  ctx: RealtimeSessionContext,
): boolean {
  const role = ctx.role ?? 'visitor';
  if (retailTypes.has(event.type)) return validRetailEvent(event) && (role === 'admin' || role === 'manager');

  if (event.type === 'presence.update') {
    return role === 'admin' || role === 'manager';
  }

  if (event.topic === 'admin') {
    if (role === 'admin' || role === 'manager') {
      if (event.type === 'user.changed' && role !== 'admin') {
        return false;
      }
      if (
        event.type === 'settings.changed' &&
        role !== 'admin'
      ) {
        return false;
      }
      return true;
    }
    // Customers & visitors may publish only customer-originated notifications/events to staff
    return (
      event.type === 'order.created' ||
      event.type === 'order.status' ||
      event.type === 'payment.status' ||
      event.type === 'review.changed' ||
      event.type === 'chat.message' ||
      event.type === 'chat.typing' ||
      event.type === 'chat.read' ||
      (event.type === 'stock.changed' &&
        Array.isArray(event.changedFields) &&
        event.changedFields.includes('backInStock'))
    );
  }

  if (event.type === 'settings.changed') {
    return role === 'admin';
  }

  if (
    event.type === 'product.changed' ||
    event.type === 'price.changed' ||
    event.type === 'discount.changed' ||
    event.type === 'coupon.changed' ||
    event.type === 'category.changed' ||
    event.type === 'content.changed' ||
    event.type === 'brand.changed'
  ) {
    return role === 'admin' || role === 'manager';
  }

  // Customers & visitors can publish order creation/cancellation, stock deductions, reviews, and chat/read/typing
  if (
    event.type === 'chat.message' ||
    event.type === 'chat.typing' ||
    event.type === 'chat.read'
  ) {
    return true;
  }

  return true;
}

export function estimateEventBytes(payload: unknown): number {
  const json = typeof payload === 'string' ? payload : JSON.stringify(payload);
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(json).byteLength;
  }
  return json.length * 2;
}

export function isWithinMessageSizeLimit(
  payload: unknown,
  limitBytes = MAX_REALTIME_MESSAGE_BYTES,
): boolean {
  return estimateEventBytes(payload) <= limitBytes;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function encodeUtf8(str: string): Uint8Array {
  return new TextEncoder().encode(str);
}

/**
 * Creates a compact HMAC-SHA256 signed demo token verified by `devtools/dev-relay.mjs`.
 * Not for production use.
 */
export async function createSignedDemoToken(
  ctx: RealtimeSessionContext,
): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000);
  const claims = {
    userId: ctx.userId ?? null,
    role: ctx.role ?? 'visitor',
    visitorId: ctx.visitorId ?? null,
    iat: nowSec,
    exp: nowSec + 3600,
  };
  const encodedClaims = toBase64Url(encodeUtf8(JSON.stringify(claims)));

  if (typeof crypto !== 'undefined' && crypto.subtle) {
    try {
      const keyData = encodeUtf8(DEV_DEMO_RELAY_SECRET);
      const cryptoKey = await crypto.subtle.importKey(
        'raw',
        keyData as BufferSource,
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign'],
      );
      const sigBuffer = await crypto.subtle.sign(
        'HMAC',
        cryptoKey,
        encodeUtf8(encodedClaims) as BufferSource,
      );
      const sig = toBase64Url(new Uint8Array(sigBuffer));
      return `${encodedClaims}.${sig}`;
    } catch {
      // Fallback below for environments without subtle crypto
    }
  }

  return `${encodedClaims}.dev-fallback`;
}
