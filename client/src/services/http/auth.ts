import {
  ApiError,
  type AccountSession,
  type RegisterPayload,
  type UpdateProfilePayload,
  type User,
  type UserRole,
} from '../types';
import { request } from './client';

/**
 * HTTP authentication adapter (`/api/v1/auth` + `/api/v1/account`).
 *
 * The browser never receives a token it has to store: `POST /auth/login`
 * answers with an HttpOnly session cookie plus a readable CSRF cookie, and this
 * module only maps the wire projections onto the storefront's `User` type.
 *
 * The response body does contain the raw token (for machine clients); it is
 * deliberately dropped here and never persisted.
 */

export interface BackendAuthUser {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: UserRole;
  roles: UserRole[];
  blocked: boolean;
  emailVerified: boolean;
  adminNote?: string;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface BackendAuthResult {
  user: BackendAuthUser;
  permissions: string[];
  token: string;
  csrfToken: string;
  expiresAt: string;
  absoluteExpiresAt: string;
}

export interface BackendProfile {
  preferredLanguage: 'hy' | 'ru';
  firstName: string | null;
  lastName: string | null;
  companyName: string | null;
  taxId: string | null;
  preferences: Record<string, unknown>;
}

export interface BackendAccountSecurity {
  emailVerified: boolean;
  passwordChangedAt: string | null;
  lastLoginAt: string | null;
  activeSessions: number;
}

export interface BackendAccountProfileView {
  user: BackendAuthUser;
  profile: BackendProfile;
  security: BackendAccountSecurity;
}

export interface BackendResetOutcome {
  ok: true;
  delivery: string;
  delivered: boolean;
}

/** Wire user → storefront `User` (extra security fields kept as optional). */
export function toClientUser(user: BackendAuthUser): User {
  const mapped: User = {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    role: user.role,
    blocked: user.blocked,
    createdAt: user.createdAt,
  };
  if (user.adminNote !== undefined) mapped.adminNote = user.adminNote;
  mapped.roles = user.roles;
  mapped.emailVerified = user.emailVerified;
  mapped.lastLoginAt = user.lastLoginAt;
  return mapped;
}

export function login(email: string, password: string): Promise<BackendAuthResult> {
  return request<BackendAuthResult>('/auth/login', {
    method: 'POST',
    body: { email: email.trim(), password },
    anonymous: true,
  });
}

export function register(payload: RegisterPayload): Promise<BackendAuthResult> {
  return request<BackendAuthResult>('/auth/register', {
    method: 'POST',
    body: {
      name: payload.name,
      email: payload.email,
      phone: payload.phone,
      password: payload.password,
    },
    anonymous: true,
  });
}

/**
 * Resolves the cookie session. `null` means "no valid session" (401, expired,
 * blocked) — a network failure still throws so the caller can tell the two
 * apart and never treats an outage as a sign-out.
 */
export async function me(): Promise<{ user: BackendAuthUser; permissions: string[] } | null> {
  try {
    return await request<{ user: BackendAuthUser; permissions: string[] }>('/auth/me');
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.status === 401) return null;
      if (error.code === 'SESSION_EXPIRED' || error.code === 'USER_BLOCKED') return null;
    }
    throw error;
  }
}

export function logout(): Promise<void> {
  return request<void>('/auth/logout', { method: 'POST' });
}

export function logoutAll(): Promise<{ revoked: number }> {
  return request<{ revoked: number }>('/auth/logout-all', { method: 'POST' });
}

export function changePassword(
  currentPassword: string,
  newPassword: string,
): Promise<BackendAuthResult> {
  return request<BackendAuthResult>('/auth/password/change', {
    method: 'POST',
    body: { currentPassword, newPassword },
  });
}

export function forgotPassword(email: string): Promise<BackendResetOutcome> {
  return request<BackendResetOutcome>('/auth/password/forgot', {
    method: 'POST',
    body: { email: email.trim() },
    anonymous: true,
  });
}

/**
 * Consume a reset token. The server answers 400 TOKEN_INVALID for expired,
 * malformed or already-used tokens and 422 when the password fails the policy;
 * both surface as ApiError with the localized server message.
 */
export function resetPassword(
  token: string,
  password: string,
): Promise<{ user: BackendAuthUser; message: string }> {
  return request<{ user: BackendAuthUser; message: string }>('/auth/password/reset', {
    method: 'POST',
    body: { token, password },
    anonymous: true,
  });
}

export function verifyEmail(
  token: string,
): Promise<{ user: BackendAuthUser; message: string }> {
  return request<{ user: BackendAuthUser; message: string }>('/auth/email/verify', {
    method: 'POST',
    body: { token },
    anonymous: true,
  });
}

export function resendVerification(email: string): Promise<BackendResetOutcome> {
  return request<BackendResetOutcome>('/auth/email/resend', {
    method: 'POST',
    body: { email: email.trim() },
    anonymous: true,
  });
}

export function listSessions(): Promise<AccountSession[]> {
  return request<AccountSession[]>('/auth/sessions');
}

export function revokeSession(id: string): Promise<void> {
  return request<void>(`/auth/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export interface ProfileUpdatePayload extends UpdateProfilePayload {
  preferredLanguage?: 'hy' | 'ru';
}

export async function updateProfile(
  payload: ProfileUpdatePayload,
): Promise<{ user: User; profile: BackendProfile; security: BackendAccountSecurity }> {
  const view = await request<BackendAccountProfileView>('/account/profile', {
    method: 'PATCH',
    body: {
      name: payload.name,
      phone: payload.phone,
      preferredLanguage: payload.preferredLanguage,
    },
  });
  return { user: toClientUser(view.user), profile: view.profile, security: view.security };
}

export async function getProfile(): Promise<BackendAccountProfileView> {
  return request<BackendAccountProfileView>('/account/profile');
}

/**
 * DELETE /account — owner-confirmed self-deletion.
 *
 * The password is verified server-side (`WRONG_PASSWORD` on a miss) and the last active
 * administrator is protected (`LAST_ADMIN`); the identity is soft-deleted while orders,
 * ledger rows and media stay intact. Nothing here decides those rules (§4).
 */
export function deleteAccount(password: string): Promise<{ ok: true }> {
  return request<{ ok: true }>('/account', { method: 'DELETE', body: { password } });
}
