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
  | 'admin'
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
  | PriceChangedEvent
  | StockChangedEvent
  | DiscountChangedEvent
  | CouponChangedEvent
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
}
