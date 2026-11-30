import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Product } from '../services/types';

export type CartItem = {
  productId: string;
  qty: number;
};

type CartState = {
  items: CartItem[];
  count: number;
  add: (productId: string, qty?: number) => void;
  remove: (productId: string) => void;
  setQty: (productId: string, qty: number) => void;
  clear: () => void;
  subtotal: (productsById: Record<string, Product>) => number;
};

function calcCount(items: CartItem[]): number {
  return items.reduce((sum, item) => sum + item.qty, 0);
}

export const useCartStore = create<CartState>()(
  persist(
    (set, get) => ({
      items: [],
      count: 0,
      add: (productId, qty = 1) => {
        if (qty <= 0) return;
        const current = get().items;
        const existing = current.find((item) => item.productId === productId);
        const nextItems = existing
          ? current.map((item) =>
              item.productId === productId
                ? { ...item, qty: item.qty + qty }
                : item,
            )
          : [...current, { productId, qty }];
        set({ items: nextItems, count: calcCount(nextItems) });
      },
      remove: (productId) => {
        const nextItems = get().items.filter(
          (item) => item.productId !== productId,
        );
        set({ items: nextItems, count: calcCount(nextItems) });
      },
      setQty: (productId, qty) => {
        if (qty <= 0) {
          get().remove(productId);
          return;
        }
        const nextItems = get().items.map((item) =>
          item.productId === productId ? { ...item, qty } : item,
        );
        set({ items: nextItems, count: calcCount(nextItems) });
      },
      clear: () => set({ items: [], count: 0 }),
      subtotal: (productsById) =>
        get().items.reduce((sum, item) => {
          const product = productsById[item.productId];
          return product ? sum + product.price * item.qty : sum;
        }, 0),
    }),
    {
      name: 'lumex_cart',
      partialize: (state) => ({ items: state.items, count: state.count }),
    },
  ),
);

declare global {
  interface Window {
    useCartStore?: typeof useCartStore;
    cartStore?: {
      add: (productId: string, qty?: number) => void;
      remove: (productId: string) => void;
      setQty: (productId: string, qty: number) => void;
      clear: () => void;
      getState: () => CartState;
    };
  }
}

if (typeof window !== 'undefined') {
  window.useCartStore = useCartStore;
  window.cartStore = {
    add: (productId, qty) => useCartStore.getState().add(productId, qty),
    remove: (productId) => useCartStore.getState().remove(productId),
    setQty: (productId, qty) => useCartStore.getState().setQty(productId, qty),
    clear: () => useCartStore.getState().clear(),
    getState: () => useCartStore.getState(),
  };
}
