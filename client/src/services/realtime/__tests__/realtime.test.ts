import { QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  canPublishEvent,
  canReceiveEvent,
  canSubscribeTopic,
  RealtimeClient,
  type RealtimeEvent,
  type RealtimeStatus,
  type RealtimeTopic,
  type RealtimeTransport,
} from '../index';

class MemoryTransport implements RealtimeTransport {
  readonly mode = 'broadcast' as const;
  private status: RealtimeStatus = 'offline';
  private readonly statusListeners = new Set<(s: RealtimeStatus) => void>();
  private readonly handlers = new Map<RealtimeTopic, Set<(ev: RealtimeEvent) => void>>();
  readonly published: RealtimeEvent[] = [];
  readonly resyncCalls: Array<{ topic: RealtimeTopic; lastEventId: string | null }> = [];
  disconnectCount = 0;
  connectCount = 0;

  readonly status$ = {
    get: () => this.status,
    subscribe: (listener: (s: RealtimeStatus) => void) => {
      this.statusListeners.add(listener);
      return () => {
        this.statusListeners.delete(listener);
      };
    },
  };

  setStatus(next: RealtimeStatus): void {
    this.status = next;
    for (const l of this.statusListeners) l(next);
  }

  async connect(): Promise<void> {
    this.connectCount += 1;
    this.setStatus('online');
  }

  disconnect(): void {
    this.disconnectCount += 1;
    this.setStatus('offline');
  }

  async publish(event: RealtimeEvent): Promise<void> {
    this.published.push(event);
  }

  subscribe(topic: RealtimeTopic, handler: (ev: RealtimeEvent) => void): () => void {
    let set = this.handlers.get(topic);
    if (!set) {
      set = new Set();
      this.handlers.set(topic, set);
    }
    set.add(handler);
    return () => {
      this.handlers.get(topic)?.delete(handler);
    };
  }

  async resync(topic: RealtimeTopic, lastEventId: string | null): Promise<void> {
    this.resyncCalls.push({ topic, lastEventId });
  }

  dispatchIncoming(event: RealtimeEvent): void {
    const set = this.handlers.get(event.topic);
    if (!set) return;
    for (const fn of set) fn(event);
  }
}

function makeProductEvent(overrides: Partial<Extract<RealtimeEvent, { type: 'product.changed' }>> = {}): Extract<RealtimeEvent, { type: 'product.changed' }> {
  return {
    id: overrides.id ?? `evt-${Math.random().toString(36).slice(2, 9)}`,
    type: 'product.changed',
    topic: overrides.topic ?? 'public',
    ts: overrides.ts ?? Date.now(),
    actor: overrides.actor ?? { id: 'admin-1', role: 'admin', tabId: 'remote-tab' },
    seq: overrides.seq ?? 1,
    entityIds: overrides.entityIds ?? ['prod-1'],
    changedFields: overrides.changedFields,
    hint: overrides.hint,
  };
}

describe('realtime transport & client', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('dedupes by LRU cache, ignores own echoes, orders per-topic seq, and resyncs on seq gap', async () => {
    vi.useFakeTimers();
    const transport = new MemoryTransport();
    const client = new RealtimeClient({
      transport,
      tabId: 'my-tab',
      lruSize: 3,
      reorderTimeoutMs: 100,
      getSession: () => ({ role: 'visitor' }),
    });

    await client.start();
    const received: string[] = [];
    const releaseTopic = client.acquireTopic('public');
    const unsub = client.subscribeEventType('product.changed', (ev) => {
      received.push(ev.id);
    });

    // Own-tab echo ignored
    transport.dispatchIncoming(
      makeProductEvent({ id: 'echo-1', seq: 1, actor: { id: 'u1', role: 'visitor', tabId: 'my-tab' } }),
    );
    expect(received).toEqual([]);

    // Out-of-order seq: 1, then 3 (buffered), then 2 (flushes 2 then 3)
    transport.dispatchIncoming(makeProductEvent({ id: 'e1', seq: 1 }));
    transport.dispatchIncoming(makeProductEvent({ id: 'e3', seq: 3 }));
    expect(received).toEqual(['e1']);

    transport.dispatchIncoming(makeProductEvent({ id: 'e2', seq: 2 }));
    expect(received).toEqual(['e1', 'e2', 'e3']);

    // Duplicate event id within LRU window ignored
    transport.dispatchIncoming(makeProductEvent({ id: 'e2', seq: 4 }));
    expect(received).toEqual(['e1', 'e2', 'e3']);

    // LRU bounded to 3
    expect(client.getSeenCacheSize()).toBe(3);

    // Gap (seq 5 missing -> seq 6 arrives) triggers flush + resync after reorderTimeoutMs
    transport.dispatchIncoming(makeProductEvent({ id: 'e6', seq: 6 }));
    expect(received).toEqual(['e1', 'e2', 'e3']);
    await vi.advanceTimersByTimeAsync(110);
    expect(received).toEqual(['e1', 'e2', 'e3', 'e6']);
    expect(transport.resyncCalls).toEqual([{ topic: 'public', lastEventId: 'e6' }]);

    unsub();
    releaseTopic();
    client.stop();
  });

  it('collapses burst >20 events in 200ms into a single active query invalidation without loops', async () => {
    vi.useFakeTimers();
    const transport = new MemoryTransport();
    const queryClient = new QueryClient();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries').mockResolvedValue();

    const client = new RealtimeClient({
      transport,
      tabId: 'tab-a',
      burstThreshold: 20,
      burstWindowMs: 200,
      batchFlushMs: 80,
      getSession: () => ({ role: 'visitor' }),
    });
    client.attachQueryClient(queryClient);
    await client.start();
    const release = client.acquireTopic('public');

    for (let i = 1; i <= 25; i += 1) {
      transport.dispatchIncoming(
        makeProductEvent({ id: `burst-${i}`, seq: i, entityIds: [`prod-${i}`] }),
      );
    }

    await vi.advanceTimersByTimeAsync(100);
    expect(invalidateSpy).toHaveBeenCalledTimes(1);
    expect(invalidateSpy).toHaveBeenCalledWith({ type: 'active' });
    // Incoming events must NEVER re-publish outbound
    expect(transport.published).toHaveLength(0);

    release();
    client.stop();
  });

  it('enforces topic & RBAC access permissions for guest, customer, manager, and admin', () => {
    const guest = { role: 'visitor' as const, visitorId: 'v-1' };
    const customer = { role: 'customer' as const, userId: 'u-100', visitorId: 'v-1' };
    const manager = { role: 'manager' as const, userId: 'mgr-1' };
    const admin = { role: 'admin' as const, userId: 'adm-1' };

    expect(canSubscribeTopic('public', guest)).toBe(true);
    expect(canSubscribeTopic('admin', guest)).toBe(false);
    expect(canSubscribeTopic('admin', customer)).toBe(false);
    expect(canSubscribeTopic('customer:u-100', customer)).toBe(true);
    expect(canSubscribeTopic('customer:u-999', customer)).toBe(false);
    expect(canSubscribeTopic('admin', manager)).toBe(true);
    expect(canSubscribeTopic('admin', admin)).toBe(true);

    // Audit F09: the confidential staff channels are capability-gated. With no
    // permission list the session mirror falls back to role (the server stays
    // the authority); with one, the exact capability set decides.
    const ordersManager = { role: 'manager' as const, userId: 'mgr-2', permissions: ['orders'] };
    const chatsManager = { role: 'manager' as const, userId: 'mgr-3', permissions: ['chats'] };

    expect(canSubscribeTopic('admin.chats', manager)).toBe(true);
    expect(canSubscribeTopic('admin.chats', chatsManager)).toBe(true);
    expect(canSubscribeTopic('admin.chats', ordersManager)).toBe(false);
    expect(canSubscribeTopic('admin.chats', customer)).toBe(false);
    expect(canSubscribeTopic('admin.commerce', ordersManager)).toBe(true);
    expect(canSubscribeTopic('admin.commerce', admin)).toBe(true);
    expect(canSubscribeTopic('admin.commerce', chatsManager)).toBe(false);
    expect(canSubscribeTopic('admin.commerce', customer)).toBe(false);

    const commerceEvent: RealtimeEvent = {
      id: 'pay-evt',
      type: 'payment.status',
      topic: 'admin.commerce',
      ts: Date.now(),
      actor: { id: 'mgr-2', role: 'manager', tabId: 't3' },
      seq: 1,
      entityIds: ['pi-1'],
    };

    // A staff member without the operations capability never even sees the
    // envelope: the topic gate refuses it before any payload inspection.
    expect(canReceiveEvent(commerceEvent, ordersManager)).toBe(true);
    expect(canReceiveEvent(commerceEvent, chatsManager)).toBe(false);
    expect(canReceiveEvent(commerceEvent, customer)).toBe(false);

    const userChangedEvent: RealtimeEvent = {
      id: 'u-evt',
      type: 'user.changed',
      topic: 'admin',
      ts: Date.now(),
      actor: { id: 'adm-1', role: 'admin', tabId: 't1' },
      seq: 1,
      entityIds: ['u-1'],
    };
    const settingsSecretEvent: RealtimeEvent = {
      id: 's-evt',
      type: 'settings.changed',
      topic: 'admin',
      ts: Date.now(),
      actor: { id: 'adm-1', role: 'admin', tabId: 't1' },
      seq: 2,
      entityIds: ['default'],
      changedFields: ['defaultMarkupPercent'],
      hint: { adminOnly: true },
    };
    const customerOrderToAdmin: RealtimeEvent = {
      id: 'o-evt',
      type: 'order.created',
      topic: 'admin',
      ts: Date.now(),
      actor: { id: 'u-100', role: 'customer', tabId: 't2' },
      seq: 1,
      entityIds: ['ORD-10099'],
    };

    // Customers never receive admin events; managers never receive user.changed or admin-only settings
    expect(canReceiveEvent(userChangedEvent, customer)).toBe(false);
    expect(canReceiveEvent(userChangedEvent, manager)).toBe(false);
    expect(canReceiveEvent(userChangedEvent, admin)).toBe(true);
    expect(canReceiveEvent(settingsSecretEvent, manager)).toBe(false);
    expect(canReceiveEvent(settingsSecretEvent, admin)).toBe(true);

    // Customers can notify staff of created orders / chats, NOT alter catalog prices or settings
    expect(canPublishEvent(customerOrderToAdmin, customer)).toBe(true);
    expect(
      canPublishEvent(
        makeProductEvent({ topic: 'public', actor: { id: 'u-100', role: 'customer', tabId: 't2' } }),
        customer,
      ),
    ).toBe(false);
    expect(canPublishEvent(userChangedEvent, manager)).toBe(false);
  });

  it('pauses when tab is hidden >5 min and resyncs on visibility return', async () => {
    vi.useFakeTimers();
    const transport = new MemoryTransport();
    const client = new RealtimeClient({
      transport,
      visibilityPauseMs: 5 * 60 * 1000,
      getSession: () => ({ role: 'visitor' }),
    });
    await client.start();
    const release = client.acquireTopic('public');

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'hidden',
    });
    document.dispatchEvent(new Event('visibilitychange'));

    await vi.advanceTimersByTimeAsync(5 * 60 * 1000 + 20);
    expect(transport.disconnectCount).toBe(1);

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    });
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(1);
    expect(transport.connectCount).toBe(2);
    expect(transport.resyncCalls.some((c) => c.topic === 'public')).toBe(true);

    release();
    client.stop();
  });
});
