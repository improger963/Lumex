import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Product } from '../services/types';
import { useAuthStore } from './authStore';

export type CartItem = {
  productId: string;
  variantId?: string;
  qty: number;
  expectedPrice?: number;
};

type CartAddOptions = {
  variantId?: string;
  expectedPrice?: number;
};

type CartState = {
  items: CartItem[];
  count: number;
  add: (productId: string, qty?: number, options?: CartAddOptions) => void;
  remove: (productId: string, variantId?: string) => void;
  setQty: (productId: string, qty: number, variantId?: string) => void;
  updateExpectedPrice: (
    productId: string,
    variantId: string | undefined,
    expectedPrice: number,
  ) => void;
  mergeGuestCart: (userId: string) => void;
  clear: () => void;
  subtotal: (productsById: Record<string, Product>) => number;
};

function calcCount(items: CartItem[]): number {
  return items.reduce((sum, item) => sum + item.qty, 0);
}

function sameLine(
  item: CartItem,
  productId: string,
  variantId?: string,
): boolean {
  return (
    item.productId === productId &&
    (item.variantId ?? undefined) === (variantId ?? undefined)
  );
}

function mergeLineLists(a: CartItem[], b: CartItem[]): CartItem[] {
  const map = new Map<string, CartItem>();
  for (const line of [...a, ...b]) {
    const key = `${line.productId}::${line.variantId ?? ''}`;
    const existing = map.get(key);
    if (existing) {
      map.set(key, {
        ...existing,
        qty: existing.qty + line.qty,
        expectedPrice: line.expectedPrice ?? existing.expectedPrice,
      });
    } else {
      map.set(key, { ...line });
    }
  }
  return Array.from(map.values());
}

const CART_CHANNEL_NAME = 'lumex_cart_sync';
let cartBroadcast: BroadcastChannel | null = null;
if (typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined') {
  try {
    cartBroadcast = new BroadcastChannel(CART_CHANNEL_NAME);
  } catch {
    cartBroadcast = null;
  }
}

function syncUserMirrorAndBroadcast(items: CartItem[]) {
  if (typeof window === 'undefined') return;
  try {
    const userId = useAuthStore.getState().user?.id;
    if (userId) {
      window.localStorage.setItem(`lumex_cart:${userId}`, JSON.stringify(items));
    }
  } catch {
    // ignore storage errors
  }
  try {
    cartBroadcast?.postMessage({ items });
  } catch {
    // ignore broadcast errors
  }
}

export const useCartStore = create<CartState>()(
  persist(
    (set, get) => ({
      items: [],
      count: 0,
      add: (productId, qty = 1, options) => {
        if (qty <= 0) return;
        const variantId = options?.variantId;
        const current = get().items;
        const existing = current.find((item) =>
          sameLine(item, productId, variantId),
        );
        const nextItems = existing
          ? current.map((item) =>
              sameLine(item, productId, variantId)
                ? {
                    ...item,
                    qty: item.qty + qty,
                    ...(options?.expectedPrice !== undefined
                      ? { expectedPrice: options.expectedPrice }
                      : {}),
                  }
                : item,
            )
          : [
              ...current,
              {
                productId,
                ...(variantId ? { variantId } : {}),
                qty,
                ...(options?.expectedPrice !== undefined
                  ? { expectedPrice: options.expectedPrice }
                  : {}),
              },
            ];
        set({ items: nextItems, count: calcCount(nextItems) });
        syncUserMirrorAndBroadcast(nextItems);
      },
      remove: (productId, variantId) => {
        const nextItems = get().items.filter((item) =>
          variantId !== undefined
            ? !sameLine(item, productId, variantId)
            : item.productId !== productId || Boolean(item.variantId),
        );
        const fallbackNext =
          variantId === undefined
            ? get().items.filter((item) => item.productId !== productId)
            : nextItems;
        set({ items: fallbackNext, count: calcCount(fallbackNext) });
        syncUserMirrorAndBroadcast(fallbackNext);
      },
      setQty: (productId, qty, variantId) => {
        if (qty <= 0) {
          get().remove(productId, variantId);
          return;
        }
        const nextItems = get().items.map((item) =>
          sameLine(item, productId, variantId) ? { ...item, qty } : item,
        );
        set({ items: nextItems, count: calcCount(nextItems) });
        syncUserMirrorAndBroadcast(nextItems);
      },
      updateExpectedPrice: (productId, variantId, expectedPrice) => {
        const nextItems = get().items.map((item) =>
          sameLine(item, productId, variantId)
            ? { ...item, expectedPrice }
            : item,
        );
        set({ items: nextItems, count: calcCount(nextItems) });
        syncUserMirrorAndBroadcast(nextItems);
      },
      mergeGuestCart: (userId) => {
        if (typeof window === 'undefined') return;
        let savedUserItems: CartItem[] = [];
        try {
          const raw = window.localStorage.getItem(`lumex_cart:${userId}`);
          if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) savedUserItems = parsed;
          }
        } catch {
          savedUserItems = [];
        }
        const merged = mergeLineLists(savedUserItems, get().items);
        set({ items: merged, count: calcCount(merged) });
        try {
          window.localStorage.setItem(
            `lumex_cart:${userId}`,
            JSON.stringify(merged),
          );
          cartBroadcast?.postMessage({ items: merged });
        } catch {
          // ignore storage errors
        }
      },
      clear: () => {
        set({ items: [], count: 0 });
        syncUserMirrorAndBroadcast([]);
      },
      subtotal: (productsById) =>
        get().items.reduce((sum, item) => {
          const product = productsById[item.productId];
          if (!product) return sum;
          const variant = item.variantId
            ? product.variants?.find((v) => v.id === item.variantId)
            : undefined;
          const unitPrice = Math.max(
            10,
            product.price + (variant?.priceDelta ?? 0),
          );
          return sum + unitPrice * item.qty;
        }, 0),
    }),
    {
      name: 'lumex_cart',
      partialize: (state) => ({ items: state.items, count: state.count }),
    },
  ),
);

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key !== 'lumex_cart' || !event.newValue) return;
    try {
      const parsed = JSON.parse(event.newValue) as {
        state?: { items?: CartItem[] };
      };
      const items = parsed?.state?.items;
      if (Array.isArray(items)) {
        useCartStore.setState({ items, count: calcCount(items) });
      }
    } catch {
      // ignore invalid storage payload
    }
  });

  if (cartBroadcast) {
    cartBroadcast.onmessage = (event) => {
      const items = (event.data as { items?: CartItem[] } | null)?.items;
      if (Array.isArray(items)) {
        useCartStore.setState({ items, count: calcCount(items) });
      }
    };
  }
}

declare global {
  interface Window {
    useCartStore?: typeof useCartStore;
    cartStore?: {
      add: (productId: string, qty?: number, options?: CartAddOptions) => void;
      remove: (productId: string, variantId?: string) => void;
      setQty: (productId: string, qty: number, variantId?: string) => void;
      clear: () => void;
      getState: () => CartState;
    };
  }
}

if (typeof window !== 'undefined') {
  window.useCartStore = useCartStore;
  window.cartStore = {
    add: (productId, qty, options) =>
      useCartStore.getState().add(productId, qty, options),
    remove: (productId, variantId) =>
      useCartStore.getState().remove(productId, variantId),
    setQty: (productId, qty, variantId) =>
      useCartStore.getState().setQty(productId, qty, variantId),
    clear: () => useCartStore.getState().clear(),
    getState: () => useCartStore.getState(),
  };
}
