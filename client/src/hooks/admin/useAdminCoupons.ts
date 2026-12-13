import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { invalidateDomain, queryKeys } from '../../lib/queryKeys';
import { api } from '../../services/apiClient';
import type { Coupon, CouponPayload } from '../../services/types';

export function useAdminCoupons() {
  return useQuery({
    queryKey: queryKeys.admin.coupons,
    queryFn: () => api.adminGetCoupons(),
  });
}

export function useAdminCouponUsage() {
  return useQuery({
    queryKey: queryKeys.admin.couponUsage,
    queryFn: () => api.adminGetCouponUsage(),
  });
}

export function useAdminCreateCoupon() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: CouponPayload) => api.adminCreateCoupon(payload),
    onSuccess: () => {
      invalidateDomain(queryClient, 'couponChanged');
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
      await queryClient.cancelQueries({ queryKey: queryKeys.admin.coupons });
      const previous = queryClient.getQueryData<Coupon[]>(
        queryKeys.admin.coupons,
      );
      if (previous) {
        queryClient.setQueryData<Coupon[]>(
          queryKeys.admin.coupons,
          previous.map((c) => (c.id === id ? { ...c, ...payload } : c)),
        );
      }
      return { previous };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous) {
        queryClient.setQueryData(queryKeys.admin.coupons, ctx.previous);
      }
    },
    onSuccess: (_data, vars) => {
      invalidateDomain(queryClient, 'couponChanged', { entityId: vars.id });
    },
  });
}

export function useAdminDeleteCoupon() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.adminDeleteCoupon(id),
    onSuccess: (_res, id) => {
      invalidateDomain(queryClient, 'couponChanged', { entityId: id });
    },
  });
}
