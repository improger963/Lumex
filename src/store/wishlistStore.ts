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
      return res.added;
    } catch (err) {
      set({ items: prev });
      throw err;
    }
  },
  mergeOnLogin: async (userId) => {
    const guestKey = getGuestWishlistOwnerKey();
    const merged = await api.mergeWishlist(guestKey, userId);
    set({
      items: merged,
      ownerKey: `user:${userId}`,
      hydrated: true,
    });
  },
}));
