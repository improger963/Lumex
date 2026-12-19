import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../services/apiClient';
import { ApiError } from '../../services/types';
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

  it('does not refetch for sequential consumer mounts after initialization', async () => {
    const spy = vi.spyOn(api, 'getWishlist');
    await useWishlistStore.getState().hydrate(null);
    await useWishlistStore.getState().hydrate(null);
    await useWishlistStore.getState().hydrate(null);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it.each([401, 403, 429, 500])('settles a failed optional read (%s) without repeated requests', async (status) => {
    const spy = vi.spyOn(api, 'getWishlist').mockRejectedValue(new ApiError(status, 'FAILED', 'Unavailable'));
    await useWishlistStore.getState().hydrate(null);
    await useWishlistStore.getState().hydrate(null);
    expect(useWishlistStore.getState().hydrated).toBe(true);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('does not let an old owner response overwrite the selected owner', async () => {
    let finish!: (items: string[]) => void;
    vi.spyOn(api, 'getWishlist').mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const old = useWishlistStore.getState().hydrate(null);
    await Promise.resolve();
    await useWishlistStore.getState().hydrate('new-owner');
    finish(['guest-only']);
    await old;
    expect(useWishlistStore.getState().ownerKey).toBe('user:new-owner');
    expect(useWishlistStore.getState().items).toEqual([]);
  });

  it('settles when the selected owner changes away and back during a read', async () => {
    let finish!: (items: string[]) => void;
    vi.spyOn(api, 'getWishlist').mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const first = useWishlistStore.getState().hydrate(null);
    await Promise.resolve();
    await useWishlistStore.getState().hydrate('cycle-user');
    const last = useWishlistStore.getState().hydrate(null);
    finish(['old-guest-response']);
    await Promise.all([first, last]);
    expect(useWishlistStore.getState().ownerKey).toBe(getGuestWishlistOwnerKey());
    expect(useWishlistStore.getState().hydrated).toBe(true);
    expect(useWishlistStore.getState().items).toEqual([]);
  });

  it('does not let a completed toggle switch back to a signed-out account', async () => {
    let finish!: (value: { added: boolean; items: string[] }) => void;
    vi.spyOn(api, 'toggleWishlist').mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const toggle = useWishlistStore.getState().toggle('account-product', 'toggle-user');
    await Promise.resolve();
    await useWishlistStore.getState().hydrate(null);
    finish({ added: true, items: ['account-product'] });
    await toggle;
    expect(useWishlistStore.getState().ownerKey).toBe(getGuestWishlistOwnerKey());
    expect(useWishlistStore.getState().items).toEqual([]);
  });

  it('shares a login merge with account initialization and concurrent merges', async () => {
    const spy = vi.spyOn(api, 'mergeWishlist').mockResolvedValue(['account-item']);
    const read = vi.spyOn(api, 'getWishlist');
    await Promise.all([
      useWishlistStore.getState().mergeOnLogin('merge-user'),
      useWishlistStore.getState().mergeOnLogin('merge-user'),
      useWishlistStore.getState().hydrate('merge-user'),
    ]);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(read).not.toHaveBeenCalled();
    expect(useWishlistStore.getState().items).toEqual(['account-item']);
  });

  it('settles a failed merge without triggering a read storm', async () => {
    vi.spyOn(api, 'mergeWishlist').mockRejectedValue(new ApiError(429, 'RATE_LIMIT', 'Wait'));
    const read = vi.spyOn(api, 'getWishlist');
    await expect(useWishlistStore.getState().mergeOnLogin('failed-merge')).rejects.toMatchObject({ status: 429 });
    await useWishlistStore.getState().hydrate('failed-merge');
    expect(useWishlistStore.getState().hydrated).toBe(true);
    expect(read).not.toHaveBeenCalled();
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
