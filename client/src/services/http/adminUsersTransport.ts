import { ApiError, type AdminUsersParams, type Paginated, type User, type UserRole } from '../types';
import * as http from './adminUsers';

/**
 * HTTP transport for the account directory.
 *
 * Every call goes to `/api/v1` and a failing backend call is surfaced UNCHANGED.
 * There is no local fallback: mixing a server identity with browser-only writes
 * would fabricate accounts that exist nowhere else (§6).
 */
export const adminUsersTransport = {
  list(params: AdminUsersParams = {}): Promise<Paginated<User>> {
    return http.fetchUsers(params);
  },

  updateRole(id: string, role: UserRole): Promise<User> {
    return http.updateUserRole(id, role);
  },

  toggleBlock(id: string, blocked: boolean): Promise<User> {
    return http.setUserBlocked(id, blocked);
  },

  updateNote(id: string, note: string): Promise<User> {
    return http.updateUserNote(id, note);
  },

  // The backend has no admin account deletion endpoint (deletion is a
  // customer-initiated flow), so the directory refuses loudly rather than
  // pretending the row was destroyed (§6).
  remove(_id: string): Promise<void> {
    void _id;

    return Promise.reject(
      new ApiError(
        501,
        'NOT_IMPLEMENTED',
        'Account deletion is not available against the LUMEX backend yet',
      ),
    );
  },

  revokeSessions(id: string): Promise<{ revoked: number }> {
    return http.revokeUserSessions(id);
  },
};