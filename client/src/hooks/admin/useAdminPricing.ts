import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../../lib/queryKeys';
import { api } from '../../services/apiClient';
import { invalidateDomain } from '../../lib/queryKeys';
import type { LocalizedString } from '../../services/types';
import type { ProductDiscount } from '../../services/types';
import type {
  PromotionKind,
  PromotionLifecycle,
  PromotionRecord,
} from '../../lib/promotions';
import type {
  BackendCoupon,
  BackendPromotion,
  CouponPayload,
  DailyOfferPayload,
  Paginated,
  PromotionAction,
  PromotionPayload,
  Query,
} from '../../services/http/pricing';

/**
 * V5 §37 — unified commercial administration.
 *
 * These hooks are the ONLY admin data path that talks to the authoritative
 * Backend V5 engine (promotions, daily offers, coupons).
 *
 * Adapters here fold the server `BackendPromotion` into the SAME
 * `PromotionRecord` shape `lib/promotions.ts` already produces for demo
 * campaigns, so the established «Ակցիաներ և զեղչեր» page, its DataTable, tabs
 * and lifecycle filters can render authoritative rows without a redesign —
 * one destination, no duplicate commercial sections (§37).
 */

const SERVER_EFFECTIVE = new Set([
  'draft',
  'scheduled',
  'active',
  'paused',
  'expired',
  'archived',
]);

function toLifecycle(effectiveStatus: string): PromotionLifecycle {
  if (SERVER_EFFECTIVE.has(effectiveStatus)) {
    return effectiveStatus as PromotionLifecycle;
  }
  // Defensive default so an unknown server state never crashes the table.
  return 'draft';
}

/** The dominant target scope of a promotion, for the existing kind column. */
function promotionKind(targets: BackendPromotion['targets']): PromotionKind {
  if (targets.some((t) => t.type === 'product')) return 'product';
  if (targets.some((t) => t.type === 'category')) return 'category';
  return 'brand';
}

/**
 * Best single benefit expressed in the legacy `ProductDiscount` shape so the
 * current columns (`discount.type` / `discount.value` / dates / flags) keep
 * rendering. Money here is AMD major exactly as the demo engine stores it.
 */
function toDisplayDiscount(promo: BackendPromotion): ProductDiscount {
  const b = promo.benefits[0];
  let type: ProductDiscount['type'] = 'percent';
  let value = 0;
  if (b?.percent != null) {
    type = 'percent';
    value = Number(b.percent);
  } else if (b?.amount != null) {
    type = 'fixed';
    value = Number(b.amount);
  } else if (b?.salePrice != null) {
    type = 'fixed';
    value = Number(b.salePrice);
  }
  const effective = toLifecycle(promo.effectiveStatus);
  return {
    type,
    value,
    ...(promo.startsAt ? { startsAt: promo.startsAt } : {}),
    ...(promo.endsAt ? { endsAt: promo.endsAt } : {}),
    active: effective === 'active',
    draft: effective === 'draft',
    archived: effective === 'archived',
    // The promotion's own id, so every screen keys a campaign the same way: the
    // Discounts worklist reports `campaignId` as the promotion id too, and a patch
    // has to address the row the engine can find (BUG-017). `reference` is a label.
    campaignId: promo.id,
  };
}

/**
 * Project one authoritative server promotion onto the unified admin read model.
 * The engine already resolved which products are in scope, so we surface its
 * own `effectiveStatus`/benefit rather than re-deriving anything client-side —
 * the browser never recomputes an authoritative price (§36/§38).
 */
export function toPromotionRecord(promo: BackendPromotion): PromotionRecord {
  const productTargets = promo.targets.filter((t) => t.type === 'product');
  const productIds = productTargets
    .map((t) => (t.id == null ? '' : String(t.id)))
    .filter(Boolean);
  const singleTarget = promo.targets.length === 1 ? promo.targets[0] : undefined;
  const targetId =
    singleTarget && singleTarget.type !== 'product' && singleTarget.id != null
      ? String(singleTarget.id)
      : undefined;
  return {
    id: promo.id,
    kind: promotionKind(promo.targets),
    name: promo.title as LocalizedString,
    discount: toDisplayDiscount(promo),
    ...(targetId ? { targetId } : {}),
    version: promo.version,
    productIds,
    // Empty products array = no per-product preview rows; the table renders a
    // count of the server's own targeted products instead of fabricating prices.
    products: [],
    lifecycle: toLifecycle(promo.effectiveStatus),
    conflictCount: 0,
  };
}

// -----------------------------------------------------------------------------
// Queries (backend-only)
// -----------------------------------------------------------------------------

/** Live server promotions. */
export function useServerPromotions(query: Query = {}) {
  return useQuery<Paginated<BackendPromotion>>({
    queryKey: [...queryKeys.pricing.promotions, query],
    queryFn: () => api.pricingApi.listPromotions(query),
  });
}

/** Live server daily offers. */
export function useServerDailyOffers(query: Query = {}) {
  return useQuery<Paginated<BackendPromotion>>({
    queryKey: [...queryKeys.pricing.dailyOffers, query],
    queryFn: () => api.pricingApi.listDailyOffers(query),
  });
}

/** Live server coupons. */
export function useServerCoupons(query: Query = {}) {
  return useQuery<Paginated<BackendCoupon>>({
    queryKey: [...queryKeys.pricing.coupons, query],
    queryFn: () => api.pricingApi.listCoupons(query),
  });
}

// -----------------------------------------------------------------------------
// Mutations (backend-only) — every success busts the pricing domain (§34)
// -----------------------------------------------------------------------------

function usePricingMutation<TVars, TRes>(
  fn: (vars: TVars) => Promise<TRes>,
  extra?: () => void,
) {
  const queryClient = useQueryClient();
  return useMutation<TRes, unknown, TVars>({
    mutationFn: fn,
    onSuccess: () => {
      invalidateDomain(queryClient, 'pricingChanged');
      invalidateDomain(queryClient, 'discountChanged');
      extra?.();
    },
  });
}

export function useSavePromotion() {
  return usePricingMutation<
    { id?: string; payload: PromotionPayload },
    { promotion: BackendPromotion; created: boolean }
  >(({ id, payload }) =>
    id
      ? api.pricingApi.updatePromotion(id, payload)
      : api.pricingApi.createPromotion(payload),
  );
}

export function usePromotionTransition() {
  return usePricingMutation<
    { id: string; action: PromotionAction; expectedVersion?: number },
    { promotion: BackendPromotion }
  >(({ id, action, expectedVersion }) =>
    api.pricingApi.transitionPromotion(id, action, expectedVersion),
  );
}

export function useDeletePromotion() {
  return usePricingMutation<{ id: string }, { deleted: boolean }>(({ id }) =>
    api.pricingApi.deletePromotion(id),
  );
}

// -----------------------------------------------------------------------------
// Daily offers — flagged unified promotions (§20); same engines, same busts
// -----------------------------------------------------------------------------

export function useSaveDailyOffer() {
  return usePricingMutation<
    { id?: string; payload: DailyOfferPayload },
    { dailyOffer: BackendPromotion; created: boolean }
  >(({ id, payload }) =>
    id
      ? api.pricingApi.updateDailyOffer(id, payload)
      : api.pricingApi.createDailyOffer(payload),
  );
}

export function useDailyOfferTransition() {
  return usePricingMutation<
    { id: string; action: PromotionAction; expectedVersion?: number },
    { dailyOffer: BackendPromotion }
  >(({ id, action, expectedVersion }) =>
    api.pricingApi.transitionDailyOffer(id, action, expectedVersion),
  );
}

export function useDeleteDailyOffer() {
  return usePricingMutation<{ id: string }, { deleted: boolean }>(({ id }) =>
    api.pricingApi.deleteDailyOffer(id),
  );
}

export function useSaveCoupon() {
  return usePricingMutation<
    { id?: string; payload: CouponPayload },
    { coupon: BackendCoupon; created: boolean }
  >(({ id, payload }) =>
    id
      ? api.pricingApi.updateCoupon(id, payload)
      : api.pricingApi.createCoupon(payload),
  );
}

export function useDeleteCoupon() {
  return usePricingMutation<{ id: string }, { deleted: boolean }>(({ id }) =>
    api.pricingApi.deleteCoupon(id),
  );
}
