import type {
  DiscountStatus,
  PricingSummary,
  Product,
  ProductDiscount,
  PromoRule,
  ShippingMethod,
  StoreSettings,
  VolumeTier,
} from '../services/types';
import { DEFAULT_SHIPPING_METHODS, REGIONS } from './constants';

export function roundTo10(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.max(10, Math.round(value / 10) * 10);
}

export function roundToNearest10(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value / 10) * 10;
}

export function computeSellingPrice(
  cost: number,
  markupPercent: number,
): number {
  if (!Number.isFinite(cost) || cost <= 0) return 0;
  if (!Number.isFinite(markupPercent) || markupPercent < 0) return 0;
  return roundTo10(cost * (1 + markupPercent / 100));
}

export function computeMargin(
  price: number,
  cost: number,
): { margin: number; marginPercent: number } {
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(cost)) {
    return { margin: 0, marginPercent: 0 };
  }
  const margin = price - cost;
  const marginPercent = Math.round((margin / price) * 100 * 10) / 10;
  return { margin, marginPercent };
}

export function computeMarkupFromPrice(
  sellingPrice: number,
  cost: number,
): number {
  if (!Number.isFinite(cost) || cost <= 0 || !Number.isFinite(sellingPrice)) {
    return 0;
  }
  return Math.round((sellingPrice / cost - 1) * 100 * 10) / 10;
}

export function getDiscountStatus(
  discount?: ProductDiscount | null,
  nowMs = Date.now(),
): DiscountStatus | null {
  if (!discount) return null;
  // Draft/archived promotions keep their terms but never participate in pricing.
  if (discount.draft || discount.archived) return 'inactive';
  if (!discount.active) return 'inactive';
  if (discount.startsAt) {
    const startMs = Date.parse(discount.startsAt);
    if (Number.isFinite(startMs) && nowMs < startMs) {
      return 'scheduled';
    }
  }
  if (discount.endsAt) {
    const endMs = Date.parse(discount.endsAt);
    if (Number.isFinite(endMs) && nowMs > endMs) {
      return 'expired';
    }
  }
  return 'active';
}

export function isDiscountActiveNow(
  discount?: ProductDiscount | null,
  nowMs = Date.now(),
): boolean {
  return getDiscountStatus(discount, nowMs) === 'active';
}

export function isPromoRuleExpiringSoon(rule: PromoRule, nowMs = Date.now()): boolean {
  const end = rule.discount.endsAt ? Date.parse(rule.discount.endsAt) : NaN;
  return isDiscountActiveNow(rule.discount, nowMs) && end >= nowMs && end <= nowMs + 7 * 86_400_000;
}

export function computeRawDiscountedPrice(
  originalPrice: number,
  discount: Pick<ProductDiscount, 'type' | 'value'>,
): number {
  if (!Number.isFinite(originalPrice) || originalPrice <= 0) return 0;
  if (!Number.isFinite(discount.value)) return originalPrice;
  const raw =
    discount.type === 'percent'
      ? originalPrice - (originalPrice * discount.value) / 100
      : originalPrice - discount.value;
  return roundToNearest10(raw);
}

export function computeDiscountedPrice(
  originalPrice: number,
  discount?: ProductDiscount | null,
  nowMs = Date.now(),
): {
  price: number;
  isDiscountActive: boolean;
  discountPercent: number;
  status: DiscountStatus | null;
} {
  if (!Number.isFinite(originalPrice) || originalPrice <= 0) {
    return {
      price: 0,
      isDiscountActive: false,
      discountPercent: 0,
      status: getDiscountStatus(discount, nowMs),
    };
  }

  const status = getDiscountStatus(discount, nowMs);
  if (!discount || status !== 'active') {
    return {
      price: originalPrice,
      isDiscountActive: false,
      discountPercent: 0,
      status,
    };
  }

  const discounted = computeRawDiscountedPrice(originalPrice, discount);
  if (discounted <= 0 || discounted >= originalPrice) {
    return {
      price: originalPrice,
      isDiscountActive: false,
      discountPercent: 0,
      status,
    };
  }

  const discountPercent = Math.max(
    1,
    Math.round(((originalPrice - discounted) / originalPrice) * 100),
  );
  return {
    price: discounted,
    isDiscountActive: true,
    discountPercent,
    status,
  };
}

export type WholesaleTierGroup = 'wholesale' | 'vip';

export type WholesaleTierInput = {
  group?: WholesaleTierGroup;
  wholesalePercent?: number;
  vipPercent?: number;
  /** Run D: global quantity-based ladder; the highest qualifying minQty wins. */
  volumeTiers?: VolumeTier[];
  /** Run D: aggregate line quantity used to match volume tiers (defaults to 1). */
  qty?: number;
};

export type WholesaleApplied = {
  group: WholesaleTierGroup;
  percent: number;
  baseBeforeTier: number;
  /** Run D: which path produced this price. */
  mode?: 'percent' | 'volume' | 'override';
  /** Run D: the volume-tier minQty that matched (volume mode only). */
  minQty?: number;
};

/**
 * Applies the wholesale/VIP tier on top of an already resolved promotional
 * price. Extracted into its own step so catalog consumers can reuse the exact
 * same rules without recalculating the promotion itself.
 */
export function applyWholesaleTier(params: {
  finalPrice: number;
  baseOriginal: number;
  promoPercent: number;
  wholesalePrice?: number;
  vipPrice?: number;
  tier?: WholesaleTierInput;
}): { price: number; percent: number; applied?: WholesaleApplied } {
  let finalPrice = params.finalPrice;
  let finalPercent = params.promoPercent;
  let wholesaleApplied: WholesaleApplied | undefined;
  const { tier } = params;

  const tierGroup = tier?.group;
  if (tierGroup && finalPrice > 0) {
    const groupPercentRaw =
      tierGroup === 'wholesale' ? tier?.wholesalePercent : tier?.vipPercent;
    const groupPercent =
      typeof groupPercentRaw === 'number' &&
      Number.isFinite(groupPercentRaw) &&
      Number.isInteger(groupPercentRaw) &&
      groupPercentRaw >= 1 &&
      groupPercentRaw <= 100
        ? groupPercentRaw
        : undefined;

    let mode: 'percent' | 'volume' | 'override' | undefined;
    let effectivePercent = groupPercent;
    let matchedMinQty: number | undefined;
    let tiered: number | undefined;

    // 1. Per-SKU absolute override wins over every percentage path.
    const override =
      tierGroup === 'wholesale' ? params.wholesalePrice : params.vipPrice;
    if (
      typeof override === 'number' &&
      Number.isFinite(override) &&
      Number.isInteger(override) &&
      override > 0 &&
      override < finalPrice
    ) {
      const overrideRounded = roundToNearest10(override);
      if (Number.isFinite(overrideRounded) && overrideRounded > 0 && overrideRounded < finalPrice) {
        mode = 'override';
        tiered = overrideRounded;
        effectivePercent = Math.max(
          1,
          Math.round(((finalPrice - overrideRounded) / finalPrice) * 100),
        );
      }
    }

    // 2/3. No override: pick the best volume step and combine as max(group, volume).
    if (mode !== 'override') {
      const qty =
        typeof tier?.qty === 'number' && Number.isFinite(tier.qty)
          ? Math.floor(tier.qty)
          : 1;
      let bestVolume: number | undefined;
      let bestVolumeMinQty: number | undefined;
      for (const step of tier?.volumeTiers ?? []) {
        if (
          step &&
          Number.isInteger(step.minQty) &&
          step.minQty >= 2 &&
          Number.isInteger(step.percent) &&
          step.percent >= 1 &&
          step.percent <= 100 &&
          qty >= step.minQty &&
          (bestVolumeMinQty === undefined || step.minQty > bestVolumeMinQty)
        ) {
          bestVolume = step.percent;
          bestVolumeMinQty = step.minQty;
        }
      }
      if (bestVolume !== undefined) {
        effectivePercent = Math.max(groupPercent ?? 0, bestVolume);
        if (groupPercent === undefined || bestVolume > groupPercent) {
          mode = 'volume';
          matchedMinQty = bestVolumeMinQty;
        } else {
          mode = 'percent';
        }
      } else if (groupPercent !== undefined) {
        mode = 'percent';
      }

      if (
        mode &&
        typeof effectivePercent === 'number' &&
        Number.isInteger(effectivePercent) &&
        effectivePercent >= 1 &&
        effectivePercent <= 100
      ) {
        const percentTiered = roundToNearest10(
          finalPrice * (1 - effectivePercent / 100),
        );
        if (Number.isFinite(percentTiered) && percentTiered > 0 && percentTiered < finalPrice) {
          tiered = percentTiered;
        } else {
          mode = undefined;
        }
      } else {
        mode = undefined;
      }
    }

    if (mode && tiered !== undefined && typeof effectivePercent === 'number') {
      wholesaleApplied = {
        group: tierGroup,
        percent: effectivePercent,
        baseBeforeTier: finalPrice,
        mode,
        ...(matchedMinQty !== undefined ? { minQty: matchedMinQty } : {}),
      };
      finalPrice = tiered;
      if (Number.isFinite(params.baseOriginal) && params.baseOriginal > 0) {
        finalPercent = Math.max(
          1,
          Math.round(((params.baseOriginal - tiered) / params.baseOriginal) * 100),
        );
      }
    }
  }

  return {
    price: finalPrice,
    percent: finalPercent,
    ...(wholesaleApplied ? { applied: wholesaleApplied } : {}),
  };
}

export function resolveProductPricing<
  T extends Pick<
    Product,
    'price' | 'originalPrice' | 'discount' | 'wholesalePrice' | 'vipPrice'
  > & {
    id?: string;
    categoryId?: string;
    brandId?: string;
  },
>(
  product: T,
  nowMs = Date.now(),
  promoRules: PromoRule[] = [],
  tier?: WholesaleTierInput,
): T & {
  discountStatus: DiscountStatus | null;
  discountPercent: number;
  activePromoSource?: 'product' | 'category' | 'brand';
  wholesaleApplied?: WholesaleApplied;
  pricing: PricingSummary;
} {
  const baseOriginal =
    product.originalPrice && product.originalPrice > 0
      ? product.originalPrice
      : product.price;

  let bestPrice = baseOriginal;
  let bestPercent = 0;
  let bestSource: 'product' | 'category' | 'brand' | undefined;
  let bestDiscount: ProductDiscount | undefined;
  let bestPromotionId: string | undefined;
  let resolvedStatus: DiscountStatus | null = product.discount
    ? getDiscountStatus(product.discount, nowMs)
    : null;

  if (product.discount && baseOriginal > 0) {
    const productEval = computeDiscountedPrice(
      baseOriginal,
      product.discount,
      nowMs,
    );
    if (productEval.isDiscountActive && productEval.price < bestPrice) {
      bestPrice = productEval.price;
      bestPercent = productEval.discountPercent;
      bestSource = 'product';
      bestDiscount = product.discount;
      bestPromotionId = product.discount.campaignId ?? product.id;
      resolvedStatus = productEval.status;
    }
  }

  for (const rule of promoRules) {
    const matchesTarget =
      (rule.targetType === 'category' && product.categoryId === rule.targetId) ||
      (rule.targetType === 'brand' && product.brandId === rule.targetId);
    if (!matchesTarget) continue;

    const ruleEval = computeDiscountedPrice(baseOriginal, rule.discount, nowMs);
    if (ruleEval.isDiscountActive && ruleEval.price < bestPrice) {
      bestPrice = ruleEval.price;
      bestPercent = ruleEval.discountPercent;
      bestSource = rule.targetType;
      bestDiscount = rule.discount;
      bestPromotionId = rule.id;
      resolvedStatus = 'active';
    }
  }

  const promoPrice = bestSource
    ? bestPrice
    : product.discount && product.originalPrice
      ? baseOriginal
      : product.price;

  const tierResult = applyWholesaleTier({
    finalPrice: promoPrice,
    baseOriginal,
    promoPercent: bestSource ? bestPercent : 0,
    wholesalePrice: product.wholesalePrice,
    vipPrice: product.vipPrice,
    tier,
  });

  const pricing: PricingSummary = {
    basePrice: baseOriginal,
    effectivePrice: tierResult.price,
    discountAmount: Math.max(0, baseOriginal - tierResult.price),
    discountPercent: tierResult.percent,
    source: bestSource ?? 'none',
    ...(bestPromotionId ? { promotionId: bestPromotionId } : {}),
    ...(bestDiscount?.startsAt ? { startsAt: bestDiscount.startsAt } : {}),
    ...(bestDiscount?.endsAt ? { endsAt: bestDiscount.endsAt } : {}),
    status: bestSource ? 'active' : resolvedStatus,
  };

  const resolved = {
    ...product,
    price: tierResult.price,
    discountStatus: resolvedStatus,
    discountPercent: tierResult.percent,
    ...(tierResult.applied ? { wholesaleApplied: tierResult.applied } : {}),
    pricing,
  };

  if (bestSource) {
    return {
      ...resolved,
      originalPrice: baseOriginal,
      activePromoSource: bestSource,
    };
  }

  return resolved;
}

function evaluateLiveStatus(
  status: DiscountStatus | null | undefined,
  startsAt: string | undefined,
  endsAt: string | undefined,
  nowMs: number,
): DiscountStatus | null {
  if (!status) return null;
  if (status === 'inactive' || status === 'expired') return status;
  if (startsAt) {
    const startMs = Date.parse(startsAt);
    if (Number.isFinite(startMs) && nowMs < startMs) return 'scheduled';
  }
  if (endsAt) {
    const endMs = Date.parse(endsAt);
    if (Number.isFinite(endMs) && nowMs > endMs) return 'expired';
  }
  return 'active';
}

/**
 * Resolves display pricing for products returned by the API. The API response is
 * already priced by the engine (`price` = effective price, `originalPrice` = base
 * price, `pricing` = the typed summary), so the client must never recalculate
 * the promotion itself — it only re-evaluates the time window (expiry, start)
 * and applies the customer's wholesale tier on top, exactly like the server does.
 */
export function resolveCatalogPricing<
  T extends Pick<Product, 'price' | 'originalPrice' | 'wholesalePrice' | 'vipPrice'> & {
    pricing?: PricingSummary;
  },
>(
  product: T,
  nowMs = Date.now(),
  tier?: WholesaleTierInput,
): T & {
  price: number;
  discountStatus: DiscountStatus | null;
  discountPercent: number;
  activePromoSource?: 'product' | 'category' | 'brand';
  wholesaleApplied?: WholesaleApplied;
  pricing: PricingSummary;
} {
  const summary = product.pricing;

  let basePrice: number;
  let status: DiscountStatus | null;
  let promoActive = false;
  let promoPrice = 0;
  let promoPercent = 0;
  let promoSource: 'product' | 'category' | 'brand' | undefined;

  if (summary && summary.basePrice > 0) {
    basePrice = summary.basePrice;
    status = evaluateLiveStatus(
      // `none` is the engine saying nothing priced this line, which is the same
      // absence the demo path records as a null status.
      summary.status === 'none' ? null : summary.status,
      summary.startsAt,
      summary.endsAt,
      nowMs,
    );
    promoActive =
      status === 'active' &&
      summary.source !== 'none' &&
      summary.effectivePrice > 0 &&
      summary.effectivePrice < basePrice;
    if (promoActive && summary.source !== 'none') {
      promoPrice = summary.effectivePrice;
      promoPercent =
        summary.discountPercent > 0
          ? summary.discountPercent
          : Math.max(1, Math.round(((basePrice - promoPrice) / basePrice) * 100));
      promoSource = summary.source;
    }
  } else {
    // Legacy response without a summary: trust the already-resolved API price.
    const apiPrice = product.price;
    const apiOriginal =
      product.originalPrice && product.originalPrice > apiPrice
        ? product.originalPrice
        : 0;
    basePrice = apiOriginal || apiPrice;
    status = apiOriginal > 0 && apiPrice > 0 && apiPrice < basePrice ? 'active' : null;
    if (status === 'active') {
      promoActive = true;
      promoPrice = apiPrice;
      promoPercent = Math.max(1, Math.round(((basePrice - apiPrice) / basePrice) * 100));
    }
  }

  const effectivePrice = promoActive ? promoPrice : basePrice;

  const tierResult = applyWholesaleTier({
    finalPrice: effectivePrice,
    baseOriginal: basePrice,
    promoPercent: promoActive ? promoPercent : 0,
    wholesalePrice: product.wholesalePrice,
    vipPrice: product.vipPrice,
    tier,
  });

  const finalStatus: DiscountStatus | null = promoActive
    ? 'active'
    : status === 'active'
      ? null
      : status;

  const pricing: PricingSummary = {
    basePrice,
    effectivePrice: tierResult.price,
    discountAmount: Math.max(0, basePrice - tierResult.price),
    discountPercent: tierResult.percent,
    source: promoSource ?? 'none',
    ...(summary?.promotionId ? { promotionId: summary.promotionId } : {}),
    ...(summary?.startsAt ? { startsAt: summary.startsAt } : {}),
    ...(summary?.endsAt ? { endsAt: summary.endsAt } : {}),
    status: finalStatus,
  };

  return {
    ...product,
    price: tierResult.price,
    discountStatus: finalStatus,
    discountPercent: tierResult.percent,
    ...(promoSource ? { activePromoSource: promoSource } : {}),
    ...(tierResult.applied ? { wholesaleApplied: tierResult.applied } : {}),
    pricing,
  };
}

export type CouponEvaluationInput = {
  type: 'percent' | 'fixed';
  value: number;
  active?: boolean;
  startsAt?: string;
  expiresAt?: string;
  minSubtotal?: number;
  usageLimit?: number;
  usedCount?: number;
  perUserLimit?: number;
  userUsedCount?: number;
};

export type CouponEvaluationResult = {
  valid: boolean;
  discount: number;
  reason?:
    | 'invalid'
    | 'not_started'
    | 'expired'
    | 'min_subtotal'
    | 'usage_limit'
    | 'per_user_limit';
};

export function computeCouponDiscount(
  coupon: CouponEvaluationInput | null | undefined,
  subtotal: number,
  nowMs = Date.now(),
): CouponEvaluationResult {
  if (!coupon || coupon.active === false) {
    return { valid: false, discount: 0, reason: 'invalid' };
  }
  if (coupon.startsAt) {
    const startsMs = Date.parse(coupon.startsAt);
    if (Number.isFinite(startsMs) && startsMs > nowMs) {
      return { valid: false, discount: 0, reason: 'not_started' };
    }
  }
  if (coupon.expiresAt) {
    const expiresMs = Date.parse(coupon.expiresAt);
    if (Number.isFinite(expiresMs) && expiresMs <= nowMs) {
      return { valid: false, discount: 0, reason: 'expired' };
    }
  }
  if (
    typeof coupon.usageLimit === 'number' &&
    coupon.usageLimit > 0 &&
    (coupon.usedCount ?? 0) >= coupon.usageLimit
  ) {
    return { valid: false, discount: 0, reason: 'usage_limit' };
  }
  if (
    typeof coupon.perUserLimit === 'number' &&
    coupon.perUserLimit > 0 &&
    (coupon.userUsedCount ?? 0) >= coupon.perUserLimit
  ) {
    return { valid: false, discount: 0, reason: 'per_user_limit' };
  }
  if (
    typeof coupon.minSubtotal === 'number' &&
    coupon.minSubtotal > 0 &&
    subtotal < coupon.minSubtotal
  ) {
    return { valid: false, discount: 0, reason: 'min_subtotal' };
  }
  if (!Number.isFinite(subtotal) || subtotal <= 0) {
    return { valid: true, discount: 0 };
  }
  const raw =
    coupon.type === 'percent'
      ? Math.round((subtotal * coupon.value) / 100)
      : Math.min(subtotal, coupon.value);
  return {
    valid: true,
    discount: Math.max(0, Math.min(subtotal, raw)),
  };
}

export function calculateShippingCost(params: {
  method: ShippingMethod;
  regionId: string;
  subtotal: number;
  settings?: Partial<StoreSettings> | null;
}): { cost: number; freeAbove?: number } {
  const { method, regionId, subtotal, settings } = params;
  if (method === 'pickup') {
    return { cost: 0 };
  }

  const regions = settings?.regions ?? REGIONS;
  const regionObj = regions.find((r) => r.id === regionId);
  const methodConfigs = settings?.shippingMethods ?? DEFAULT_SHIPPING_METHODS;

  const effectiveMethodId =
    method === 'courier'
      ? regionId === 'yerevan'
        ? 'yerevan_courier'
        : 'regions_courier'
      : method;
  const methodCfg = methodConfigs.find((m) => m.id === effectiveMethodId);

  if (settings?.regions && regionId && (!regionObj || regionObj.enabled === false)) {
    return { cost: 0, freeAbove: 0 };
  }

  const legacy = regionObj?.legacyTariffs?.[effectiveMethodId];
  const freeThreshold =
    legacy?.freeAbove ?? regionObj?.freeAbove ??
    methodCfg?.freeAbove ??
    settings?.freeShippingThreshold ??
    (regionId === 'yerevan' ? 50000 : undefined);

  if (freeThreshold && freeThreshold > 0 && subtotal >= freeThreshold) {
    return { cost: 0, freeAbove: freeThreshold };
  }

  const baseCost = legacy?.shippingCost ?? regionObj?.shippingCost ?? methodCfg?.cost ?? 2500;
  return { cost: baseCost, freeAbove: freeThreshold };
}

/**
 * Extracts VAT included inside a VAT-inclusive Armenian total price (default 20% VAT).
 */
export function computeIncludedVat(totalAmount: number, vatRate = 20): number {
  if (!Number.isFinite(totalAmount) || totalAmount <= 0 || vatRate <= 0) {
    return 0;
  }
  return Math.round((totalAmount * vatRate) / (100 + vatRate));
}

export function computeFreeShippingProgress(
  subtotal: number,
  threshold = 50000,
): {
  threshold: number;
  remaining: number;
  percent: number;
  qualified: boolean;
} {
  if (!Number.isFinite(threshold) || threshold <= 0) {
    return { threshold: 0, remaining: 0, percent: 100, qualified: true };
  }
  const safeSubtotal = Math.max(0, subtotal);
  const remaining = Math.max(0, threshold - safeSubtotal);
  const percent = Math.min(100, Math.round((safeSubtotal / threshold) * 100));
  return {
    threshold,
    remaining,
    percent,
    qualified: remaining === 0 && safeSubtotal > 0,
  };
}
