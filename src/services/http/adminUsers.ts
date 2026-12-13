import type { AdminUsersParams, Paginated, User, UserRole } from '../types';
import { toClientUser, type BackendAuthUser } from './auth';
import { request } from './client';

/**
 * Account administration over `/api/v1/admin/users`.
 *
 * The server returns the same `PublicUser` projection as `/auth/me`, so the
 * directory table keeps its `Paginated<User>` contract and only the mapping
 * changes. Mutations never carry a password hash; role and status changes make
 * the server revoke every session of the target.
 */

interface BackendUserPage {
  items: BackendAuthUser[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export async function fetchUsers(params: AdminUsersParams = {}): Promise<Paginated<User>> {
  const page = await request<BackendUserPage>('/admin/users', {
    query: {
      q: params.q,
      role: params.role,
      status: params.status,
      page: params.page,
      pageSize: params.pageSize,
    },
  });
  return { ...page, items: page.items.map(toClientUser) };
}

export async function updateUserRole(id: string, role: UserRole): Promise<User> {
  const user = await request<BackendAuthUser>(`/admin/users/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: { role },
  });
  return toClientUser(user);
}

export async function setUserBlocked(id: string, blocked: boolean): Promise<User> {
  const user = await request<BackendAuthUser>(`/admin/users/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: { status: blocked ? 'blocked' : 'active' },
  });
  return toClientUser(user);
}

export async function updateUserNote(id: string, note: string): Promise<User> {
  const user = await request<BackendAuthUser>(`/admin/users/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    // An empty note clears the column server-side.
    body: { adminNote: note },
  });
  return toClientUser(user);
}

export function revokeUserSessions(id: string): Promise<{ revoked: number }> {
  return request<{ revoked: number }>(
    `/admin/users/${encodeURIComponent(id)}/revoke-sessions`,
    { method: 'POST' },
  );
}
