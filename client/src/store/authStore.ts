import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { getAuthMode } from '../services/http/client';
import type { User, UserRole } from '../services/types';

type AuthState = {
  user: User | null;
  token: string | null;
  role: UserRole | null;
  /** Server-derived capabilities; `null` until the backend session restores. */
  permissions: string[] | null;
  setAuth: (user: User, token: string | null, permissions?: string[] | null) => void;
  setPermissions: (permissions: string[] | null) => void;
  logout: () => void;
};

const AUTH_STORAGE_KEY = 'lumex_auth';

/**
 * Backend sessions live in an HttpOnly cookie; persisting the identity itself
 * (name, role, permissions) is fine and keeps the shell from flashing, but a
 * bearer token must never be written where JavaScript can read it. Earlier
 * builds stored one, so it is stripped on boot.
 */
function purgePersistedToken(): void {
  if (getAuthMode() !== 'backend' || typeof window === 'undefined') return;
  try {
    const raw = window.localStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as { state?: { token?: unknown } };
    if (!parsed.state || parsed.state.token == null) return;
    parsed.state.token = null;
    window.localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(parsed));
  } catch {
    // A malformed entry is replaced by the next persist write.
  }
}

purgePersistedToken();

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      user: null,
      token: null,
      role: null,
      permissions: null,
      setAuth: (user, token, permissions) =>
        set((state) => ({
          user,
          // Backend mode reports an empty body token; the cookie is the credential.
          token: token && token !== '' ? token : null,
          role: user.role,
          permissions: permissions === undefined ? state.permissions : permissions,
        })),
      setPermissions: (permissions) => set({ permissions }),
      logout: () =>
        set({ user: null, token: null, role: null, permissions: null }),
    }),
    {
      name: AUTH_STORAGE_KEY,
      partialize: (state) => ({
        user: state.user,
        role: state.role,
        permissions: state.permissions,
        // Only the demo store authenticates with a storable token.
        token: getAuthMode() === 'backend' ? null : state.token,
      }),
      merge: (persisted, current) => {
        const merged = { ...current, ...(persisted as Partial<AuthState>) };
        if (getAuthMode() === 'backend') merged.token = null;
        return merged;
      },
    },
  ),
);
