import type { QueryClient } from '@tanstack/react-query';
import { getApiBaseUrl } from '../http/client';
import {
  applyDomainInvalidation,
  type DomainEvent,
  queryKeys,
} from '../../lib/queryKeys';
import { BroadcastChannelTransport } from './BroadcastChannelTransport';
import {
  canPublishEvent,
  canReceiveEvent,
  canSubscribeTopic,
  type RealtimeSessionContext,
} from './permissions';
import type {
  RealtimeActor,
  RealtimeEvent,
  RealtimeEventByType,
  RealtimeEventType,
  RealtimeMode,
  RealtimeStatus,
  RealtimeTopic,
  RealtimeTransport,
} from './types';
import { ReverbTransport } from './ReverbTransport';

const DEFAULT_LRU_SIZE = 500;
const DEFAULT_BURST_THRESHOLD = 20;
const DEFAULT_BURST_WINDOW_MS = 200;
const DEFAULT_BATCH_FLUSH_MS = 120;
const DEFAULT_REORDER_TIMEOUT_MS = 120;
const DEFAULT_MAX_REORDER_BUFFER = 32;
const DEFAULT_VISIBILITY_PAUSE_MS = 5 * 60 * 1000;

/** Product fields that can move a delivery promise (chips, filters, cart). */
const DELIVERY_PRODUCT_FIELDS = new Set([
  'stock',
  'availabilityType',
  'leadTimeDays',
  'handlingDays',
  'pickupReady',
  'active',
]);

function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `rt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

interface PendingReorderEntry {
  expectedSeq: number;
  buffer: Map<number, RealtimeEvent>;
  timer: ReturnType<typeof setTimeout> | null;
}

export interface RealtimeClientOptions {
  transport?: RealtimeTransport;
  tabId?: string;
  getSession?: () => RealtimeSessionContext;
  lruSize?: number;
  burstThreshold?: number;
  burstWindowMs?: number;
  batchFlushMs?: number;
  reorderTimeoutMs?: number;
  visibilityPauseMs?: number;
}

type EventHandlerSet = Set<(event: RealtimeEvent) => void>;

export class RealtimeClient {
  private readonly transport: RealtimeTransport;
  private readonly tabId: string;
  private getSession: () => RealtimeSessionContext;
  private readonly lruSize: number;
  private readonly burstThreshold: number;
  private readonly burstWindowMs: number;
  private readonly batchFlushMs: number;
  private readonly reorderTimeoutMs: number;
  private readonly visibilityPauseMs: number;

  private queryClient: QueryClient | null = null;
  private started = false;
  private hasBeenOnline = false;
  private pausedByVisibility = false;
  private prevStatus: RealtimeStatus = 'offline';
  private statusUnsub: (() => void) | null = null;
  private visibilityBound: (() => void) | null = null;
  private hiddenTimer: ReturnType<typeof setTimeout> | null = null;

  private readonly seenIds = new Map<string, true>();
  private readonly outboundSeqByTopic = new Map<RealtimeTopic, number>();
  private readonly lastEventIdByTopic = new Map<RealtimeTopic, string>();
  private readonly reorderByStream = new Map<string, PendingReorderEntry>();
  private readonly ownedChatIds = new Set<string>();
  /** BUG-009: last userId seen by syncSubscriptions, to spot the guest -> auth switch. */
  private lastSessionUserId: string | null | undefined;

  private readonly topicRefCounts = new Map<RealtimeTopic, number>();
  private readonly topicTransportUnsubs = new Map<RealtimeTopic, () => void>();
  private readonly eventListeners = new Map<RealtimeEventType, EventHandlerSet>();
  private readonly suppressedQueryInvalidations = new Set<RealtimeEventType>();

  private burstWindowStartMs = 0;
  private burstEventCount = 0;
  private batchTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly queuedDomains = new Set<DomainEvent>();
  private readonly queuedQueryKeys = new Map<string, readonly unknown[]>();
  private burstCollapsed = false;

  constructor(options: RealtimeClientOptions = {}) {
    this.tabId = options.tabId ?? generateUuid();
    this.getSession = options.getSession ?? (() => ({ role: 'visitor' }));
    this.lruSize = options.lruSize ?? DEFAULT_LRU_SIZE;
    this.burstThreshold = options.burstThreshold ?? DEFAULT_BURST_THRESHOLD;
    this.burstWindowMs = options.burstWindowMs ?? DEFAULT_BURST_WINDOW_MS;
    this.batchFlushMs = options.batchFlushMs ?? DEFAULT_BATCH_FLUSH_MS;
    this.reorderTimeoutMs = options.reorderTimeoutMs ?? DEFAULT_REORDER_TIMEOUT_MS;
    this.visibilityPauseMs =
      options.visibilityPauseMs ?? DEFAULT_VISIBILITY_PAUSE_MS;

    // Reverb is the only realtime transport; without an explicit transport the
    // client degrades to the in-browser BroadcastChannel, which never carries
    // server events.
    this.transport = options.transport ?? new BroadcastChannelTransport();
  }

  get mode(): RealtimeMode {
    return this.transport.mode;
  }

  get status(): RealtimeStatus {
    return this.transport.status$.get();
  }

  getTabId(): string {
    return this.tabId;
  }

  setSessionResolver(resolver: () => RealtimeSessionContext): void {
    this.getSession = resolver;
    this.syncSubscriptions();
  }

  attachQueryClient(queryClient: QueryClient): void {
    this.queryClient = queryClient;
  }

  registerOwnedChatConversation(conversationId: string): void {
    if (!conversationId) return;
    this.ownedChatIds.add(conversationId);
  }

  /**
   * BUG-009 — whether the current transport can actually deliver this topic
   * right now (socket up, channel subscribed, authorization not refused).
   * Screens use it to run a bounded HTTP fallback exactly while the realtime
   * path is unavailable; transports without liveness support are never live.
   */
  isRealtimeTopicLive(topic: RealtimeTopic): boolean {
    if (!this.started) return false;
    return this.transport.isTopicLive?.(topic) ?? false;
  }

  /**
   * BUG-009: a thread this browser owns may have been refused while it was still
   * a guest. Once the session is authenticated — and the first write has bound
   * the account to the thread — ask the transport to re-authorize those private
   * channels so staff replies arrive over Reverb instead of the bounded
   * fallback. A no-op for guests and for transports without re-authorization.
   */
  refreshChatAuthorization(conversationIds: readonly string[]): void {
    if (conversationIds.length === 0) return;
    const ctx = this.getSession();
    if (!ctx.userId) return;
    const topics = conversationIds.map((id) => `chat:${id}` as const);
    this.transport.refreshAuthorization?.(topics);
  }

  subscribeStatus(listener: (status: RealtimeStatus) => void): () => void {
    return this.transport.status$.subscribe(listener);
  }

  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    this.prevStatus = this.transport.status$.get();

    this.statusUnsub = this.transport.status$.subscribe((nextStatus) => {
      const wasDisconnected =
        this.prevStatus === 'reconnecting' || this.prevStatus === 'offline';
      this.prevStatus = nextStatus;
      if (nextStatus === 'online') {
        if (this.hasBeenOnline && wasDisconnected) {
          void this.resyncActiveTopics();
        }
        this.hasBeenOnline = true;
      }
    });

    if (typeof document !== 'undefined') {
      this.visibilityBound = () => {
        if (document.visibilityState === 'hidden') {
          if (this.hiddenTimer) clearTimeout(this.hiddenTimer);
          this.hiddenTimer = setTimeout(() => {
            this.hiddenTimer = null;
            if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
              this.pausedByVisibility = true;
              this.transport.disconnect();
            }
          }, this.visibilityPauseMs);
        } else if (document.visibilityState === 'visible') {
          if (this.hiddenTimer) {
            clearTimeout(this.hiddenTimer);
            this.hiddenTimer = null;
          }
          if (this.pausedByVisibility) {
            this.pausedByVisibility = false;
            void this.transport.connect().then(() => this.resyncActiveTopics());
          }
        }
      };
      document.addEventListener('visibilitychange', this.visibilityBound);
    }

    await this.transport.connect();
    this.syncSubscriptions();
  }

  stop(): void {
    if (!this.started) return;
    this.started = false;
    this.hasBeenOnline = false;
    this.pausedByVisibility = false;

    if (this.hiddenTimer) {
      clearTimeout(this.hiddenTimer);
      this.hiddenTimer = null;
    }
    if (this.batchTimer) {
      clearTimeout(this.batchTimer);
      this.batchTimer = null;
    }
    if (this.statusUnsub) {
      this.statusUnsub();
      this.statusUnsub = null;
    }
    if (typeof document !== 'undefined' && this.visibilityBound) {
      document.removeEventListener('visibilitychange', this.visibilityBound);
      this.visibilityBound = null;
    }
    for (const entry of this.reorderByStream.values()) {
      if (entry.timer) clearTimeout(entry.timer);
    }
    this.reorderByStream.clear();

    for (const unsub of this.topicTransportUnsubs.values()) {
      unsub();
    }
    this.topicTransportUnsubs.clear();
    this.transport.disconnect();
  }

  private markSeen(eventId: string): boolean {
    if (this.seenIds.has(eventId)) {
      return false;
    }
    this.seenIds.set(eventId, true);
    if (this.seenIds.size > this.lruSize) {
      const oldest = this.seenIds.keys().next().value;
      if (oldest) this.seenIds.delete(oldest);
    }
    return true;
  }

  getSeenCacheSize(): number {
    return this.seenIds.size;
  }

  nextSeq(topic: RealtimeTopic): number {
    const next = (this.outboundSeqByTopic.get(topic) ?? 0) + 1;
    this.outboundSeqByTopic.set(topic, next);
    return next;
  }

  buildActor(overrides?: Partial<RealtimeActor>): RealtimeActor {
    const ctx = this.getSession();
    return {
      id: overrides?.id ?? ctx.userId ?? ctx.visitorId ?? 'guest',
      role: overrides?.role ?? ctx.role ?? 'visitor',
      ...(overrides?.name ? { name: overrides.name } : {}),
      tabId: this.tabId,
    };
  }

  /**
   * Reconciles active topic subscriptions with the current user's permissions.
   * Call after login, logout, or role switch.
   */
  syncSubscriptions(): void {
    const ctx = this.getSession();

    // BUG-009: guest -> authenticated is the moment a thread refused as a guest
    // may become authorizable. Re-ask the channels we hold once per transition;
    // a thread that is not bound yet simply stays on its bounded fallback until
    // the first authenticated write calls refreshChatAuthorization.
    const nowUserId = ctx.userId ?? null;
    if (this.lastSessionUserId !== nowUserId) {
      const becameAuthenticated = nowUserId !== null && this.lastSessionUserId === null;
      this.lastSessionUserId = nowUserId;
      if (becameAuthenticated) {
        const held = Array.from(this.topicRefCounts.keys()).filter(
          (topic): topic is `chat:${string}` => topic.startsWith('chat:'),
        );
        if (held.length > 0) this.transport.refreshAuthorization?.(held);
      }
    }

    // Remove subscriptions no longer permitted or with zero ref count
    for (const [topic, unsub] of this.topicTransportUnsubs.entries()) {
      const count = this.topicRefCounts.get(topic) ?? 0;
      if (count <= 0 || !canSubscribeTopic(topic, ctx, this.ownedChatIds)) {
        unsub();
        this.topicTransportUnsubs.delete(topic);
      }
    }

    // Add missing permitted subscriptions
    for (const [topic, count] of this.topicRefCounts.entries()) {
      if (
        count > 0 &&
        !this.topicTransportUnsubs.has(topic) &&
        canSubscribeTopic(topic, ctx, this.ownedChatIds)
      ) {
        const unsub = this.transport.subscribe(topic, (event) => {
          this.handleTransportEvent(event);
        });
        this.topicTransportUnsubs.set(topic, unsub);
      }
    }
  }

  acquireTopic(topic: RealtimeTopic): () => void {
    const prev = this.topicRefCounts.get(topic) ?? 0;
    this.topicRefCounts.set(topic, prev + 1);
    this.syncSubscriptions();

    let released = false;
    return () => {
      if (released) return;
      released = true;
      const cur = this.topicRefCounts.get(topic) ?? 0;
      if (cur <= 1) {
        this.topicRefCounts.delete(topic);
      } else {
        this.topicRefCounts.set(topic, cur - 1);
      }
      this.syncSubscriptions();
    };
  }

  subscribeEventType<T extends RealtimeEventType>(
    type: T,
    handler: (event: RealtimeEventByType<T>) => void,
  ): () => void {
    let set = this.eventListeners.get(type);
    if (!set) {
      set = new Set();
      this.eventListeners.set(type, set);
    }
    const wrapped = handler as (event: RealtimeEvent) => void;
    set.add(wrapped);
    return () => {
      const current = this.eventListeners.get(type);
      if (!current) return;
      current.delete(wrapped);
      if (current.size === 0) {
        this.eventListeners.delete(type);
      }
    };
  }

  /**
   * Allows a page (such as Admin OrdersListPage) to intercept automatic list refetching
   * for a specific event type and render a non-reflowing "N new — show" banner instead.
   */
  suppressAutoQueryInvalidation(
    type: RealtimeEventType,
    suppressed: boolean,
  ): void {
    if (suppressed) {
      this.suppressedQueryInvalidations.add(type);
    } else {
      this.suppressedQueryInvalidations.delete(type);
    }
  }

  async publish(event: RealtimeEvent): Promise<void> {
    const ctx = this.getSession();
    if (!canPublishEvent(event, ctx)) {
      return;
    }
    // Ensure tabId & unique event ID are stamped before recording in LRU
    const stampedEvent: RealtimeEvent = {
      ...event,
      id: event.id || generateUuid(),
      actor: {
        ...event.actor,
        tabId: event.actor.tabId ?? this.tabId,
      },
      seq: event.seq > 0 ? event.seq : this.nextSeq(event.topic),
      ts: event.ts || Date.now(),
    };
    this.markSeen(stampedEvent.id);
    this.lastEventIdByTopic.set(stampedEvent.topic, stampedEvent.id);

    if (
      stampedEvent.type === 'chat.message' &&
      stampedEvent.payload.conversationId
    ) {
      this.ownedChatIds.add(stampedEvent.payload.conversationId);
    }

    await this.transport.publish(stampedEvent);
  }

  private handleTransportEvent(event: RealtimeEvent): void {
    // 1. Ignore own echoes
    if (event.actor?.tabId === this.tabId) {
      return;
    }

    // 2. Permission check on ingress (belt + suspenders)
    const ctx = this.getSession();
    if (!canReceiveEvent(event, ctx, this.ownedChatIds)) {
      return;
    }

    // 3. Dedupe by event ID (LRU)
    if (!this.markSeen(event.id)) {
      return;
    }

    // 4. Per-topic sequence ordering
    const usesServerSeq = typeof event.serverSeq === 'number';
    const incomingSeq = usesServerSeq ? event.serverSeq! : event.seq;
    const streamKey = usesServerSeq
      ? `srv:${event.topic}`
      : `p2p:${event.topic}:${event.actor?.tabId ?? event.actor?.id ?? 'unknown'}`;

    let stream = this.reorderByStream.get(streamKey);
    if (!stream) {
      stream = {
        expectedSeq: incomingSeq,
        buffer: new Map(),
        timer: null,
      };
      this.reorderByStream.set(streamKey, stream);
    }

    if (incomingSeq < stream.expectedSeq) {
      // Stale/out-of-window duplicate seq
      return;
    }

    if (incomingSeq === stream.expectedSeq) {
      this.deliverOrderedEvent(event);
      stream.expectedSeq += 1;
      while (stream.buffer.has(stream.expectedSeq)) {
        const buffered = stream.buffer.get(stream.expectedSeq)!;
        stream.buffer.delete(stream.expectedSeq);
        this.deliverOrderedEvent(buffered);
        stream.expectedSeq += 1;
      }
      if (stream.buffer.size === 0 && stream.timer) {
        clearTimeout(stream.timer);
        stream.timer = null;
      }
      return;
    }

    // incomingSeq > expectedSeq -> buffer briefly
    stream.buffer.set(incomingSeq, event);
    if (stream.buffer.size > DEFAULT_MAX_REORDER_BUFFER) {
      this.flushReorderStream(streamKey, event.topic);
      return;
    }
    if (!stream.timer) {
      stream.timer = setTimeout(() => {
        this.flushReorderStream(streamKey, event.topic);
      }, this.reorderTimeoutMs);
    }
  }

  private flushReorderStream(streamKey: string, topic: RealtimeTopic): void {
    const stream = this.reorderByStream.get(streamKey);
    if (!stream) return;
    if (stream.timer) {
      clearTimeout(stream.timer);
      stream.timer = null;
    }
    const ordered = Array.from(stream.buffer.entries()).sort(
      ([a], [b]) => a - b,
    );
    stream.buffer.clear();
    let maxDeliveredSeq = stream.expectedSeq - 1;
    for (const [seq, ev] of ordered) {
      this.deliverOrderedEvent(ev);
      if (seq > maxDeliveredSeq) maxDeliveredSeq = seq;
    }
    stream.expectedSeq = maxDeliveredSeq + 1;

    // Trigger resync when a seq gap timed out
    if (this.transport.resync) {
      void this.transport.resync(topic, this.lastEventIdByTopic.get(topic) ?? null);
    }
  }

  private deliverOrderedEvent(event: RealtimeEvent): void {
    this.lastEventIdByTopic.set(event.topic, event.id);

    // Emit to typed event subscribers
    const listeners = this.eventListeners.get(event.type);
    if (listeners && listeners.size > 0) {
      for (const fn of listeners) {
        fn(event);
      }
    }

    // Queue query invalidations (never re-publish!)
    if (!this.suppressedQueryInvalidations.has(event.type)) {
      this.enqueueInvalidationsForEvent(event);
    }
  }

  private invalidateAllActiveQueries(): void {
    if (!this.queryClient) return;
    void this.queryClient.invalidateQueries({ type: 'active' });
  }

  /**
   * Public refetch hook for transports that cannot replay missed events
   * (Socket.IO has no server-side replay buffer yet).
   */
  invalidateActiveQueries(): void {
    this.invalidateAllActiveQueries();
  }

  private enqueueInvalidationsForEvent(event: RealtimeEvent): void {
    if (!this.queryClient) return;

    const now = Date.now();
    if (now - this.burstWindowStartMs > this.burstWindowMs) {
      this.burstWindowStartMs = now;
      this.burstEventCount = 0;
    }
    this.burstEventCount += 1;

    if (this.burstEventCount > this.burstThreshold) {
      this.burstCollapsed = true;
    }

    if ('changedFields' in event && event.changedFields?.includes('backupRestored')) {
      this.queuedDomains.add('backupRestored');
    }

    switch (event.type) {
      case 'supplier.changed':
        this.queuedDomains.add('supplierChanged');
        break;
      case 'purchase.changed':
        this.queuedDomains.add('purchaseChanged');
        break;
      case 'return.changed':
        this.queuedDomains.add('returnChanged');
        this.queuedDomains.add('orderChanged');
        break;
      case 'customer.changed':
        this.queuedDomains.add('customerChanged');
        break;
      case 'product.changed':
        this.queuedDomains.add('productChanged');
        if (
          'changedFields' in event &&
          event.changedFields?.some((field) => DELIVERY_PRODUCT_FIELDS.has(field))
        ) {
          this.queuedDomains.add('deliveryChanged');
        }
        if (event.hint?.slug) {
          this.addQueryKey(queryKeys.product(event.hint.slug));
        }
        break;
      case 'variant.changed':
        // A variant write (identity, price delta, cost, active state) changes
        // the product projection the editor and storefront read, so it busts
        // the same families as product.changed.
        this.queuedDomains.add('productChanged');
        break;
      case 'price.changed':
        this.queuedDomains.add('priceChanged');
        if (event.hint?.slug) {
          this.addQueryKey(queryKeys.product(event.hint.slug));
        }
        break;
      case 'stock.changed':
        this.queuedDomains.add('stockChanged');
        this.queuedDomains.add('deliveryChanged');
        if (event.changedFields?.includes('backInStock')) {
          this.queuedDomains.add('moderationChanged');
        }
        if (event.hint?.slug) {
          this.addQueryKey(queryKeys.product(event.hint.slug));
        }
        break;
      case 'discount.changed':
        this.queuedDomains.add('discountChanged');
        if (event.changedFields?.includes('promoRules')) {
          this.queuedDomains.add('promoRuleChanged');
        }
        break;
      case 'coupon.changed':
        this.queuedDomains.add('couponChanged');
        break;
      // V5 backend commercial engine (§35): every typed pricing broadcast busts the
      // shared pricing family so storefront cards, the daily offer and each admin
      // screen re-read the authoritative server numbers. Coupons additionally keep
      // their own legacy family in sync.
      case 'promotion.created':
      case 'promotion.updated':
      case 'promotion.transitioned':
      case 'promotion.deleted':
      case 'daily_offer.created':
      case 'daily_offer.updated':
      case 'price_list.created':
      case 'price_list.updated':
      case 'price_list.retired':
      case 'bulk_price.previewed':
      case 'bulk_price.confirmed':
      case 'tax_configuration.updated':
      case 'price_import.queued':
      case 'price_export.completed':
        this.queuedDomains.add('pricingChanged');
        break;
      case 'coupon.created':
      case 'coupon.updated':
      case 'coupon.deleted':
      case 'coupon.reserved':
      case 'coupon.consumed':
      case 'coupon.released':
      case 'coupon.expired':
        this.queuedDomains.add('pricingChanged');
        this.queuedDomains.add('couponChanged');
        break;
      case 'category.changed':
        this.queuedDomains.add('categoryChanged');
        break;
      case 'brand.changed':
        this.queuedDomains.add('brandChanged');
        break;
      case 'settings.changed':
        this.queuedDomains.add('settingsChanged');
        if (event.changedFields?.includes('delivery')) {
          this.queuedDomains.add('deliveryChanged');
        }
        break;
      case 'content.changed':
        this.queuedDomains.add('contentChanged');
        break;
      case 'order.created':
      case 'order.status':
      case 'payment.status':
        this.queuedDomains.add('orderChanged');
        break;
      case 'review.changed':
        this.queuedDomains.add('reviewChanged');
        if (
          event.hint?.productId === 'callback' ||
          event.changedFields?.includes('callback') ||
          event.changedFields?.includes('newsletter')
        ) {
          this.queuedDomains.add('moderationChanged');
        }
        break;
      case 'user.changed':
        this.queuedDomains.add('userChanged');
        break;
      case 'notification.new':
        this.addQueryKey(queryKeys.inAppNotifications());
        break;
      case 'chat.message':
        this.addQueryKey(queryKeys.visitorChat());
        this.addQueryKey(queryKeys.admin.chats);
        this.addQueryKey(
          queryKeys.admin.chatMessages(event.payload.conversationId),
        );
        this.addQueryKey(queryKeys.admin.stats());
        break;
      case 'chat.read':
        // BUG-009: read receipts flip unread counters only — the transcript
        // never changes. Invalidating the open thread here made the admin GET
        // refetch the conversation, which broadcast chat.read again, an
        // infinite GET↔broadcast echo loop while a thread was open.
        this.addQueryKey(queryKeys.visitorChat());
        this.addQueryKey(queryKeys.admin.chats);
        break;
      case 'chat.typing':
      case 'presence.update':
        // Ephemeral UI events: handled exclusively via useRealtimeEvent subscribers
        return;
    }

    if (!this.batchTimer) {
      this.batchTimer = setTimeout(() => {
        this.flushInvalidationBatch();
      }, this.batchFlushMs);
    }
  }

  private addQueryKey(key: readonly unknown[]): void {
    this.queuedQueryKeys.set(JSON.stringify(key), key);
  }

  private flushInvalidationBatch(): void {
    if (this.batchTimer) {
      clearTimeout(this.batchTimer);
      this.batchTimer = null;
    }
    if (!this.queryClient) {
      this.queuedDomains.clear();
      this.queuedQueryKeys.clear();
      this.burstCollapsed = false;
      return;
    }

    if (this.burstCollapsed) {
      this.queuedDomains.clear();
      this.queuedQueryKeys.clear();
      this.burstCollapsed = false;
      this.invalidateAllActiveQueries();
      return;
    }

    const domains = Array.from(this.queuedDomains);
    const keys = Array.from(this.queuedQueryKeys.values());
    this.queuedDomains.clear();
    this.queuedQueryKeys.clear();

    for (const domain of domains) {
      applyDomainInvalidation(this.queryClient, domain);
    }
    for (const key of keys) {
      void this.queryClient.invalidateQueries({ queryKey: [...key] });
    }
  }

  async resyncActiveTopics(): Promise<void> {
    if (this.transport.resync) {
      const topics = Array.from(this.topicTransportUnsubs.keys());
      await Promise.all(
        topics.map((topic) =>
          this.transport.resync!(topic, this.lastEventIdByTopic.get(topic) ?? null),
        ),
      );
      if (this.transport.mode === 'broadcast') {
        this.invalidateAllActiveQueries();
      }
      return;
    }
    this.invalidateAllActiveQueries();
  }
}

let singletonClient: RealtimeClient | null = null;

function envString(key: string): string {
  try {
    const env = (import.meta as ImportMeta & { env?: Record<string, unknown> }).env;
    const value = env?.[key];
    return typeof value === 'string' ? value.trim() : '';
  } catch {
    return '';
  }
}

/**
 * Transport selection: Laravel Reverb is the ONLY realtime transport — the
 * server broadcasts every domain event over Reverb and the client subscribes
 * to its channels. When Reverb is not configured (no app key/host) the client
 * degrades to the in-browser BroadcastChannel, which only mirrors local tab
 * activity and reports `offline` for the server surface.
 */
function buildTransport(): Pick<RealtimeClientOptions, 'transport'> {
  return { transport: buildReverbTransport() ?? new BroadcastChannelTransport() };
}

/**
 * Reverb needs an app key and a reachable host; without either there is nothing
 * to connect to, so the caller falls back to the BroadcastChannel rather than
 * wiring a transport that can only report `offline`.
 */
function buildReverbTransport(): RealtimeTransport | null {
  const appKey = envString('VITE_REVERB_APP_KEY');
  if (!appKey) return null;

  // Reverb-specific values only; without host + port there is nothing to
  // connect to and the caller falls back to BroadcastChannel.
  const reverbHost = [envString('VITE_REVERB_HOST'), envString('VITE_REVERB_PORT')]
    .filter(Boolean)
    .join(':');
  if (!reverbHost) return null;

  return new ReverbTransport({
    appKey,
    host: reverbHost,
    scheme: envString('VITE_REVERB_SCHEME').toLowerCase() === 'https' ? 'https' : 'http',
    // Channel authorization is answered by the Laravel app, which lives on a
    // different origin from Reverb itself.
    authOrigin: getApiBaseUrl(),
    crossTab: new BroadcastChannelTransport(),
    onResyncRequired: () => singletonClient?.invalidateActiveQueries(),
  });
}

export function getRealtimeClient(): RealtimeClient {
  if (!singletonClient) {
    singletonClient = new RealtimeClient(buildTransport());
  }
  return singletonClient;
}
