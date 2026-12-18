import { useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { computeCouponDiscount } from '../lib/pricing';
import { formatAmd } from '../lib/utils';
import { api } from '../services/apiClient';
import { useCartStore } from '../store/cartStore';
import { useCheckoutStore, type AppliedCoupon } from '../store/checkoutStore';

type CouponRemovalReason =
  | 'invalid'
  | 'expired'
  | 'min_subtotal'
  | 'usage_limit'
  | 'per_user_limit'
  | 'not_started';

type UseCartCouponSyncOptions = {
  subtotal: number;
  productsReady: boolean;
  onAutoRemoved?: (reason: CouponRemovalReason) => void;
};

export function useCartCouponSync({
  subtotal,
  productsReady,
  onAutoRemoved,
}: UseCartCouponSyncOptions): {
  coupon: AppliedCoupon | null;
  discount: number;
} {
  const { t } = useTranslation();
  const coupon = useCheckoutStore((s) => s.coupon);
  const setCoupon = useCheckoutStore((s) => s.setCoupon);
  const clearCoupon = useCheckoutStore((s) => s.clearCoupon);
  const onAutoRemovedRef = useRef(onAutoRemoved);
  onAutoRemovedRef.current = onAutoRemoved;

  const evaluation = useMemo(() => {
    if (!coupon || subtotal <= 0) {
      return { valid: false, discount: 0, reason: 'invalid' as const };
    }
    return computeCouponDiscount(coupon, subtotal);
  }, [coupon, subtotal]);

  // Synchronous discount value derived directly from lib/pricing on every render
  const discount = coupon && evaluation.valid ? evaluation.discount : 0;

  useEffect(() => {
    if (!coupon || !productsReady) return;

    const removeOnceWithToast = (
      reason: CouponRemovalReason,
      minSubtotal?: number,
    ) => {
      // Guard against duplicate toasts when multiple consumers (CartDrawer + CartPage/CheckoutPage) are mounted
      const current = useCheckoutStore.getState().coupon;
      if (!current || current.code !== coupon.code) return;

      clearCoupon();
      onAutoRemovedRef.current?.(reason);

      if (subtotal > 0) {
        if (reason === 'min_subtotal') {
          if (typeof minSubtotal === 'number' && minSubtotal > 0) {
            toast.warning(
              t('cart.coupon.autoRemovedMinSubtotal', {
                code: current.code,
                amount: formatAmd(minSubtotal),
              }),
            );
          } else {
            toast.warning(t('cart.coupon.minSubtotal'));
          }
        } else if (reason === 'usage_limit') {
          toast.warning(t('checkoutExtra.couponLimitReached'));
        } else if (reason === 'per_user_limit') {
          toast.warning(t('checkoutExtra.couponPerUserReached'));
        } else {
          toast.warning(t('toast.couponRejected'));
        }
      }
    };

    if (subtotal <= 0) {
      const current = useCheckoutStore.getState().coupon;
      if (current && current.code === coupon.code) {
        clearCoupon();
      }
      return;
    }

    if (!evaluation.valid) {
      removeOnceWithToast(
        evaluation.reason ?? 'invalid',
        coupon.minSubtotal,
      );
      return;
    }

    if (evaluation.discount !== coupon.discount) {
      setCoupon({ ...coupon, discount: evaluation.discount });
    }

    // Revalidate with server/API (especially to hydrate minSubtotal if restored from older session state
    // or catch admin-side coupon deactivation/expiration).
    let cancelled = false;
    void api
      .validateCoupon(
        coupon.code,
        subtotal,
        undefined,
        // Backend mode derives the eligible subtotal from the real cart lines.
        useCartStore.getState().items.map((i) => ({
          productId: i.productId,
          variantId: i.variantId,
          qty: i.qty,
        })),
      )
      .then((res) => {
        if (cancelled) return;
        const latest = useCheckoutStore.getState().coupon;
        if (!latest || latest.code !== coupon.code) return;

        if (!res.valid || res.discount === undefined) {
          removeOnceWithToast(res.reason ?? 'invalid', res.minSubtotal);
          return;
        }

        if (
          res.discount !== latest.discount ||
          res.minSubtotal !== latest.minSubtotal ||
          res.expiresAt !== latest.expiresAt
        ) {
          setCoupon({
            ...latest,
            discount: res.discount,
            minSubtotal: res.minSubtotal,
            expiresAt: res.expiresAt,
          });
        }
      })
      .catch(() => {
        // ignore transient errors during background revalidation
      });

    return () => {
      cancelled = true;
    };
  }, [
    coupon,
    subtotal,
    productsReady,
    evaluation.valid,
    evaluation.discount,
    evaluation.reason,
    clearCoupon,
    setCoupon,
    t,
  ]);

  return {
    coupon: coupon && evaluation.valid ? coupon : null,
    discount,
  };
}
