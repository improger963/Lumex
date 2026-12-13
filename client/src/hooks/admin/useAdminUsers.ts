import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { invalidateDomain, queryKeys } from '../../lib/queryKeys';
import { api } from '../../services/apiClient';
import type { AdminUsersParams, UserRole } from '../../services/types';

export function useAdminUsers(params: AdminUsersParams = {}) {
  return useQuery({
    queryKey: queryKeys.admin.usersList(params),
    queryFn: () => api.adminGetUsers(params),
    placeholderData: keepPreviousData,
  });
}

export function useAdminUserOrderCounts() {
  return useQuery({
    queryKey: queryKeys.admin.userOrderCounts,
    queryFn: () => api.adminGetUserOrderCounts(),
  });
}

export function useAdminUserOrderStats() {
  return useQuery({
    queryKey: queryKeys.admin.userOrderStats,
    queryFn: () => api.adminGetUserOrderStats(),
  });
}

export function useAdminUpdateUserRole() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, role }: { id: string; role: UserRole }) =>
      api.adminUpdateUserRole(id, role),
    onSuccess: (_res, vars) => {
      invalidateDomain(queryClient, 'userChanged', { entityId: vars.id });
    },
  });
}

export function useAdminToggleUserBlock() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, blocked }: { id: string; blocked: boolean }) =>
      api.adminToggleUserBlock(id, blocked),
    onSuccess: (_res, vars) => {
      invalidateDomain(queryClient, 'userChanged', { entityId: vars.id });
    },
  });
}

export function useAdminUpdateUserNote() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, note }: { id: string; note: string }) =>
      api.adminUpdateUserNote(id, note),
    onSuccess: (_res, vars) => {
      invalidateDomain(queryClient, 'userChanged', { entityId: vars.id });
    },
  });
}

export function useAdminDeleteUser() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.adminDeleteUser(id),
    onSuccess: (_res, id) => {
      invalidateDomain(queryClient, 'userChanged', { entityId: id });
    },
  });
}
