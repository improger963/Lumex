import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../services/apiClient';
import type { CouponPayload } from '../../services/types';

export function useAdminCoupons() {
  return useQuery({
    queryKey: ['admin', 'coupons'],
    queryFn: () => api.adminGetCoupons(),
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
    onSuccess: () => {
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
