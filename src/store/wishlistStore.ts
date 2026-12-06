import { create } from 'zustand';
import { api } from '../services/apiClient';

const GUEST_KEY_STORAGE = 'lumex_wishlist_guest_id';

export function getGuestWishlistOwnerKey(): string {
  if (typeof window === 'undefined') return 'guest:ssr';
  let id = window.localStorage.getItem(GUEST_KEY_STORAGE);
  if (!id) {
    id = `guest:${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    window.localStorage.setItem(GUEST_KEY_STORAGE, id);
  }
  return id;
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
    const items = await api.getWishlist(ownerKey);
    set({ items, ownerKey, hydrated: true });
  },
  toggle: async (productId, userId) => {
    const ownerKey = resolveWishlistOwnerKey(userId);
    const prev = get().items;
    const exists = prev.includes(productId);
    // optimistic update
    set({
      items: exists
        ? prev.filter((id) => id !== productId)
        : [productId, ...prev],
      ownerKey,
    });
    try {
      const res = await api.toggleWishlist(
        ownerKey,
        productId,
        userId ?? undefined,
      );
      set({ items: res.items, ownerKey, hydrated: true });
      syncWishlistAcrossTabs(ownerKey, res.items);
      return res.added;
    } catch (err) {
      set({ items: prev });
      throw err;
    }
  },
  mergeOnLogin: async (userId) => {
    const guestKey = getGuestWishlistOwnerKey();
    const merged = await api.mergeWishlist(guestKey, userId);
    const nextOwnerKey = `user:${userId}`;
    set({
      items: merged,
      ownerKey: nextOwnerKey,
      hydrated: true,
    });
    syncWishlistAcrossTabs(nextOwnerKey, merged);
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
