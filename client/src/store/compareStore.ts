import { create } from 'zustand';
import { persist } from 'zustand/middleware';

const MAX_COMPARE_ITEMS = 4;

type CompareState = {
  ids: string[];
  toggle: (productId: string) => { added: boolean; limitReached: boolean };
  remove: (productId: string) => void;
  clear: () => void;
};

export const useCompareStore = create<CompareState>()(
  persist(
    (set, get) => ({
      ids: [],
      toggle: (productId) => {
        const current = get().ids;
        if (current.includes(productId)) {
          set({ ids: current.filter((id) => id !== productId) });
          return { added: false, limitReached: false };
        }
        if (current.length >= MAX_COMPARE_ITEMS) {
          return { added: false, limitReached: true };
        }
        set({ ids: [...current, productId] });
        return { added: true, limitReached: false };
      },
      remove: (productId) => {
        set({ ids: get().ids.filter((id) => id !== productId) });
      },
      clear: () => set({ ids: [] }),
    }),
    {
      name: 'lumex_compare',
      partialize: (state) => ({ ids: state.ids }),
    },
  ),
);
