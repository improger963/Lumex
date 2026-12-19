import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { User, UserRole } from '../services/types';

type AuthState = {
  user: User | null;
  token: string | null;
  role: UserRole | null;
  /** Server-derived capabilities; `null` until the backend session restores. */
  permissions: string[] | null;
  sessionStatus: 'pending' | 'authenticated' | 'anonymous';
  sessionRevision: number;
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
  if (typeof window === 'undefined') return;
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
      sessionStatus: 'pending',
      sessionRevision: 0,
      setAuth: (user, token, permissions) =>
        set((state) => ({
          user,
          // Backend mode reports an empty body token; the cookie is the credential.
          token: token && token !== '' ? token : null,
          role: user.role,
          permissions: permissions === undefined
            ? (state.user?.id === user.id ? state.permissions : null) : permissions,
          sessionStatus: 'authenticated',
          sessionRevision: state.sessionRevision + 1,
        })),
      setPermissions: (permissions) => set({ permissions }),
      logout: () =>
        set((state) => ({ user: null, token: null, role: null, permissions: null,
          sessionStatus: 'anonymous', sessionRevision: state.sessionRevision + 1 })),
    }),
    {
      name: AUTH_STORAGE_KEY,
      partialize: (state) => ({
        user: state.user,
        role: state.role,
        permissions: state.permissions,
        // The session lives in an HttpOnly cookie; a bearer token is never
        // written where JavaScript can read it.
        token: null,
      }),
      merge: (persisted, current) => {
        const merged = { ...current, ...(persisted as Partial<AuthState>) };
        merged.token = null;
        merged.permissions = null;
        merged.sessionStatus = 'pending';
        merged.sessionRevision = current.sessionRevision;
        return merged;
      },
    },
  ),
);
