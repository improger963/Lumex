import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../services/apiClient';
import {
  getGuestWishlistOwnerKey,
  useWishlistStore,
} from '../wishlistStore';

const PENDING_KEY = 'lumex_wishlist_pending';

/**
 * The wishlist facade is a real HTTP call now, so the durability suite drives an
 * in-memory fake that mirrors the server contract (getWishlist -> ids; toggle ->
 * { items, added }). It exercises the store's optimistic mirror, pending-intent
 * replay, hydrate dedup and race handling — all frontend logic — without a backend.
 */
let server: Map<string, string[]>;

function installFakeWishlist(): void {
  server = new Map();
  vi.spyOn(api, 'getWishlist').mockImplementation(async (ownerKey: string) => [
    ...(server.get(ownerKey) ?? []),
  ]);
  vi.spyOn(api, 'toggleWishlist').mockImplementation(async (ownerKey: string, productId: string) => {
    const items = server.get(ownerKey) ?? [];
    const exists = items.includes(productId);
    const next = exists ? items.filter((id) => id !== productId) : [productId, ...items];
    server.set(ownerKey, next);
    return { items: next, added: !exists };
  });
}

function pendingIntent(): { ownerKey: string; items: string[]; ts: number } | null {
  const raw = window.localStorage.getItem(PENDING_KEY);
  return raw ? (JSON.parse(raw) as { ownerKey: string; items: string[]; ts: number }) : null;
}

function seedPending(ownerKey: string, items: string[]) {
  window.localStorage.setItem(
    PENDING_KEY,
    JSON.stringify({ ownerKey, items, ts: Date.now() }),
  );
}

describe('wishlist store durability', () => {
  beforeEach(() => {
    installFakeWishlist();
    window.localStorage.removeItem(PENDING_KEY);
    useWishlistStore.setState({
      items: [],
      ownerKey: getGuestWishlistOwnerKey(),
      hydrated: false,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('mirrors an optimistic toggle to localStorage and clears it once persisted', async () => {
    const ownerKey = getGuestWishlistOwnerKey();
    const productId = 'wl-test-mirror-1';

    const pendingToggle = useWishlistStore.getState().toggle(productId);
    // Synchronous mirror: a reload right now must not lose the intent.
    expect(pendingIntent()?.items).toContain(productId);

    await pendingToggle;
    expect(pendingIntent()).toBeNull();
    expect(await api.getWishlist(ownerKey)).toContain(productId);
  });

  it('replays an add intent that never reached IndexedDB before reload', async () => {
    const ownerKey = getGuestWishlistOwnerKey();
    const productId = 'wl-test-replay-add-1';
    expect(await api.getWishlist(ownerKey)).not.toContain(productId);

    seedPending(ownerKey, [productId]);
    await useWishlistStore.getState().hydrate(null);

    expect(useWishlistStore.getState().items).toContain(productId);
    expect(await api.getWishlist(ownerKey)).toContain(productId);
    expect(pendingIntent()).toBeNull();
  });

  it('replays a removal intent that never reached IndexedDB before reload', async () => {
    const ownerKey = getGuestWishlistOwnerKey();
    const productId = 'wl-test-replay-remove-1';
    await api.toggleWishlist(ownerKey, productId);
    expect(await api.getWishlist(ownerKey)).toContain(productId);

    seedPending(ownerKey, []);
    await useWishlistStore.getState().hydrate(null);

    expect(useWishlistStore.getState().items).not.toContain(productId);
    expect(await api.getWishlist(ownerKey)).not.toContain(productId);
  });

  it('ignores a stale intent older than the TTL', async () => {
    const ownerKey = getGuestWishlistOwnerKey();
    window.localStorage.setItem(
      PENDING_KEY,
      JSON.stringify({ ownerKey, items: ['wl-test-stale-1'], ts: Date.now() - 5 * 60_000 }),
    );

    await useWishlistStore.getState().hydrate(null);

    expect(await api.getWishlist(ownerKey)).not.toContain('wl-test-stale-1');
  });

  it('does not double-toggle when a hydrate overlaps an in-flight toggle', async () => {
    const ownerKey = getGuestWishlistOwnerKey();
    const productId = 'wl-test-race-1';

    const pendingToggle = useWishlistStore.getState().toggle(productId);
    // Hydration starts while the toggle request is still in flight.
    await useWishlistStore.getState().hydrate(null);
    await pendingToggle;

    expect(await api.getWishlist(ownerKey)).toContain(productId);
    expect(useWishlistStore.getState().items).toContain(productId);
  });

  it('shares one hydrate request between concurrent consumers', async () => {
    const spy = vi.spyOn(api, 'getWishlist');
    await Promise.all([
      useWishlistStore.getState().hydrate(null),
      useWishlistStore.getState().hydrate(null),
      useWishlistStore.getState().hydrate(null),
    ]);
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });
});
