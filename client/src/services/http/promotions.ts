import type {
  BackendCoupon,
  BackendPromotion,
  CouponPayload as WireCouponPayload,
  PromotionPayload,
  Query as PricingQuery,
} from './pricing';
import type { BackendProduct } from './catalog';
import type {
  AdminDiscountsParams,
  AdminProduct,
  Coupon,
  CouponPayload,
  DiscountStatus,
  Paginated,
  PricingSummary,
  ProductDiscount,
  PromoRule,
  PromoRulePayload,
} from '../types';
import { request, requestAllPages } from './client';
import { toAdminProduct } from './catalog';
import { ApiError } from '../types';
import {
  createCoupon,
  createPromotion,
  deleteCoupon,
  deletePromotion,
  transitionPromotion,
  updateCoupon,
  updatePromotion,
} from './pricing';

/**
 * Promo-rule and coupon projection over the unified promotion engine.
 *
 * The V1 client kept two separate discount concepts: a per-product `discount` blob
 * and a `promoRules` collection scoped to a category or a brand. Laravel folded both
 * into `promotions` with typed target/benefit rows (Backend V5 §12–§17), so this
 * module is a pure read/write projection — it never decides what a discount is worth.
 *
 * Mapping rules:
 *   - a promo rule is a promotion whose only non-excluded target is ONE category or
 *     brand, carrying a line-level benefit (`percent` / `fixed`);
 *   - the legacy `active` flag is operator intent, so it maps to the promotion
 *     `status` (active ⇄ paused). No window arithmetic happens here — the server
 *     already publishes `effectiveStatus` for that (§17);
 *   - `PromotionResource` returns benefit amounts already converted to major units,
 *     which is the unit the client contract uses. Nothing is recomputed (§4).
 *
 * Promotions built for another shape (cart-level subtotal reduction, free shipping,
 * multiple targets, daily offers) are deliberately NOT presented as promo rules: the
 * Promo Rules screen would otherwise show a rule that does not exist.
 */

const RULE_TARGET_TYPES = ['category', 'brand'] as const;
const LINE_BENEFITS = ['percent', 'fixed'] as const;

/** Reads the rule shape out of a promotion, or null when it is not a promo rule. */
function ruleFromPromotion(promo: BackendPromotion): PromoRule | null {
  if (promo.isDailyOffer) return null;

  const targets = (promo.targets ?? []).filter((t) => !t.exclude);
  if (targets.length !== 1) return null;

  const target = targets[0];
  if (
    !RULE_TARGET_TYPES.includes(target.type as (typeof RULE_TARGET_TYPES)[number]) ||
    target.id === null ||
    target.id === undefined
  ) {
    return null;
  }

  const benefit = (promo.benefits ?? []).find((b) =>
    LINE_BENEFITS.includes(b.type as (typeof LINE_BENEFITS)[number]),
  );
  if (!benefit) return null;

  const discount: ProductDiscount = {
    type: benefit.type === 'percent' ? 'percent' : 'fixed',
    value: benefit.type === 'percent' ? Number(benefit.percent ?? 0) : Number(benefit.amount ?? 0),
    active: promo.status === 'active' || promo.status === 'scheduled',
    draft: promo.status === 'draft',
    archived: promo.status === 'archived',
    campaignId: promo.id,
    name: promo.title as ProductDiscount['name'],
  };
  if (promo.startsAt) discount.startsAt = promo.startsAt;
  if (promo.endsAt) discount.endsAt = promo.endsAt;

  return {
    id: promo.id,
    targetType: target.type as PromoRule['targetType'],
    targetId: String(target.id),
    discount,
    version: promo.version,
    createdAt: promo.createdAt ?? '',
    updatedAt: promo.updatedAt ?? '',
  };
}

/**
 * Stored discount terms → the promotion fields that persist them.
 *
 * One mapping for both write shapes (category/brand rules and product campaigns) so
 * a benefit or lifecycle flag can never mean two things. `status` carries operator
 * intent only — window arithmetic stays on the server (§17). An archived campaign
 * is deliberately still mapped here: the server refuses to archive through a field
 * edit (ALREADY_ARCHIVED), and that refusal must surface rather than be pre-empted.
 */
function applyDiscountTerms(body: PromotionPayload, discount: ProductDiscount): void {
  body.status = discount.archived
    ? 'archived'
    : discount.draft
      ? 'draft'
      : discount.active
        ? 'active'
        : 'paused';
  body.benefits =
    discount.type === 'percent'
      ? [{ type: 'percent', percent: Number(discount.value) }]
      : [{ type: 'fixed', amount: Number(discount.value) }];
  if (discount.name) body.title = discount.name;
  body.startsAt = discount.startsAt ?? null;
  body.endsAt = discount.endsAt ?? null;
}

/**
 * Client rule → the promotion payload the server persists.
 *
 * Keys the caller did not send are omitted, never defaulted: the row toggle on the
 * promo-rule screen patches only `discount`, and inventing an empty `targets` array
 * would re-point the campaign at nothing. `expectedVersion` rides through so the
 * server's optimistic-concurrency refusal (409) reaches the form.
 */
function toPromotionPayload(payload: Partial<PromoRulePayload>): PromotionPayload {
  const body: PromotionPayload = {};

  if (payload.targetType && payload.targetId) {
    body.targets = [{ type: payload.targetType, id: payload.targetId }];
  }

  if (payload.discount) applyDiscountTerms(body, payload.discount);

  if (payload.expectedVersion !== undefined) {
    body.expectedVersion = Number(payload.expectedVersion);
  }

  return body;
}

export async function fetchPromoRules(): Promise<PromoRule[]> {
  const page = await requestAllPages<BackendPromotion>('/admin/pricing/promotions', { pageSize: 1000 });
  return (page.items ?? [])
    .map(ruleFromPromotion)
    .filter((rule): rule is PromoRule => rule !== null);
}

export async function createPromoRule(payload: PromoRulePayload): Promise<PromoRule> {
  const res = await createPromotion(toPromotionPayload(payload));
  const rule = ruleFromPromotion(res.promotion);
  if (!rule) throw new Error('The server stored a rule this screen cannot represent');
  return rule;
}

export async function updatePromoRule(
  id: string,
  payload: Partial<PromoRulePayload>,
): Promise<PromoRule> {
  const res = await updatePromotion(id, toPromotionPayload(payload));
  const rule = ruleFromPromotion(res.promotion);
  if (!rule) throw new Error('The server stored a rule this screen cannot represent');
  return rule;
}

export function deletePromoRule(id: string): Promise<void> {
  return deletePromotion(id).then(() => undefined);
}

/**
 * Lifecycle-only move kept for the campaign centre: pausing or activating an existing
 * promotion through the transition endpoint leaves its rule set untouched, which is
 * what `TransitionPromotion` records as operator intent (§17).
 */
export function setPromoRuleActive(id: string, active: boolean): Promise<void> {
  return transitionPromotion(id, active ? 'activate' : 'pause').then(() => undefined);
}

/* ---------------------------- product campaigns --------------------------- */

export type ProductCampaignInput = {
  /** Products the campaign covers — one promotion carries every member. */
  productIds: string[];
  discount: ProductDiscount;
  /** Server promotion to patch; absent means a new campaign is created. */
  campaignId?: string;
  /** Promotion version (not the product version) for optimistic concurrency. */
  expectedVersion?: number;
};

export type ProductCampaignSaveResult = {
  campaignId: string;
  created: boolean;
  /** Stored status, exactly as the server recorded it. */
  status: string;
  /** Window-derived state the caller reports to the operator (§17). */
  effectiveStatus: string;
  /** Products the saved campaign really targets. */
  productIds: string[];
  /** Benefit the server stored, so the caller never echoes its own input. */
  benefit: { type: string; value: number } | null;
};

/**
 * Project the campaign the server just answered with.
 *
 * Everything the caller reports to the operator comes out of this row: the stored
 * status, the window-derived state (§17), the members that are really targeted and the
 * benefit that is really stored. `requested` is only a fallback for a response whose
 * relations were not rendered, so a missing read can never turn into an invented price.
 */
function campaignResult(
  saved: BackendPromotion,
  created: boolean,
  requested: string[],
): ProductCampaignSaveResult {
  const targeted = (saved.targets ?? [])
    .filter((t) => !t.exclude && t.type === 'product' && t.id != null)
    .map((t) => String(t.id));
  const line = (saved.benefits ?? []).find((b) => b.type === 'percent' || b.type === 'fixed');

  return {
    campaignId: saved.id,
    created,
    status: saved.status ?? 'draft',
    effectiveStatus: saved.effectiveStatus ?? saved.status ?? 'draft',
    productIds: targeted.length > 0 ? targeted : requested,
    benefit: line
      ? {
          type: line.type,
          value: line.type === 'percent' ? Number(line.percent ?? 0) : Number(line.amount ?? 0),
        }
      : null,
  };
}

/**
 * Save a product-level campaign through the promotion engine.
 *
 * A product discount IS a promotion whose non-exclusion targets include that product
 * (see AdminProductDiscountController) — there is no `products.discount` column, and
 * the catalog write path has no seam for one, so sending `discount` on a product patch
 * used to be accepted and silently dropped: the editor reported success while nothing
 * was stored (BUG-017). This is the only product-discount writer.
 *
 * `UpsertPromotion` replaces the whole rule set, so `targets` and `benefits` are always
 * sent together; the response is read back from the server's own projection rather than
 * from the input, so the caller can state what actually exists.
 */
export async function saveProductCampaign(
  input: ProductCampaignInput,
): Promise<ProductCampaignSaveResult> {
  const productIds = Array.from(new Set(input.productIds.filter(Boolean)));

  if (productIds.length === 0) {
    // An empty target list would delete every target from an existing campaign.
    throw new ApiError(422, 'TARGET_REQUIRED', 'A product campaign needs at least one product');
  }

  const body: PromotionPayload = {
    targets: productIds.map((id) => ({ type: 'product', id })),
  };
  applyDiscountTerms(body, input.discount);

  if (typeof input.expectedVersion === 'number') {
    body.expectedVersion = input.expectedVersion;
  }

  const res = input.campaignId
    ? await updatePromotion(input.campaignId, body)
    : await createPromotion(body);

  return campaignResult(res.promotion, Boolean(res.created), productIds);
}

/** Lifecycle verbs the server state machine accepts (§17). */
export type CampaignTransition = 'schedule' | 'activate' | 'pause' | 'archive';

/**
 * Move a campaign through `TransitionPromotion` instead of rewriting its rule set.
 *
 * The state machine validates the prerequisites of each verb (a campaign with no
 * window cannot be activated) and writes the lifecycle audit row; a status carried on
 * a field edit skips both, so lifecycle intents belong here (BUG-017).
 */
export async function transitionProductCampaign(
  campaignId: string,
  action: CampaignTransition,
  expectedVersion?: number,
): Promise<ProductCampaignSaveResult> {
  const res = await transitionPromotion(campaignId, action, expectedVersion);

  return campaignResult(res.promotion, false, []);
}

/* --------------------------------- coupons -------------------------------- */

/** Legacy V1 admin coupon projection over the server's coupon resource. */
export function toClientCoupon(c: BackendCoupon): Coupon {
  return {
    id: c.id,
    code: c.code,
    // Promotion/free-shipping coupons carry no legacy type; the coupon editor
    // shows them via the pricing surface, so the legacy list renders them as
    // fixed-0 rather than inventing a benefit shape.
    type: c.type === 'percent' ? 'percent' : 'fixed',
    value: c.value ?? 0,
    active: c.active,
    startsAt: c.startsAt ?? undefined,
    expiresAt: c.expiresAt ?? undefined,
    minSubtotal: c.minSubtotal ?? undefined,
    usageLimit: c.usageLimit ?? undefined,
    perUserLimit: c.perUserLimit ?? undefined,
    usedCount: c.usedCount,
    version: c.version,
  };
}

/** The legacy editor only writes a plain percent/fixed coupon. */
export function toWireCoupon(payload: CouponPayload): WireCouponPayload {
  const body: WireCouponPayload = {
    code: payload.code.trim().toUpperCase(),
    benefitType: payload.type,
    active: payload.active,
  };
  if (payload.type === 'percent') body.percent = Math.round(Number(payload.value));
  else body.amount = Number(payload.value);
  if (payload.startsAt) body.startsAt = payload.startsAt;
  if (payload.expiresAt) body.expiresAt = payload.expiresAt;
  if (payload.minSubtotal !== undefined) body.minSubtotal = Number(payload.minSubtotal);
  if (payload.usageLimit !== undefined) body.usageLimit = Number(payload.usageLimit);
  if (payload.perUserLimit !== undefined) body.perUserLimit = Number(payload.perUserLimit);
  if (payload.expectedVersion !== undefined) body.expectedVersion = Number(payload.expectedVersion);

  return body;
}

export function createCouponLegacy(payload: CouponPayload): Promise<Coupon> {
  return createCoupon(toWireCoupon(payload)).then((res) => toClientCoupon(res.coupon));
}

export function updateCouponLegacy(
  id: string,
  payload: Partial<CouponPayload>,
): Promise<Coupon> {
  const body = toWireCoupon(payload as CouponPayload);
  // A patch never re-derives the code; the server keeps the stored one.
  delete body.code;
  delete body.benefitType;
  if (payload.type === 'percent') delete body.amount;
  if (payload.type === 'fixed') delete body.percent;

  return updateCoupon(id, body).then((res) => toClientCoupon(res.coupon));
}

export function deleteCouponLegacy(id: string): Promise<void> {
  return deleteCoupon(id).then(() => undefined);
}

/* ------------------------- product discount worklist ------------------------ */

/**
 * `GET /admin/pricing/product-discounts` returns the admin product projection with
 * the engine's discount block merged on top: `discount`, `discountStatus` and the
 * `pricing` explanation chain, plus `price`/`originalPrice`/`discountPercent` already
 * resolved server-side.
 */
type DiscountRow = BackendProduct & {
  discount?: ProductDiscount;
  discountStatus?: DiscountStatus | null;
  discountPercent?: number;
  originalPrice?: number;
  activePromoSource?: string | null;
  pricing?: {
    basePrice: number;
    effectivePrice: number;
    discountAmount: number;
    discountPercent: number;
    source: string;
    status: string;
    promotionId?: string | null;
    startsAt?: string | null;
    endsAt?: string | null;
  };
};

/** Only a campaign can be an "active promo source"; a price list is not a promotion. */
const PROMO_SOURCES = ['product', 'category', 'brand'] as const;
const PRICING_STATUSES = ['active', 'scheduled', 'expired', 'inactive', 'none'] as const;

function pricingSummary(row: DiscountRow): PricingSummary | undefined {
  const from = row.pricing;
  if (!from) return undefined;

  const summary: PricingSummary = {
    basePrice: from.basePrice,
    effectivePrice: from.effectivePrice,
    discountAmount: from.discountAmount,
    discountPercent: from.discountPercent,
    source: PROMO_SOURCES.includes(from.source as (typeof PROMO_SOURCES)[number])
      ? (from.source as PricingSummary['source'])
      : 'none',
    status: PRICING_STATUSES.includes(from.status as (typeof PRICING_STATUSES)[number])
      ? (from.status as PricingSummary['status'])
      : 'none',
  };
  if (from.promotionId) summary.promotionId = from.promotionId;
  if (from.startsAt) summary.startsAt = from.startsAt;
  if (from.endsAt) summary.endsAt = from.endsAt;

  return summary;
}

/**
 * Wire row → the AdminProduct the Discounts screen renders.
 *
 * Every number is copied, never derived: `price` already carries the engine's final
 * unit price, `originalPrice` the resolved base and `discountPercent` the reduction
 * that was actually applied (which can differ from the stored benefit when a broader
 * category campaign out-prioritises the product's own).
 */
function discountProduct(row: DiscountRow): AdminProduct {
  const product = toAdminProduct(row);
  const out: AdminProduct = { ...product, price: row.price };

  if (row.discount) out.discount = row.discount;
  if (row.discountStatus) out.discountStatus = row.discountStatus;
  if (typeof row.discountPercent === 'number') out.discountPercent = row.discountPercent;
  if (typeof row.originalPrice === 'number') out.originalPrice = row.originalPrice;
  if (PROMO_SOURCES.includes(row.activePromoSource as (typeof PROMO_SOURCES)[number])) {
    out.activePromoSource = row.activePromoSource as AdminProduct['activePromoSource'];
  }

  const pricing = pricingSummary(row);
  if (pricing) out.pricing = pricing;

  return out;
}

export function fetchProductDiscounts(
  params: AdminDiscountsParams = {},
): Promise<Paginated<AdminProduct>> {
  const query: PricingQuery = {
    page: params.page,
    pageSize: params.pageSize,
    q: params.q,
    status: params.status,
    type: params.type,
    expiringSoon: params.expiringSoon,
  };
  // `active` is a tri-state on the client and a presence-check on the server, so an
  // undefined filter must not be serialised at all.
  if (typeof params.active === 'boolean') query.active = params.active;

  return request<Paginated<DiscountRow>>('/admin/pricing/product-discounts', { query }).then(
    (page) => ({ ...page, items: (page.items ?? []).map(discountProduct) }),
  );
}

/**
 * Per-row outcome of a bulk lifecycle call. `ids` are product ids; the server resolves
 * each to the campaign the worklist is showing and refuses a row it cannot move,
 * reporting the machine reason instead of aborting the batch.
 *
 * The engine answers with the projected rows it re-read after the write, so the caller
 * can state how many discounts actually changed instead of assuming every selection
 * moved (BUG-017).
 */
export type BulkDiscountResult = {
  updated: string[];
  failed: Array<{ id: string; reason: string }>;
};

/**
 * A product discount is a promotion, so the unit being toggled is the campaign: a
 * bulk activate/pause changes every product that campaign covers, exactly as the
 * campaign editor would. `remove` drops only the named products from a shared
 * campaign and retires a campaign that existed solely for them.
 */
function bulkDiscount(
  action: 'activate' | 'deactivate' | 'remove',
  ids: string[],
): Promise<BulkDiscountResult> {
  return request<{
    updated: Array<{ id?: string | number }>;
    failed: Array<{ id: string; reason: string }>;
  }>('/admin/pricing/product-discounts/bulk', {
    method: 'POST',
    body: { ids: ids.map(Number), action },
  }).then((res) => ({
    updated: (res.updated ?? []).map((row) => String(row.id ?? '')),
    failed: res.failed ?? [],
  }));
}

export function bulkSetDiscountsActive(ids: string[], active: boolean): Promise<BulkDiscountResult> {
  return bulkDiscount(active ? 'activate' : 'deactivate', ids);
}

export function bulkRemoveDiscounts(ids: string[]): Promise<BulkDiscountResult> {
  return bulkDiscount('remove', ids);
}
