import { create } from 'zustand';
import { persist } from 'zustand/middleware';

const MAX_RECENTLY_VIEWED = 12;

type RecentlyViewedState = {
  ids: string[];
  push: (productId: string) => void;
  clear: () => void;
};

export const useRecentlyViewedStore = create<RecentlyViewedState>()(
  persist(
    (set, get) => ({
      ids: [],
      push: (productId) => {
        if (!productId) return;
        const filtered = get().ids.filter((id) => id !== productId);
        set({ ids: [productId, ...filtered].slice(0, MAX_RECENTLY_VIEWED) });
      },
      clear: () => set({ ids: [] }),
    }),
    {
      name: 'lumex_recently_viewed',
      partialize: (state) => ({ ids: state.ids }),
    },
  ),
);
