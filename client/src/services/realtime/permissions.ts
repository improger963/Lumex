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
  /**
   * The session's permission names (audit F09). The confidential staff channels
   * are capability-gated on the server (`routes/channels.php`); this is the
   * client-side mirror so a screen never even asks for a channel it may not
   * join. `null`/absent means the session is not verified — the role mirror
   * below then applies, and the server remains the authority either way.
   */
  permissions?: readonly string[] | null;
}

/** Capabilities that may join `admin.chats` (server: `routes/channels.php`). */
export const CHAT_CAPABILITIES = ['chats', 'inbox'] as const;

/** Capabilities that may join `admin.commerce` (server: `routes/channels.php`). */
export const COMMERCE_CAPABILITIES = ['orders', 'payments', 'delivery', 'returns'] as const;

function isStaff(role: UserRole | 'visitor' | null | undefined): boolean {
  return role === 'admin' || role === 'manager';
}

/**
 * Capability mirror of the server channel authorizer. When the session carries
 * its permission list the check is exact; when it does not (unverified session),
 * staff role is the fallback — the server will refuse the subscription anyway.
 */
export function hasStaffCapability(
  ctx: RealtimeSessionContext,
  capabilities: readonly string[],
): boolean {
  if (!isStaff(ctx.role)) return false;
  if (ctx.permissions == null) return true;

  return capabilities.some((capability) => ctx.permissions?.includes(capability));
}

/**
 * Permission rules mirrored on client AND server (Reverb channel authorizer,
 * `routes/channels.php`):
 * 1. `public`: open to all guests, customers, managers, and admins.
 * 2. `customer:<id>` or `customer:visitor:<visitorId>`: accessible only to the owning customer/visitor or staff (orders/notifications).
 * 3. `chat:<conversationId>`: accessible only to staff (`admin`/`manager`) or the customer/visitor who owns that conversation.
 * 4. `admin`: accessible ONLY to `admin` and `manager`, and carries no confidential domain data.
 *    - Furthermore, managers NEVER receive admin-only domain events (`user.changed`, admin-secret `settings.changed`, or `audit`/`backup` fields).
 * 5. `admin.chats` / `admin.commerce` (audit F09): staff channels carrying confidential chat / commerce (orders / payments / delivery / returns) traffic. Gated on the capability sets above. Phase 03 — accounting payloads left with the retired finance console, so no accounting capability is granted here.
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
    return isStaff(role);
  }

  if (topic === 'admin.chats') {
    return hasStaffCapability(ctx, CHAT_CAPABILITIES);
  }

  if (topic === 'admin.commerce') {
    return hasStaffCapability(ctx, COMMERCE_CAPABILITIES);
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

const retailTypes = new Set(['return.changed', 'customer.changed']);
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
        f === 'secrets',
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
    event.type === 'variant.changed' ||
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
