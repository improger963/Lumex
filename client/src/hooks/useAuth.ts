import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { invalidateDomain, queryKeys } from '../lib/queryKeys';
import { api } from '../services/apiClient';
import type { RegisterPayload, UpdateProfilePayload } from '../services/types';
import { useAuthStore } from '../store/authStore';
import { useCartStore } from '../store/cartStore';
import { useWishlistStore } from '../store/wishlistStore';

export function useLogin() {
  const setAuth = useAuthStore((s) => s.setAuth);
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ email, password }: { email: string; password: string }) =>
      api.login(email, password),
    onSuccess: ({ user, token, permissions }) => {
      setAuth(user, token, permissions ?? null);
      queryClient.setQueryData(queryKeys.me(), { user, permissions: permissions ?? null });
      useCartStore.getState().mergeGuestCart(user.id);
      // Fold the guest server cart into the account (§07). The local cart stays
      // the editing surface and is re-synced at checkout.
      void api.commerceApi.mergeGuestCart().catch(() => {});
      void useWishlistStore.getState().mergeOnLogin(user.id).catch(() => {});
      void queryClient.invalidateQueries({ queryKey: queryKeys.myOrders() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.myAddresses() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.inAppNotifications() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.customerPricingGroup() });
    },
  });
}

export function useRegister() {
  const setAuth = useAuthStore((s) => s.setAuth);
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: RegisterPayload) => api.register(payload),
    onSuccess: ({ user, token, permissions }) => {
      setAuth(user, token, permissions ?? null);
      queryClient.setQueryData(queryKeys.me(), { user, permissions: permissions ?? null });
      useCartStore.getState().mergeGuestCart(user.id);
      // Fold the guest server cart into the account (§07). The local cart stays
      // the editing surface and is re-synced at checkout.
      void api.commerceApi.mergeGuestCart().catch(() => {});
      void useWishlistStore.getState().mergeOnLogin(user.id).catch(() => {});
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
      void queryClient.cancelQueries();
      queryClient.setQueryData(queryKeys.me(), null);
      queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== 'me' });
    },
  });
}

export function useUpdateProfile() {
  const setAuth = useAuthStore((s) => s.setAuth);
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload: UpdateProfilePayload) => api.updateProfile(payload),
    onSuccess: (updatedUser) => {
      const current = useAuthStore.getState();
      // Backend mode has no token in JS; the identity itself is what updates.
      if (current.user) {
        setAuth(updatedUser, current.token, current.permissions);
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

/** Consumes a reset token; the server revokes all sessions, so clear locally too. */
export function useResetPassword() {
  const queryClient = useQueryClient();
  const clearAuth = useAuthStore((s) => s.logout);
  return useMutation({
    mutationFn: ({ token, password }: { token: string; password: string }) =>
      api.resetPassword(token, password),
    onSuccess: () => {
      clearAuth();
      void queryClient.cancelQueries();
      queryClient.setQueryData(queryKeys.me(), null);
      queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== 'me' });
    },
  });
}

export function useVerifyEmail() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (token: string) => api.verifyEmail(token),
    onSuccess: () => {
      // When the visitor is signed in, the badge must follow immediately.
      void queryClient.invalidateQueries({ queryKey: queryKeys.me() });
      invalidateDomain(queryClient, 'userChanged');
    },
  });
}

export function useResendVerification() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (email: string) => api.resendVerification(email),
    onSuccess: () => {
      invalidateDomain(queryClient, 'outboxChanged');
    },
  });
}

const SESSIONS_KEY = ['account', 'sessions'] as const;

/** Active sessions of the caller. Backend-only; the demo store has no equivalent. */
export function useSessions() {
  return useQuery({
    queryKey: SESSIONS_KEY,
    queryFn: () => api.listSessions(),
    staleTime: 15 * 1000,
  });
}

export function useRevokeSession() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.revokeSession(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: SESSIONS_KEY });
    },
  });
}

/** Signs out of every device, including this one. */
export function useLogoutAll() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.logoutAll(),
    onSuccess: () => {
      void queryClient.cancelQueries();
      queryClient.setQueryData(queryKeys.me(), null);
      queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== 'me' });
    },
  });
}
