import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../services/apiClient';
import { invalidateDomain } from '../../lib/queryKeys';
import { nextPromotionDiscount, type PromotionAction } from '../../lib/promotions';
import {
  ApiError,
  type AdminProduct,
  type ProductDiscount,
  type PromoRule,
} from '../../services/types';

/**
 * Promotion-center mutations.
 *
 * The centre is a presentation + orchestration layer over the existing records:
 * product-level campaigns are written per product through `adminUpdateProduct`
 * (which keeps originalPrice, versioning, validation and audit intact), rules go
 * through the existing promo-rule endpoints, and every success invalidates the
 * established domain maps so storefront, cart and admin stay in sync.
 */

type PromotionMember = Pick<AdminProduct, 'id' | 'discount'> & { version?: number };

export type { PromotionMember };

/** Saves the same campaign terms to every selected product. */
export function useSaveProductPromotion() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      members,
      discount,
    }: {
      members: { id: string; version?: number }[];
      discount: ProductDiscount;
    }) => {
      for (const member of members) {
        await api.adminUpdateProduct(member.id, {
          discount,
          ...(typeof member.version === 'number'
            ? { expectedVersion: member.version }
            : {}),
        });
      }
    },
    onSuccess: () => {
      invalidateDomain(queryClient, 'discountChanged');
    },
  });
}

/** Applies a lifecycle action (pause/resume/finish/archive/restore) to a campaign. */
export function usePromotionAction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      members,
      action,
    }: {
      members: PromotionMember[];
      action: PromotionAction;
    }) => {
      const nowMs = Date.now();
      let applied = 0;
      for (const member of members) {
        if (!member.discount) continue;
        await api.adminUpdateProduct(member.id, {
          discount: nextPromotionDiscount(member.discount, action, nowMs),
          ...(typeof member.version === 'number'
            ? { expectedVersion: member.version }
            : {}),
        });
        applied += 1;
      }
      if (applied === 0) {
        // A lifecycle action that touched nothing must not resolve as a success:
        // the caller reports the outcome to the administrator, and the product
        // list can legitimately be empty while it is refetching. 4xx so the
        // global handler treats it as an expected client error, not a network
        // failure.
        throw new ApiError(
          409,
          'PROMOTION_NOT_APPLIED',
          'No product of this campaign could be updated',
        );
      }
      return applied;
    },
    onSuccess: () => {
      invalidateDomain(queryClient, 'discountChanged');
    },
  });
}

/** Removes the product-level discount entirely (explicit administrator action). */
export function useRemoveProductPromotion() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (productIds: string[]) => api.adminBulkDeleteDiscount(productIds),
    onSuccess: () => {
      invalidateDomain(queryClient, 'discountChanged');
    },
  });
}

/** Applies a lifecycle action to a category/brand rule. */
export function usePromotionRuleAction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      rule,
      action,
    }: {
      rule: Pick<PromoRule, 'id' | 'discount'>;
      action: PromotionAction;
    }) => {
      await api.adminUpdatePromoRule(rule.id, {
        discount: nextPromotionDiscount(rule.discount, action),
      });
    },
    onSuccess: (_res, vars) => {
      invalidateDomain(queryClient, 'promoRuleChanged', { entityId: vars.rule.id });
    },
  });
}

/** Deletes a category/brand rule (explicit administrator action). */
export function useDeletePromotionRule() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (ruleId: string) => api.adminDeletePromoRule(ruleId),
    onSuccess: (_res, ruleId) => {
      invalidateDomain(queryClient, 'promoRuleChanged', { entityId: ruleId });
    },
  });
}
