import { useAuthStore } from '../store/authStore';
import * as httpAuth from './http/auth';
import { getAuthMode, isBackendAuthMode } from './http/client';
import * as mock from './mockApi';
import {
  ApiError,
  type AccountSession,
  type AuthResponse,
  type RegisterPayload,
  type UpdateProfilePayload,
  type User,
} from './types';

/**
 * Authentication facade.
 *
 * `VITE_AUTH_MODE=demo` delegates to the IndexedDB mock exactly as before;
 * `VITE_AUTH_MODE=backend` speaks to `/api/v1/auth` with the HttpOnly cookie and
 * the CSRF synchronizer. The runtime mode is fixed at boot and there is NO
 * fallback: a backend failure surfaces as an error instead of silently
 * authenticating against the local demo store, because two identity systems in
 * one session is precisely what this adapter exists to prevent.
 */

export { isBackendAuthMode };

export interface RestoredSession {
  user: User;
  /** Server-derived capability snapshot; `null` when the demo store answers. */
  permissions: string[] | null;
}

function notAvailable(operation: string): never {
  throw new ApiError(
    501,
    'NOT_IMPLEMENTED',
    `${operation} is not available in the backend authentication mode yet`,
  );
}

function authResponse(user: User): AuthResponse {
  // The cookie owns the credential; the storefront never sees the token.
  return { user, token: '' };
}

export async function login(email: string, password: string): Promise<AuthResponse> {
  if (!isBackendAuthMode()) {
    return mock.login(email, password);
  }
  const result = await httpAuth.login(email, password);
  return authResponse(httpAuth.toClientUser(result.user));
}

export async function register(payload: RegisterPayload): Promise<AuthResponse> {
  if (!isBackendAuthMode()) {
    return mock.register(payload);
  }
  const result = await httpAuth.register(payload);
  return authResponse(httpAuth.toClientUser(result.user));
}

/**
 * Restores the current identity. Backend mode asks the server with the cookie;
 * demo mode keeps the existing token-based lookup. Returns `null` when there is
 * no session, and throws on transport failures so the UI can distinguish an
 * outage from a sign-out.
 */
export async function restoreSession(): Promise<RestoredSession | null> {
  if (!isBackendAuthMode()) {
    const user = await mock.me();
    return user ? { user, permissions: null } : null;
  }
  const session = await httpAuth.me();
  return session
    ? { user: httpAuth.toClientUser(session.user), permissions: session.permissions }
    : null;
}

export async function me(): Promise<User | null> {
  const session = await restoreSession();
  return session?.user ?? null;
}

export async function logout(): Promise<void> {
  if (!isBackendAuthMode()) {
    return mock.logout();
  }
  try {
    await httpAuth.logout();
  } catch (error) {
    // A session revoked elsewhere answers 401; the local state must still clear.
    if (!(error instanceof ApiError) || error.status !== 401) throw error;
  } finally {
    useAuthStore.getState().logout();
  }
}

export async function logoutAll(): Promise<{ revoked: number }> {
  if (!isBackendAuthMode()) {
    useAuthStore.getState().logout();
    return { revoked: 0 };
  }
  const result = await httpAuth.logoutAll();
  useAuthStore.getState().logout();
  return result;
}

export async function changePassword(
  currentPassword: string,
  newPassword: string,
): Promise<{ ok: true }> {
  if (!isBackendAuthMode()) {
    return mock.changePassword(currentPassword, newPassword);
  }
  await httpAuth.changePassword(currentPassword, newPassword);
  return { ok: true };
}

export async function requestPasswordReset(email: string): Promise<{ ok: true }> {
  if (!isBackendAuthMode()) {
    return mock.requestPasswordReset(email);
  }
  await httpAuth.forgotPassword(email);
  return { ok: true };
}

export async function resetPassword(
  token: string,
  password: string,
): Promise<{ ok: true }> {
  if (!isBackendAuthMode()) {
    return mock.resetPassword(token, password);
  }
  await httpAuth.resetPassword(token, password);
  // Reset revokes every server session (identity §05); any local identity this
  // browser still holds is stale the moment the call succeeds.
  useAuthStore.getState().logout();
  return { ok: true };
}

export async function verifyEmail(token: string): Promise<{ ok: true }> {
  if (!isBackendAuthMode()) {
    await mock.verifyEmail(token);
    return { ok: true };
  }
  // A successful POST /auth/email/verify is not a session operation — the
  // hooks invalidate `me` afterwards so the badge flips only when logged in.
  await httpAuth.verifyEmail(token);
  return { ok: true };
}

export async function resendVerification(email: string): Promise<{ ok: true }> {
  if (!isBackendAuthMode()) {
    return mock.resendVerification(email);
  }
  await httpAuth.resendVerification(email);
  return { ok: true };
}

export async function updateProfile(payload: UpdateProfilePayload): Promise<User> {
  if (!isBackendAuthMode()) {
    return mock.updateProfile(payload);
  }
  const result = await httpAuth.updateProfile(payload);
  return result.user;
}

export async function deleteMyAccount(password: string): Promise<{ ok: true }> {
  if (isBackendAuthMode()) {
    notAvailable('Account deletion');
  }
  return mock.deleteMyAccount(password);
}

export async function listSessions(): Promise<AccountSession[]> {
  if (!isBackendAuthMode()) {
    notAvailable('Session management');
  }
  return httpAuth.listSessions();
}

export async function revokeSession(id: string): Promise<void> {
  if (!isBackendAuthMode()) {
    notAvailable('Session management');
  }
  const sessions = await httpAuth.listSessions();
  const wasCurrent = sessions.some((session) => session.id === id && session.current);
  await httpAuth.revokeSession(id);
  // Revoking the session that issued this request also clears the cookie; the
  // local identity must follow so guards and the header stay consistent.
  if (wasCurrent) {
    useAuthStore.getState().logout();
  }
}

export { getAuthMode };

/**
 * Namespaced facade for consumers that import a single object (the `api`
 * surface). Individual named exports remain available for direct use.
 */
export const authApi = {
  isBackendAuthMode,
  getAuthMode,
  login,
  register,
  restoreSession,
  me,
  logout,
  logoutAll,
  changePassword,
  requestPasswordReset,
  resetPassword,
  verifyEmail,
  resendVerification,
  updateProfile,
  deleteMyAccount,
  listSessions,
  revokeSession,
} as const;
