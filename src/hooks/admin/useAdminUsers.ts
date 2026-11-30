import { useQuery } from '@tanstack/react-query';
import { api } from '../../services/apiClient';
import type { AdminUsersParams } from '../../services/types';

export function useAdminUsers(params: AdminUsersParams = {}) {
  return useQuery({
    queryKey: ['admin', 'users', params],
    queryFn: () => api.adminGetUsers(params),
  });
}
