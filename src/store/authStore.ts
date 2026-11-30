import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { User, UserRole } from '../services/types';

type AuthState = {
  user: User | null;
  token: string | null;
  role: UserRole | null;
  setAuth: (user: User, token: string) => void;
  logout: () => void;
};

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      user: null,
      token: null,
      role: null,
      setAuth: (user, token) => set({ user, token, role: user.role }),
      logout: () => set({ user: null, token: null, role: null }),
    }),
    {
      name: 'lumex_auth',
      partialize: (state) => ({
        user: state.user,
        token: state.token,
        role: state.role,
      }),
    },
  ),
);
