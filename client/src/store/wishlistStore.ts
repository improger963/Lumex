import { create } from 'zustand';
import { api } from '../services/apiClient';

const GUEST_KEY_STORAGE = 'lumex_wishlist_guest_id';

let memoryGuestKey: string | null = null;

export function getGuestWishlistOwnerKey(): string {
  if (typeof window === 'undefined') return 'guest:ssr';
  try {
    const saved = window.localStorage.getItem(GUEST_KEY_STORAGE);
    if (saved) return saved;
  } catch {
    // A blocked storage API must not break storefront startup.
  }
  memoryGuestKey ??= `guest:${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  try {
    window.localStorage.setItem(GUEST_KEY_STORAGE, memoryGuestKey);
  } catch {
    // Keep the same owner for this tab when persistence is unavailable.
  }
  return memoryGuestKey;
}

export function resolveWishlistOwnerKey(userId?: string | null): string {
  return userId ? `user:${userId}` : getGuestWishlistOwnerKey();
}

const WISHLIST_CHANNEL_NAME = 'lumex_wishlist_sync';
const WISHLIST_STORAGE_KEY = 'lumex_wishlist_sync_event';

let wishlistBroadcast: BroadcastChannel | null = null;
if (typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined') {
  try {
    wishlistBroadcast = new BroadcastChannel(WISHLIST_CHANNEL_NAME);
  } catch {
    wishlistBroadcast = null;
  }
}

type WishlistSyncMessage = {
  ownerKey: string;
  items: string[];
  ts: number;
};

function syncWishlistAcrossTabs(ownerKey: string, items: string[]) {
  if (typeof window === 'undefined') return;
  const payload: WishlistSyncMessage = { ownerKey, items, ts: Date.now() };
  try {
    wishlistBroadcast?.postMessage(payload);
  } catch {
    // ignore broadcast failure
  }
  try {
    window.localStorage.setItem(WISHLIST_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage failure
  }
}

/**
 * An optimistic toggle only becomes durable once IndexedDB commits (200–400ms in
 * the mock backend). Navigating away or closing the tab inside that window used
 * to drop the write silently, so the heart reverted after reload. The intent is
 * mirrored to localStorage synchronously and replayed by the next hydrate.
 * A short TTL keeps an ancient intent from being resurrected.
 */
const PENDING_KEY = 'lumex_wishlist_pending';
const PENDING_TTL_MS = 60_000;

type PendingWishlistIntent = { ownerKey: string; items: string[]; ts: number };

function writePendingWishlist(ownerKey: string, items: string[]): number {
  if (typeof window === 'undefined') return 0;
  const ts = Date.now();
  const payload: PendingWishlistIntent = { ownerKey, items, ts };
  try {
    window.localStorage.setItem(PENDING_KEY, JSON.stringify(payload));
    return ts;
  } catch {
    return 0;
  }
}

function readPendingWishlist(ownerKey: string): PendingWishlistIntent | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(PENDING_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingWishlistIntent>;
    if (parsed.ownerKey !== ownerKey || !Array.isArray(parsed.items)) return null;
    if (typeof parsed.ts !== 'number' || Date.now() - parsed.ts > PENDING_TTL_MS) return null;
    return {
      ownerKey,
      ts: parsed.ts,
      items: parsed.items.filter((id): id is string => typeof id === 'string'),
    };
  } catch {
    return null;
  }
}

/** With `expectedTs`, only the intent written by that call is discarded. */
function clearPendingWishlist(ownerKey: string, expectedTs?: number): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = window.localStorage.getItem(PENDING_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PendingWishlistIntent>;
      if (parsed.ownerKey !== ownerKey) return;
      if (expectedTs && parsed.ts !== expectedTs) return;
    }
    window.localStorage.removeItem(PENDING_KEY);
  } catch {
    // ignore storage failure
  }
}

/**
 * Wishlist mutations and hydration for one owner are serialized: a stale hydrate
 * response could otherwise overwrite an optimistic toggle, and a replayed intent
 * could double-toggle against a request that was still in flight.
 */
const ownerQueues = new Map<string, Promise<unknown>>();

function enqueueForOwner<T>(ownerKey: string, task: () => Promise<T>): Promise<T> {
  const previous = ownerQueues.get(ownerKey) ?? Promise.resolve();
  const run = previous.then(task, task);
  ownerQueues.set(
    ownerKey,
    run.then(
      () => undefined,
      () => undefined,
    ),
  );
  return run;
}

/** Bumped on every optimistic change so an in-flight hydrate knows to stand down. */
const ownerVersions = new Map<string, number>();

function bumpOwnerVersion(ownerKey: string): void {
  ownerVersions.set(ownerKey, (ownerVersions.get(ownerKey) ?? 0) + 1);
}

/** Many components consume useWishlist; run one hydrate per owner key at a time. */
const hydrateInFlight = new Map<string, Promise<void>>();
const mergeInFlight = new Map<string, Promise<void>>();
const hydrateSelections = new Map<string, number>();
let selectionRevision = 0;

type WishlistState = {
  items: string[];
  ownerKey: string;
  hydrated: boolean;
  hydrate: (userId?: string | null) => Promise<void>;
  toggle: (productId: string, userId?: string | null) => Promise<boolean>;
  mergeOnLogin: (userId: string) => Promise<void>;
};

export const useWishlistStore = create<WishlistState>((set, get) => ({
  items: [],
  ownerKey: resolveWishlistOwnerKey(null),
  hydrated: false,
  hydrate: async (userId) => {
    const ownerKey = resolveWishlistOwnerKey(userId);
    const merge = mergeInFlight.get(ownerKey);
    if (merge) return merge;
    if (get().ownerKey === ownerKey && get().hydrated) return;
    if (get().ownerKey !== ownerKey) {
      selectionRevision += 1;
      set({ ownerKey, items: [], hydrated: false });
    }
    const selectionAtStart = selectionRevision;
    const inFlight = hydrateInFlight.get(ownerKey);
    if (inFlight && hydrateSelections.get(ownerKey) === selectionAtStart) return inFlight;
    const apply = (state: Partial<WishlistState>) => {
      if (get().ownerKey === ownerKey && selectionRevision === selectionAtStart) set(state);
    };
    const versionAtStart = ownerVersions.get(ownerKey) ?? 0;
    const run = enqueueForOwner(ownerKey, async () => {
      try {
        const items = await api.getWishlist(ownerKey);
        if ((ownerVersions.get(ownerKey) ?? 0) !== versionAtStart) {
          // A toggle changed the list while this fetch was in flight; the local
          // intent wins and its own request is queued right behind this hydrate.
          apply({ hydrated: true });
          return;
        }
        const pending = readPendingWishlist(ownerKey);
        if (pending) {
          // Replay a toggle that was optimistically applied just before the tab
          // reloaded, then drop the intent.
          let merged = items;
          const missing = pending.items.filter((id) => !merged.includes(id));
          const removed = merged.filter((id) => !pending.items.includes(id));
          clearPendingWishlist(ownerKey, pending.ts);
          try {
            for (const id of [...missing, ...removed]) {
              const res = await api.toggleWishlist(ownerKey, id);
              merged = res.items;
            }
          } catch {
            // Keep the intent so the next hydrate can retry it.
            writePendingWishlist(ownerKey, pending.items);
          }
          apply({ items: merged, hydrated: true });
          return;
        }
        apply({ items, hydrated: true });
      } catch {
        // The wishlist is a non-critical overlay: an unreachable backend must not
        // leave consumers stuck in a never-hydrated state. Keep any local items and
        // mark hydrated so the UI degrades gracefully instead of hanging.
        apply({ hydrated: true });
      }
    });
    hydrateInFlight.set(ownerKey, run);
    hydrateSelections.set(ownerKey, selectionAtStart);
    try {
      await run;
    } finally {
      if (hydrateInFlight.get(ownerKey) === run) {
        hydrateInFlight.delete(ownerKey);
        hydrateSelections.delete(ownerKey);
      }
    }
  },
  toggle: (productId, userId) => {
    const ownerKey = resolveWishlistOwnerKey(userId);
    const prev = get().ownerKey === ownerKey ? get().items : [];
    if (get().ownerKey !== ownerKey) selectionRevision += 1;
    const selectionAtStart = selectionRevision;
    const exists = prev.includes(productId);
    const next = exists ? prev.filter((id) => id !== productId) : [productId, ...prev];
    // optimistic update, mirrored to localStorage so it survives a fast reload
    set({ items: next, ownerKey });
    bumpOwnerVersion(ownerKey);
    const intentTs = writePendingWishlist(ownerKey, next);
    return enqueueForOwner(ownerKey, async () => {
      try {
        const res = await api.toggleWishlist(ownerKey, productId);
        if (get().ownerKey === ownerKey && selectionRevision === selectionAtStart) {
          set({ items: res.items, hydrated: true });
        }
        clearPendingWishlist(ownerKey, intentTs);
        syncWishlistAcrossTabs(ownerKey, res.items);
        return res.added;
      } catch (err) {
        const current = get().items;
        const reverted = exists
          ? current.includes(productId)
            ? current
            : [productId, ...current]
          : current.filter((id) => id !== productId);
        if (get().ownerKey === ownerKey && selectionRevision === selectionAtStart) {
          set({ items: reverted });
        }
        clearPendingWishlist(ownerKey, intentTs);
        throw err;
      }
    });
  },
  mergeOnLogin: (userId) => {
    const nextOwnerKey = `user:${userId}`;
    const existing = mergeInFlight.get(nextOwnerKey);
    if (existing) return existing;
    const guestKey = getGuestWishlistOwnerKey();
    selectionRevision += 1;
    const selectionAtStart = selectionRevision;
    set({ ownerKey: nextOwnerKey, items: [], hydrated: false });
    const run = enqueueForOwner(guestKey, () => enqueueForOwner(nextOwnerKey, async () => {
      try {
        const merged = await api.mergeWishlist(guestKey, userId);
        clearPendingWishlist(guestKey);
        clearPendingWishlist(nextOwnerKey);
        bumpOwnerVersion(nextOwnerKey);
        if (get().ownerKey === nextOwnerKey && selectionRevision === selectionAtStart) {
          set({ items: merged, hydrated: true });
        }
        syncWishlistAcrossTabs(nextOwnerKey, merged);
      } catch (error) {
        if (get().ownerKey === nextOwnerKey && selectionRevision === selectionAtStart) {
          set({ hydrated: true });
        }
        throw error;
      }
    })).finally(() => {
      if (mergeInFlight.get(nextOwnerKey) === run) mergeInFlight.delete(nextOwnerKey);
    });
    mergeInFlight.set(nextOwnerKey, run);
    return run;
  },
}));

if (typeof window !== 'undefined') {
  const applyRemoteWishlist = (msg: WishlistSyncMessage | null | undefined) => {
    if (!msg || !Array.isArray(msg.items)) return;
    if (msg.ownerKey === useWishlistStore.getState().ownerKey) {
      useWishlistStore.setState({ items: msg.items, hydrated: true });
    }
  };

  if (wishlistBroadcast) {
    wishlistBroadcast.onmessage = (event: MessageEvent<WishlistSyncMessage>) => {
      applyRemoteWishlist(event.data);
    };
  }

  window.addEventListener('storage', (event) => {
    if (event.key !== WISHLIST_STORAGE_KEY || !event.newValue) return;
    try {
      const parsed = JSON.parse(event.newValue) as WishlistSyncMessage;
      applyRemoteWishlist(parsed);
    } catch {
      // ignore invalid payload
    }
  });
}
