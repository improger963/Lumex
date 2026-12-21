import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../services/apiClient';
import { invalidateDomain } from '../../lib/queryKeys';
import { nextPromotionDiscount, type PromotionAction } from '../../lib/promotions';
import {
  saveProductCampaign,
  transitionProductCampaign,
  type CampaignTransition,
} from '../../services/http/promotions';
import {
  ApiError,
  type AdminProduct,
  type ProductDiscount,
  type PromoRule,
} from '../../services/types';

/**
 * Promotion-center mutations.
 *
 * The centre is a presentation + orchestration layer over the engine's own records:
 * a product-level campaign IS a promotion (Backend V5 §12), so it is written through
 * `saveProductCampaign` — one promotion carrying one `product` target per member —
 * and rules go through the promo-rule endpoints. Nothing is written onto a product
 * row: the catalog engine has no discount column and no seam for one, so a `discount`
 * on a product patch used to be validated away and lost while the screen still
 * reported success (BUG-017).
 */

type PromotionMember = Pick<AdminProduct, 'id' | 'discount'> & { version?: number };

export type { PromotionMember };

/** Existing promotion the write should patch, with the version it was read at. */
export type CampaignTarget = { id: string; version?: number };

/**
 * Client intent → the server's named lifecycle verb.
 *
 * `finish` and `restore` have no verb: `TransitionPromotion` deliberately exposes
 * schedule/activate/pause/archive only, so those two stay rule-set edits instead of
 * this screen inventing a state the engine cannot reach.
 */
const ACTION_TRANSITION: Partial<Record<PromotionAction, CampaignTransition>> = {
  activate: 'activate',
  resume: 'activate',
  pause: 'pause',
  archive: 'archive',
};

/** Saves the same campaign terms to every selected product. */
export function useSaveProductPromotion() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      productIds,
      discount,
      campaign,
    }: {
      productIds: string[];
      discount: ProductDiscount;
      campaign?: CampaignTarget;
    }) => {
      if (productIds.length === 0) {
        // A campaign that covers nothing must not resolve as a success: the caller
        // reports the saved result to the administrator.
        throw new ApiError(409, 'PROMOTION_NOT_APPLIED', 'No product was selected');
      }

      return saveProductCampaign({
        productIds,
        discount,
        ...(campaign?.id ? { campaignId: campaign.id } : {}),
        ...(typeof campaign?.version === 'number'
          ? { expectedVersion: campaign.version }
          : {}),
      });
    },
    onSuccess: () => {
      // Same bust as every other promotion write (§34): `pricingChanged` covers the
      // storefront price card and the campaign lists, `discountChanged` the catalog,
      // cart validation and the Discounts worklist.
      invalidateDomain(queryClient, 'pricingChanged');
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
      campaign,
    }: {
      members: PromotionMember[];
      action: PromotionAction;
      campaign?: CampaignTarget;
    }) => {
      const nowMs = Date.now();
      const targets = members.filter((member) => member.discount);

      if (targets.length === 0) {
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

      // Every member shares one campaign, so the intent is applied once — patching
      // per product would replay the same rule set N times.
      const campaignId = campaign?.id ?? targets[0].discount?.campaignId;
      const verb = ACTION_TRANSITION[action];

      if (campaignId && verb) {
        return transitionProductCampaign(
          campaignId,
          verb,
          typeof campaign?.version === 'number' ? campaign.version : undefined,
        );
      }

      // `finish` and `restore` carry terms the state machine has no verb for (an
      // ending window, un-archiving), so they go through the rule-set write, whose
      // refusals surface as errors instead of being approximated here.
      const discount = nextPromotionDiscount(
        targets[0].discount as ProductDiscount,
        action,
        nowMs,
      );

      return saveProductCampaign({
        productIds: targets.map((member) => member.id),
        discount,
        ...(campaignId ? { campaignId } : {}),
        ...(typeof campaign?.version === 'number' ? { expectedVersion: campaign.version } : {}),
      });
    },
    onSuccess: () => {
      invalidateDomain(queryClient, 'pricingChanged');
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
      invalidateDomain(queryClient, 'pricingChanged');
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
