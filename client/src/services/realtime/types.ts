import type {
  ChatMessage,
  InAppNotification,
  OrderStatus,
  PaymentStatus,
  ProductReviewStatus,
  UserRole,
} from '../types';

export const MAX_REALTIME_MESSAGE_BYTES = 64 * 1024;

export type RealtimeStatus =
  | 'connecting'
  | 'online'
  | 'reconnecting'
  | 'offline';

export type RealtimeMode = 'broadcast' | 'websocket';

export type RealtimeTopic =
  | 'public'
  /** Non-confidential staff operations (content, pricing, catalog, engagement). */
  | 'admin'
  /** Confidential chat traffic; server-gated on the chats/inbox capability. */
  | 'admin.chats'
  /** Confidential commerce/finance traffic; server-gated on the operations capabilities. */
  | 'admin.commerce'
  | `customer:${string}`
  | `chat:${string}`;

export interface RealtimeActor {
  id: string;
  role: UserRole | 'visitor' | 'system';
  name?: string;
  tabId?: string;
}

interface RealtimeEventBase<TType extends string, TTopic extends RealtimeTopic = RealtimeTopic> {
  id: string;
  type: TType;
  topic: TTopic;
  ts: number;
  actor: RealtimeActor;
  seq: number;
  serverSeq?: number;
  version?: number;
}

export interface EntityHintMeta {
  slug?: string;
  active?: boolean;
  price?: number;
  originalPrice?: number;
  stock?: number;
  variantId?: string;
  productIds?: string[];
  code?: string;
  userId?: string;
  visitorId?: string;
  status?: OrderStatus | ProductReviewStatus;
  paymentStatus?: PaymentStatus;
  productId?: string;
  adminOnly?: boolean;
}

export interface ProductChangedEvent extends RealtimeEventBase<'product.changed'> {
  entityIds: string[];
  changedFields?: string[];
  hint?: EntityHintMeta;
}

/** A variant write (identity, price delta, cost, active state) — V3 §11. */
export interface VariantChangedEvent extends RealtimeEventBase<'variant.changed'> {
  entityIds: string[];
  changedFields?: string[];
  hint?: EntityHintMeta;
}

export interface PriceChangedEvent extends RealtimeEventBase<'price.changed'> {
  entityIds: string[];
  changedFields?: string[];
  hint?: EntityHintMeta;
}

export interface StockChangedEvent extends RealtimeEventBase<'stock.changed'> {
  entityIds: string[];
  changedFields?: string[];
  hint?: EntityHintMeta;
}

export interface DiscountChangedEvent extends RealtimeEventBase<'discount.changed'> {
  entityIds: string[];
  changedFields?: string[];
  hint?: EntityHintMeta;
}

export interface CouponChangedEvent extends RealtimeEventBase<'coupon.changed'> {
  entityIds: string[];
  changedFields?: string[];
  hint?: EntityHintMeta;
}

/**
 * V5 backend commercial broadcasts (§35). The server emits typed dotted events
 * for promotions, price lists, daily offers, coupons, tax, bulk and import/export;
 * they all funnel into one authoritative pricing family on the client.
 */
export type PricingBroadcastType =
  | 'promotion.created'
  | 'promotion.updated'
  | 'promotion.transitioned'
  | 'promotion.deleted'
  | 'daily_offer.created'
  | 'daily_offer.updated'
  | 'price_list.created'
  | 'price_list.updated'
  | 'price_list.retired'
  | 'bulk_price.previewed'
  | 'bulk_price.confirmed'
  | 'tax_configuration.updated'
  | 'price_import.queued'
  | 'price_export.completed'
  | 'coupon.created'
  | 'coupon.updated'
  | 'coupon.deleted'
  | 'coupon.reserved'
  | 'coupon.consumed'
  | 'coupon.released'
  | 'coupon.expired';

export interface PricingChangedEvent extends RealtimeEventBase<PricingBroadcastType> {
  entityIds: string[];
  changedFields?: string[];
  hint?: EntityHintMeta;
}

export interface CategoryChangedEvent extends RealtimeEventBase<'category.changed'> {
  entityIds: string[];
  changedFields?: string[];
  hint?: EntityHintMeta;
}

export interface BrandChangedEvent extends RealtimeEventBase<'brand.changed'> {
  entityIds: string[];
  changedFields?: string[];
  hint?: EntityHintMeta;
}

export interface SettingsChangedEvent extends RealtimeEventBase<'settings.changed'> {
  entityIds: string[];
  changedFields?: string[];
  hint?: EntityHintMeta;
}

export interface ContentChangedEvent extends RealtimeEventBase<'content.changed'> {
  entityIds: string[];
  changedFields?: string[];
  hint?: EntityHintMeta;
}

export interface OrderCreatedEvent extends RealtimeEventBase<'order.created'> {
  entityIds: string[];
  changedFields?: string[];
  hint?: EntityHintMeta;
}

export interface OrderStatusEvent extends RealtimeEventBase<'order.status'> {
  entityIds: string[];
  changedFields?: string[];
  hint?: EntityHintMeta;
}

export interface PaymentStatusEvent extends RealtimeEventBase<'payment.status'> {
  entityIds: string[];
  changedFields?: string[];
  hint?: EntityHintMeta;
}

export interface ReviewChangedEvent extends RealtimeEventBase<'review.changed'> {
  entityIds: string[];
  changedFields?: string[];
  hint?: EntityHintMeta;
}

export interface UserChangedEvent extends RealtimeEventBase<'user.changed', 'admin'> {
  entityIds: string[];
  changedFields?: string[];
  hint?: EntityHintMeta;
}

export interface NotificationNewEvent extends RealtimeEventBase<'notification.new'> {
  payload: {
    notification: InAppNotification;
    targetUserId?: string;
    targetVisitorId?: string;
  };
}

export interface ChatMessageEvent extends RealtimeEventBase<'chat.message'> {
  payload: {
    conversationId: string;
    visitorId: string;
    userId?: string;
    message: ChatMessage;
    unreadByAdmin?: number;
    unreadByVisitor?: number;
  };
}

export interface ChatTypingEvent extends RealtimeEventBase<'chat.typing'> {
  payload: {
    conversationId: string;
    visitorId?: string;
    senderRole: 'visitor' | 'staff';
    senderName: string;
    isTyping: boolean;
  };
}

export interface ChatReadEvent extends RealtimeEventBase<'chat.read'> {
  payload: {
    conversationId: string;
    visitorId?: string;
    readerRole: 'visitor' | 'staff';
    readAt: string;
  };
}

export interface PresenceUpdatePayload {
  resourceType: 'product' | 'order';
  resourceId: string;
  userId: string;
  userName: string;
  role: UserRole;
  editing: boolean;
  lastSeenAt: number;
  left?: boolean;
}

export interface PresenceUpdateEvent extends RealtimeEventBase<'presence.update', 'admin'> {
  payload: PresenceUpdatePayload;
}

export type RetailEventType = 'supplier.changed' | 'purchase.changed' | 'return.changed' | 'customer.changed';
export type RetailChangedEvent = {
  [K in RetailEventType]: RealtimeEventBase<K, 'admin'> & { entityIds: string[] };
}[RetailEventType];

export type RealtimeEvent =
  | RetailChangedEvent
  | ProductChangedEvent
  | VariantChangedEvent
  | PriceChangedEvent
  | StockChangedEvent
  | DiscountChangedEvent
  | CouponChangedEvent
  | PricingChangedEvent
  | CategoryChangedEvent
  | BrandChangedEvent
  | SettingsChangedEvent
  | ContentChangedEvent
  | OrderCreatedEvent
  | OrderStatusEvent
  | PaymentStatusEvent
  | ReviewChangedEvent
  | UserChangedEvent
  | NotificationNewEvent
  | ChatMessageEvent
  | ChatTypingEvent
  | ChatReadEvent
  | PresenceUpdateEvent;

export type RealtimeEventType = RealtimeEvent['type'];

export type RealtimeEventByType<T extends RealtimeEventType> = Extract<
  RealtimeEvent,
  { type: T }
>;

export interface RealtimeStatusObservable {
  get(): RealtimeStatus;
  subscribe(listener: (status: RealtimeStatus) => void): () => void;
}

export interface RealtimeTransport {
  readonly mode: RealtimeMode;
  readonly status$: RealtimeStatusObservable;
  connect(): Promise<void>;
  disconnect(): void;
  publish(event: RealtimeEvent): Promise<void>;
  subscribe(
    topic: RealtimeTopic,
    handler: (event: RealtimeEvent) => void,
  ): () => void;
  resync?(topic: RealtimeTopic, lastEventId: string | null): Promise<void>;
  /**
   * Whether this transport can actually deliver the topic right now — socket
   * up, channel subscribed, authorization not refused. Screens use it to run a
   * bounded HTTP fallback exactly while the realtime path is unavailable
   * (a guest's private chat channel can never authorize; a dropped socket
   * delivers nothing). Transports that do not implement it are never live.
   */
  isTopicLive?(topic: RealtimeTopic): boolean;
  /**
   * BUG-009: re-attempt authorization for topics whose private channel was
   * refused on the current socket. A thread opened as a guest is refused (no
   * session); once the visitor signs in — and the first authenticated write
   * binds the account to the thread — the same channel must be allowed. Only
   * channels actually on the refusal list are re-asked, so this is safe to call
   * from any identity-change or write hook. Transports that cannot re-authorize
   * omit it and keep their bounded fallback.
   */
  refreshAuthorization?(topics: readonly RealtimeTopic[]): void;
}
