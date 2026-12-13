import type { AdminUsersParams, Paginated, User, UserRole } from '../types';
import * as mock from '../mockApi';
import { ApiError } from '../types';
import * as http from './adminUsers';
import { isBackendAuthMode } from './client';

/**
 * Transport selector for the account directory.
 *
 * Mirrors `categoriesTransport`, with one deliberate difference: when the
 * authentication mode is `backend`, a call that has no backend endpoint fails
 * loudly instead of writing into the local mock. Mixing a server identity with
 * mock writes would fabricate accounts that only exist in this browser.
 */
export const adminUsersTransport = {
  list(params: AdminUsersParams = {}): Promise<Paginated<User>> {
    return isBackendAuthMode() ? http.fetchUsers(params) : mock.adminGetUsers(params);
  },

  updateRole(id: string, role: UserRole): Promise<User> {
    return isBackendAuthMode()
      ? http.updateUserRole(id, role)
      : mock.adminUpdateUserRole(id, role);
  },

  toggleBlock(id: string, blocked: boolean): Promise<User> {
    return isBackendAuthMode()
      ? http.setUserBlocked(id, blocked)
      : mock.adminToggleUserBlock(id, blocked);
  },

  updateNote(id: string, note: string): Promise<User> {
    return isBackendAuthMode()
      ? http.updateUserNote(id, note)
      : mock.adminUpdateUserNote(id, note);
  },

  remove(id: string): Promise<void> {
    if (isBackendAuthMode()) {
      return Promise.reject(
        new ApiError(
          501,
          'NOT_IMPLEMENTED',
          'Account deletion is not available against the LUMEX backend yet',
        ),
      );
    }
    return mock.adminDeleteUser(id);
  },

  revokeSessions(id: string): Promise<{ revoked: number }> {
    if (!isBackendAuthMode()) {
      return Promise.reject(
        new ApiError(501, 'NOT_IMPLEMENTED', 'Session revocation is backend-only'),
      );
    }
    return http.revokeUserSessions(id);
  },
};
