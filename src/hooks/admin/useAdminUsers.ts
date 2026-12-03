import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { api } from '../../services/apiClient';
import type { AdminUsersParams, UserRole } from '../../services/types';

export function useAdminUsers(params: AdminUsersParams = {}) {
  return useQuery({
    queryKey: ['admin', 'users', params],
    queryFn: () => api.adminGetUsers(params),
    placeholderData: keepPreviousData,
  });
}

export function useAdminUserOrderCounts() {
  return useQuery({
    queryKey: ['admin', 'user-order-counts'],
    queryFn: () => api.adminGetUserOrderCounts(),
  });
}

export function useAdminUserOrderStats() {
  return useQuery({
    queryKey: ['admin', 'user-order-stats'],
    queryFn: () => api.adminGetUserOrderStats(),
  });
}

export function useAdminUpdateUserRole() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, role }: { id: string; role: UserRole }) =>
      api.adminUpdateUserRole(id, role),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
    },
  });
}

export function useAdminToggleUserBlock() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, blocked }: { id: string; blocked: boolean }) =>
      api.adminToggleUserBlock(id, blocked),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
    },
  });
}

export function useAdminDeleteUser() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.adminDeleteUser(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'stats'] });
    },
  });
}
