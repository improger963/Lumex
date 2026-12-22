import { QueryClient } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DOMAIN_INVALIDATION_MAP,
  applyDomainInvalidation,
  broadcastDomainEvent,
  invalidateDomain,
  onDomainSync,
  queryKeys,
  subscribeCrossTabDomainSync,
  type DomainEvent,
} from '../queryKeys';

const SYNC_STORAGE_KEY = 'lumex_sync_v1_event';

const ALL_EVENTS: DomainEvent[] = [
  'productChanged',
  'stockChanged',
  'priceChanged',
  'pricingChanged',
  'discountChanged',
  'couponChanged',
  'orderChanged',
  'settingsChanged',
  'contentChanged',
  'reviewChanged',
  'userChanged',
  'categoryChanged',
  'brandChanged',
  'promoRuleChanged',
  'moderationChanged',
  'chatChanged',
  'outboxChanged',
  'deliveryChanged',
  // Run B retail domains: each is published post-commit through apiClient and
  // mapped in DOMAIN_INVALIDATION_MAP + the RealtimeClient incoming switch.
  // (supplierChanged/purchaseChanged were retired with procurement in Phase 02.)
  'returnChanged',
  'customerChanged',
  // V8.3.3: treasury and CRM are backend-only surfaces. Their mutations bust the
  // server read models below; no demo key is involved.
  'treasuryChanged',
  'crmChanged',
  // V8.3.4 §01: the Backend V7 money consoles. Payment capture, refund execution and
  // every RMA verb share one read model namespace, so each event must bust it.
  'paymentChanged',
  'refundChanged',
  'backupRestored',
];

/**
 * The consumers that make-or-break the sync matrix. Every entry here mirrors a
 * row in SYNC_MATRIX.md: if a key disappears from the map, the matching
 * consumer silently stops refreshing across tabs.
 */
const CONTRACTS: ReadonlyArray<readonly [DomainEvent, readonly unknown[], string]> = [
  ['productChanged', queryKeys.products.all, 'storefront lists'],
  ['productChanged', queryKeys.product(), 'product page'],
  ['productChanged', queryKeys.searchSuggestions(), 'search suggestions'],
  ['productChanged', queryKeys.sitemap, 'sitemap'],
  ['productChanged', queryKeys.admin.products, 'admin products table'],
  ['productChanged', queryKeys.admin.globalSearch(), 'command palette'],
  ['stockChanged', queryKeys.cartValidation(), 'cart revalidation'],
  ['stockChanged', queryKeys.admin.stockMovements(), 'stock ledger'],
  ['priceChanged', queryKeys.cartValidation(), 'checkout price banner'],
  ['discountChanged', queryKeys.admin.discounts, 'admin discounts'],
  ['promoRuleChanged', queryKeys.promoRules, 'public promo rules'],
  ['promoRuleChanged', queryKeys.admin.promoRules, 'admin promo rules'],
  ['couponChanged', queryKeys.admin.coupons, 'admin coupons'],
  ['pricingChanged', queryKeys.pricing.promotions, 'V5 admin promotions'],
  ['pricingChanged', queryKeys.priceCard(), 'storefront price cards'],
  ['categoryChanged', queryKeys.categories, 'category menus and counts'],
  ['brandChanged', queryKeys.brands, 'brand menus and counts'],
  ['orderChanged', queryKeys.trackOrder(), 'TrackOrder timeline'],
  ['orderChanged', queryKeys.myOrders(), 'account order history'],
  ['orderChanged', queryKeys.myOrder(), 'account order detail'],
  ['orderChanged', queryKeys.admin.outbox, 'admin outbox'],
  ['orderChanged', queryKeys.inAppNotifications(), 'notifications bell'],
  ['orderChanged', queryKeys.myMessageHistory(), 'message history'],
  ['settingsChanged', queryKeys.storeSettings, 'settings consumers'],
  ['settingsChanged', queryKeys.cartValidation(), 'cart totals'],
  ['settingsChanged', queryKeys.visitorChat(), 'chat greeting'],
  ['deliveryChanged', queryKeys.trackOrder(), 'delivery promise'],
  ['deliveryChanged', queryKeys.myOrder(), 'order delivery detail'],
  ['reviewChanged', queryKeys.reviews(), 'product reviews'],
  ['reviewChanged', queryKeys.products.all, 'rating badges'],
  ['moderationChanged', queryKeys.admin.newsletter, 'newsletter tab'],
  ['moderationChanged', queryKeys.admin.reviews, 'reviews moderation'],
  ['moderationChanged', queryKeys.admin.callbacks, 'callbacks'],
  ['userChanged', queryKeys.me(), 'session'],
  ['userChanged', queryKeys.myAddresses(), 'saved addresses'],
  ['userChanged', queryKeys.myNotificationPreferences(), 'notification prefs'],
  ['userChanged', queryKeys.admin.users, 'admin users'],
  ['userChanged', queryKeys.admin.staffUsers, 'staff roles'],
  ['chatChanged', queryKeys.visitorChat(), 'visitor chat widget'],
  ['chatChanged', queryKeys.admin.chats, 'admin chats'],
  ['chatChanged', queryKeys.admin.chatMessages(), 'admin chat thread'],
  ['outboxChanged', queryKeys.admin.outbox, 'admin outbox'],
  ['outboxChanged', queryKeys.admin.notificationTemplates, 'notification templates'],
  ['outboxChanged', queryKeys.myMessageHistory(), 'customer outbox history'],
  ['contentChanged', queryKeys.content.public, 'public CMS read'],
  ['contentChanged', queryKeys.content.list(), 'content list'],
  ['contentChanged', queryKeys.content.record(), 'content record'],
  ['contentChanged', queryKeys.media.all, 'media registry'],
  ['contentChanged', queryKeys.sitemap, 'sitemap'],
  // V8.3.4 §01 — the server-owned money consoles. `commerceOps` deliberately does NOT
  // reuse the IndexedDB `admin.returns` prefix, so a demo echo can never pass as a
  // refreshed payment intent, refund obligation or RMA (§6).
  ['paymentChanged', queryKeys.admin.commerceOps.all, 'payment console'],
  ['paymentChanged', queryKeys.admin.orders, 'order list payment state'],
  ['refundChanged', queryKeys.admin.commerceOps.all, 'refund + RMA consoles'],
  ['returnChanged', queryKeys.admin.commerceOps.all, 'RMA console'],
  ['returnChanged', queryKeys.admin.returns, 'demo returns collection'],
];

function invalidatedKeyPrefixes(spy: { mock: { calls: unknown[][] } }): unknown[][] {
  return spy.mock.calls
    .map(([filters]) => (filters as { queryKey?: readonly unknown[] } | undefined)?.queryKey)
    .filter((key): key is readonly unknown[] => Array.isArray(key))
    .map((key) => [...key]);
}

describe('DOMAIN_INVALIDATION_MAP', () => {
  it('keeps exactly one entry for every domain event', () => {
    expect(Object.keys(DOMAIN_INVALIDATION_MAP).sort()).toEqual(
      [...ALL_EVENTS].sort(),
    );
  });

  it('never leaves a live event without at least one consumer key', () => {
    for (const event of ALL_EVENTS) {
      if (event === 'backupRestored') continue;
      expect(DOMAIN_INVALIDATION_MAP[event].length).toBeGreaterThan(0);
    }
  });

  it('routes each mutation to the consumer surfaces it must refresh', () => {
    for (const [event, key, label] of CONTRACTS) {
      expect(DOMAIN_INVALIDATION_MAP[event], `${event} -> ${label}`).toContainEqual(
        key,
      );
    }
  });

  it('handles backupRestored by clearing the whole cache instead of a key list', () => {
    expect(DOMAIN_INVALIDATION_MAP.backupRestored).toEqual([]);
  });
});

describe('applyDomainInvalidation', () => {
  it.each(['categoryChanged', 'productChanged'] as const)(
    'refreshes category attribute requirements through the existing %s prefix',
    (event) => {
      const client = new QueryClient();
      const key = queryKeys.admin.categoryAttributes('42');
      client.setQueryData(key, []);
      expect(client.getQueryState(key)?.isInvalidated).toBe(false);
      applyDomainInvalidation(client, event);
      expect(client.getQueryState(key)?.isInvalidated).toBe(true);
      client.clear();
    },
  );

  it('invalidates every mapped prefix exactly once', () => {
    const client = new QueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    applyDomainInvalidation(client, 'orderChanged');
    const prefixes = invalidatedKeyPrefixes(spy);
    expect(prefixes).toHaveLength(DOMAIN_INVALIDATION_MAP.orderChanged.length);
    expect(prefixes).toContainEqual([...queryKeys.trackOrder()]);
    expect(prefixes).toContainEqual([...queryKeys.admin.outbox]);
  });

  it('drops the entire cache for backupRestored', () => {
    const client = new QueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    applyDomainInvalidation(client, 'backupRestored');
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith();
  });

  it('fires only the listeners bound to the applied event', () => {
    const client = new QueryClient();
    vi.spyOn(client, 'invalidateQueries');
    const orderListener = vi.fn();
    const userListener = vi.fn();
    const offOrder = onDomainSync('orderChanged', orderListener);
    const offUser = onDomainSync('userChanged', userListener);

    applyDomainInvalidation(client, 'orderChanged');
    expect(orderListener).toHaveBeenCalledTimes(1);
    expect(userListener).not.toHaveBeenCalled();

    offOrder();
    offUser();
    applyDomainInvalidation(client, 'orderChanged');
    expect(orderListener).toHaveBeenCalledTimes(1);
  });
});

describe('cross-tab domain sync', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('applies a domain event published by another tab', async () => {
    const client = new QueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    const stop = subscribeCrossTabDomainSync(client);

    const payload = {
      event: 'userChanged',
      tabId: 'another-tab',
      ts: Date.now(),
    };
    window.dispatchEvent(
      new StorageEvent('storage', {
        key: SYNC_STORAGE_KEY,
        newValue: JSON.stringify(payload),
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 150));

    expect(invalidatedKeyPrefixes(spy)).toContainEqual([...queryKeys.me()]);
    stop();
  });

  it('ignores events this tab published itself (no invalidation loop)', async () => {
    const client = new QueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    const stop = subscribeCrossTabDomainSync(client);

    broadcastDomainEvent('orderChanged');
    const raw = window.localStorage.getItem(SYNC_STORAGE_KEY);
    expect(raw).not.toBeNull();
    window.dispatchEvent(
      new StorageEvent('storage', { key: SYNC_STORAGE_KEY, newValue: raw }),
    );
    await new Promise((resolve) => setTimeout(resolve, 150));

    expect(spy).not.toHaveBeenCalled();
    stop();
  });

  it('only writes the broadcast payload when explicitly requested', () => {
    const client = new QueryClient();
    vi.spyOn(client, 'invalidateQueries');

    invalidateDomain(client, 'priceChanged');
    expect(window.localStorage.getItem(SYNC_STORAGE_KEY)).toBeNull();

    invalidateDomain(client, 'priceChanged', {
      broadcast: true,
      entityId: 'LX-1001',
    });
    const raw = window.localStorage.getItem(SYNC_STORAGE_KEY);
    expect(raw).not.toBeNull();
    const payload = JSON.parse(raw ?? '{}') as { event?: string; entityId?: string };
    expect(payload.event).toBe('priceChanged');
    expect(payload.entityId).toBe('LX-1001');
  });
});
