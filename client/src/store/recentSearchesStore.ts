import { create } from 'zustand';
import { persist } from 'zustand/middleware';

const MAX_RECENT_SEARCHES = 8;

type RecentSearchesState = {
  queries: string[];
  push: (query: string) => void;
  clear: () => void;
};

export const useRecentSearchesStore = create<RecentSearchesState>()(
  persist(
    (set, get) => ({
      queries: [],
      push: (query) => {
        const clean = query.trim();
        if (clean.length < 2) return;
        const filtered = get().queries.filter(
          (q) => q.toLowerCase() !== clean.toLowerCase(),
        );
        set({ queries: [clean, ...filtered].slice(0, MAX_RECENT_SEARCHES) });
      },
      clear: () => set({ queries: [] }),
    }),
    {
      name: 'lumex_recent_searches',
      partialize: (state) => ({ queries: state.queries }),
    },
  ),
);
