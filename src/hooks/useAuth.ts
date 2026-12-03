import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { invalidateDomain, queryKeys } from '../lib/queryKeys';
import { api } from '../services/apiClient';
import type { RegisterPayload, UpdateProfilePayload } from '../services/types';
import { useAuthStore } from '../store/authStore';
import { useCartStore } from '../store/cartStore';
import { useWishlistStore } from '../store/wishlistStore';

export function useMe() {
  const token = useAuthStore((s) => s.token);
  return useQuery({
    queryKey: queryKeys.me(token),
    queryFn: () => api.me(),
    enabled: Boolean(token),
  });
}

export function useLogin() {
  const setAuth = useAuthStore((s) => s.setAuth);
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ email, password }: { email: string; password: string }) =>
      api.login(email, password),
    onSuccess: ({ user, token }) => {
      setAuth(user, token);
      useCartStore.getState().mergeGuestCart(user.id);
      void useWishlistStore.getState().mergeOnLogin(user.id).catch(() => {});
      void queryClient.invalidateQueries({ queryKey: queryKeys.me() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.myOrders() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.myAddresses() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.inAppNotifications() });
    },
  });
}

export function useRegister() {
  const setAuth = useAuthStore((s) => s.setAuth);
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: RegisterPayload) => api.register(payload),
    onSuccess: ({ user, token }) => {
      setAuth(user, token);
      useCartStore.getState().mergeGuestCart(user.id);
      void useWishlistStore.getState().mergeOnLogin(user.id).catch(() => {});
      invalidateDomain(queryClient, 'userChanged');
      void queryClient.invalidateQueries({ queryKey: queryKeys.myOrders() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.myAddresses() });
    },
  });
}

export function useLogout() {
  const clearAuth = useAuthStore((s) => s.logout);
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => api.logout(),
    onSuccess: () => {
      clearAuth();
      queryClient.clear();
    },
  });
}

export function useUpdateProfile() {
  const setAuth = useAuthStore((s) => s.setAuth);
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: UpdateProfilePayload) => api.updateProfile(payload),
    onSuccess: (updatedUser) => {
      const currentToken = useAuthStore.getState().token;
      if (currentToken) {
        setAuth(updatedUser, currentToken);
      }
      invalidateDomain(queryClient, 'userChanged');
      void queryClient.invalidateQueries({ queryKey: queryKeys.myOrders() });
    },
  });
}

export function useChangePassword() {
  return useMutation({
    mutationFn: ({
      currentPassword,
      newPassword,
    }: {
      currentPassword: string;
      newPassword: string;
    }) => api.changePassword(currentPassword, newPassword),
  });
}

export function useRequestPasswordReset() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (email: string) => api.requestPasswordReset(email),
    onSuccess: () => {
      invalidateDomain(queryClient, 'outboxChanged');
    },
  });
}
