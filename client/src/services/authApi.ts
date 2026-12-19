import { useAuthStore } from '../store/authStore';
import * as httpAuth from './http/auth';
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
 * Every identity operation speaks to `/api/v1/auth` with the HttpOnly cookie
 * and the CSRF synchronizer. There is no fallback: a backend failure surfaces
 * as an error instead of silently authenticating against a local store, because
 * two identity systems in one session is precisely what this adapter exists to
 * prevent.
 */

export interface RestoredSession {
  user: User;
  /** Server-derived capability snapshot. */
  permissions: string[] | null;
}

function authResponse(user: User, permissions: string[]): AuthResponse {
  // The cookie owns the credential; the storefront never sees the token.
  return { user, token: '', permissions };
}

export async function login(email: string, password: string): Promise<AuthResponse> {
  const result = await httpAuth.login(email, password);
  return authResponse(httpAuth.toClientUser(result.user), result.permissions);
}

export async function register(payload: RegisterPayload): Promise<AuthResponse> {
  const result = await httpAuth.register(payload);
  return authResponse(httpAuth.toClientUser(result.user), result.permissions);
}

/**
 * Restores the current identity by asking the server with the cookie. Returns
 * `null` when there is no session, and throws on transport failures so the UI
 * can distinguish an outage from a sign-out.
 */
let sessionInFlight: { revision: number; promise: Promise<RestoredSession | null> } | null = null;

function currentSession(): RestoredSession | null {
  const state = useAuthStore.getState();
  return state.sessionStatus === 'authenticated' && state.user
    ? { user: state.user, permissions: state.permissions } : null;
}

export function restoreSession(): Promise<RestoredSession | null> {
  const revision = useAuthStore.getState().sessionRevision;
  if (sessionInFlight?.revision === revision) return sessionInFlight.promise;
  const promise = httpAuth.me().then((session) => {
    // An old boot response must not undo a newer login/logout.
    if (useAuthStore.getState().sessionRevision !== revision) return currentSession();
    return session
      ? { user: httpAuth.toClientUser(session.user), permissions: session.permissions }
      : null;
  }).catch((error: unknown) => {
    if (useAuthStore.getState().sessionRevision !== revision) return currentSession();
    throw error;
  }).finally(() => {
    if (sessionInFlight?.promise === promise) sessionInFlight = null;
  });
  sessionInFlight = { revision, promise };
  return promise;
}

export async function me(): Promise<User | null> {
  const session = await restoreSession();
  return session?.user ?? null;
}

export async function logout(): Promise<void> {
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
  const result = await httpAuth.logoutAll();
  useAuthStore.getState().logout();
  return result;
}

export async function changePassword(
  currentPassword: string,
  newPassword: string,
): Promise<{ ok: true }> {
  await httpAuth.changePassword(currentPassword, newPassword);
  return { ok: true };
}

export async function requestPasswordReset(email: string): Promise<{ ok: true }> {
  await httpAuth.forgotPassword(email);
  return { ok: true };
}

export async function resetPassword(
  token: string,
  password: string,
): Promise<{ ok: true }> {
  await httpAuth.resetPassword(token, password);
  // Reset revokes every server session (identity §05); any local identity this
  // browser still holds is stale the moment the call succeeds.
  useAuthStore.getState().logout();
  return { ok: true };
}

export async function verifyEmail(token: string): Promise<{ ok: true }> {
  // A successful POST /auth/email/verify is not a session operation — the
  // hooks invalidate `me` afterwards so the badge flips only when logged in.
  await httpAuth.verifyEmail(token);
  return { ok: true };
}

export async function resendVerification(email: string): Promise<{ ok: true }> {
  await httpAuth.resendVerification(email);
  return { ok: true };
}

export async function updateProfile(payload: UpdateProfilePayload): Promise<User> {
  const result = await httpAuth.updateProfile(payload);
  return result.user;
}

export async function deleteMyAccount(password: string): Promise<{ ok: true }> {
  return httpAuth.deleteAccount(password);
}

export async function listSessions(): Promise<AccountSession[]> {
  return httpAuth.listSessions();
}

export async function revokeSession(id: string): Promise<void> {
  const sessions = await httpAuth.listSessions();
  const wasCurrent = sessions.some((session) => session.id === id && session.current);
  await httpAuth.revokeSession(id);
  // Revoking the session that issued this request also clears the cookie; the
  // local identity must follow so guards and the header stay consistent.
  if (wasCurrent) {
    useAuthStore.getState().logout();
  }
}

/**
 * Namespaced facade for consumers that import a single object (the `api`
 * surface). Individual named exports remain available for direct use.
 */
export const authApi = {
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