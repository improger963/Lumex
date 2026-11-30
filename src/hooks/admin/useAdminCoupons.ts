import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../services/apiClient';
import type { Coupon, CouponPayload } from '../../services/types';

export function useAdminCoupons() {
  return useQuery({
    queryKey: ['admin', 'coupons'],
    queryFn: () => api.adminGetCoupons(),
  });
}

export function useAdminCouponUsage() {
  return useQuery({
    queryKey: ['admin', 'coupon-usage'],
    queryFn: () => api.adminGetCouponUsage(),
  });
}

export function useAdminCreateCoupon() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: CouponPayload) => api.adminCreateCoupon(payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'coupons'] });
    },
  });
}

export function useAdminUpdateCoupon() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: string;
      payload: Partial<CouponPayload>;
    }) => api.adminUpdateCoupon(id, payload),
    onMutate: async ({ id, payload }) => {
      await queryClient.cancelQueries({ queryKey: ['admin', 'coupons'] });
      const previous = queryClient.getQueryData<Coupon[]>(['admin', 'coupons']);
      if (previous) {
        queryClient.setQueryData<Coupon[]>(
          ['admin', 'coupons'],
          previous.map((c) => (c.id === id ? { ...c, ...payload } : c)),
        );
      }
      return { previous };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous) {
        queryClient.setQueryData(['admin', 'coupons'], ctx.previous);
      }
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'coupons'] });
    },
  });
}

export function useAdminDeleteCoupon() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.adminDeleteCoupon(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'coupons'] });
    },
  });
}
