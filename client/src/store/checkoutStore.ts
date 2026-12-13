import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';

export type AppliedCoupon = {
  code: string;
  type: 'percent' | 'fixed';
  value: number;
  discount: number;
  minSubtotal?: number;
  expiresAt?: string;
};

type CheckoutState = {
  coupon: AppliedCoupon | null;
  setCoupon: (coupon: AppliedCoupon | null) => void;
  clearCoupon: () => void;
};

export const useCheckoutStore = create<CheckoutState>()(
  persist(
    (set) => ({
      coupon: null,
      setCoupon: (coupon) => set({ coupon }),
      clearCoupon: () => set({ coupon: null }),
    }),
    {
      name: 'lumex_checkout',
      storage: createJSONStorage(() => sessionStorage),
    },
  ),
);
